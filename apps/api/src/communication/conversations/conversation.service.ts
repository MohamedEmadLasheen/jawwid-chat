import { ShieldService } from '../../contact-shield/shield.service';
import { chatFollowsStudentSupervisor } from '../../student-subjects/subject-rules';
import { linkPendingSharedSubjects } from '../../student-subjects/subject-chat-link';
import { loadChatSubjectTags, type SubjectTag } from '../../student-subjects/subject-tags';
import { displayedAsPrimary } from './display-identity';
import { signActorAvatar } from '../profile/avatar-urls';
import { responsibleSupervisors } from './responsible-supervisor';
import { blockersAmong, hasBlocked } from '../../platform/blocks';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { Conversation, ConversationMember, Message, Prisma } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { AuthorizationService } from '../../platform/authorization.service';
import type { LiveMember } from '../../platform/authorization.service';
import { CommError, CommErrorCode } from '../../platform/errors';
import {
  AUDIT_SERVICE,
  COVERAGE_SERVICE,
  IDENTITY_SERVICE,
  REALTIME_REVOCATION,
  RELATIONSHIP_SERVICE,
} from '../../platform/tokens';
import type { RelationshipService } from '../../platform/relationship.service';
import { NO_REALTIME_REVOCATION, type RealtimeRevocation } from '../../platform/realtime-revocation';
import type { IdentityService } from '../../platform/identity.service';
import { actorRefKey } from '../../platform/identity.service';
import type { ResolvedActors } from '../../platform/identity.service';
import type { CoverageService } from '../../platform/coverage.service';
import type { AuditService } from '../../platform/audit.service';
import { StaffAccessBasis as Basis, type StaffAccessBasis } from '../../platform/staff-scope';
import { isStandingBackup } from '../../platform/standing-backup';
import { Actor, SYSTEM_ACTOR, isConversationStaff } from '../../platform/types';
import { OutboxService } from '../outbox/outbox.service';
import { archiveKinds, notArchivedSql, type ArchiveKind } from './conversation-archive';
import { dashboardTile, type DashboardTile } from '../../dashboard/dashboard-tile';
import type { ConversationCoverDto, ConversationWithLearner, MemberAwayDto, ResolvedMember } from '../contracts/dto';
import { CommEvent } from '../contracts/events';
import {
  ActorKind,
  CONVERSATION_STAFF_ROLES,
  ConversationType,
  MemberRole,
  MessageType,
  Origin,
  Visibility,
} from '../contracts/vocab';

/**
 * Ids arrive from URLs and bodies. One that is not a uuid cannot name any row,
 * so it is answered exactly as an unknown one -- not handed to Postgres, which
 * rejects it with an error that surfaced as a 500.
 */
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export interface MemberSpec {
  actorId: string;
  actorKind: string;
  memberRole: string;
  isSilent?: boolean;
}

/** PD-94: what a parent of a lesson group's chat sees for another family. */
export const OTHER_FAMILY_LABEL = 'أسرة أخرى';

@Injectable()
export class ConversationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly outbox: OutboxService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(COVERAGE_SERVICE) private readonly coverage: CoverageService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    // Unused since PD-7 (BR-1 no longer consults a relationship). Kept in the
    // constructor so the positional construction shared by the test harnesses
    // and the parallel worktrees does not shift.
    @Inject(RELATIONSHIP_SERVICE) private readonly relationships: RelationshipService,
    // RT-009: a removed member's live sockets leave the room when the removal
    // commits, instead of receiving the conversation until they disconnect.
    @Optional()
    @Inject(REALTIME_REVOCATION)
    private readonly revocation: RealtimeRevocation = NO_REALTIME_REVOCATION,
    // PD-80: a group's name is read by others. Optional like the rest.
    @Optional() private readonly shield?: ShieldService,
  ) {}

  async requireActor(actorId: string): Promise<Actor> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    return actor;
  }

  /**
   * The learner is included here rather than in a second lookup.
   *
   * This is a primary-key fetch and the learner is a nullable FK, so the extra
   * work is one indexed LEFT JOIN on a single row -- cheaper than the round
   * trip a separate query would cost, and it means every caller sees the same
   * shape. Nothing about the authorization this returns into changes: the
   * callers that matter (`canRead`, `canSend`) still decide, and a caller that
   * does not want the learner simply does not read it.
   */
  async requireConversation(id: string): Promise<ConversationWithLearner> {
    if (!isUuid(id)) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    }
    const conv = await this.prisma.conversation.findUnique({
      where: { id },
      include: { learner: true },
    });
    if (!conv) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    }
    return conv;
  }

  /**
   * RT-009 -- linearizes a realtime delivery with every revocation that could
   * affect it.
   *
   * A delivery reads membership and identity, then emits; a revocation commits
   * an UPDATE to one of exactly these rows. Taking `FOR SHARE` on them FIRST
   * means a revocation that commits before the locks are granted is visible to
   * every read `decideAndEmit` makes, and one that arrives after must wait until
   * this transaction commits -- which is after the emits. So no revocation can
   * RETURN and then be followed by an emit decided before it. Writers wait for
   * at most one delivery; readers are never blocked. Rows are locked in id
   * order so concurrent deliveries do not deadlock with each other; a deadlock
   * with a writer is detected by Postgres and aborts the delivery (fail closed).
   *
   * The emits themselves are NOT transactional, so `decideAndEmit` receives
   * `stillHeld`: a round trip on THIS transaction that must be awaited
   * immediately before emitting, with no other await in between. If the
   * transaction has ended -- Prisma's timeout below rolls it back on its own
   * timer, releasing the locks, while the callback is still running; or the
   * connection was lost -- it throws, and nothing is emitted. Without it, a
   * decision that outlived its locks could still be emitted after a revocation
   * that slipped in had returned.
   */
  async withDeliveryLocks<T>(
    scope: {
      conversationId?: string;
      actorIds: readonly string[];
      sessionIds: readonly string[];
      accountIds: readonly string[];
      contactIds: readonly string[];
      staffIds: readonly string[];
      teacherIds: readonly string[];
    },
    decideAndEmit: (stillHeld: () => Promise<void>) => Promise<T>,
  ): Promise<T> {
    const ids = (xs: readonly string[]) => [...new Set(xs)];
    return this.prisma.$transaction(
      async (tx) => {
        // A delivery never waits indefinitely behind a writer: it fails closed
        // (nothing emitted) and the node's delivery queue moves on.
        await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
        if (scope.conversationId && scope.actorIds.length) {
          await tx.$queryRaw`SELECT 1 FROM chat.conversation_member
            WHERE conversation_id = ${scope.conversationId}::uuid AND actor_id = ANY(${ids(scope.actorIds)}::uuid[])
            ORDER BY id FOR SHARE`;
        }
        if (scope.sessionIds.length) {
          await tx.$queryRaw`SELECT 1 FROM chat.session WHERE id = ANY(${ids(scope.sessionIds)}::uuid[]) ORDER BY id FOR SHARE`;
        }
        if (scope.accountIds.length) {
          await tx.$queryRaw`SELECT 1 FROM chat.account WHERE id = ANY(${ids(scope.accountIds)}::uuid[]) ORDER BY id FOR SHARE`;
        }
        if (scope.contactIds.length) {
          await tx.$queryRaw`SELECT 1 FROM chat.contact WHERE id = ANY(${ids(scope.contactIds)}::uuid[]) ORDER BY id FOR SHARE`;
        }
        if (scope.staffIds.length) {
          await tx.$queryRaw`SELECT 1 FROM chat.staff WHERE id = ANY(${ids(scope.staffIds)}::uuid[]) ORDER BY id FOR SHARE`;
        }
        if (scope.teacherIds.length) {
          await tx.$queryRaw`SELECT 1 FROM chat.teacher WHERE id = ANY(${ids(scope.teacherIds)}::uuid[]) ORDER BY id FOR SHARE`;
        }
        return decideAndEmit(async () => {
          await tx.$queryRaw`SELECT 1`;
        });
      },
      { maxWait: 5_000, timeout: this.deliveryTransactionTimeoutMs },
    );
  }

  /** RT-009: Prisma's bound on one delivery transaction. Lowered only by a test. */
  deliveryTransactionTimeoutMs = 15_000;

  /**
   * RT-032 -- linearizes a state-changing operation with a deactivation.
   *
   * The actor was resolved when the request authenticated; a deactivation can
   * commit between that read and this operation's commit. Called INSIDE the
   * operation's transaction, this takes FOR SHARE on the actor's login account
   * and principal row -- in the order deliveries lock them (account, then
   * principal), so neither deadlocks the other -- and re-reads liveness from
   * the locked rows. A deactivation that committed first is what the locked
   * read returns (refused); one that arrives later waits for this transaction,
   * so the operation is ordered strictly BEFORE it. Either way nothing an
   * inactive actor did commits after their deactivation.
   */
  async assertActorLive(tx: Prisma.TransactionClient, actor: Actor): Promise<void> {
    type Row = { live: boolean; account_id: string | null };
    // One fixed statement per principal table (tagged, parameterized -- no
    // identifier is ever interpolated). `bound` reads the login without a lock;
    // `locked` takes the principal row FOR SHARE after the account row.
    let bound: (id: string) => Promise<Row[]>;
    let locked: (id: string) => Promise<Row[]>;
    switch (actor.kind) {
      case ActorKind.CONTACT:
        bound = (id) => tx.$queryRaw<Row[]>`
          SELECT is_active AS live, account_id::text AS account_id FROM chat.contact WHERE id = ${id}::uuid`;
        locked = (id) => tx.$queryRaw<Row[]>`
          SELECT is_active AS live, account_id::text AS account_id FROM chat.contact WHERE id = ${id}::uuid FOR SHARE`;
        break;
      case ActorKind.STAFF:
        bound = (id) => tx.$queryRaw<Row[]>`
          SELECT (is_active AND left_at IS NULL) AS live, account_id::text AS account_id FROM chat.staff WHERE id = ${id}::uuid`;
        locked = (id) => tx.$queryRaw<Row[]>`
          SELECT (is_active AND left_at IS NULL) AS live, account_id::text AS account_id FROM chat.staff WHERE id = ${id}::uuid FOR SHARE`;
        break;
      case ActorKind.TEACHER:
        bound = (id) => tx.$queryRaw<Row[]>`
          SELECT (is_active AND left_at IS NULL) AS live, account_id::text AS account_id FROM chat.teacher WHERE id = ${id}::uuid`;
        locked = (id) => tx.$queryRaw<Row[]>`
          SELECT (is_active AND left_at IS NULL) AS live, account_id::text AS account_id FROM chat.teacher WHERE id = ${id}::uuid FOR SHARE`;
        break;
      default:
        return; // the system actor has no row to deactivate
    }
    const accountId = (await bound(actor.actorId))[0]?.account_id ?? null;
    let accountLive = true;
    if (accountId) {
      const a = await tx.$queryRaw<{ live: boolean }[]>`
        SELECT (is_active AND status = 'active') AS live FROM chat.account WHERE id = ${accountId}::uuid FOR SHARE`;
      accountLive = a[0]?.live === true;
    }
    const p = await locked(actor.actorId);
    // A login re-bound in between is not the identity that authenticated.
    if (p[0]?.live !== true || !accountLive || (p[0].account_id ?? null) !== accountId) {
      throw new CommError(CommErrorCode.ACTOR_INACTIVE, 'this account is no longer active');
    }
    if (this.afterLiveLock) await this.afterLiveLock(actor.actorId);
  }

  /**
   * TEST SEAM ONLY -- undefined in production, and then not even awaited. Runs
   * while assertActorLive's locks are held, so a test can race a deactivation
   * against an operation that has already passed its live check.
   */
  afterLiveLock?: (actorId: string) => Promise<void>;

  /** RT-009: live memberships of several actors in one query, keyed by actorId. */
  async liveMembershipsOf(
    conversationId: string,
    actorIds: readonly string[],
  ): Promise<Map<string, ConversationMember>> {
    if (actorIds.length === 0) return new Map();
    const rows = await this.prisma.conversationMember.findMany({
      where: { conversationId, actorId: { in: [...actorIds] }, leftAt: null },
    });
    return new Map(rows.map((m) => [m.actorId, m]));
  }

  /**
   * The staff-scope fact `AuthorizationService.canRead` decides on: PD-8's
   * chat.staff_conversation_access(), the one rule. Free for anybody who is
   * not staff (no query).
   */
  async staffInScope(
    actor: Actor,
    conv: Pick<Conversation, 'id' | 'organizationId'>,
    now = new Date(),
  ): Promise<boolean> {
    return (await this.staffAccess(actor, conv, now)) !== null;
  }

  /** The staff actor's scope BASIS on the conversation (PD-8), or null. */
  async staffAccess(
    actor: Actor,
    conv: Pick<Conversation, 'id' | 'organizationId'>,
    now = new Date(),
  ): Promise<StaffAccessBasis | null> {
    if (actor.kind !== ActorKind.STAFF) return null;
    return this.authz.staffAccess(actor, conv, now);
  }

  /**
   * PD-7: is this a DIRECT conversation pairing a teacher with a family contact?
   * Such a conversation can exist only from the PD-6 window; it is readable
   * history and accepts nothing new -- not a message (canSend), not a call
   * (canCall), and not the side channels that are not messages: a new reaction,
   * a typing indicator.
   */
  async isDirectTeacherParent(conversationId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<Array<{ hit: boolean }>>`
      SELECT (c.type = 'direct'
              AND bool_or(m.actor_kind = 'teacher')
              AND bool_or(m.actor_kind = 'contact')) AS hit
        FROM chat.conversation c
        JOIN chat.conversation_member m ON m.conversation_id = c.id AND m.left_at IS NULL
       WHERE c.id = ${conversationId}::uuid
       GROUP BY c.type`;
    return rows[0]?.hit === true;
  }

  /**
   * Chat basics: may this actor WRITE here -- the test for sending a "typing"
   * or "recording" signal and for leaving a standing reader's receipt. A
   * seated member who is not silent or an observer, or staff who may write by
   * standing (the super admin, a manager, a backup); never in an archived
   * conversation, and never someone who may not even read it. A lightweight
   * mirror of what canSend decides for the SHAPE of the conversation: the
   * server still decides every actual send.
   */
  async mayWriteHere(
    actor: Actor,
    conv: Conversation,
    membership: Pick<ConversationMember, 'actorId' | 'actorKind' | 'memberRole' | 'isSilent' | 'leftAt'> | null,
  ): Promise<boolean> {
    if (!(await this.canReadResolved(actor, conv, membership)).allowed) return false;
    if (conv.archivedAt) return false;
    const seated = membership !== null && membership.leftAt === null;
    if (seated && (membership.isSilent || membership.memberRole === 'observer')) return false;
    // BR-1: a legacy direct teacher<->parent chat accepts nothing new, so nobody "is typing" into it.
    // (Its ticks are no longer hidden: that is the owner's override of PD-7, for receipts only.)
    if (conv.type === 'direct' && (await this.isDirectTeacherParent(conv.id))) return false;
    if (actor.kind !== 'staff') return seated;
    const kinds = (
      await this.prisma.conversationMember.findMany({
        where: { conversationId: conv.id, leftAt: null },
        select: { actorKind: true },
      })
    ).map((m) => m.actorKind);
    return this.authz.staffMayWrite(actor, conv, seated, new Date(), kinds);
  }

  /** canRead with the staff-scope fact resolved: the one read check every path uses. */
  async canReadResolved(
    actor: Actor,
    conv: Conversation,
    membership: Pick<ConversationMember, 'actorId' | 'actorKind' | 'memberRole' | 'isSilent' | 'leftAt'> | null,
  ) {
    if (conv.type === ConversationType.STAFF_GROUP && !(await this.authz.staffGroupsEnabled(actor.actorId))) {
      return { allowed: false as const, code: CommErrorCode.CONVERSATION_NOT_FOUND, reason: 'conversation not found' };
    }
    const inScope = (await this.staffInScope(actor, conv)) || (await this.standingBackupReadsFamilyGroup(actor, conv));
    return this.authz.canRead(actor, conv, membership, inScope);
  }

  /**
   * READ only, FAMILY GROUPS only: a standing backup (link not retired, same department, active staff) may open and
   * read her main supervisor's family groups with no cover live. Deliberately not part of staffAccess(), so
   * moderation, approvals, sending, announcements and stories are unchanged.
   */
  private async standingBackupReadsFamilyGroup(
    actor: Actor,
    conv: Pick<Conversation, 'id' | 'organizationId' | 'type'>,
  ): Promise<boolean> {
    if (conv.type !== ConversationType.FAMILY_GROUP) return false;
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || conv.organizationId !== actor.organizationId) return false;
    const supervisorId = await this.authz.responsibleSupervisor(conv.id);
    return supervisorId !== null && (await isStandingBackup(this.prisma, actor.actorId, supervisorId));
  }

  async membershipOf(conversationId: string, actorId: string): Promise<ConversationMember | null> {
    return this.prisma.conversationMember.findFirst({
      where: { conversationId, actorId, leftAt: null },
    });
  }

  /**
   * Live membership with resolved activity, for the C-4 admin-presence check.
   *
   * Only staff-admin members have their identity resolved: they are the only
   * members whose activity decides the rule, and resolving every member of a
   * group on every send would be a per-message cost for no decision. Everyone
   * else is returned with isActive undefined, which the policy reads as
   * "not resolved", never as "inactive".
   */
  /**
   * A conversation plus its membership, for a caller who may read it.
   *
   * PD-6 made the participant set load-bearing for the client: since a `direct`
   * conversation may now be Parent<->Admin, Teacher<->Admin or Parent<->Teacher,
   * the type alone no longer says which, and the client classifies from
   * `actorKind`. API-CONTRACT section 3.4 already required `GET
   * /conversations/:id` to carry `members[]`; this is what supplies it.
   *
   * The read is authorized HERE and explicitly. `GET /conversations/:id`
   * previously leaned on setPreferences() to throw for a non-member -- true,
   * but incidental, and it is not a property to rely on while widening what the
   * endpoint returns. A membership list must be reachable only by a member.
   */
  /**
   * PD-26: which of these teachers are away today (the academy's), until when.
   * `staffView` keeps why; anyone else reads leave or away (a suspension or a
   * recorded day off is not theirs to know). Computed on every read.
   */
  async teachersAway(teacherIds: string[], staffView: boolean): Promise<Map<string, MemberAwayDto>> {
    if (teacherIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<Array<{ id: string; kind: 'leave' | 'suspended' | 'day_off'; until: Date }>>`
      SELECT t.id::text AS id, a.kind, a.until
        FROM unnest(${teacherIds}::uuid[]) AS t(id)
        CROSS JOIN LATERAL chat.teacher_away(t.id, chat.academy_today()) a`;
    return new Map(
      rows.map((r) => [
        r.id,
        { kind: staffView || r.kind === 'leave' ? r.kind : 'away', until: r.until.toISOString().slice(0, 10) },
      ]),
    );
  }

  async readWithMembers(
    conversationId: string,
    actorId: string,
  ): Promise<{ conversation: ConversationWithLearner; members: ResolvedMember[] }> {
    const actor = await this.requireActor(actorId);
    const conversation = await this.requireConversation(conversationId);
    const membership = await this.membershipOf(conversation.id, actor.actorId);

    const decision = await this.canReadResolved(actor, conversation, membership);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);

    // Delegates rather than querying again: one member-resolution path, so the
    // display names O3 added cannot be present on one route and absent on
    // another. The authorization above is this method's own contribution and is
    // what `membersOf` deliberately does not do.
    return { conversation, members: await this.membersOf(conversation.id, actor) };
  }

  async liveMembersOf(
    conversationId: string,
    // RT-014: a send re-reads presence inside its transaction, under its locks.
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<LiveMember[]> {
    const rows = await db.conversationMember.findMany({
      where: { conversationId, leftAt: null },
    });
    return Promise.all(
      rows.map(async (m) => {
        if (m.actorKind === ActorKind.STAFF && m.memberRole === MemberRole.ADMIN) {
          const a = await this.identity.resolveActor(m.actorId);
          return {
            actorId: m.actorId,
            actorKind: m.actorKind,
            memberRole: m.memberRole,
            isActive: a?.isActive ?? false,
          };
        }
        return { actorId: m.actorId, actorKind: m.actorKind, memberRole: m.memberRole };
      }),
    );
  }

  /**
   * Live membership with display names, for a client that has to render people
   * (mobile gap O3).
   *
   * SEPARATE FROM liveMembersOf ON PURPOSE. That one feeds an authorization
   * decision and resolves only staff admins, because that is the only activity
   * the C-4 rule reads and resolving everybody on every send would be a
   * per-message cost for no decision. This one is for display, resolves every
   * member, and is called once per conversation-detail read. Merging them would
   * either put a display name inside an authorization struct or make every send
   * pay for names nobody reads.
   *
   * THE CALLER AUTHORIZES FIRST. This method answers "who is in this
   * conversation"; it does not decide who may ask. Every current caller runs
   * canRead before reaching it.
   *
   * BOUNDED BY KIND. One `resolveActors` call, so at most one identity query per
   * actor kind present rather than one per member. It used to be the latter, and
   * the O3 author-identity audit found it: a conversation's membership is small,
   * so it was never a production problem, but two callers resolving identity two
   * different ways is how the second one ends up on a page of a hundred rows.
   * `conversation_member.actor_kind` supplies the kind, so nothing has to guess.
   *
   * An actor that no longer resolves yields '' rather than an id or a
   * placeholder: a membership row outlives the actor it names (BR-5), and the
   * client already treats an empty name as unresolved.
   */
  /**
   * The live members, with identity resolved in one batch.
   *
   * `viewer` is optional and, when given, is the actor the `canOpenDirect`
   * advisory is computed FOR. Omitting it yields `false` everywhere rather than
   * `true`: a member list built without knowing who is asking cannot answer "may
   * you message them", and guessing in the permissive direction is how an
   * advisory becomes a lie. See ConversationMemberDto.canOpenDirect.
   */
  /** PD-94: Operations or Sales staff (they create and run lesson groups) or the super admin. */
  async managesLessonGroups(actor: Actor): Promise<boolean> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return false;
    if (actor.staffRole === 'super_admin') return true;
    const rows = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM chat.department d
         WHERE d.kind IN ('operations', 'sales') AND d.organization_id = ${actor.organizationId}::uuid
           AND (d.manager_id = ${actor.actorId}::uuid
                OR EXISTS (SELECT 1 FROM chat.department_member m WHERE m.department_id = d.id AND m.staff_id = ${actor.actorId}::uuid))
      ) AS ok`;
    return rows[0]?.ok === true;
  }

  /**
   * PD-94 privacy: in a lesson group's chat a parent never learns another family: the other parents are one neutral label,
   * with no photo and nothing to open a conversation with. The teacher, the supervisor and the viewer's own row stay as they
   * are. Applied wherever members are resolved for a viewer.
   */
  static maskOtherFamilies(viewer: Actor | undefined, conversationType: string, members: ResolvedMember[]): ResolvedMember[] {
    if (conversationType !== ConversationType.CLASS_GROUP || viewer?.kind !== ActorKind.CONTACT) return members;
    return members.map((m) =>
      m.actorKind === ActorKind.CONTACT && m.actorId !== viewer.actorId
        ? { ...m, displayName: OTHER_FAMILY_LABEL, avatarUrl: null, canOpenDirect: false, verified: false }
        : m,
    );
  }

  /** PD-94: a parent's "typing" is never shown to the other parents of a lesson group. */
  async typingHidden(actor: Actor, conversationId: string): Promise<boolean> {
    if (actor.kind !== ActorKind.CONTACT) return false;
    const c = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { type: true } });
    return c?.type === ConversationType.CLASS_GROUP;
  }

  async membersOf(conversationId: string, viewer?: Actor): Promise<ResolvedMember[]> {
    return (await this.membersOfMany([conversationId], viewer)).get(conversationId) ?? [];
  }

  /**
   * `membersOf` for a whole list at once: ONE membership query and ONE identity
   * batch (at most one query per actor kind), whatever the number of
   * conversations -- so the chat list can name the other side of every direct
   * conversation without a request per row (gap O3, list half).
   *
   * Same rule as `membersOf`: THE CALLER AUTHORIZES FIRST. The list route hands
   * it exactly the ids `listForActor` returned.
   */
  async membersOfMany(
    conversationIds: readonly string[],
    viewer?: Actor,
  ): Promise<Map<string, ResolvedMember[]>> {
    const out = new Map<string, ResolvedMember[]>(conversationIds.map((id) => [id, []]));
    if (conversationIds.length === 0) return out;
    const classGroups = viewer?.kind === ActorKind.CONTACT
      ? new Set((await this.prisma.conversation.findMany({ where: { id: { in: [...conversationIds] }, type: ConversationType.CLASS_GROUP }, select: { id: true } })).map((c) => c.id))
      : new Set<string>();

    const rows = await this.prisma.conversationMember.findMany({
      where: { conversationId: { in: [...conversationIds] }, leftAt: null },
      orderBy: { joinedAt: 'asc' },
    });

    const actors = await this.identity.resolveActors(
      rows.map((m) => ({ actorId: m.actorId, actorKind: m.actorKind })),
    );

    const openable = await this.openableFor(viewer, rows, actors);

    for (const m of rows) {
      const key = actorRefKey({ actorId: m.actorId, actorKind: m.actorKind });
      out.get(m.conversationId)?.push({
        actorId: m.actorId,
        actorKind: m.actorKind,
        memberRole: m.memberRole,
        isSilent: m.isSilent,
        isGroupAdmin: m.isGroupAdmin,
        displayName: actors.get(key)?.displayName ?? '',
        canOpenDirect: openable.has(key),
        // Signed for this viewer in this conversation; without a viewer, none.
        avatarUrl: viewer ? signActorAvatar(actors.get(key), m.conversationId, viewer.actorId) : null,
        verified: actors.get(key)?.verifiedOrganization === true,
      });
    }
    for (const id of classGroups) {
      out.set(id, ConversationService.maskOtherFamilies(viewer, ConversationType.CLASS_GROUP, out.get(id) ?? []));
    }
    return out;
  }

  /**
   * Which of these members the viewer may open a 1:1 with.
   *
   * The decision is `AuthorizationService.canOpenDirect` -- the same method the
   * `POST /conversations/direct` request runs -- so the advisory cannot drift
   * from the enforcement. It is decided from the two actors alone (BR-1 under
   * PD-7 needs no relationship lookup), so it costs no query per member.
   */
  private async openableFor(
    viewer: Actor | undefined,
    rows: ReadonlyArray<{ actorId: string; actorKind: string }>,
    actors: ResolvedActors,
  ): Promise<Set<string>> {
    const openable = new Set<string>();
    if (!viewer) return openable;

    const others: Actor[] = [];
    for (const row of rows) {
      const other = actors.get(actorRefKey({ actorId: row.actorId, actorKind: row.actorKind }));
      // An unresolved member is not a correspondent. Same actor is refused by
      // canOpenDirect itself.
      if (other && other.actorId !== viewer.actorId) others.push(other);
    }

    // PD-8: a Parent <-> staff pair needs the staff side to reach the family.
    // One batched query for every such pair on the page.
    const pairs = others
      .map((other) => ConversationService.staffFamilyPair(viewer, other))
      .filter((p): p is { staffId: string; familyId: string } => p !== null);
    const reach = await this.authz.reachesFamilyMany(pairs, new Date());
    // PD-57: the members who blocked the viewer (only staff can be refused by one).
    const blockedMe = viewer.kind === ActorKind.STAFF ? await blockersAmong(this.prisma, viewer.actorId, others.map((o) => o.actorId)) : new Set<string>();

    for (const other of others) {
      const pair = ConversationService.staffFamilyPair(viewer, other);
      const reaches = pair !== null && reach.has(`${pair.staffId}:${pair.familyId}`);
      if (this.authz.canOpenDirect(viewer, other, reaches, blockedMe.has(other.actorId)).allowed) {
        openable.add(actorRefKey({ actorId: other.actorId, actorKind: other.kind }));
      }
    }

    return openable;
  }

  /** The (staff, family) pair whose reach a Parent <-> staff channel depends on. */
  private static staffFamilyPair(a: Actor, b: Actor): { staffId: string; familyId: string } | null {
    const staff = a.kind === ActorKind.STAFF ? a : b.kind === ActorKind.STAFF ? b : null;
    const contact = a.kind === ActorKind.CONTACT ? a : b.kind === ActorKind.CONTACT ? b : null;
    if (!staff || !contact?.familyId) return null;
    return { staffId: staff.actorId, familyId: contact.familyId };
  }

  /** Canonical, order-independent identity of a 1:1 channel. */
  static directKey(a: string, b: string): string {
    return [a, b].sort().join(':');
  }

  // ------------------------------------------------------------------
  // Direct conversations
  // ------------------------------------------------------------------

  /**
   * Get or create the 1:1 channel between two actors.
   *
   * Authorization happens BEFORE any row is written, so an unauthorized pair
   * never produces a conversation. Duplicate creation is impossible: direct_key
   * is unique, and a lost race re-reads rather than trusting our own check.
   */
  /**
   * Two STAFF sides may hold a private conversation (owner, 2026-12-08): from their own accounts, like any staff member,
   * and not through a handover -- a substitute reaches colleagues and teachers exactly as every other staff member does.
   * canOpenDirect still requires both to take part in conversations; only the two members ever read or write there.
   */
  async staffDirectOpen(a: Actor, b: Actor): Promise<boolean> {
    return a.kind === ActorKind.STAFF && b.kind === ActorKind.STAFF;
  }

  /**
   * Who a staff member may start a private conversation with: the active teachers and the active conversation staff of
   * their organization (never themself). The picker is guidance, and getOrCreateDirect re-decides every pair.
   */
  async directCandidatesFor(actorId: string): Promise<Array<{ id: string; kind: 'staff' | 'teacher'; displayName: string; staffRole: string | null }>> {
    const actor = await this.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId || !isConversationStaff(actor)) return [];
    const [staff, teachers] = await Promise.all([
      this.prisma.staff.findMany({
        where: { organizationId: actor.organizationId, isActive: true, leftAt: null, id: { not: actor.actorId }, role: { in: ['admin', 'coverage', 'manager', 'super_admin'] } },
        select: { id: true, name: true, role: true },
        orderBy: { name: 'asc' },
        take: 500,
      }),
      this.prisma.teacher.findMany({
        where: { organizationId: actor.organizationId, isActive: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
        take: 500,
      }),
    ]);
    return [
      ...staff.map((x) => ({ id: x.id, kind: 'staff' as const, displayName: x.name, staffRole: x.role })),
      ...teachers.map((x) => ({ id: x.id, kind: 'teacher' as const, displayName: x.name, staffRole: null })),
    ];
  }

  /**
   * May these two open a 1:1? The ONE decision behind both opening a chat (getOrCreateDirect) and listing who can be
   * found for one (searchPeopleFor), so the search can never offer a person the open would refuse.
   */
  private async directDecision(a: Actor, b: Actor) {
    // BR-1 (PD-7): a teacher<->parent pair is refused here from the two
    // actors' kinds alone. `otherId` selected a row; it asserted nothing.
    // PD-8: a Parent <-> staff pair also needs the staff side to be in charge
    // of the parent's family, resolved here from server-owned rows.
    const pair = ConversationService.staffFamilyPair(a, b);
    const staffSide = pair ? (a.actorId === pair.staffId ? a : b) : null;
    const reaches = pair && staffSide ? await this.authz.reachesFamily(staffSide, pair.familyId, new Date()) : false;
    // PD-57: a person the other side blocked does not open (or reopen) the channel.
    return this.authz.canOpenDirect(
      a,
      b,
      reaches,
      await hasBlocked(this.prisma, b.actorId, a.actorId),
      await this.staffDirectOpen(a, b),
    );
  }

  /**
   * Find REGISTERED people by name -- teachers, parents and colleagues -- whether or not any conversation with them
   * exists, so a chat can be started straight from the hit. Only people this staff member may actually open a 1:1 with
   * are returned (directDecision, the same check as opening), within their organization, never themselves. `conversationId`
   * is the existing 1:1 when there is one.
   */
  async searchPeopleFor(
    actorId: string,
    q: string,
  ): Promise<Array<{ id: string; kind: 'staff' | 'teacher' | 'contact'; displayName: string; staffRole: string | null; familyName: string | null; conversationId: string | null }>> {
    const actor = await this.requireActor(actorId);
    const tokens = q.normalize('NFKC').toLocaleLowerCase().split(/\s+/).filter(Boolean).slice(0, 4).map((t) => t.slice(0, 60));
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId || tokens.length === 0 || tokens.join('').length < 2) return [];
    const organizationId = actor.organizationId;
    const named = { AND: tokens.map((t) => ({ name: { contains: t, mode: 'insensitive' as const } })) };
    const [staff, teachers, contacts] = await Promise.all([
      this.prisma.staff.findMany({
        where: { organizationId, isActive: true, leftAt: null, id: { not: actor.actorId }, role: { in: ['admin', 'coverage', 'manager', 'super_admin'] }, ...named },
        select: { id: true, name: true, role: true },
        orderBy: { name: 'asc' },
        take: 15,
      }),
      this.prisma.teacher.findMany({ where: { organizationId, isActive: true, leftAt: null, ...named }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 15 }),
      this.prisma.contact.findMany({
        where: { organizationId, isActive: true, canMessage: true, ...named },
        select: { id: true, name: true, family: { select: { displayName: true } } },
        orderBy: { name: 'asc' },
        take: 25,
      }),
    ]);
    const pool = [
      ...contacts.map((x) => ({ id: x.id, kind: 'contact' as const, displayName: x.name, staffRole: null, familyName: x.family?.displayName ?? null })),
      ...teachers.map((x) => ({ id: x.id, kind: 'teacher' as const, displayName: x.name, staffRole: null, familyName: null })),
      ...staff.map((x) => ({ id: x.id, kind: 'staff' as const, displayName: x.name, staffRole: x.role as string | null, familyName: null })),
    ];
    const allowed: typeof pool = [];
    for (const p of pool) {
      if (allowed.length >= 20) break;
      const other = await this.identity.resolveActor(p.id).catch(() => null);
      if (other && (await this.directDecision(actor, other)).allowed) allowed.push(p);
    }
    const keys = allowed.map((p) => ConversationService.directKey(actor.actorId, p.id));
    const existing = keys.length ? await this.prisma.conversation.findMany({ where: { directKey: { in: keys }, archivedAt: null }, select: { id: true, directKey: true } }) : [];
    const byKey = new Map(existing.map((c) => [c.directKey, c.id]));
    return allowed.map((p) => ({ ...p, conversationId: byKey.get(ConversationService.directKey(actor.actorId, p.id)) ?? null }));
  }

  async getOrCreateDirect(requesterId: string, otherId: string): Promise<Conversation> {
    // `otherId` is the one id here that comes straight from a request body.
    if (!isUuid(otherId)) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    const a = await this.requireActor(requesterId);
    const b = await this.requireActor(otherId);

    const decision = await this.directDecision(a, b);
    if (!decision.allowed) {
      // Another organization's actor is answered exactly as `requireActor`
      // answers an unknown one: same code, same status, same message.
      const status = decision.code === CommErrorCode.UNKNOWN_ACTOR ? 401 : 403;
      throw new CommError(decision.code, decision.reason, status);
    }
    // canOpenDirect has established that both sides share this organization;
    // each value was read from the principal's own row by IdentityService.
    const organizationId = a.organizationId as string;

    const key = ConversationService.directKey(a.actorId, b.actorId);
    const found = await this.prisma.conversation.findUnique({ where: { directKey: key } });
    // Sending to a person always goes to the one LIVE chat between the two, and an archived (dead) one is never reused.
    const existing = found && (await this.retireIfDead(found)) ? null : found;
    if (existing) return existing;

    // The family context is whichever side is a family contact.
    const contact = a.kind === ActorKind.CONTACT ? a : b.kind === ActorKind.CONTACT ? b : null;
    const familyId = contact?.familyId ?? null;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const conv = await tx.conversation.create({
          data: {
            // RT-030: the participants' shared organization, never the column
            // default. With a family side, conversation_same_organization
            // independently checks it against the family.
            organizationId,
            type: ConversationType.DIRECT,
            directKey: key,
            familyId,
            title: null,
          },
        });

        await tx.conversationMember.createMany({
          data: [a, b].map((actor) => ({
            conversationId: conv.id,
            actorId: actor.actorId,
            actorKind: actor.kind,
            memberRole: ConversationService.roleFor(actor),
          })),
        });

        await this.audit.event(tx, {
          familyId,
          actorKind: a.kind,
          actorId: a.actorId,
          type: 'conversation_created',
          payload: { conversationId: conv.id, type: ConversationType.DIRECT },
        });

        // Realtime: both members' devices learn the channel exists (each gets
        // `conversation.added` in its own actor room) without a manual refresh.
        await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
          conversationId: conv.id,
          added: [a.actorId, b.actorId],
          removed: [],
        });

        return conv;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const conv = await this.prisma.conversation.findUnique({ where: { directKey: key } });
        if (conv) return conv;
      }
      throw e;
    }
  }

  /**
   * A private chat that has lost a side (fewer than two live members, or closed) is archived and keeps its messages, but must
   * not be handed out again: its `direct_key` is released (the column is NOT NULL for a direct, so it is renamed, never cleared)
   * and the caller creates a fresh chat. Returns true when it did. A chat with two live members is never touched.
   */
  private async retireIfDead(conv: Pick<Conversation, 'id' | 'type' | 'directKey'>): Promise<boolean> {
    if (conv.type !== ConversationType.DIRECT || !conv.directKey || conv.directKey.startsWith('archived:')) return false;
    if ((await archiveKinds(this.prisma, [conv.id])).get(conv.id) !== 'dead') return false;
    await this.prisma.conversation.update({ where: { id: conv.id }, data: { directKey: `archived:${conv.id}` } });
    return true;
  }

  private static roleFor(actor: Actor): string {
    if (actor.kind === ActorKind.CONTACT) return MemberRole.PARENT;
    if (actor.kind === ActorKind.TEACHER) return MemberRole.TEACHER;
    return MemberRole.ADMIN;
  }

  // ------------------------------------------------------------------
  // Student groups
  // ------------------------------------------------------------------

  /**
   * The provisioning gate, asked before the learner is looked up.
   *
   * An omitted `actorId` means SYSTEM -- the seam Core ingestion and the
   * fixtures write through -- not "skip the check". HTTP cannot omit it: both
   * routes pass the actor resolved from a verified bearer token.
   */
  private async provisioningActor(actorId?: string): Promise<Actor> {
    if (actorId === undefined) return SYSTEM_ACTOR;
    const actor = await this.requireActor(actorId);
    const gate = this.authz.canProvisionStudentGroup(actor);
    if (!gate.allowed) throw new CommError(gate.code, gate.reason);
    return actor;
  }

  /**
   * Create the official group for a learner from Jawwid Core relationships.
   *
   * Members are derived from data, never supplied by a client: the family's
   * messaging contacts, the assigned teacher, and the family's primary owner.
   * A partial unique index guarantees one live group per learner.
   */
  /**
   * PD-61: who a staff member's typing indicator names in this conversation. A substitute is shown as the
   * supervisor she is covering (the same rule as her messages); everyone else as themselves (null).
   */
  async typingIdentityFor(actorId: string, conversationId: string): Promise<{ actorId: string; displayName: string } | null> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string | null }>>`
      SELECT chat.active_substitution(${actorId}::uuid, ${conversationId}::uuid, now()) AS id`.catch(() => []);
    // A live PD-33 cover masks the same way (owner, 2026-12-09).
    const main = rows[0]?.id ?? (await displayedAsPrimary(this.prisma, conversationId, [actorId])).get(actorId);
    if (!main) return null;
    const staff = await this.prisma.staff.findUnique({ where: { id: main }, select: { id: true, name: true } });
    return staff ? { actorId: staff.id, displayName: staff.name } : null;
  }

  /**
   * PD-61 part 1: for each of these conversations, the responsible supervisor a management or supervisor viewer may
   * choose to be shown as -- one batch. Empty for anyone without that permission, for non-groups, and where the viewer
   * IS the supervisor (nothing to choose).
   */
  async speakAsOptions(actor: Actor, conversationIds: readonly string[]): Promise<Map<string, { supervisorId: string; supervisorName: string }>> {
    const out = new Map<string, { supervisorId: string; supervisorName: string }>();
    if (conversationIds.length === 0 || !this.authz.canSpeakAsSupervisor(actor).allowed) return out;
    const resp = await responsibleSupervisors(this.prisma, conversationIds);
    // A substitute holding the primary's chats has nothing to choose: in a group she is always shown as the primary
    // (stamped on send), in a private chat with a parent she writes under her own name.
    const subbed = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT c.id::text AS id FROM chat.conversation c
       WHERE c.id = ANY(${[...resp.keys()]}::uuid[]) AND chat.handover_primary(${actor.actorId}::uuid, c.id, now()) IS NOT NULL`;
    const skip = new Set(subbed.map((r) => r.id));
    // A covering colleague (PD-33) has nothing to choose either: she is shown as the supervisor she stands in for.
    const now = new Date();
    const covering = await this.prisma.supervisorCover.findFirst({ where: { backupId: actor.actorId, endedAt: null, startsAt: { lte: now }, endsAt: { gt: now } }, select: { id: true } });
    if (covering) {
      for (const id of resp.keys()) {
        if (!skip.has(id) && (await displayedAsPrimary(this.prisma, id, [actor.actorId])).has(actor.actorId)) skip.add(id);
      }
    }
    const sups = [...new Set([...resp].filter(([id, sup]) => !skip.has(id) && sup !== actor.actorId).map(([, sup]) => sup))];
    if (sups.length === 0) return out;
    const names = new Map((await this.prisma.staff.findMany({ where: { id: { in: sups } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
    for (const [id, sup] of resp) if (!skip.has(id) && sup !== actor.actorId && names.has(sup)) out.set(id, { supervisorId: sup, supervisorName: names.get(sup)! });
    return out;
  }

  /** Whose each of these chats is (the supervisor who runs the group / holds the private chat with a parent), with names. */
  async supervisorsOf(conversationIds: readonly string[]): Promise<Map<string, { id: string; name: string }>> {
    const out = new Map<string, { id: string; name: string }>();
    const resp = await responsibleSupervisors(this.prisma, conversationIds);
    const ids = [...new Set(resp.values())];
    if (ids.length === 0) return out;
    const names = new Map((await this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    for (const [conv, sup] of resp) if (names.has(sup)) out.set(conv, { id: sup, name: names.get(sup)! });
    return out;
  }

  async ensureStudentGroup(learnerId: string, actorId?: string): Promise<Conversation> {
    const actor = await this.provisioningActor(actorId);
    const learner = await this.prisma.learner.findUnique({
      where: { id: learnerId },
      include: { family: { include: { contacts: { where: { isActive: true } } } } },
    });
    if (!learner) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'learner not found', 404);
    }
    const supervisorId = await this.supervisorOf(learner.id);
    const scoped = this.authz.canProvisionStudentGroupFor(
      actor,
      provisioningTarget(learner, supervisorId, await this.actsForOrNull(actor, supervisorId)),
    );
    if (!scoped.allowed) throw provisioningRefusal(scoped);

    const existing = await this.prisma.conversation.findFirst({
      where: {
        learnerId,
        subjectId: null, // PD-97: an added subject's own chat is not "the student's group"
        type: ConversationType.STUDENT_GROUP,
        archivedAt: null,
      },
    });
    if (existing) return existing;

    const members: MemberSpec[] = [
      ...learner.family.contacts
        .filter((c) => c.canMessage)
        .map((c) => ({
          actorId: c.id,
          actorKind: ActorKind.CONTACT,
          memberRole: MemberRole.PARENT,
        })),
      {
        // PD-8: the CHILD's supervisor, not the family owner -- children of one
        // family may have different supervisors.
        actorId: supervisorId as string,
        actorKind: ActorKind.STAFF,
        memberRole: MemberRole.ADMIN,
      },
    ];
    if (learner.teacherId) {
      members.push({
        actorId: learner.teacherId,
        actorKind: ActorKind.TEACHER,
        memberRole: MemberRole.TEACHER,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const conv = await tx.conversation.create({
        data: {
          // RT-030. The learner's own row is the authority for the group's
          // tenant -- never the column default, which is the seeded
          // organization, and never the request. The database keeps the
          // learner in its family's organization (learner_same_organization)
          // and checks this conversation against the family
          // (conversation_same_organization), so a wrong value cannot land.
          organizationId: learner.organizationId,
          type: ConversationType.STUDENT_GROUP,
          familyId: learner.familyId,
          learnerId: learner.id,
          title: `${learner.name} · Jawwid`,
        },
      });

      await tx.conversationMember.createMany({
        data: members.map((m) => ({
          conversationId: conv.id,
          actorId: m.actorId,
          actorKind: m.actorKind,
          memberRole: m.memberRole,
          isSilent: m.isSilent ?? false,
          addedBy: actorId ?? null,
        })),
      });

      await this.systemMessage(tx, conv.id, 'group.created', {
        learner: learner.name,
      });

      await this.audit.event(tx, {
        familyId: learner.familyId,
        actorKind: ActorKind.SYSTEM,
        actorId: null,
        type: 'student_group_created',
        payload: { conversationId: conv.id, learnerId },
      });
      // PD-97: a subject registered with the student's own teacher shares this chat.
      await linkPendingSharedSubjects(tx, [learnerId], conv.id);

      // Realtime: every member's devices learn the group exists.
      await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
        conversationId: conv.id,
        added: members.map((m) => m.actorId),
        removed: [],
      });

      return conv;
    });
  }

  /**
   * PD-97 case A: the own student group chat of an ADDED subject, created in the caller's transaction (with the subject).
   * Members as for the student's group: the family's messaging contacts, the subject's supervisor, and the SUBJECT's teacher.
   * The caller has already checked who may add a subject; this only builds the chat.
   */
  async createSubjectGroupTx(
    tx: Prisma.TransactionClient,
    learner: { id: string; name: string; organizationId: string; familyId: string },
    subject: { id: string; teacherId: string; courseName: string },
    supervisorId: string,
    actorId: string,
  ): Promise<Conversation> {
    const contacts = await tx.contact.findMany({ where: { familyId: learner.familyId, isActive: true, canMessage: true }, select: { id: true } });
    const members: MemberSpec[] = [
      ...contacts.map((c) => ({ actorId: c.id, actorKind: ActorKind.CONTACT, memberRole: MemberRole.PARENT })),
      { actorId: supervisorId, actorKind: ActorKind.STAFF, memberRole: MemberRole.ADMIN },
      { actorId: subject.teacherId, actorKind: ActorKind.TEACHER, memberRole: MemberRole.TEACHER },
    ];
    const conv = await tx.conversation.create({
      data: {
        organizationId: learner.organizationId,
        type: ConversationType.STUDENT_GROUP,
        familyId: learner.familyId,
        learnerId: learner.id,
        subjectId: subject.id,
        title: `${learner.name} · ${subject.courseName} · Jawwid`,
      },
    });
    await tx.conversationMember.createMany({
      data: members.map((m) => ({
        conversationId: conv.id, actorId: m.actorId, actorKind: m.actorKind, memberRole: m.memberRole, isSilent: m.isSilent ?? false, addedBy: actorId,
      })),
    });
    await this.systemMessage(tx, conv.id, 'group.created', { learner: learner.name });
    await this.audit.event(tx, {
      familyId: learner.familyId,
      actorKind: ActorKind.SYSTEM,
      actorId: null,
      type: 'student_group_created',
      payload: { conversationId: conv.id, learnerId: learner.id, subjectId: subject.id },
    });
    await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
      conversationId: conv.id,
      added: members.map((m) => m.actorId),
      removed: [],
    });
    return conv;
  }

  /**
   * Reconcile a group's membership with current Core relationships.
   *
   * Called when the assigned teacher changes, a contact is added or
   * deactivated, or ownership is transferred. Departures are recorded with
   * left_at rather than deleted, and every change writes a system message so the
   * group can see what happened.
   */
  async syncStudentGroup(learnerId: string, actorId?: string): Promise<Conversation | null> {
    const actor = await this.provisioningActor(actorId);
    const learner = await this.prisma.learner.findUnique({
      where: { id: learnerId },
      include: { family: { include: { contacts: { where: { isActive: true } } } } },
    });
    if (!learner) return null;
    const supervisorId = await this.supervisorOf(learner.id);
    const scoped = this.authz.canProvisionStudentGroupFor(
      actor,
      provisioningTarget(learner, supervisorId, await this.actsForOrNull(actor, supervisorId)),
    );
    if (!scoped.allowed) {
      // Another tenant's learner is answered exactly as an unknown one is.
      if (scoped.code === CommErrorCode.CONVERSATION_NOT_FOUND) return null;
      throw provisioningRefusal(scoped);
    }

    const conv = await this.prisma.conversation.findFirst({
      where: { learnerId, subjectId: null, type: ConversationType.STUDENT_GROUP, archivedAt: null },
    });
    if (!conv) return null;

    const desired = new Map<string, MemberSpec>();
    for (const c of learner.family.contacts.filter((c) => c.canMessage)) {
      desired.set(c.id, {
        actorId: c.id,
        actorKind: ActorKind.CONTACT,
        memberRole: MemberRole.PARENT,
      });
    }
    desired.set(supervisorId as string, {
      actorId: supervisorId as string,
      actorKind: ActorKind.STAFF,
      memberRole: MemberRole.ADMIN,
    });
    if (learner.teacherId) {
      desired.set(learner.teacherId, {
        actorId: learner.teacherId,
        actorKind: ActorKind.TEACHER,
        memberRole: MemberRole.TEACHER,
      });
    }

    const current = await this.prisma.conversationMember.findMany({
      where: { conversationId: conv.id, leftAt: null },
    });
    const currentIds = new Set(current.map((m) => m.actorId));
    // PD-35: a seat is taken by choice and a reconcile never ends one. A seat
    // holder now wanted here in their own right keeps the row; the seat ends
    // as absorbed, so leaving it can never take that membership away.
    const seated = new Set(await this.seatHolderIds(this.prisma, conv.id));
    const toAbsorb = [...seated].filter((id) => desired.has(id));

    const toAdd = [...desired.values()].filter((m) => !currentIds.has(m.actorId));
    const toRemove = current.filter((m) => !desired.has(m.actorId) && !seated.has(m.actorId));

    if (toAdd.length === 0 && toRemove.length === 0) {
      if (toAbsorb.length > 0) {
        await this.prisma.$transaction(async (tx) => {
          const reseated = await this.absorbSeats(tx, conv.id, toAbsorb, desired);
          if (reseated.length > 0) {
            await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, { conversationId: conv.id, added: reseated, removed: [] });
          }
        });
      }
      // RT-009: nothing changed NOW, but this may be the retry of a sync whose
      // removal committed and was not confirmed. Never report it complete
      // without the barrier.
      await this.revocation.confirmRevoked();
      return conv;
    }

    await this.prisma.$transaction(async (tx) => {
      toAdd.push(
        ...(await this.absorbSeats(tx, conv.id, toAbsorb, desired, false)).map((id) => desired.get(id) as MemberSpec),
      );
      if (toRemove.length > 0) {
        await tx.conversationMember.updateMany({
          where: { id: { in: toRemove.map((m) => m.id) } },
          data: { leftAt: new Date() },
        });
      }
      if (toAdd.length > 0) {
        await tx.conversationMember.createMany({
          data: toAdd.map((m) => ({
            conversationId: conv.id,
            actorId: m.actorId,
            actorKind: m.actorKind,
            memberRole: m.memberRole,
          })),
        });
      }

      await this.systemMessage(tx, conv.id, 'group.membership_changed', {
        added: toAdd.length,
        removed: toRemove.length,
      });

      await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
        conversationId: conv.id,
        added: toAdd.map((m) => m.actorId),
        removed: toRemove.map((m) => m.actorId),
      });

      await this.audit.event(tx, {
        familyId: learner.familyId,
        actorKind: ActorKind.SYSTEM,
        actorId: null,
        type: 'student_group_membership_synced',
        payload: { conversationId: conv.id, added: toAdd.length, removed: toRemove.length },
      });
    });

    // RT-009: members the reconcile removed leave the room once it has committed,
    // and the sync is not reported complete until no node can still deliver to
    // them on an earlier decision (the completion barrier; throws if unconfirmed).
    this.revocation.leaveConversation(toRemove.map((m) => m.actorId), conv.id);
    await this.revocation.confirmRevoked();
    return conv;
  }

  /**
   * A student leaving Jawwid archives the group. It is never hard-deleted:
   * historical messages remain readable under RBAC.
   */
  async archiveStudentGroup(learnerId: string, reason: string, actorId?: string): Promise<void> {
    const conv = await this.prisma.conversation.findFirst({
      where: { learnerId, subjectId: null, type: ConversationType.STUDENT_GROUP, archivedAt: null },
    });
    if (!conv) return;

    await this.prisma.$transaction(async (tx) => {
      await tx.conversation.update({
        where: { id: conv.id },
        data: { archivedAt: new Date() },
      });
      await this.systemMessage(tx, conv.id, 'group.archived', { reason });
      await this.audit.audit(tx, {
        actorId: actorId ?? null,
        action: 'student_group.archived',
        entity: 'conversation',
        entityId: conv.id,
        reason,
      });
    });
  }

  // ------------------------------------------------------------------
  // PD-8: per-learner supervision and supervisor-created family groups
  // ------------------------------------------------------------------

  /** The child's supervisor (chat.learner_supervision), or null when unassigned. */
  async supervisorOf(learnerId: string): Promise<string | null> {
    const row = await this.prisma.learnerSupervision.findUnique({
      where: { learnerId },
      select: { supervisorId: true },
    });
    return row?.supervisorId ?? null;
  }

  /** How a staff actor acts for `principalId`; null for anybody else or no principal. */
  private async actsForOrNull(actor: Actor, principalId: string | null) {
    if (principalId === null || actor.kind !== ActorKind.STAFF) return null;
    return this.authz.actsFor(actor, principalId, new Date());
  }

  /**
   * Family groups only: a standing backup (her link not retired, same department) acts for her main supervisor
   * even with no cover live. Everything else about how a person acts for another stays chat.staff_acts_for().
   */
  private async actsForFamilyGroup(actor: Actor, supervisorId: string | null) {
    const acts = await this.actsForOrNull(actor, supervisorId);
    if (acts !== null || supervisorId === null || actor.kind !== ActorKind.STAFF) return acts;
    return (await isStandingBackup(this.prisma, actor.actorId, supervisorId)) ? ('backup' as const) : null;
  }

  /** Teachers of a family group's learners: the only teachers it may admit. */
  private async anchorTeacherIds(conversationId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ teacher_id: string }>>`
      SELECT DISTINCT l.teacher_id::text AS teacher_id
        FROM chat.conversation_learner cl
        JOIN chat.learner l ON l.id = cl.learner_id
       WHERE cl.conversation_id = ${conversationId}::uuid AND l.teacher_id IS NOT NULL`;
    return rows.map((r) => r.teacher_id);
  }

  /**
   * PD-8: a supervisor creates a group about one or more children of ONE family
   * who are all theirs, and chooses which of the family's parents and which of
   * those children's teachers join it.
   *
   * Every participant is checked against server-owned rows before anything is
   * written, and again by the database (chat.guard_family_group_member,
   * chat.assert_family_group_coherent), so no request can associate a parent,
   * teacher or child with a group that is not theirs:
   *   - learners: same family, same organization, ONE supervisor;
   *   - actor: that supervisor, their active backup, their manager, or the
   *     super admin;
   *   - parents: active, can_message contacts of THAT family;
   *   - teachers: each teaches at least one of the group's children.
   * The supervisor is always a member (BR-1 requires a live admin).
   */
  async createFamilyGroup(
    actorId: string,
    input: { learnerIds?: unknown; contactIds?: unknown; teacherIds?: unknown; title?: unknown },
  ): Promise<Conversation> {
    const actor = await this.requireActor(actorId);
    const gate = this.authz.canProvisionStudentGroup(actor);
    if (!gate.allowed) throw new CommError(gate.code, gate.reason);

    const request = validateFamilyGroupRequest(input);
    const learners = await this.prisma.learner.findMany({
      where: { id: { in: request.learnerIds } },
      include: { family: { select: { id: true, organizationId: true } } },
    });
    // Unknown and foreign learners are answered alike: never confirm an id.
    if (
      learners.length !== request.learnerIds.length ||
      learners.some((l) => l.organizationId !== actor.organizationId)
    ) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'learner not found', 404);
    }
    const familyIds = new Set(learners.map((l) => l.familyId));
    if (familyIds.size !== 1) {
      throw new CommError(
        CommErrorCode.ORG_STRUCTURE_INVALID,
        "a family group is about one family's children only",
        409,
      );
    }
    const familyId = learners[0].familyId;

    const supervision = await this.prisma.learnerSupervision.findMany({
      where: { learnerId: { in: request.learnerIds } },
    });
    if (supervision.length !== learners.length) {
      throw new CommError(
        CommErrorCode.LEARNER_UNSUPERVISED,
        'every child in the group needs a supervisor first',
        409,
      );
    }
    const supervisors = new Set(supervision.map((r) => r.supervisorId));
    if (supervisors.size !== 1) {
      throw new CommError(
        CommErrorCode.ORG_STRUCTURE_INVALID,
        'a family group is about children of one supervisor; children with different supervisors get separate groups',
        409,
      );
    }
    const supervisorId = supervision[0].supervisorId;
    const scoped = this.authz.canProvisionStudentGroupFor(
      actor,
      provisioningTarget(learners[0], supervisorId, await this.actsForFamilyGroup(actor, supervisorId)),
    );
    if (!scoped.allowed) throw provisioningRefusal(scoped);

    const contacts = await this.prisma.contact.findMany({ where: { id: { in: request.contactIds } } });
    if (
      contacts.length !== request.contactIds.length ||
      contacts.some((c) => c.familyId !== familyId || !c.isActive || !c.canMessage)
    ) {
      throw new CommError(
        CommErrorCode.INVALID_PARTICIPANTS,
        "a family group admits only this family's messaging parents",
      );
    }
    const teachersOfChildren = new Set(learners.map((l) => l.teacherId).filter((t): t is string => !!t));
    const teachers = await this.prisma.teacher.findMany({ where: { id: { in: request.teacherIds } } });
    if (
      teachers.length !== request.teacherIds.length ||
      teachers.some((t) => !teachersOfChildren.has(t.id) || !t.isActive || t.leftAt !== null)
    ) {
      throw new CommError(
        CommErrorCode.INVALID_PARTICIPANTS,
        "a family group admits only active teachers of the group's children",
      );
    }

    const members: MemberSpec[] = [
      { actorId: supervisorId, actorKind: ActorKind.STAFF, memberRole: MemberRole.ADMIN },
      ...contacts.map((c) => ({ actorId: c.id, actorKind: ActorKind.CONTACT, memberRole: MemberRole.PARENT })),
      ...teachers.map((t) => ({ actorId: t.id, actorKind: ActorKind.TEACHER, memberRole: MemberRole.TEACHER })),
    ];
    // In the order the supervisor chose the children, so the name is stable.
    const ordered = [...learners].sort((a, b) => request.learnerIds.indexOf(a.id) - request.learnerIds.indexOf(b.id));
    const title = request.title ?? familyGroupTitle(teachers.map((t) => t.name), ordered.map((l) => l.name));

    const created = await this.prisma.$transaction(async (tx) => {
      await this.assertActorLive(tx, actor);
      const conv = await tx.conversation.create({
        data: {
          organizationId: learners[0].organizationId,
          type: ConversationType.FAMILY_GROUP,
          familyId,
          learnerId: null,
          title,
        },
      });
      // Anchors first: the member guard admits a teacher only of an anchored child.
      await tx.conversationLearner.createMany({
        data: learners.map((l) => ({
          conversationId: conv.id,
          learnerId: l.id,
          organizationId: conv.organizationId,
          addedBy: actor.kind === ActorKind.STAFF ? actor.actorId : null,
        })),
      });
      await tx.conversationMember.createMany({
        data: members.map((m) => ({
          conversationId: conv.id,
          actorId: m.actorId,
          actorKind: m.actorKind,
          memberRole: m.memberRole,
          addedBy: actor.kind === ActorKind.STAFF ? actor.actorId : null,
        })),
      });
      await this.systemMessage(tx, conv.id, 'group.created', { learner: learners.map((l) => l.name).join(', ') });
      await this.audit.audit(tx, {
        actorId: actor.kind === ActorKind.STAFF ? actor.actorId : null,
        action: 'family_group.created',
        entity: 'conversation',
        entityId: conv.id,
        after: {
          learnerIds: learners.map((l) => l.id),
          supervisorId,
          contactIds: contacts.map((c) => c.id),
          teacherIds: teachers.map((t) => t.id),
        },
        reason: 'family group created',
      });
      await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
        conversationId: conv.id,
        added: members.map((m) => m.actorId),
        removed: [],
      });
      // PD-97: a subject registered with a child's own teacher shares the child's group.
      await linkPendingSharedSubjects(tx, learners.map((l) => l.id), conv.id);
      return conv;
    });
    // Every parent in the group has a 1:1 with the supervisor before anyone writes (owner, 2026-12-03).
    await this.ensureDirects(supervisorId, contacts.map((c) => c.id));
    // ... and with each teacher of the group: the teacher has the supervisor's private chat as soon as they are in it.
    await this.ensureDirects(supervisorId, teachers.map((t) => t.id));
    return created;
  }

  /**
   * Opens (idempotently, by direct_key) the 1:1 between one staff member and each given contact. Never
   * throws: a pair the policy refuses is skipped, and the caller's own work stands.
   */
  /** Every messaging parent of the family gets the 1:1 with [staffId]; used wherever a supervisor is first seated. */
  async ensureFamilyDirects(staffId: string, familyId: string): Promise<number> {
    const contacts = await this.prisma.contact.findMany({
      where: { familyId, isActive: true, canMessage: true },
      select: { id: true },
    });
    return this.ensureDirects(staffId, contacts.map((c) => c.id));
  }

  async ensureDirects(staffId: string, contactIds: readonly string[]): Promise<number> {
    let opened = 0;
    for (const contactId of contactIds) {
      try {
        const key = ConversationService.directKey(staffId, contactId);
        const there = await this.prisma.conversation.findUnique({ where: { directKey: key } });
        if (there && !(await this.retireIfDead(there))) continue;
        await this.getOrCreateDirect(staffId, contactId);
        opened += 1;
      } catch {
        /* refused by policy or already racing: the pair simply has no 1:1 yet */
      }
    }
    return opened;
  }

  /**
   * PD-42: children added to a family that already has its groups (Add child, a
   * trial sibling's Assign, a child placed on the family's supervisor later)
   * are seated by TEACHER (owner, 2026-12-17): every teacher has their own group
   * with the family -- the parent, that teacher and the supervisor -- and a
   * teacher never sees another teacher's child.
   *
   *   - a new child whose teacher already has a group with the family (that
   *     teacher is the only teacher seated in it, and the group's children are
   *     all supervised by the new children's one supervisor) is anchored in it;
   *   - a new child whose teacher has none gets a NEW group, named by the
   *     usual convention ("Teacher — Child"), with the family's messaging
   *     parents, that teacher and the supervisor (createFamilyGroup, so the
   *     same authority and database guards); children of one teacher share it;
   *   - a child with no active teacher is anchored in the family's first group,
   *     as before (nobody is seated for them).
   *
   * Authority is createFamilyGroup's: the children's supervisor, their backup
   * (standing: no cover needed) or manager, the super admin. Each group joined
   * gets one system line `group.learner_added` and the audit row
   * `family_group.learners_added`. Children already in a live group of the
   * family are skipped, so a second call adds nothing.
   *
   * Returns the first group touched (`conversationId`) and all of them
   * (`conversationIds`), or null when there is nothing to join: the family has
   * no group yet, or a child has no supervisor, or children of two supervisors.
   */
  async addLearnersToFamilyGroup(
    actorId: string,
    input: { familyId: string; learnerIds: readonly string[] },
  ): Promise<{ conversationId: string; conversationIds: string[]; added: string[] } | null> {
    const actor = await this.requireActor(actorId);
    const gate = this.authz.canProvisionStudentGroup(actor);
    if (!gate.allowed) throw new CommError(gate.code, gate.reason);
    const ids = [...new Set(input.learnerIds)];
    if (ids.length === 0) return null;
    const learners = await this.prisma.learner.findMany({
      where: { id: { in: ids } },
      include: { family: { select: { id: true, organizationId: true } } },
    });
    if (
      learners.length !== ids.length ||
      learners.some((l) => l.organizationId !== actor.organizationId || l.familyId !== input.familyId)
    ) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'learner not found', 404);
    }
    const supervision = await this.prisma.learnerSupervision.findMany({ where: { learnerId: { in: ids } } });
    const supervisors = new Set(supervision.map((r) => r.supervisorId));
    if (supervision.length !== learners.length || supervisors.size !== 1) return null;
    const supervisorId = supervision[0].supervisorId;

    // The family's live groups of this supervisor, each with the teachers seated in it.
    const groups = await this.prisma.$queryRaw<Array<{ id: string; teacher_ids: string[] }>>`
      SELECT c.id::text AS id,
             ARRAY(SELECT m.actor_id::text FROM chat.conversation_member m
                    WHERE m.conversation_id = c.id AND m.actor_kind = 'teacher' AND m.left_at IS NULL
                    ORDER BY m.actor_id) AS teacher_ids
        FROM chat.conversation c
       WHERE c.family_id = ${input.familyId}::uuid AND c.type = 'family_group' AND c.archived_at IS NULL
         AND EXISTS (SELECT 1 FROM chat.conversation_learner cl WHERE cl.conversation_id = c.id)
         AND NOT EXISTS (SELECT 1
                           FROM chat.conversation_learner cl
                           LEFT JOIN chat.learner_supervision ls ON ls.learner_id = cl.learner_id
                          WHERE cl.conversation_id = c.id AND ls.supervisor_id IS DISTINCT FROM ${supervisorId}::uuid)
       ORDER BY c.created_at, c.id`;
    if (groups.length === 0) return null;

    const scoped = this.authz.canProvisionStudentGroupFor(
      actor,
      provisioningTarget(learners[0], supervisorId, await this.actsForFamilyGroup(actor, supervisorId)),
    );
    if (!scoped.allowed) throw provisioningRefusal(scoped);

    const groupIds = groups.map((g) => g.id);
    const already = new Map(
      (await this.prisma.conversationLearner.findMany({
        where: { conversationId: { in: groupIds }, learnerId: { in: ids } },
        select: { learnerId: true, conversationId: true },
      })).map((r) => [r.learnerId, r.conversationId]),
    );
    const joining = learners
      .filter((l) => !already.has(l.id))
      .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    if (joining.length === 0) {
      return { conversationId: already.get(ids[0]) ?? groups[0].id, conversationIds: [...new Set(already.values())], added: [] };
    }

    const teacherIds = [...new Set(joining.map((l) => l.teacherId).filter((t): t is string => !!t))];
    const active = new Set(
      (teacherIds.length
        ? await this.prisma.teacher.findMany({ where: { id: { in: teacherIds }, isActive: true, leftAt: null }, select: { id: true } })
        : []
      ).map((t) => t.id),
    );
    // Which group each child goes to: their teacher's own, else a new one (key 'new:<teacher>'), else the first group.
    const plan = new Map<string, typeof joining>();
    for (const l of joining) {
      let key: string;
      if (!l.teacherId || !active.has(l.teacherId)) key = groups[0].id;
      else {
        const own = groups.find((g) => g.teacher_ids.length === 1 && g.teacher_ids[0] === l.teacherId);
        key = own ? own.id : `new:${l.teacherId}`;
      }
      plan.set(key, [...(plan.get(key) ?? []), l]);
    }

    // The parents are the ones already in the family's groups (still messaging), else every messaging parent.
    let contactIds: string[] | null = null;
    const touched: string[] = [];
    const addedBy = actor.kind === ActorKind.STAFF ? actor.actorId : null;
    for (const [key, kids] of plan) {
      if (key.startsWith('new:')) {
        if (!contactIds) {
          const seated = await this.prisma.conversationMember.findMany({
            where: { conversationId: { in: groupIds }, actorKind: ActorKind.CONTACT, leftAt: null },
            select: { actorId: true },
          });
          const live = await this.prisma.contact.findMany({
            where: {
              familyId: input.familyId, isActive: true, canMessage: true,
              ...(seated.length ? { id: { in: [...new Set(seated.map((m) => m.actorId))] } } : {}),
            },
            select: { id: true },
          });
          contactIds = live.map((c) => c.id);
        }
        const created = await this.createFamilyGroup(actorId, {
          learnerIds: kids.map((l) => l.id), contactIds, teacherIds: [key.slice(4)],
        });
        touched.push(created.id);
        continue;
      }
      await this.prisma.$transaction(async (tx) => {
        await this.assertActorLive(tx, actor);
        await tx.conversationLearner.createMany({
          data: kids.map((l) => ({ conversationId: key, learnerId: l.id, organizationId: l.organizationId, addedBy })),
        });
        await this.systemMessage(tx, key, 'group.learner_added', { learner: kids.map((l) => l.name).join(', ') });
        await linkPendingSharedSubjects(tx, kids.map((l) => l.id), key);
        await this.audit.audit(tx, {
          actorId: addedBy,
          action: 'family_group.learners_added',
          entity: 'conversation',
          entityId: key,
          after: { learnerIds: kids.map((l) => l.id), supervisorId, teacherIds: [] },
          reason: 'children added to the family (PD-42)',
        });
      });
      touched.push(key);
    }
    return { conversationId: touched[0], conversationIds: touched, added: joining.map((l) => l.id) };
  }

  /**
   * PD-8: children moved to `newSupervisorId`. Called by OrgStructureService
   * INSIDE the transaction that writes the new chat.learner_supervision rows,
   * so the deferred coherence trigger judges the result, not the steps.
   *
   *   - each child's Student Group: the old supervisor's admin seat goes to the
   *     new one (the group IS the child's, so it follows the child);
   *   - a family group about moving children only: transferred the same way --
   *     the same conversation, its members, messages and attachments untouched;
   *   - a family group about a moving child AND children who stay: the moving
   *     children are detached and the group stays with the old supervisor's
   *     remaining children (its teachers who teach none of them leave --
   *     chat.prune_family_group_teachers). PD-24's transfer moves every child
   *     of a group together, so it never reaches this branch.
   *
   * Access to everything else follows by itself: staff scope is computed from
   * chat.learner_supervision at every read. Returns the members removed per
   * conversation, for the caller to evict from realtime rooms after commit.
   */
  async reconcileSupervisionChange(
    tx: Prisma.TransactionClient,
    learners: string | readonly string[],
    oldSupervisors: string | null | readonly string[],
    newSupervisorId: string,
    actorId: string | null,
  ): Promise<Array<{ conversationId: string; removed: string[] }>> {
    const learnerIds = typeof learners === 'string' ? [learners] : [...learners];
    const oldIds = (oldSupervisors === null ? [] : typeof oldSupervisors === 'string' ? [oldSupervisors] : [...oldSupervisors])
      .filter((id) => id !== newSupervisorId);
    const evictions: Array<{ conversationId: string; removed: string[] }> = [];
    const newcomer = await tx.staff.findUnique({ where: { id: newSupervisorId }, select: { name: true } });
    const done = new Set<string>();
    const swapAdmin = async (conversationId: string) => {
      if (done.has(conversationId)) return;
      done.add(conversationId);
      evictions.push(await this.swapSupervisorSeat(tx, conversationId, oldIds, newSupervisorId, newcomer?.name ?? null, actorId));
    };

    const found = await tx.conversation.findMany({
      where: { learnerId: { in: learnerIds }, type: ConversationType.STUDENT_GROUP, archivedAt: null },
      select: { id: true, subjectId: true },
    });
    // PD-97 rule 2: an added subject with its OWN supervisor keeps its chat's supervisor; only the student's own chat and the
    // chats of subjects that follow the student's supervisor move with the child.
    const own = new Set(
      found.some((g) => g.subjectId)
        ? (await tx.learnerSubject.findMany({
            where: { id: { in: found.map((g) => g.subjectId).filter((x): x is string => !!x) }, supervisorId: { not: null } },
            select: { id: true },
          })).map((x) => x.id)
        : [],
    );
    for (const g of found) if (chatFollowsStudentSupervisor(g.subjectId, own)) await swapAdmin(g.id);

    const anchored = await tx.conversationLearner.findMany({
      where: { learnerId: { in: learnerIds } },
      select: { conversationId: true },
      distinct: ['conversationId'],
    });
    for (const { conversationId } of anchored) {
      const group = await tx.conversation.findUnique({ where: { id: conversationId }, select: { archivedAt: true } });
      if (!group || group.archivedAt) continue;
      const others = await tx.conversationLearner.count({
        where: { conversationId, learnerId: { notIn: learnerIds } },
      });
      if (others === 0) {
        await swapAdmin(conversationId);
        continue;
      }
      const teachersBefore = await tx.conversationMember.findMany({
        where: { conversationId, actorKind: ActorKind.TEACHER, leftAt: null },
        select: { actorId: true },
      });
      await tx.conversationLearner.deleteMany({ where: { conversationId, learnerId: { in: learnerIds } } });
      const teachersAfter = new Set(
        (
          await tx.conversationMember.findMany({
            where: { conversationId, actorKind: ActorKind.TEACHER, leftAt: null },
            select: { actorId: true },
          })
        ).map((m) => m.actorId),
      );
      const removed = teachersBefore.map((m) => m.actorId).filter((id) => !teachersAfter.has(id));
      await this.systemMessage(tx, conversationId, 'group.learner_detached', {});
      await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, { conversationId, added: [], removed });
      evictions.push({ conversationId, removed });
    }
    return evictions;
  }

  /** The admin seat of one student group passes from the old supervisors to the new one (the shared body of a supervision change). */
  private async swapSupervisorSeat(
    tx: Prisma.TransactionClient,
    conversationId: string,
    oldIds: string[],
    newSupervisorId: string,
    newcomerName: string | null,
    actorId: string | null,
  ): Promise<{ conversationId: string; removed: string[] }> {
    const removed: string[] = [];
    for (const oldId of oldIds) {
      const ended = await tx.conversationMember.updateMany({
        where: { conversationId, actorId: oldId, actorKind: ActorKind.STAFF, leftAt: null },
        data: { leftAt: new Date() },
      });
      if (ended.count > 0) removed.push(oldId);
    }
    // PD-35: the new supervisor may already sit here by choice; the row is
    // theirs now as supervisor, and the seat ends as absorbed. Read under the
    // seat's lock, so a leave of that seat is never half-seen.
    const present = await this.absorbSeat(tx, conversationId, newSupervisorId);
    if (!present) {
      await tx.conversationMember.create({
        data: {
          conversationId,
          actorId: newSupervisorId,
          actorKind: ActorKind.STAFF,
          memberRole: MemberRole.ADMIN,
          addedBy: actorId,
        },
      });
    }
    await this.systemMessage(tx, conversationId, 'group.supervisor_changed', { supervisor: newcomerName });
    await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
      conversationId,
      added: present ? [] : [newSupervisorId],
      removed,
    });
    return { conversationId, removed };
  }

  /**
   * PD-97 rule 2: the supervisor of ONE added subject changed (its own, or back to the student's): the admin seat of the
   * subject's own student group (case A) passes the same way. Returns the eviction for the caller to send after commit.
   */
  async swapSubjectChatSupervisor(
    tx: Prisma.TransactionClient,
    conversationId: string,
    oldSupervisorId: string | null,
    newSupervisorId: string,
    actorId: string | null,
  ): Promise<{ conversationId: string; removed: string[] } | null> {
    if (oldSupervisorId === newSupervisorId) return null;
    const newcomer = await tx.staff.findUnique({ where: { id: newSupervisorId }, select: { name: true } });
    return this.swapSupervisorSeat(tx, conversationId, oldSupervisorId ? [oldSupervisorId] : [], newSupervisorId, newcomer?.name ?? null, actorId);
  }

  /**
   * PD-24: a parent's 1:1 with the supervisor who no longer has their family
   * passes to the new supervisor -- the same conversation, its whole history,
   * the old supervisor's seat ended and the new one's added, the pair key
   * rewritten. Called inside the transfer's transaction, after the supervision
   * rows are written.
   *
   * Left alone when the old supervisor still has another child of the family
   * (the 1:1 is still theirs) or when the parent already has a 1:1 with the new
   * supervisor (two threads cannot share one pair key; the old one stays as
   * history the old supervisor no longer reads -- chat.staff_conversation_access
   * asks that a 1:1's staff member still reaches the family). In both cases the
   * parent is given a 1:1 with the new supervisor if they have none.
   */
  async transferFamilyDirects(
    tx: Prisma.TransactionClient,
    familyId: string,
    oldSupervisorIds: readonly string[],
    newSupervisorId: string,
    actorId: string,
  ): Promise<{ evictions: Array<{ conversationId: string; removed: string[] }>; transferred: number; opened: number }> {
    const evictions: Array<{ conversationId: string; removed: string[] }> = [];
    let transferred = 0;
    let opened = 0;
    const newcomer = await tx.staff.findUnique({ where: { id: newSupervisorId }, select: { name: true, organizationId: true } });
    const contacts = await tx.contact.findMany({ where: { familyId, isActive: true }, select: { id: true } });
    for (const contact of contacts) {
      for (const oldId of oldSupervisorIds) {
        if (oldId === newSupervisorId) continue;
        const direct = await tx.conversation.findUnique({
          where: { directKey: ConversationService.directKey(contact.id, oldId) },
          select: { id: true, archivedAt: true },
        });
        if (!direct || direct.archivedAt) continue;
        const stillTheirs = (
          await tx.$queryRaw<Array<{ ok: boolean }>>`
            SELECT chat.supervises_a_child_of(${oldId}::uuid, ${familyId}::uuid) AS ok`
        )[0]?.ok === true;
        if (stillTheirs) continue;
        const clash = await tx.conversation.findUnique({
          where: { directKey: ConversationService.directKey(contact.id, newSupervisorId) },
          select: { id: true },
        });
        if (clash) continue;

        const ended = await tx.conversationMember.updateMany({
          where: { conversationId: direct.id, actorId: oldId, actorKind: ActorKind.STAFF, leftAt: null },
          data: { leftAt: new Date() },
        });
        await tx.conversationMember.create({
          data: {
            conversationId: direct.id,
            actorId: newSupervisorId,
            actorKind: ActorKind.STAFF,
            memberRole: MemberRole.ADMIN,
            addedBy: actorId,
          },
        });
        await tx.conversation.update({
          where: { id: direct.id },
          data: { directKey: ConversationService.directKey(contact.id, newSupervisorId) },
        });
        await this.systemMessage(tx, direct.id, 'direct.supervisor_changed', { supervisor: newcomer?.name ?? null });
        const removed = ended.count > 0 ? [oldId] : [];
        await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
          conversationId: direct.id,
          added: [newSupervisorId],
          removed,
        });
        evictions.push({ conversationId: direct.id, removed });
        transferred += 1;
      }
      // A first assignment opens the family's 1:1 too: it exists before anyone writes (owner, 2026-12-03).
      if (!newcomer) continue;
      const key = ConversationService.directKey(contact.id, newSupervisorId);
      if (await tx.conversation.findUnique({ where: { directKey: key }, select: { id: true } })) continue;
      const conv = await tx.conversation.create({
        data: { organizationId: newcomer.organizationId, type: ConversationType.DIRECT, directKey: key, familyId, title: null },
      });
      await tx.conversationMember.createMany({
        data: [
          { conversationId: conv.id, actorId: contact.id, actorKind: ActorKind.CONTACT, memberRole: MemberRole.PARENT },
          { conversationId: conv.id, actorId: newSupervisorId, actorKind: ActorKind.STAFF, memberRole: MemberRole.ADMIN, addedBy: actorId },
        ],
      });
      await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
        conversationId: conv.id,
        added: [contact.id, newSupervisorId],
        removed: [],
      });
      opened += 1;
    }
    return { evictions, transferred, opened };
  }

  /**
   * The basis for changing a conversation's membership: the usual staff scope, and for a FAMILY GROUP also a
   * standing backup of the group's responsible supervisor (BACKUP), cover or no cover.
   */
  private async membershipBasis(
    actor: Actor,
    conv: Pick<Conversation, 'id' | 'organizationId' | 'type'>,
    now: Date,
  ): Promise<StaffAccessBasis | null> {
    const basis = await this.authz.staffAccess(actor, conv, now);
    if (basis !== null || conv.type !== ConversationType.FAMILY_GROUP) return basis;
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || conv.organizationId !== actor.organizationId) return null;
    const supervisorId = await this.authz.responsibleSupervisor(conv.id);
    if (supervisorId === null) return null;
    return (await isStandingBackup(this.prisma, actor.actorId, supervisorId)) ? Basis.BACKUP : null;
  }

  /**
   * Membership mutations are staff-only. A teacher or a parent calling this is
   * rejected regardless of what the client sends.
   *
   * Order: who is asking (gate) -> is the request well-formed -> which
   * conversation and is it in the actor's scope -> is the member eligible,
   * judged from their own row. Every refusal happens before the transaction, so
   * a refused request writes nothing. The client's `actorKind` / `memberRole`
   * only say which row to read and which role is asked for; on removal they are
   * ignored in favour of the live membership row.
   */
  async setMembership(
    conversationId: string,
    requesterId: string,
    spec: MemberSpec,
    action: 'add' | 'remove',
    reason: string,
  ): Promise<void> {
    const actor = await this.requireActor(requesterId);
    const gate = this.authz.canManageMembership(actor);
    if (!gate.allowed) throw new CommError(gate.code, gate.reason);

    const request = validateMembershipRequest(conversationId, spec, action, reason);

    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { learner: { select: { teacherId: true } } },
    });
    if (!conv) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    }
    if (conv.type === ConversationType.STAFF_GROUP && !(await this.authz.staffGroupsEnabled(actor.actorId))) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    }
    const now = new Date();
    const own = await this.membershipOf(conv.id, actor.actorId);
    // PD-35: a seat's member row is presence, never the admin role that may
    // change a conversation's membership.
    const ownIsSeat = own
      ? (await this.prisma.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM chat.conversation_seat
           WHERE member_id = ${own.id}::uuid AND left_at IS NULL`)[0].n > 0
      : false;
    const scoped = this.authz.canManageMembershipIn(actor, {
      type: conv.type,
      organizationId: conv.organizationId,
      actorBasis: await this.membershipBasis(actor, conv, now),
      actorMemberRole: own && !ownIsSeat ? own.memberRole : null,
      actorIsGroupAdmin: own !== null && own.leftAt === null && own.isGroupAdmin,
      lessonGroupManager: conv.type === ConversationType.CLASS_GROUP ? await this.managesLessonGroups(actor) : false,
    });
    if (!scoped.allowed) {
      const status = scoped.code === CommErrorCode.CONVERSATION_NOT_FOUND ? 404 : 403;
      throw new CommError(scoped.code, scoped.reason, status);
    }

    const live = await this.prisma.conversationMember.findFirst({
      where: { conversationId: conv.id, actorId: request.actorId, leftAt: null },
    });

    if (request.action === 'remove') {
      // Not a member: nothing to remove, and nothing to record -- but still
      // the barrier below, since this may be the retry of a removal that
      // committed and was not confirmed.
      if (live) {
        await this.prisma.$transaction(async (tx) => {
          const ended = await tx.conversationMember.updateMany({
            where: { id: live.id, leftAt: null },
            data: { leftAt: new Date() },
          });
          // A concurrent removal got there first: same outcome, one record.
          if (ended.count === 0) return;
          await this.recordMembershipChange(tx, actor, conv.id, 'remove', live, request.reason);
        });
        // RT-009: after the commit, so a socket is never evicted for a removal
        // that rolled back. Pushed even when a concurrent removal won the row:
        // eviction is idempotent. Cleanup only.
        this.revocation.leaveConversation([live.actorId], conv.id);
      }
      // RT-009 completion barrier: "removed" is returned only once no node can
      // still deliver to the member on a decision made before the commit.
      // Throws RevocationUnconfirmedError (503) otherwise -- the removal stays
      // committed, and a retry is safe.
      await this.revocation.confirmRevoked();
      return;
    }

    if (live) {
      // Already a member exactly as asked: an idempotent repeat, not a change.
      if (
        live.actorKind === request.actorKind &&
        live.memberRole === request.memberRole &&
        live.isSilent === request.isSilent
      ) {
        return;
      }
      throw new CommError(
        CommErrorCode.VALIDATION,
        'actorId is already a member of this conversation in a different role',
        400,
      );
    }

    const candidate = await this.memberCandidate(request.actorKind, request.actorId, conv, now);
    const eligible = this.authz.canAddMember(
      {
        type: conv.type,
        organizationId: conv.organizationId,
        familyId: conv.familyId,
        learnerTeacherId: conv.learner?.teacherId ?? null,
        anchorTeacherIds: conv.type === ConversationType.FAMILY_GROUP ? await this.anchorTeacherIds(conv.id) : [],
      },
      request.memberRole,
      candidate,
    );
    if (!eligible.allowed) throw new CommError(eligible.code, eligible.reason);

    // A staff member with no standing of their own is brought in by SEAT ('added'): the seat is what grants access, is
    // kept through a group re-sync, and lets the person leave by themselves. Everyone else is a plain member as before.
    const asSeat = candidate?.kind === 'staff' && candidate.access === null && !request.isSilent;
    const seatName = asSeat ? await this.staffNameAndDepartment(request.actorId) : null;

    try {
      await this.prisma.$transaction(async (tx) => {
        const created = await tx.conversationMember.create({
          data: {
            conversationId: conv.id,
            actorId: request.actorId,
            actorKind: request.actorKind,
            memberRole: request.memberRole,
            isSilent: request.isSilent,
            addedBy: actor.actorId,
          },
        });
        await this.recordMembershipChange(tx, actor, conv.id, 'add', created, request.reason);
        if (asSeat && seatName) {
          await tx.$executeRaw`
            INSERT INTO chat.conversation_seat (organization_id, conversation_id, staff_id, reason, member_id, note)
            VALUES (${conv.organizationId}::uuid, ${conv.id}::uuid, ${request.actorId}::uuid, 'added', ${created.id}::uuid,
                    ${request.reason})`;
          // Everyone in the group reads this line, parent and teacher included.
          await this.postAnnouncement(tx, conv.id, 'seat.added', {
            name: seatName.name,
            department: seatName.department,
            by: actor.displayName,
          });
        }
      });
    } catch (e) {
      // A concurrent add of the same member won the unique live-member index;
      // the member is present, which is what was asked for.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return;
      throw e;
    }
  }

  // ------------------------------------------------------------------
  // Staff groups (owner, 2026-12-17)
  // ------------------------------------------------------------------

  /** Staff groups: the actor must be an active conversation staff member WITH the feature, or the route is a 404. */
  private async staffGroupActor(actorId: string): Promise<Actor> {
    const actor = await this.requireActor(actorId);
    if (
      actor.kind !== ActorKind.STAFF || !actor.isActive || !isConversationStaff(actor) || !actor.organizationId ||
      !(await this.authz.staffGroupsEnabled(actor.actorId))
    ) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'not found', 404);
    }
    return actor;
  }

  /** Whether this actor has the feature (any actor kind; for a teacher or a parent it is simply false). */
  async staffGroupsAccess(actorId: string): Promise<{ enabled: boolean }> {
    const actor = await this.requireActor(actorId);
    return {
      enabled:
        actor.kind === ActorKind.STAFF && actor.isActive && isConversationStaff(actor) &&
        (await this.authz.staffGroupsEnabled(actor.actorId)),
    };
  }

  /** Active staff and teachers of the organization a staff group may be made of, with their department. Never a parent. */
  async staffGroupCandidates(actorId: string) {
    const actor = await this.staffGroupActor(actorId);
    const roles = [...CONVERSATION_STAFF_ROLES];
    const staff = await this.prisma.$queryRaw<Array<{ id: string; name: string; role: string; department: string | null }>>`
      SELECT s.id::text AS id, s.name, s.role,
             (SELECT d.display_name FROM chat.department d
               WHERE d.organization_id = s.organization_id
                 AND (d.manager_id = s.id OR EXISTS (SELECT 1 FROM chat.department_member m WHERE m.department_id = d.id AND m.staff_id = s.id))
               ORDER BY d.display_name LIMIT 1) AS department
        FROM chat.staff s
       WHERE s.organization_id = ${actor.organizationId}::uuid AND s.is_active AND s.left_at IS NULL
         AND s.role = ANY(${roles}::text[]) AND s.id <> ${actor.actorId}::uuid
       ORDER BY s.name`;
    const teachers = await this.prisma.teacher.findMany({
      where: { organizationId: actor.organizationId!, isActive: true, leftAt: null },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return {
      people: [
        ...staff.map((p) => ({ actorId: p.id, actorKind: ActorKind.STAFF, name: p.name, department: p.department, roleLabel: p.role })),
        ...teachers.map((t) => ({ actorId: t.id, actorKind: ActorKind.TEACHER, name: t.name, department: null, roleLabel: null })),
      ],
    };
  }

  /**
   * Any conversation staff member with the feature opens a group, names it and adds active staff and teachers of their
   * organization. The creator is the group's admin. A teacher or a parent can never get here (staffGroupActor), and a family
   * contact is refused as a member by canAddMember and again by chat.guard_staff_group_member.
   */
  async createStaffGroup(actorId: string, input: { title?: unknown; members?: unknown }): Promise<Conversation> {
    const actor = await this.staffGroupActor(actorId);
    const invalid = (why: string) => new CommError(CommErrorCode.VALIDATION, why, 400);
    const title = typeof input?.title === 'string' ? input.title.trim() : '';
    if (title.length === 0 || title.length > 80) throw invalid('title: 1 to 80 characters');
    if (!Array.isArray(input?.members) || input.members.length > 300) throw invalid('members: a list of at most 300');
    const wanted = new Map<string, { actorId: string; actorKind: string }>();
    for (const m of input.members as Array<{ actorId?: unknown; actorKind?: unknown }>) {
      if (typeof m?.actorId !== 'string' || !UUID.test(m.actorId)) throw invalid('members: every actorId must be a uuid');
      if (m.actorKind !== ActorKind.STAFF && m.actorKind !== ActorKind.TEACHER) throw invalid("members: actorKind is 'staff' or 'teacher'");
      if (m.actorId !== actor.actorId) wanted.set(m.actorId, { actorId: m.actorId, actorKind: m.actorKind });
    }
    const staffIds = [...wanted.values()].filter((m) => m.actorKind === ActorKind.STAFF).map((m) => m.actorId);
    const teacherIds = [...wanted.values()].filter((m) => m.actorKind === ActorKind.TEACHER).map((m) => m.actorId);
    const [staff, teachers] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: staffIds } } }),
      this.prisma.teacher.findMany({ where: { id: { in: teacherIds } } }),
    ]);
    if (staff.length !== staffIds.length || teachers.length !== teacherIds.length) {
      throw new CommError(CommErrorCode.INVALID_PARTICIPANTS, 'no such member can join this group');
    }
    const shape = { type: ConversationType.STAFF_GROUP, organizationId: actor.organizationId!, familyId: null, learnerTeacherId: null };
    for (const st of staff) {
      const ok = this.authz.canAddMember(shape, MemberRole.ADMIN, {
        kind: 'staff', organizationId: st.organizationId, isActive: st.isActive, leftAt: st.leftAt, staffRole: st.role, access: null,
      });
      if (!ok.allowed) throw new CommError(ok.code, ok.reason);
    }
    for (const t of teachers) {
      const ok = this.authz.canAddMember(shape, MemberRole.TEACHER, {
        kind: 'teacher', actorId: t.id, organizationId: t.organizationId, isActive: t.isActive, leftAt: t.leftAt,
      });
      if (!ok.allowed) throw new CommError(ok.code, ok.reason);
    }

    const members = [
      { actorId: actor.actorId, actorKind: ActorKind.STAFF, memberRole: MemberRole.ADMIN, isGroupAdmin: true },
      ...staff.map((st) => ({ actorId: st.id, actorKind: ActorKind.STAFF, memberRole: MemberRole.ADMIN, isGroupAdmin: false })),
      ...teachers.map((t) => ({ actorId: t.id, actorKind: ActorKind.TEACHER, memberRole: MemberRole.TEACHER, isGroupAdmin: false })),
    ];
    return this.prisma.$transaction(async (tx) => {
      await this.assertActorLive(tx, actor);
      const conv = await tx.conversation.create({
        data: { organizationId: actor.organizationId!, type: ConversationType.STAFF_GROUP, title },
      });
      await tx.conversationMember.createMany({
        data: members.map((m) => ({ conversationId: conv.id, ...m, addedBy: actor.actorId })),
      });
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'staff_group.created',
        entity: 'conversation',
        entityId: conv.id,
        after: { title, memberIds: members.map((m) => m.actorId) },
        reason: 'staff group created',
      });
      await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
        conversationId: conv.id,
        added: members.map((m) => m.actorId),
        removed: [],
      });
      return conv;
    });
  }

  /** The staff group, for a staff actor with the feature; anything else is a 404. */
  private async requireStaffGroup(conversationId: string): Promise<Conversation> {
    if (!UUID.test(conversationId)) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv || conv.type !== ConversationType.STAFF_GROUP) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    }
    return conv;
  }

  /**
   * Owner, 2026-12-17: whoever manages a family group renames it -- the children's supervisor, their backup or
   * manager, the super admin (canManageMembershipIn, the same decision as adding a member). A staff group keeps its
   * own rule (renameStaffGroup); any other kind of conversation is not renamed here.
   */
  async renameGroup(conversationId: string, actorId: string, rawTitle: unknown): Promise<void> {
    if (!UUID.test(conversationId)) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    if (conv.type === ConversationType.STAFF_GROUP) return this.renameStaffGroup(conversationId, actorId, rawTitle);
    const actor = await this.requireActor(actorId);
    if (conv.type !== ConversationType.FAMILY_GROUP) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    }
    const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
    if (title.length === 0 || title.length > 120) throw new CommError(CommErrorCode.VALIDATION, 'title: 1 to 120 characters', 400);
    if (conv.archivedAt) throw new CommError(CommErrorCode.CONVERSATION_ARCHIVED, 'conversation is archived', 409);
    const decision = await this.renameDecision(actor, conv);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason, decision.code === CommErrorCode.CONVERSATION_NOT_FOUND ? 404 : 403);
    if (title === conv.title) return;
    await this.shield?.assertProfileTextClean(actor, [title]);
    await this.prisma.$transaction(async (tx) => {
      await this.assertActorLive(tx, actor);
      await tx.conversation.update({ where: { id: conv.id }, data: { title } });
      await this.audit.audit(tx, {
        actorId: actor.kind === ActorKind.STAFF ? actor.actorId : null,
        action: 'family_group.renamed',
        entity: 'conversation',
        entityId: conv.id,
        before: { title: conv.title },
        after: { title },
        reason: 'family group renamed',
      });
    });
  }

  private async renameDecision(actor: Actor, conv: Conversation) {
    const own = await this.membershipOf(conv.id, actor.actorId);
    return this.authz.canManageMembershipIn(actor, {
      type: conv.type,
      organizationId: conv.organizationId,
      actorBasis: await this.membershipBasis(actor, conv, new Date()),
      actorMemberRole: own && own.leftAt === null ? own.memberRole : null,
    });
  }

  /** Whether this staff actor may rename this family group (advisory, for the Admin Web's control; the PATCH decides again). */
  async mayRenameFamilyGroup(actor: Actor, conv: Conversation): Promise<boolean> {
    if (conv.type !== ConversationType.FAMILY_GROUP || conv.archivedAt || actor.kind !== ActorKind.STAFF) return false;
    return (await this.renameDecision(actor, conv)).allowed;
  }

  /** The group's admins and the super admin may rename the group. */
  async renameStaffGroup(conversationId: string, actorId: string, rawTitle: unknown): Promise<void> {
    const actor = await this.staffGroupActor(actorId);
    const conv = await this.requireStaffGroup(conversationId);
    const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
    if (title.length === 0 || title.length > 80) throw new CommError(CommErrorCode.VALIDATION, 'title: 1 to 80 characters', 400);
    const own = await this.membershipOf(conv.id, actor.actorId);
    const decision = this.authz.canManageMembershipIn(actor, {
      type: conv.type,
      organizationId: conv.organizationId,
      actorBasis: await this.authz.staffAccess(actor, conv, new Date()),
      actorMemberRole: own?.memberRole ?? null,
      actorIsGroupAdmin: own !== null && own.leftAt === null && own.isGroupAdmin,
    });
    if (!decision.allowed) throw new CommError(decision.code, decision.reason, decision.code === CommErrorCode.CONVERSATION_NOT_FOUND ? 404 : 403);
    await this.prisma.$transaction(async (tx) => {
      await tx.conversation.update({ where: { id: conv.id }, data: { title } });
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'staff_group.renamed',
        entity: 'conversation',
        entityId: conv.id,
        before: { title: conv.title },
        after: { title },
        reason: 'staff group renamed',
      });
    });
  }

  /** Add or remove one member; the member's kind decides their role (staff: admin, teacher: teacher). */
  async setStaffGroupMember(
    conversationId: string,
    actorId: string,
    body: { action?: unknown; actorId?: unknown; actorKind?: unknown },
  ): Promise<void> {
    await this.staffGroupActor(actorId);
    await this.requireStaffGroup(conversationId);
    const kind = body?.actorKind;
    if (kind !== ActorKind.STAFF && kind !== ActorKind.TEACHER) {
      throw new CommError(CommErrorCode.VALIDATION, "actorKind: 'staff' or 'teacher'", 400);
    }
    await this.setMembership(
      conversationId,
      actorId,
      {
        actorId: body.actorId as string,
        actorKind: kind,
        memberRole: kind === ActorKind.TEACHER ? MemberRole.TEACHER : MemberRole.ADMIN,
      },
      body.action as 'add' | 'remove',
      'staff group',
    );
  }

  /** Whether this id is a staff group (false for anything else, unknown ids and malformed ids included). */
  async isStaffGroup(conversationId: string): Promise<boolean> {
    if (!UUID.test(conversationId)) return false;
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { type: true } });
    return conv?.type === ConversationType.STAFF_GROUP;
  }

  /** Any member leaves (a teacher too: this is the member's own act, not a membership change by someone else). */
  async leaveStaffGroup(conversationId: string, actorId: string): Promise<void> {
    const actor = await this.requireActor(actorId);
    if (!actor.isActive || !(await this.authz.staffGroupsEnabled(actor.actorId))) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    }
    const conv = await this.requireStaffGroup(conversationId);
    const live = await this.prisma.conversationMember.findFirst({
      where: { conversationId: conv.id, actorId: actor.actorId, leftAt: null },
    });
    if (!live) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    await this.prisma.$transaction(async (tx) => {
      const ended = await tx.conversationMember.updateMany({ where: { id: live.id, leftAt: null }, data: { leftAt: new Date() } });
      if (ended.count === 0) return;
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'staff_group.left',
        entity: 'conversation',
        entityId: conv.id,
        after: { actorId: actor.actorId },
        reason: 'left the staff group',
      });
      await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, { conversationId: conv.id, added: [], removed: [actor.actorId] });
    });
    this.revocation.leaveConversation([actor.actorId], conv.id);
    await this.revocation.confirmRevoked();
  }

  /** A staff member's name and the department they belong to (manager or member), for the visible "added" line. */
  private async staffNameAndDepartment(staffId: string): Promise<{ name: string; department: string | null } | null> {
    const [row] = await this.prisma.$queryRaw<Array<{ name: string; department: string | null }>>`
      SELECT s.name,
             (SELECT d.display_name FROM chat.department d
               WHERE d.organization_id = s.organization_id
                 AND (d.manager_id = s.id OR EXISTS (SELECT 1 FROM chat.department_member m WHERE m.department_id = d.id AND m.staff_id = s.id))
               ORDER BY d.display_name LIMIT 1) AS department
        FROM chat.staff s WHERE s.id = ${staffId}::uuid`;
    return row ?? null;
  }

  /**
   * Every staff member who may be brought into this student or family group by the caller: all live, conversation-capable
   * staff of the organization (every department) who are not already in it. The same decision as adding a member decides
   * who may ask; POST /:id/members re-checks the person.
   */
  async addableStaff(conversationId: string, requesterId: string) {
    const actor = await this.requireActor(requesterId);
    const gate = this.authz.canManageMembership(actor);
    if (!gate.allowed) throw new CommError(gate.code, gate.reason);
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    const own = await this.membershipOf(conv.id, actor.actorId);
    const ownIsSeat = own
      ? (await this.prisma.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM chat.conversation_seat
           WHERE member_id = ${own.id}::uuid AND left_at IS NULL`)[0].n > 0
      : false;
    const scoped = this.authz.canManageMembershipIn(actor, {
      type: conv.type,
      organizationId: conv.organizationId,
      actorBasis: await this.membershipBasis(actor, conv, new Date()),
      actorMemberRole: own && !ownIsSeat ? own.memberRole : null,
      actorIsGroupAdmin: own !== null && own.leftAt === null && own.isGroupAdmin,
    });
    if (!scoped.allowed) {
      throw new CommError(scoped.code, scoped.reason, scoped.code === CommErrorCode.CONVERSATION_NOT_FOUND ? 404 : 403);
    }
    if (conv.type !== ConversationType.STUDENT_GROUP && conv.type !== ConversationType.FAMILY_GROUP) return { people: [] };
    const roles = [...CONVERSATION_STAFF_ROLES];
    const people = await this.prisma.$queryRaw<Array<{ id: string; name: string; role: string; department: string | null }>>`
      SELECT s.id::text AS id, s.name, s.role,
             (SELECT d.display_name FROM chat.department d
               WHERE d.organization_id = s.organization_id
                 AND (d.manager_id = s.id OR EXISTS (SELECT 1 FROM chat.department_member m WHERE m.department_id = d.id AND m.staff_id = s.id))
               ORDER BY d.display_name LIMIT 1) AS department
        FROM chat.staff s
       WHERE s.organization_id = ${conv.organizationId}::uuid AND s.is_active AND s.left_at IS NULL
         AND s.role = ANY(${roles}::text[]) AND s.id <> ${actor.actorId}::uuid
         AND NOT EXISTS (SELECT 1 FROM chat.conversation_member m
                          WHERE m.conversation_id = ${conv.id}::uuid AND m.actor_id = s.id AND m.left_at IS NULL)
       ORDER BY s.name`;
    return { people: people.map((p) => ({ actorId: p.id, actorKind: ActorKind.STAFF, name: p.name, department: p.department, roleLabel: p.role })) };
  }

  /** The audit row and realtime event for one membership change, in its transaction. */
  private async recordMembershipChange(
    tx: Prisma.TransactionClient,
    actor: Actor,
    conversationId: string,
    action: 'add' | 'remove',
    member: { actorId: string; memberRole: string },
    reason: string,
  ): Promise<void> {
    await this.audit.audit(tx, {
      actorId: actor.actorId,
      action: `conversation.member_${action}`,
      entity: 'conversation',
      entityId: conversationId,
      after: { actorId: member.actorId, memberRole: member.memberRole },
      reason,
    });
    await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
      conversationId,
      added: action === 'add' ? [member.actorId] : [],
      removed: action === 'remove' ? [member.actorId] : [],
    });
  }

  /**
   * The would-be member, read from their own row. `null` when there is no such
   * row of that kind -- which `canAddMember` answers exactly as it answers a
   * row in another organization.
   */
  private async memberCandidate(
    kind: string,
    id: string,
    conv: Pick<Conversation, 'id' | 'organizationId'>,
    now: Date,
  ) {
    switch (kind) {
      case ActorKind.CONTACT: {
        const c = await this.prisma.contact.findUnique({ where: { id } });
        return c && {
          kind: 'contact' as const,
          organizationId: c.organizationId,
          isActive: c.isActive,
          familyId: c.familyId,
          canMessage: c.canMessage,
        };
      }
      case ActorKind.TEACHER: {
        const t = await this.prisma.teacher.findUnique({ where: { id } });
        return t && {
          kind: 'teacher' as const,
          actorId: t.id,
          organizationId: t.organizationId,
          isActive: t.isActive,
          leftAt: t.leftAt,
        };
      }
      case ActorKind.STAFF: {
        const st = await this.prisma.staff.findUnique({ where: { id } });
        if (!st) return null;
        // PD-8: the candidate's OWN scope on this conversation, by the same rule
        // every read uses -- a staff member joins only what they are in charge of.
        const access = await this.authz.staffAccess(
          {
            actorId: st.id,
            kind: ActorKind.STAFF,
            displayName: st.name,
            locale: 'ar',
            isActive: st.isActive && st.leftAt === null,
            staffRole: st.role as Actor['staffRole'],
            organizationId: st.organizationId,
          },
          conv,
          now,
        );
        return {
          kind: 'staff' as const,
          organizationId: st.organizationId,
          isActive: st.isActive,
          leftAt: st.leftAt,
          staffRole: st.role,
          access,
        };
      }
      default:
        return null;
    }
  }

  // ------------------------------------------------------------------
  // Handler, listing, preferences
  // ------------------------------------------------------------------

  /**
   * PD-8: the supervisor responsible for a group -- the default approver of its
   * held messages. Null for a conversation that is not a group about
   * supervised learners. (Was the sticky handler / on_duty(); neither decides
   * anything since PD-8.)
   */
  async responsibleSupervisor(conv: Pick<Conversation, 'id'>): Promise<string | null> {
    return this.authz.responsibleSupervisor(conv.id);
  }

  /**
   * RBAC-scoped chat list. A contact or teacher only ever sees their own.
   *
   * Staff see exactly what `AuthorizationService.canRead` would let them open
   * (PD-8): the ids come from chat.staff_visible_conversation_ids, which filters
   * every candidate through chat.staff_conversation_access -- the same function
   * the per-conversation check asks -- so the list and the check cannot
   * disagree. The organization filter is restated here as a second, independent
   * bound.
   */
  async listForActor(actorId: string): Promise<ConversationWithLearner[]> {
    const rows = await this.listForActorUnfiltered(actorId);
    // Staff groups are a feature of the people who have the flag; for everyone else they are not in the list.
    if (!rows.some((c) => c.type === ConversationType.STAFF_GROUP)) return rows;
    return (await this.authz.staffGroupsEnabled(actorId)) ? rows : rows.filter((c) => c.type !== ConversationType.STAFF_GROUP);
  }

  /**
   * The archive (owner, 2026-12-21): the conversations this staff member can reach that the archive rule holds back from the main
   * list, each with its kind -- `dead` (nobody left to answer) or `idle` (two live members, no message for 30 days). Only ids the
   * normal scope already returns, so the archive never widens anyone's access. Everyone who is not staff has no archive.
   */
  async listArchiveForActor(actorId: string): Promise<{ rows: ConversationWithLearner[]; kinds: Map<string, ArchiveKind> }> {
    const actor = await this.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF) return { rows: [], kinds: new Map() };
    let rows = await this.listForActorUnfiltered(actorId, 'archive');
    if (rows.some((c) => c.type === ConversationType.STAFF_GROUP) && !(await this.authz.staffGroupsEnabled(actorId))) {
      rows = rows.filter((c) => c.type !== ConversationType.STAFF_GROUP);
    }
    const kinds = await archiveKinds(this.prisma, rows.map((c) => c.id));
    const kept = rows.filter((c) => kinds.has(c.id));
    const wanted = new Set(kept.map((c) => c.id));
    return { rows: kept, kinds: new Map([...kinds].filter(([id]) => wanted.has(id))) };
  }

  /** The archive kind of one conversation the caller has already been authorized for, or null when it is in the main list. */
  async archiveKindOfOne(conversationId: string): Promise<ArchiveKind | null> {
    return (await archiveKinds(this.prisma, [conversationId])).get(conversationId) ?? null;
  }

  private async listForActorUnfiltered(actorId: string, mode: 'main' | 'archive' = 'main'): Promise<ConversationWithLearner[]> {
    const actor = await this.requireActor(actorId);

    if (actor.kind === ActorKind.STAFF) {
      if (!actor.isActive) {
        throw new CommError(CommErrorCode.ACTOR_INACTIVE, 'actor is inactive');
      }
      if (!isConversationStaff(actor)) {
        throw new CommError(
          CommErrorCode.ROLE_CANNOT_MESSAGE_FAMILY,
          `role ${actor.staffRole} may not access conversations`,
        );
      }
      if (!actor.organizationId) return [];

      const now = new Date();
      const scoped = await this.authz.visibleConversationIds(actor, now);
      // The archive rule, applied before the cap so an archived chat never takes a place from a live one.
      const held = await archiveKinds(this.prisma, scoped, now);
      const ids = scoped.filter((id) => (mode === 'archive' ? held.has(id) : !held.has(id)));
      if (ids.length === 0) return [];
      const rows = await this.prisma.conversation.findMany({
        where: { id: { in: ids }, organizationId: actor.organizationId },
        include: { learner: true },
        orderBy: { lastActivityAt: 'desc' },
        take: 200,
      });
      // PD-36: a conversation that has asked this staff member in stays on the
      // list past the newest 200 -- the super admin sees every conversation, and
      // an old one is exactly where a summons is easy to miss. Only ids the
      // scope above already returned: a summons never adds a conversation.
      const visible = new Set(ids);
      const listed = new Set(rows.map((c) => c.id));
      const open = await this.prisma.messageMention.findMany({
        where: {
          targetActorId: actor.actorId,
          state: 'pending',
          expiresAt: { gt: now },
        },
        select: { conversationId: true },
        distinct: ['conversationId'],
      });
      const missing = open.map((m) => m.conversationId).filter((id) => visible.has(id) && !listed.has(id));
      if (missing.length > 0) {
        rows.push(
          ...(await this.prisma.conversation.findMany({
            where: { id: { in: missing }, organizationId: actor.organizationId },
            include: { learner: true },
          })),
        );
      }
      return rows;
    }

    // The authorization boundary for a contact or a teacher: live membership,
    // and nothing else. The learner rides along on that join, so a learner can
    // only ever reach a caller who is already a member of the conversation it
    // belongs to -- there is no second, wider query to get it wrong in.
    if (mode === 'archive') return [];
    const mine = await this.prisma.conversation.findMany({
      where: { members: { some: { actorId: actor.actorId, leftAt: null } } },
      include: { learner: true },
      orderBy: { lastActivityAt: 'desc' },
      take: 200,
    });
    // A parent or a teacher has no archive screen, so only a conversation nobody can answer leaves their list; an idle one stays
    // where they can find it.
    const held = await archiveKinds(this.prisma, mine.map((c) => c.id));
    return mine.filter((c) => held.get(c.id) !== 'dead');
  }

  /**
   * PD-44: the Dashboard's "chats waiting for our reply" -- exactly the rows of
   * `listForActor` whose state is waiting_on_jawwid (conversationState: not
   * resolved, a parent wrote after the last staff or teacher message) and that
   * are not archived (an archived conversation takes no reply). The ids are the
   * list's own (`visibleConversationIds`, PD-8), so the tile and the Chat list
   * cannot disagree; the organization is restated as the list restates it.
   *
   * Two statements whatever the number of conversations. Unlike the list, the
   * count is not capped at 200, so it is exact. Staff who may not hold
   * conversations at all get no tile (absent, not zero).
   */
  async dashboardWaiting(actorId: string, now: Date = new Date()): Promise<DashboardTile[]> {
    const actor = await this.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF) {
      throw new CommError(CommErrorCode.PERMISSION_DENIED, 'the Dashboard is for staff');
    }
    if (!actor.isActive) throw new CommError(CommErrorCode.ACTOR_INACTIVE, 'actor is inactive');
    if (!isConversationStaff(actor) || !actor.organizationId) return [];

    // The tile counts exactly what the main list shows, so a chat the archive rule holds back is not waiting for anyone.
    const ids = await this.authz.visibleConversationIds(actor, now);
    if (ids.length === 0) return [dashboardTile('chats.waiting', 0)];
    const [row] = await this.prisma.$queryRaw<Array<{ count: number; oldest: Date | null }>>`
      SELECT count(*)::int AS count, min(c.last_customer_message_at) AS oldest
        FROM chat.conversation c
       WHERE c.id = ANY(${ids}::uuid[])
         AND c.organization_id = ${actor.organizationId}::uuid
         AND c.archived_at IS NULL
         AND ${notArchivedSql(now)}
         AND c.resolved_at IS NULL
         AND c.last_customer_message_at IS NOT NULL
         AND (c.last_staff_message_at IS NULL OR c.last_customer_message_at > c.last_staff_message_at)`;
    return [dashboardTile('chats.waiting', row?.count ?? 0, row?.oldest ?? null)];
  }

  /**
   * The viewer's own pin / archive / mute for these conversations, read back
   * (setPreferences writes them). THE CALLER AUTHORIZES THE IDS. One query.
   */
  /**
   * The child each of these groups is about, when it is about exactly ONE: the
   * group's picture is then that child's photo (WhatsApp-style). Student groups
   * name their learner on the row; family groups link theirs through
   * chat.conversation_learner, read here in one query. THE CALLER AUTHORIZES
   * THE IDS. Returns the learner's id and stored key -- never sent as such.
   */
  /** PD-97: the subject name of each student group of a student that has added subjects (primary subject's chat included). */
  async subjectTagsFor(
    rows: ReadonlyArray<{ id: string; type: string; learnerId: string | null; subjectId?: string | null }>,
  ): Promise<Map<string, SubjectTag>> {
    return loadChatSubjectTags(this.prisma, rows);
  }

  async soleChildOf(
    conversations: ReadonlyArray<{ id: string; learner?: { id: string; avatarObjectKey?: string | null } | null }>,
  ): Promise<Map<string, { id: string; avatarObjectKey: string | null }>> {
    const out = new Map<string, { id: string; avatarObjectKey: string | null }>();
    const unlinked: string[] = [];
    for (const c of conversations) {
      if (c.learner) out.set(c.id, { id: c.learner.id, avatarObjectKey: c.learner.avatarObjectKey ?? null });
      else unlinked.push(c.id);
    }
    if (unlinked.length === 0) return out;
    const links = await this.prisma.conversationLearner.findMany({
      where: { conversationId: { in: unlinked } },
      select: { conversationId: true, learnerId: true },
    });
    const byConv = new Map<string, string[]>();
    for (const l of links) byConv.set(l.conversationId, [...(byConv.get(l.conversationId) ?? []), l.learnerId]);
    const sole = [...byConv].filter(([, ids]) => ids.length === 1);
    if (sole.length === 0) return out;
    const learners = await this.prisma.learner.findMany({
      where: { id: { in: sole.map(([, ids]) => ids[0]!) } },
      select: { id: true, avatarObjectKey: true },
    });
    const keyOf = new Map(learners.map((l) => [l.id, l.avatarObjectKey]));
    for (const [convId, [learnerId]] of sole) {
      if (keyOf.has(learnerId!)) out.set(convId, { id: learnerId!, avatarObjectKey: keyOf.get(learnerId!) ?? null });
    }
    return out;
  }

  async viewerStates(conversationIds: readonly string[], actorId: string) {
    const rows = await this.prisma.conversationParticipantState.findMany({
      where: { conversationId: { in: [...conversationIds] }, actorId },
      select: {
        conversationId: true,
        pinnedAt: true,
        archivedAt: true,
        mutedUntil: true,
        favoritedAt: true,
        theme: true,
        wallpaperObjectKey: true,
        markedUnreadAt: true,
      },
    });
    return new Map(rows.map((r) => [r.conversationId, r]));
  }

  /** PD-35: the viewer's open seats among these conversations, by conversation. */
  async viewerSeats(conversationIds: readonly string[], staffId: string) {
    if (conversationIds.length === 0) return new Map<string, { reason: string; joinedAt: string; effective: boolean }>();
    const rows = await this.prisma.$queryRaw<Array<{ conversation_id: string; reason: string; joined_at: Date; effective: boolean }>>`
      SELECT conversation_id::text AS conversation_id, reason, joined_at, member_id IS NULL AS effective
        FROM chat.conversation_seat
       WHERE staff_id = ${staffId}::uuid AND left_at IS NULL AND conversation_id = ANY(${[...conversationIds]}::uuid[])`;
    return new Map(rows.map((r) => [r.conversation_id, { reason: r.reason, joinedAt: r.joined_at.toISOString(), effective: r.effective }]));
  }

  /** Archive / mute / pin / favorite are per-user; one user's pin never affects another. */
  async setPreferences(
    conversationId: string,
    actorId: string,
    prefs: { archived?: boolean; pinned?: boolean; mutedUntil?: Date | null; favorite?: boolean },
  ): Promise<void> {
    const actor = await this.requireActor(actorId);
    const conv = await this.requireConversation(conversationId);
    const membership = await this.membershipOf(conv.id, actor.actorId);
    const decision = await this.canReadResolved(actor, conv, membership);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);

    const patch = {
      archivedAt: prefs.archived === undefined ? undefined : prefs.archived ? new Date() : null,
      pinnedAt: prefs.pinned === undefined ? undefined : prefs.pinned ? new Date() : null,
      mutedUntil: prefs.mutedUntil === undefined ? undefined : prefs.mutedUntil,
      favoritedAt: prefs.favorite === undefined ? undefined : prefs.favorite ? new Date() : null,
    };

    await this.prisma.conversationParticipantState.upsert({
      where: { conversationId_actorId: { conversationId, actorId: actor.actorId } },
      create: { conversationId, actorId: actor.actorId, ...patch },
      update: patch,
    });

    // PD-34 / PD-37: a mute holds from the moment it is set. A message push
    // already waiting for this person in this chat (coalesced, or deferred by
    // quiet hours) is withdrawn now, so muting never lets one more through;
    // the Center entry stays (the trigger leaves it for MUTED). Calls are not
    // message pushes and are untouched.
    if (patch.mutedUntil && patch.mutedUntil > new Date()) {
      // A HELD push (PD-34 amendment) can stand for several chats: muting this
      // one takes only this chat out of it (review P1-1), never the others.
      await this.prisma.$executeRaw`
        UPDATE chat.notification SET status = 'cancelled', failure_code = 'MUTED'
         WHERE recipient_id = ${actor.actorId}::uuid AND conversation_id = ${conversationId}::uuid
           AND event_type = 'message_published' AND status = 'scheduled'
           AND coalesce((variables ->> 'held')::boolean, false) = false`;
      await this.prisma.$queryRaw`SELECT 1 AS ok FROM chat.held_push_drop_chat(${actor.actorId}::uuid, ${conversationId}::uuid, 'MUTED')`;
    }
  }

  /**
   * A visible line ("Amira is covering for Noura", "Ola joined to
   * support"), posted inside the caller's transaction and announced to open
   * screens with no push (MessageCreatedPayload.silent). PD-33 and PD-35.
   * `touchActivity: false` (PD-33's cover lines) leaves the chat list's order
   * alone; a system message never counts as unread (it carries no receipts).
   */
  async postAnnouncement(
    tx: Prisma.TransactionClient,
    conversationId: string,
    kind: string,
    payload: Record<string, unknown>,
    opts: { touchActivity?: boolean } = {},
  ): Promise<string> {
    // A cover line names the covering colleague and the covered supervisor: it is for staff. A family is never told a
    // supervisor is covered (owner, 2026-12-09), so it is posted INTERNAL -- no list, preview, search, fan-out or push
    // can carry it to a parent.
    const message = await this.systemMessage(tx, conversationId, kind, payload, {
      ...opts,
      visibility: kind.startsWith('cover.') ? Visibility.INTERNAL : Visibility.CUSTOMER,
    });
    await this.outbox.enqueue(tx, CommEvent.MESSAGE_CREATED, {
      conversationId,
      messageId: message.id,
      seq: message.seq?.toString() ?? '0',
      authorKind: message.authorType,
      authorId: null,
      type: message.type,
      visibility: message.visibility,
      moderation: message.moderation,
      createdAt: message.createdAt.toISOString(),
      silent: true,
    });
    return message.id;
  }

  /**
   * PD-33: the live cover each conversation is under, if any -- a staff member
   * of it (or the supervisor responsible for a group's children) is away and
   * a backup covers for them (chat.live_covers). One query for the whole list.
   */
  /**
   * THE COVER, AS THIS VIEWER MAY SEE IT. Staff and teachers are told ("Amira is covering for Noura"); a parent or a
   * student never is (owner, 2026-12-09): their conversation reads exactly as if no cover existed, so the field is not
   * computed for them at all. The decision is made here, in the API, so no client can render what it was never sent.
   */
  async coversFor(actor: Actor, conversationIds: readonly string[]): Promise<Map<string, ConversationCoverDto>> {
    if (actor.kind === ActorKind.CONTACT) return new Map();
    return this.coversOf(conversationIds);
  }

  async coversOf(conversationIds: readonly string[]): Promise<Map<string, ConversationCoverDto>> {
    if (conversationIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<
      Array<{ conversation_id: string; primary_id: string; primary_name: string; backup_id: string; backup_name: string }>
    >`
      WITH ids AS (SELECT unnest(${[...conversationIds]}::uuid[]) AS id),
           principals AS (
             SELECT cm.conversation_id, cm.actor_id AS staff_id
               FROM chat.conversation_member cm JOIN ids ON ids.id = cm.conversation_id
              WHERE cm.left_at IS NULL AND cm.actor_kind = 'staff'
             UNION
             SELECT c.id, ls.supervisor_id
               FROM chat.conversation c JOIN ids ON ids.id = c.id
               JOIN chat.learner_supervision ls ON ls.learner_id = c.learner_id
              WHERE c.type = 'student_group'
             UNION
             SELECT cl.conversation_id, ls.supervisor_id
               FROM chat.conversation_learner cl JOIN ids ON ids.id = cl.conversation_id
               JOIN chat.learner_supervision ls ON ls.learner_id = cl.learner_id)
      SELECT DISTINCT ON (p.conversation_id)
             p.conversation_id::text AS conversation_id,
             lc.primary_id::text AS primary_id, ps.name AS primary_name,
             lc.backup_id::text AS backup_id, bs.name AS backup_name
        FROM principals p
        JOIN chat.live_covers(now()) lc ON lc.primary_id = p.staff_id
        JOIN chat.staff ps ON ps.id = lc.primary_id
        JOIN chat.staff bs ON bs.id = lc.backup_id
       ORDER BY p.conversation_id, lc.ends_at`;
    return new Map(
      rows.map((r) => [
        r.conversation_id,
        {
          supervisorId: r.primary_id,
          supervisorName: r.primary_name,
          coverId: r.backup_id,
          coverName: r.backup_name,
        },
      ]),
    );
  }

  /**
   * PD-35: the staff holding an open seat in this conversation. A reconcile
   * keeps them: a seat is taken by choice and ends only through the seat
   * service (leave, or the sweep when it no longer holds).
   */
  private async seatHolderIds(db: Prisma.TransactionClient | PrismaService, conversationId: string): Promise<string[]> {
    const rows = await db.$queryRaw<Array<{ staff_id: string }>>`
      SELECT staff_id::text AS staff_id FROM chat.conversation_seat
       WHERE conversation_id = ${conversationId}::uuid AND left_at IS NULL AND member_id IS NOT NULL`;
    return rows.map((r) => r.staff_id);
  }

  /**
   * PD-35: a seat holder who becomes a member in their own right (the group's
   * new supervisor) keeps the member row; the seat itself ends as 'absorbed', so
   * leaving it later can never take away a membership that is not the seat's.
   */
  private async absorbSeat(tx: Prisma.TransactionClient, conversationId: string, staffId: string): Promise<boolean> {
    // The seat service's own lock: a leave and an absorb of one seat never
    // interleave. The member row is read only once it is held, so a leave that
    // committed first is seen, and the caller seats the person afresh.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'seat:' + conversationId + ':' + staffId}))`;
    const live = await tx.conversationMember.findFirst({
      where: { conversationId, actorId: staffId, leftAt: null },
      select: { id: true },
    });
    if (!live) return false;
    await tx.$executeRaw`
      UPDATE chat.conversation_seat SET left_at = now(), left_kind = 'absorbed'
       WHERE conversation_id = ${conversationId}::uuid AND staff_id = ${staffId}::uuid
         AND left_at IS NULL AND member_id IS NOT NULL`;
    return true;
  }

  /**
   * PD-35: absorb the seats of people wanted here in their own right. One whose
   * seat was left meanwhile is seated afresh from `desired` (here, or by the
   * caller's own insert when `insert` is false). Returns those ids.
   */
  private async absorbSeats(
    tx: Prisma.TransactionClient,
    conversationId: string,
    ids: readonly string[],
    desired: ReadonlyMap<string, MemberSpec>,
    insert = true,
  ): Promise<string[]> {
    const reseat: string[] = [];
    for (const id of ids) {
      if (await this.absorbSeat(tx, conversationId, id)) continue;
      reseat.push(id);
      const spec = desired.get(id) as MemberSpec;
      if (insert) {
        await tx.conversationMember.create({
          data: { conversationId, actorId: spec.actorId, actorKind: spec.actorKind, memberRole: spec.memberRole },
        });
      }
    }
    return reseat;
  }

  /** System messages are generated by the backend and never by a client. */
  private async systemMessage(
    tx: Prisma.TransactionClient,
    conversationId: string,
    kind: string,
    payload: Record<string, unknown>,
    opts: { touchActivity?: boolean; visibility?: Visibility } = {},
  ): Promise<Message> {
    // The conversation's own row, locked, is the authority for the message's
    // tenant (RT-030): the column default is the seeded organization, which is
    // wrong for every other tenant and is refused by message_same_organization.
    const locked = await tx.$queryRaw<Array<{ last_seq: bigint; organization_id: string }>>`
      SELECT last_seq, organization_id::text AS organization_id
        FROM chat.conversation WHERE id = ${conversationId}::uuid FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    }
    const seq = locked[0].last_seq + BigInt(1);

    const message = await tx.message.create({
      data: {
        organizationId: locked[0].organization_id,
        conversationId,
        authorType: ActorKind.SYSTEM,
        authorId: null,
        type: MessageType.SYSTEM,
        body: JSON.stringify({ kind, ...payload }),
        visibility: opts.visibility ?? Visibility.CUSTOMER,
        origin: Origin.AUTOMATION,
        seq,
        attachmentsJson: [],
      },
    });
    await tx.conversation.update({
      where: { id: conversationId },
      data: opts.touchActivity === false ? { lastSeq: seq } : { lastSeq: seq, lastActivityAt: new Date() },
    });
    return message;
  }
}

/** The facts `canProvisionStudentGroupFor` decides on, read from a loaded learner. */
function provisioningTarget(
  learner: { organizationId: string; family: { organizationId: string } },
  supervisorId: string | null,
  actorActsFor: 'self' | 'backup' | 'manager' | null,
) {
  return {
    learnerOrganizationId: learner.organizationId,
    familyOrganizationId: learner.family.organizationId,
    supervisorId,
    actorActsFor,
  };
}

/** A tenant mismatch reads as an unknown learner (404); no supervisor is 409; anything else is 403. */
function provisioningRefusal(decision: { code: CommErrorCode; reason: string }): CommError {
  const status =
    decision.code === CommErrorCode.CONVERSATION_NOT_FOUND
      ? 404
      : decision.code === CommErrorCode.LEARNER_UNSUPERVISED
        ? 409
        : 403;
  return new CommError(decision.code, decision.reason, status);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Shape checks for `POST /conversations/family-group`, before anything is read. */
function validateFamilyGroupRequest(input: {
  learnerIds?: unknown;
  contactIds?: unknown;
  teacherIds?: unknown;
  title?: unknown;
}): { learnerIds: string[]; contactIds: string[]; teacherIds: string[]; title: string | null } {
  const invalid = (field: string, why: string) =>
    new CommError(CommErrorCode.VALIDATION, `${field}: ${why}`, 400);
  const ids = (field: string, value: unknown, min: number, max: number): string[] => {
    if (value === undefined && min === 0) return [];
    if (!Array.isArray(value)) throw invalid(field, 'must be an array of uuids');
    if (value.length < min || value.length > max) throw invalid(field, `must hold ${min}..${max} ids`);
    if (!value.every((v) => typeof v === 'string' && UUID.test(v))) throw invalid(field, 'must be an array of uuids');
    const unique = [...new Set(value.map((v: string) => v.toLowerCase()))];
    if (unique.length !== value.length) throw invalid(field, 'must not repeat an id');
    return unique;
  };
  let title: string | null = null;
  if (input.title !== undefined && input.title !== null) {
    if (typeof input.title !== 'string' || input.title.trim().length === 0 || input.title.trim().length > 120) {
      throw invalid('title', 'must be 1..120 characters');
    }
    title = input.title.trim();
  }
  return {
    learnerIds: ids('learnerIds', input.learnerIds, 1, 10),
    contactIds: ids('contactIds', input.contactIds, 0, 20),
    teacherIds: ids('teacherIds', input.teacherIds, 0, 20),
    title,
  };
}
const MEMBER_KINDS: ReadonlySet<string> = new Set([ActorKind.CONTACT, ActorKind.TEACHER, ActorKind.STAFF]);

/**
 * Shape checks for `POST /conversations/:id/members`, before anything is read.
 * Each failure is `COMMON.VALIDATION` 400 naming the field (API-CONTRACT
 * section 1); before this, a missing reason or a malformed id reached the
 * database and came back as a 500.
 */
function validateMembershipRequest(
  conversationId: unknown,
  spec: Partial<MemberSpec> | undefined,
  action: unknown,
  reason: unknown,
): { action: 'add' | 'remove'; actorId: string; actorKind: string; memberRole: string; isSilent: boolean; reason: string } {
  const invalid = (field: string, why: string) =>
    new CommError(CommErrorCode.VALIDATION, `${field}: ${why}`, 400);
  if (typeof conversationId !== 'string' || !UUID.test(conversationId)) {
    throw invalid('conversationId', 'must be a uuid');
  }
  if (action !== 'add' && action !== 'remove') throw invalid('action', "must be 'add' or 'remove'");
  if (typeof reason !== 'string' || reason.trim().length === 0) throw invalid('reason', 'is required');
  if (typeof spec?.actorId !== 'string' || !UUID.test(spec.actorId)) throw invalid('actorId', 'must be a uuid');
  if (spec.isSilent !== undefined && typeof spec.isSilent !== 'boolean') {
    throw invalid('isSilent', 'must be a boolean');
  }
  if (action === 'add') {
    if (typeof spec.actorKind !== 'string' || !MEMBER_KINDS.has(spec.actorKind)) {
      throw invalid('actorKind', "must be 'contact', 'teacher' or 'staff'");
    }
    if (typeof spec.memberRole !== 'string' || spec.memberRole.length === 0) {
      throw invalid('memberRole', 'is required');
    }
  }
  return {
    action,
    actorId: spec.actorId,
    actorKind: spec.actorKind ?? '',
    memberRole: spec.memberRole ?? '',
    isSilent: spec.isSilent ?? false,
    reason: reason.trim(),
  };
}

/**
 * PD-15: a family group is found by its teacher and its children --
 * "Teacher — Child · Child". With no teacher, or several, the children's names
 * alone (the PD-8 default) say who it is about.
 */
export function familyGroupTitle(teacherNames: string[], learnerNames: string[]): string {
  const children = learnerNames.join(' · ');
  return teacherNames.length === 1 ? `${teacherNames[0]} — ${children}`.slice(0, 120) : `${children} · Jawwid`.slice(0, 120);
}
