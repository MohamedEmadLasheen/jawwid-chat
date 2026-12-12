import { displayedAsPrimary } from '../conversations/display-identity';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { Call, CallParticipant, Conversation, ConversationMember } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { AuthorizationService, CallIntent } from '../../platform/authorization.service';
import type { Decision } from '../../platform/authorization.service';
import { AppConfigService } from '../../platform/app-config.service';
import { CommError, CommErrorCode } from '../../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE, MEDIA_ROOM_CONTROL, MEDIA_TOKEN_ISSUER } from '../../platform/tokens';
import { realtimeMetrics } from '../../platform/realtime-metrics';
import { actorRefKey, type IdentityService, type ResolvedActors } from '../../platform/identity.service';
import type { AuditService } from '../../platform/audit.service';
import type { MediaTokenIssuer } from './media-token';
import type { MediaRoomControl } from './media-room-control';
import { Actor, SYSTEM_ACTOR } from '../../platform/types';
import { ConversationService, isUuid } from '../conversations/conversation.service';
import { OutboxService } from '../outbox/outbox.service';
import { CommEvent } from '../contracts/events';
import { blockersAmong } from '../../platform/blocks';
import { ActorKind, CallEndReason, CallOutcome, CallParticipantLeftReason, CallStatus, CallType, ConversationType, GROUP_CALL_CONVERSATION_TYPES } from '../contracts/vocab';

/**
 * Calling.
 *
 * Calls use the SAME AuthorizationService as messaging, deliberately: a rule
 * can never be enforced for chat and forgotten for calls. BR-1 therefore holds
 * for calling by construction, and is additionally enforced by a database
 * trigger on chat.call_participant.
 *
 * No audio is recorded in MVP.
 */
/** Default and maximum page size for account-scoped call history. */
const DEFAULT_HISTORY_PAGE = 30;

/**
 * CHATSCHED-013: a call's duration at the moment it ends, in SQL against the
 * row being ended (alias `c`), on the database's clock.
 *
 * CONNECTED TIME when the call ever had two people in the media room
 * (`was_connected` -- not "some seconds were counted", which a sub-second span
 * rounds to 0, sending such a call back to `answered_at` and counting the very
 * gap this excludes): the closed spans (`connected_seconds`) plus the one still
 * open, so a drop and the wait for a rejoin are not counted.
 *
 * A call that never reached two in the room -- or an environment that receives
 * no LiveKit webhooks -- keeps the locked rule: from `answered_at` (accepting is
 * the act being timed), and 0 when nobody answered. But never past a drop the
 * server saw (`interrupted_at`): the grace is not talk time (review 2 of #367).
 * This is a hang-up's duration; a lost connection's is [durationLost].
 */
const DURATION_AT_END = Prisma.sql`
  case
    when c.was_connected
      then c.connected_seconds + coalesce(greatest(0, round(extract(epoch from (now() - c.connected_since))))::int, 0)
    when c.answered_at is not null
      then greatest(0, round(extract(epoch from (least(now(), coalesce(c.interrupted_at, now())) - c.answered_at))))::int
    else 0
  end`;

/**
 * How long after its drop a client stops rejoining and gives up: the server's
 * grace and this much more (the apps' MediaRejoiner / REJOIN_GIVE_UP_MS).
 */
const CLIENT_GIVE_UP_SLACK_SECONDS = 30;

/**
 * CHATSCHED-013 (review 2 of #367): a call ended because the connection was
 * lost lasted its CONNECTED TIME and nothing else -- 0 when it never had two
 * in the room (no `answered_at` fallback: that would count the grace). A span
 * still open is one the server never saw close (the room's `left` did not
 * come); it is closed where the client's give-up puts the drop, [capSeconds]
 * before now, and never before it opened.
 */
const durationLost = (capSeconds: number) => Prisma.sql`
  case
    when c.was_connected
      then c.connected_seconds + coalesce(greatest(0, round(extract(epoch from (
             greatest(c.connected_since, now() - make_interval(secs => ${capSeconds}::double precision)) - c.connected_since))))::int, 0)
    else 0
  end`;
const MAX_HISTORY_PAGE = 100;

/** PD-57 lesson call (CallService.isLessonCall): this many minutes before a lesson starts... */
export const LESSON_CALL_EARLY_MINUTES = 15;
/** ...until this many minutes after it ends. */
export const LESSON_CALL_LATE_MINUTES = 15;

/**
 * OA-12 (LR-46 P3-2): the conversations a paid one-to-one lesson call is held
 * in, and so the only ones the one-learner rule applies to. They are the
 * conversations anchored to a learner, which is how isLessonCall ties a call to
 * a lesson: a learner's Student Group (`conversation.learner_id`, required for
 * that type) and a family group (`conversation_learner`, which
 * guard_conversation_learner allows on a family_group only). Not a class
 * group: it has no learner anchor, it is a group chat whose calls are never a
 * lesson (lessons are one learner, and group classes are not sold), and it is
 * the one type allowed to span families -- so a class-group call near one of
 * its teacher's lessons keeps every family. Not a direct conversation: BR-1
 * never lets a direct call pair a teacher with a family contact. The staff-only
 * types seat no family.
 */
const LESSON_CALL_CONVERSATION_TYPES: readonly string[] = [
  ConversationType.STUDENT_GROUP,
  ConversationType.FAMILY_GROUP,
];
const isLessonCallConversation = (type: string) => LESSON_CALL_CONVERSATION_TYPES.includes(type);

/** OA-12: a lesson call seats one learner (CallService.lessonFamiliesOn). */
const ONE_LEARNER_REFUSAL = {
  allowed: false,
  code: CommErrorCode.LESSON_ONE_LEARNER,
  reason: 'this lesson is for one student; another child joins their own lesson',
} as const satisfies Decision;

/**
 * A keyset cursor: the last row's `started_at` and `id`, opaque to the client.
 *
 * BOTH FIELDS, because `started_at` alone is not unique -- two calls in the same
 * millisecond would make a page boundary repeat or skip a row. Base64 so it
 * reads as a token rather than an invitation to construct one; it is not a
 * secret and carries no authority. A malformed or foreign cursor is treated as
 * "no cursor" rather than an error: the worst it can do is return the first
 * page, and every row it could reach was already authorized by the query it
 * belongs to.
 */
function encodeHistoryCursor(startedAt: Date, id: string): string {
  return Buffer.from(`${startedAt.toISOString()}|${id}`, 'utf8').toString('base64url');
}

function decodeHistoryCursor(cursor?: string): { startedAt: Date; id: string } | null {
  if (!cursor) return null;
  try {
    const [iso, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
    const startedAt = new Date(iso ?? '');
    if (!id || Number.isNaN(startedAt.getTime())) return null;
    return { startedAt, id };
  } catch {
    return null;
  }
}

@Injectable()
export class CallService {
  private readonly log = new Logger(CallService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly conversations: ConversationService,
    private readonly outbox: OutboxService,
    private readonly config: AppConfigService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Inject(MEDIA_TOKEN_ISSUER) private readonly media: MediaTokenIssuer,
    // OA-12: takes a second family's guardian out of a lesson call's media
    // room (separateLessonLearners). Optional only for tests that build the
    // service without it; the application always provides LiveKitRoomControl.
    @Optional() @Inject(MEDIA_ROOM_CONTROL) private readonly rooms?: MediaRoomControl,
  ) {}

  /**
   * Start a call in a conversation.
   *
   * The participant set is derived from conversation membership, never from the
   * client. The room name is minted here, so a client cannot name a room and
   * cannot join one it was not authorized into.
   */
  async start(conversationId: string, initiatorId: string): Promise<{ callId: string; roomName: string }> {
    const now = new Date();
    const initiator = await this.conversations.requireActor(initiatorId);
    const conv = await this.conversations.requireConversation(conversationId);
    this.requireConversationOrganization(initiator, conv.organizationId);
    const membership = await this.conversations.membershipOf(conv.id, initiator.actorId);

    const { decision, participantActors: decided, callType: type } = await this.decideInitiate(
      initiator,
      conv,
      membership,
      now,
    );
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);
    // PD-57: nobody who blocked the caller is rung -- unless it is a lesson call.
    const participantActors = await this.withoutBlockers(initiator, conv, decided, now);

    // Unguessable and server-owned.
    const roomName = `jawwid-${conv.id}-${randomUUID()}`;

    return this.prisma.$transaction(async (tx) => {
      // RT-032: the initiator is still live under lock.
      await this.conversations.assertActorLive(tx, initiator);
      const call = await tx.call.create({
        data: {
          // RT-031: filed under the conversation's organization, never the
          // column default (organization A) -- the database guard
          // call_same_organization refuses any other value.
          organizationId: conv.organizationId,
          conversationId: conv.id,
          familyId: conv.familyId,
          initiatorId: initiator.actorId,
          type,
          roomName,
          status: CallStatus.RINGING,
        },
      });

      await tx.callParticipant.createMany({
        data: participantActors.map((a) => ({
          callId: call.id,
          actorId: a.actorId,
          actorKind: a.kind,
        })),
      });

      await this.outbox.enqueue(tx, CommEvent.CALL_INCOMING, {
        callId: call.id,
        conversationId: conv.id,
        type,
        initiatorId: initiator.actorId,
        initiatorName: initiator.displayName,
        // The voice is the person's own: never the PD-61 message mask, even for a substitute.
        initiatorRole: initiator.kind === 'staff' ? (initiator.staffRole ?? null) : initiator.kind === 'teacher' ? 'teacher' : null,
        initiatorOfficialAcademy: initiator.kind === 'staff' && initiator.officialAcademy === true,
        initiatorVerified: initiator.verifiedOrganization === true,
        // roomName is NOT broadcast. It comes back from POST /calls/:id/token
        // with the token that makes it usable; see CallPayload.
      });

      await this.audit.event(tx, {
        familyId: conv.familyId,
        actorKind: initiator.kind,
        actorId: initiator.actorId,
        type: 'call_started',
        payload: { callId: call.id, conversationId: conv.id, type },
      });

      return { callId: call.id, roomName };
    }).catch((e: unknown) => {
      throw this.callRefusal(e) ?? e;
    });
  }

  /**
   * PD-57 (roadmap §6.1 rule 2, §6.2; closure plan §5, D-6 exception 1): a
   * callee who blocked the caller is not rung -- not seated on the call, so no
   * ring, no push, no missed call. When that leaves nobody to ring (a 1:1, or a
   * group whose every other member blocked the caller) the caller is answered
   * COMM.CALL_UNAVAILABLE (409), like a busy line, and no call is made.
   *
   * EXCEPT A LESSON CALL, which always rings (isLessonCall). Asked on start
   * only: callCapability stays advisory and says nothing about blocks.
   */
  private async withoutBlockers(initiator: Actor, conv: Conversation, participants: Actor[], now: Date): Promise<Actor[]> {
    const callees = participants.filter((a) => a.actorId !== initiator.actorId);
    const blockers = await blockersAmong(this.prisma, initiator.actorId, callees.map((a) => a.actorId));
    if (blockers.size === 0) return participants;
    const kept: Actor[] = [];
    for (const a of participants) {
      if (!blockers.has(a.actorId) || (await this.isLessonCall(initiator, conv, a, now))) kept.push(a);
    }
    if (!kept.some((a) => a.actorId !== initiator.actorId)) {
      throw new CommError(CommErrorCode.CALL_UNAVAILABLE, 'the person you are calling is unavailable', 409);
    }
    return kept;
  }

  /**
   * PD-57 D-6 exception 1: is this call, for this callee, a LESSON CALL? Exactly:
   *
   *   - the caller is a teacher, and the callee a parent (contact);
   *   - the conversation is about learners (chat.conversation.learner_id, or
   *     chat.conversation_learner rows: the Student Group, a family group);
   *   - one of those learners is in the callee's family;
   *   - that learner has a lesson with THIS teacher that is not cancelled,
   *     moved or voided (outcome still open, or `held`) and is on now: from
   *     LESSON_CALL_EARLY before its start to LESSON_CALL_LATE after its end,
   *     at the moment the call is started.
   *
   * A call carries no lesson id; this is how a call is tied to the lesson it
   * is for. Outside that window the same teacher's call is an ordinary call,
   * and a block keeps it from ringing.
   */
  private async isLessonCall(caller: Actor, conv: Conversation, callee: Actor, now: Date): Promise<boolean> {
    if (caller.kind !== 'teacher' || callee.kind !== 'contact') return false;
    const [row] = await this.prisma.$queryRaw<Array<{ ok: number }>>`
      SELECT 1 AS ok
        FROM chat.lesson l
        JOIN chat.learner ln ON ln.id = l.learner_id
        JOIN chat.contact c ON c.id = ${callee.actorId}::uuid AND c.family_id = ln.family_id
       WHERE l.teacher_id = ${caller.actorId}::uuid
         AND l.organization_id = ${conv.organizationId}::uuid
         AND (l.learner_id = ${conv.learnerId}::uuid
              OR l.learner_id IN (SELECT cl.learner_id FROM chat.conversation_learner cl WHERE cl.conversation_id = ${conv.id}::uuid))
         AND (l.outcome IS NULL OR l.outcome = 'held')
         AND ${now}::timestamptz BETWEEN l.starts_at - ${LESSON_CALL_EARLY_MINUTES} * interval '1 minute'
                                     AND l.ends_at + ${LESSON_CALL_LATE_MINUTES} * interval '1 minute'
       LIMIT 1`;
    return !!row;
  }

  /**
   * OA-12 (docs/release/app-review-notes-payments.md): ONE LEARNER PER PAID
   * LESSON CALL. Payments outside store billing rest on Apple 3.1.3(d) and
   * Google Play's 1:1 rule: a live service between a teacher and ONE learner.
   *
   * The lesson already names one learner and a teacher cannot hold two lessons
   * at once (lesson_teacher_is_never_double_booked). The call is the gap: it
   * carries no lesson id. So, the same way isLessonCall ties a call to a lesson,
   * a call is a LESSON CALL while one of its teachers has a lesson on (from
   * LESSON_CALL_EARLY before the start to LESSON_CALL_LATE after the end, not
   * cancelled, moved or voided) AND it seats that lesson's family.
   *
   * A child has no account: on a call a learner is present through their
   * family's guardians. A lesson call that also seats a guardian of ANOTHER
   * family seats another learner, and is refused. The lesson's own parents, the
   * teacher and staff are never refused; a family's own conversations (siblings
   * included) hold one family and are unaffected; outside every window nothing
   * changes. Refused at start, answer and media token (below); a call already
   * live when the window opens is corrected by separateLessonLearners.
   *
   * WHERE, AND BY WHOM (LR-46 P3-2). Only calls in a lesson conversation
   * (LESSON_CALL_CONVERSATION_TYPES): a class-group call is never a lesson call,
   * whatever the time. And only a teacher still on the call -- a seat with no
   * `left_at` -- opens a window; callers pass those teachers only. A lesson
   * conversation holds one family (the family-scope trigger), so the API never
   * seats another family there; the database does not tie a call seat to
   * membership, though, and this rule is the backstop for such a seat.
   *
   * "Paid": every lesson counts. Lessons are what families pay for (in-app
   * payability names lesson packages only), a lesson row carries no package
   * link, and a trial is held to the same rule -- so it fails closed. A trial
   * names a prospect, not a learner, and has no family on a call to compare.
   */
  private async lessonFamiliesOn(teacherIds: string[], organizationId: string, now: Date): Promise<Set<string>> {
    if (teacherIds.length === 0) return new Set();
    const rows = await this.prisma.$queryRaw<Array<{ family_id: string }>>`
      SELECT DISTINCT ln.family_id::text AS family_id
        FROM chat.lesson l
        JOIN chat.learner ln ON ln.id = l.learner_id
       WHERE l.teacher_id = ANY(${teacherIds}::uuid[])
         AND l.organization_id = ${organizationId}::uuid
         AND (l.outcome IS NULL OR l.outcome = 'held')
         AND ${now}::timestamptz BETWEEN l.starts_at - ${LESSON_CALL_EARLY_MINUTES} * interval '1 minute'
                                     AND l.ends_at + ${LESSON_CALL_LATE_MINUTES} * interval '1 minute'`;
    return new Set(rows.map((r) => r.family_id));
  }

  /**
   * OA-12, on START: the families whose guardians the call would seat. Refused
   * when one of them has a lesson on with a teacher the call seats, and the call
   * seats any other family too. Null when the call may go ahead.
   */
  private async oneLearnerAtStart(conv: Conversation, participants: Actor[], now: Date): Promise<Decision | null> {
    if (!isLessonCallConversation(conv.type)) return null;
    const families = new Set(
      participants.flatMap((a) => (a.kind === ActorKind.CONTACT && a.familyId ? [a.familyId] : [])),
    );
    if (families.size < 2) return null;
    const teacherIds = participants.filter((a) => a.kind === ActorKind.TEACHER).map((a) => a.actorId);
    const lessonFamilies = await this.lessonFamiliesOn(teacherIds, conv.organizationId, now);
    return [...families].some((f) => lessonFamilies.has(f)) ? ONE_LEARNER_REFUSAL : null;
  }

  /**
   * OA-12, on JOIN (answering, or a media token): a guardian is refused when a
   * teacher on the call has a lesson on for ANOTHER family that the call seats.
   * Only a guardian is ever refused; the lesson's own family never is. Only in
   * a lesson conversation, and only a teacher still on the call (no `left_at`)
   * counts.
   */
  private async oneLearnerAtJoin(
    actor: Actor,
    call: Call & { participants: CallParticipant[] },
    conversationType: string,
    participantActors: Actor[],
    now: Date,
  ): Promise<void> {
    if (actor.kind !== ActorKind.CONTACT || !actor.familyId) return;
    if (!isLessonCallConversation(conversationType)) return;
    const seated = new Set(call.participants.filter((p) => p.leftAt === null).map((p) => p.actorId));
    const otherFamilies = new Set(
      participantActors.flatMap((a) =>
        a.kind === ActorKind.CONTACT && a.familyId && a.familyId !== actor.familyId && seated.has(a.actorId)
          ? [a.familyId]
          : [],
      ),
    );
    if (otherFamilies.size === 0) return;
    const teacherIds = participantActors
      .filter((a) => a.kind === ActorKind.TEACHER && seated.has(a.actorId))
      .map((a) => a.actorId);
    const lessonFamilies = await this.lessonFamiliesOn(teacherIds, call.organizationId, now);
    if ([...otherFamilies].some((f) => lessonFamilies.has(f))) {
      throw new CommError(ONE_LEARNER_REFUSAL.code, ONE_LEARNER_REFUSAL.reason);
    }
  }

  /**
   * OA-12, on a call ALREADY LIVE when a lesson window opens. Start, answer and
   * token time are not enough: a guardian connected before the window stays in
   * the LiveKit room whatever happens to their token. So whenever the server
   * next looks at a call -- the worker's call sweep (every pass), and LiveKit's
   * participant_joined webhook for that one room -- a guardian of another
   * family is taken out of the room (MediaRoomControl.removeParticipant, as for
   * a deactivation) and off the call (`left_at`, the participant transition
   * end() and decline() already write; authorizeJoin then refuses them).
   *
   * Which family keeps the call: the one whose lesson, with a teacher on the
   * call, is in its window and who has a guardian still on it. If two are (a
   * teacher's back-to-back lessons, whose windows overlap), the lesson under
   * way now wins, else the later one. Every other family's guardian is taken
   * off. The lesson's family, the teacher and staff are never touched; a call
   * that seats one family is never touched. Only a call in a lesson
   * conversation (LESSON_CALL_CONVERSATION_TYPES; never a class group), and
   * only a teacher still on it (no `left_at`), is considered.
   *
   * The room first, then the row: a removal that fails leaves `left_at` empty,
   * so the next pass tries again (and the webhook answers 503 so LiveKit
   * redelivers). Without a media control plane only the row is written. The
   * row and `call.participant_left` (reason one_learner_lesson) are one
   * transaction, so the call's participants -- the removed guardian first,
   * whose app then says why instead of "connection lost" -- are told exactly
   * once, and only of a removal that happened.
   *
   * Between the room removal and the `left_at` commit the guardian may already
   * be reconnecting with a token they still hold. The webhook closes that gap
   * by its order (LiveKitWebhookController): this check first, then
   * removeReturningParticipant. If this one still sees the seat open, it takes
   * them out itself; if it sees the seat closed, the commit came first and
   * removeReturningParticipant sees it too.
   *
   * Two query shapes, each with its index: one room (the webhook) by the
   * unique `room_name`; every live call (the sweep) by the partial
   * `call_live_idx` (status <> 'ended'). A single query with an optional room
   * could be planned generically and use neither.
   */
  async separateLessonLearners(
    opts: { roomName?: string; now?: Date; limit?: number } = {},
  ): Promise<{ removed: number; failed: number }> {
    const now = opts.now ?? new Date();
    const limit = opts.limit ?? 200;
    const liveCalls =
      opts.roomName === undefined
        ? Prisma.sql`c.status <> 'ended'`
        : Prisma.sql`c.room_name = ${opts.roomName}::text AND c.status <> 'ended'`;
    const seats = await this.prisma.$queryRaw<
      Array<{ call_id: string; conversation_id: string; room_name: string; actor_id: string }>
    >`
      WITH live AS (
        SELECT c.id, c.room_name, c.organization_id, c.conversation_id
          FROM chat.call c
          JOIN chat.conversation cv ON cv.id = c.conversation_id
         WHERE ${liveCalls}
           AND cv.type = ANY(${LESSON_CALL_CONVERSATION_TYPES}::text[])
      ),
      seated AS (
        SELECT cp.call_id, cp.actor_id, ct.family_id
          FROM live
          JOIN chat.call_participant cp ON cp.call_id = live.id
          JOIN chat.contact ct ON ct.id = cp.actor_id
         WHERE cp.actor_kind = 'contact' AND cp.left_at IS NULL
      ),
      lesson_family AS (
        SELECT DISTINCT ON (live.id) live.id AS call_id, ln.family_id
          FROM live
          JOIN chat.call_participant tp ON tp.call_id = live.id AND tp.actor_kind = 'teacher' AND tp.left_at IS NULL
          JOIN chat.lesson l ON l.teacher_id = tp.actor_id AND l.organization_id = live.organization_id
          JOIN chat.learner ln ON ln.id = l.learner_id
         WHERE (l.outcome IS NULL OR l.outcome = 'held')
           AND ${now}::timestamptz BETWEEN l.starts_at - ${LESSON_CALL_EARLY_MINUTES} * interval '1 minute'
                                       AND l.ends_at + ${LESSON_CALL_LATE_MINUTES} * interval '1 minute'
           AND EXISTS (SELECT 1 FROM seated s WHERE s.call_id = live.id AND s.family_id = ln.family_id)
         ORDER BY live.id,
                  (${now}::timestamptz >= l.starts_at AND ${now}::timestamptz < l.ends_at) DESC,
                  l.starts_at DESC
      )
      SELECT s.call_id::text AS call_id, live.conversation_id::text AS conversation_id,
             live.room_name, s.actor_id::text AS actor_id
        FROM lesson_family f
        JOIN live ON live.id = f.call_id
        JOIN seated s ON s.call_id = f.call_id AND s.family_id <> f.family_id
       LIMIT ${limit}`;

    let removed = 0;
    let failed = 0;
    for (const seat of seats) {
      try {
        if (this.rooms && (await this.rooms.removeParticipant(seat.room_name, seat.actor_id)) === 'removed') {
          realtimeMetrics.mediaParticipantsRemoved++;
        }
      } catch (e) {
        failed++;
        realtimeMetrics.mediaRemovalFailed++;
        this.log.warn(`OA-12: another family's guardian could not be taken out of a lesson call room (${(e as Error).name}); retried on the next pass`);
        continue;
      }
      removed += await this.prisma.$transaction(async (tx) => {
        const n = await tx.$executeRaw`
          UPDATE chat.call_participant cp
             SET left_at = now()
           WHERE cp.call_id = ${seat.call_id}::uuid
             AND cp.actor_id = ${seat.actor_id}::uuid
             AND cp.left_at IS NULL
             AND EXISTS (SELECT 1 FROM chat.call c WHERE c.id = cp.call_id AND c.status <> 'ended')`;
        if (n > 0) {
          await this.outbox.enqueue(tx, CommEvent.CALL_PARTICIPANT_LEFT, {
            callId: seat.call_id,
            conversationId: seat.conversation_id,
            actorId: seat.actor_id,
            reason: CallParticipantLeftReason.ONE_LEARNER_LESSON,
          });
        }
        return n;
      });
    }
    if (removed > 0) this.log.log(`OA-12: took ${removed} guardian(s) of another family off lesson call(s)`);
    return { removed, failed };
  }

  /**
   * OA-12, on LiveKit's participant_joined: an identity whose seat on this
   * live call already has `left_at` is taken out of the room again.
   *
   * WHY ANY `left_at`, NOT ONLY THIS RULE'S. Nothing re-seats a participant:
   * no path clears `left_at` on a call (authorizeJoin refuses a new token with
   * LESSON_ONE_LEARNER or CALL_PARTICIPANT_LEFT; presence writes only the
   * media_* columns). A participant who has left a call that is still live
   * therefore holds no token issued since they left, and a join by them is an
   * older token reused -- a guardian taken off a lesson call reconnecting
   * within the token's few minutes, which LiveKit would not end when it
   * expires. (Hang-up, decline and the sweeps write `left_at` only as they END
   * the call, which is never "live".) A legitimately seated participant has
   * `left_at` empty and is never touched.
   *
   * 'removed' when LiveKit took them out; 'absent' when LiveKit says they were
   * no longer in the room (already removed -- e.g. by separateLessonLearners
   * on this same join -- or gone); 'seated' when there is nothing to undo. A
   * removal that fails throws, and the webhook answers 503 so LiveKit
   * redelivers. Nothing is announced: the departure was announced when it was
   * written.
   */
  async removeReturningParticipant(roomName: string, identity: string): Promise<'removed' | 'absent' | 'seated'> {
    if (!this.rooms || !isUuid(identity)) return 'seated';
    const [left] = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT cp.id::text AS id
        FROM chat.call c
        JOIN chat.call_participant cp ON cp.call_id = c.id
       WHERE c.room_name = ${roomName}::text
         AND c.status <> 'ended'
         AND cp.actor_id = ${identity}::uuid
         AND cp.left_at IS NOT NULL`;
    if (!left) return 'seated';
    if ((await this.rooms.removeParticipant(roomName, identity)) === 'absent') {
      this.log.log('OA-12: a participant who had left a live call was reported joining, but is no longer in the room');
      return 'absent';
    }
    realtimeMetrics.mediaParticipantsRemoved++;
    this.log.warn('OA-12: a participant who had left a live call came back with an older media token; taken out again');
    return 'removed';
  }

  /**
   * The BR-1 call triggers' refusal, as the COMM.* code the application would
   * have given. Null for anything else, which stays a 500.
   *
   * THE DATABASE HAS THE LAST WORD (chat.assert_call_br1, a deferred constraint
   * trigger, and chat.enforce_call_participant_rules). decideInitiate() asks the
   * same questions first, so reaching this means the two disagree -- a defect,
   * logged as one -- but the caller still gets a refusal it can act on, not a
   * 500. Matched on the triggers' own messages: a deferred trigger fails at
   * COMMIT, and Prisma's error for that carries the text but not the SQLSTATE.
   */
  private callRefusal(e: unknown): CommError | null {
    if (e instanceof CommError) return null;
    const text = e instanceof Error ? e.message : String(e);
    let refusal: CommError | null = null;
    if (/a direct call may not have more than two participants/.test(text)) {
      refusal = new CommError(CommErrorCode.INVALID_PARTICIPANTS, 'a direct call has exactly two participants');
    } else if (/BR-1 violation: .*direct call/.test(text)) {
      refusal = new CommError(CommErrorCode.BR1_TEACHER_PARENT_DIRECT, 'a teacher and a parent may not share a direct call');
    } else if (/BR-1 violation: .*requires a Jawwid staff participant/.test(text)) {
      refusal = new CommError(CommErrorCode.BR1_ADMIN_PRESENCE_REQUIRED, 'this call requires a Jawwid staff participant');
    }
    if (refusal) {
      this.log.error(`call start refused by the database, not by decideInitiate: ${refusal.code}`);
    }
    return refusal;
  }

  /**
   * MAY THIS ACTOR START A CALL HERE? The one place that question is answered.
   *
   * Extracted from start() so callCapability() can ask it without a second
   * implementation appearing beside it. Both callers resolve from the same
   * sources -- participants from conversation membership, the family owner from
   * the family, live members from the conversation, the PD-6 pairing from
   * RelationshipService -- and reach the same AuthorizationService.canCall.
   *
   * It RESOLVES and DECIDES; it does not act. What a denial means is the
   * caller's business, which is why start() throws and callCapability()
   * reports.
   *
   * It also decides the CALL TYPE. A direct call has two seats (chat.assert_call_br1), so a call in a direct
   * conversation that would seat a third person -- a substitute, a manager or the super admin who may open it but is
   * not one of its two members (owner, 2026-12-09, PD-69) -- becomes a GROUP call with the extra seat instead of being
   * refused. Asked here, the capability answer and start() agree on it.
   */
  private async decideInitiate(
    initiator: Actor,
    conv: Conversation,
    membership: ConversationMember | null,
    now: Date,
  ): Promise<{ decision: Decision; participantActors: Actor[]; callType: CallType }> {
    // PD-19 second amendment: the staff-only groups around a teacher (trial
    // group, supervision) seat several people, so their calls are group calls.
    let callType: CallType = GROUP_CALL_CONVERSATION_TYPES.has(conv.type) ? CallType.GROUP : CallType.DIRECT;
    const members = await this.prisma.conversationMember.findMany({
      where: { conversationId: conv.id, leftAt: null },
    });

    const participantActors: Actor[] = [];
    for (const m of members) {
      const a = await this.identity.resolveActor(m.actorId);
      // RT-031: a member row naming an actor of another organization is not a
      // participant, however it got there.
      if (a && a.isActive && !m.isSilent && a.organizationId === conv.organizationId) {
        participantActors.push(a);
      }
    }

    const family = conv.familyId
      ? await this.prisma.family.findUnique({
          where: { id: conv.familyId },
          select: { ownerId: true },
        })
      : null;

    const decision = await this.authz.canCall(
      initiator,
      conv,
      membership,
      participantActors,
      now,
      family?.ownerId ?? null,
      // C-4: the call path runs the same admin-presence check as the message
      // path. Calling is never more permissive than messaging.
      await this.conversations.liveMembersOf(conv.id),
      // The START path. Since PD-19 a parent member may start one too.
      CallIntent.INITIATE,
    );
    if (!decision.allowed) return { decision, participantActors, callType };

    // D1 (ported from 33a347a, PD-A): whoever starts a call is ON it. A live member already is; anyone else who may
    // open the conversation (a substitute, a department manager, a seated supervisor, the super admin -- owner,
    // 2026-12-09, PD-69) is given a seat on the call itself, never chat membership.
    const seat = this.authz.canStartCallAsParticipant(initiator, participantActors, conv);
    if (!seat.allowed) return { decision: seat, participantActors, callType };

    // Someone has to be rung: a conversation with nobody else in it has no call.
    if (!participantActors.some((a) => a.actorId !== initiator.actorId)) {
      return {
        decision: { allowed: false, code: CommErrorCode.INVALID_PARTICIPANTS, reason: 'there is nobody else in this conversation to call' },
        participantActors,
        callType,
      };
    }
    if (!participantActors.some((a) => a.actorId === initiator.actorId)) participantActors.push(initiator);

    // chat.assert_call_br1: a DIRECT call has exactly two seats. A caller who is not one of the two (or any
    // conversation that seats more than two without being a group kind) makes it a GROUP call: the same call, with the
    // extra seat. The other side is rung and seated as in any group call.
    if (callType === CallType.DIRECT && participantActors.length > 2) callType = CallType.GROUP;

    // OA-12: one learner per paid lesson call. Asked here, so callCapability
    // and start() agree.
    const refusal = await this.oneLearnerAtStart(conv, participantActors, now);
    if (refusal) return { decision: refusal, participantActors, callType };
    return { decision: seat, participantActors, callType };
  }

  /**
   * Whether the caller could start a call here. ADVISORY, for the interface.
   *
   * WHY IT EXISTS. `screens/call.md` section 4 requires the call affordance to
   * render only where the backend authorizes the pairing, and to be ABSENT
   * rather than disabled otherwise -- "the client must never infer it". Since
   * PD-6 the set of authorized pairs is data, and the client cannot derive it:
   * a teacher<->parent conversation existing proves the relationship held when
   * it was CREATED, not that it holds now. Revocation leaves the conversation
   * and denies the call, which is precisely the case an inferred answer gets
   * wrong.
   *
   * IT IS NOT A GRANT. `true` is what the policy says at this instant, and the
   * instant passes -- a relationship can be revoked between this answer and the
   * POST that follows it. start() decides again from scratch and remains the
   * only thing that authorizes a call. Nothing here is cached, for the same
   * reason.
   *
   * NOT AN ORACLE. Read access is established first, through the same canRead
   * the conversation read path uses, and a caller who fails it gets that path's
   * error rather than a capability answer. So this says nothing about a
   * conversation the caller could not already open.
   *
   * The code is a stable COMM.* value and nothing else: no learner, teacher,
   * contact, family or organization id, no relationship detail, no prose. A
   * denial says which rule refused, never who or why.
   */
  async callCapability(
    conversationId: string,
    actorId: string,
  ): Promise<{ canCall: boolean; code: string | null; callType?: CallType }> {
    const actor = await this.conversations.requireActor(actorId);
    const conv = await this.conversations.requireConversation(conversationId);
    this.requireConversationOrganization(actor, conv.organizationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);

    const readable = await this.conversations.canReadResolved(actor, conv, membership);
    if (!readable.allowed) throw new CommError(readable.code, readable.reason);

    const { decision, callType } = await this.decideInitiate(actor, conv, membership, new Date());
    // `callType` is what pressing the button starts -- 'direct' or 'group' (a direct chat that would seat a third person
    // is a group call, PD-69). Additive and present only on a yes; a client without it falls back to the conversation's kind.
    return decision.allowed
      ? { canCall: true, code: null, callType }
      : { canCall: false, code: decision.code };
  }

  /**
   * Issue a media token.
   *
   * Every one of these checks runs before a token exists: the actor is known,
   * the call is live, the actor is a recorded participant, they are still a
   * conversation member, and the communication matrix still permits the call.
   * The token is short-lived and scoped to the one room.
   */
  async issueToken(
    callId: string,
    actorId: string,
  ): Promise<{ token: string; url: string; roomName: string; expiresAt: string }> {
    const { call, membership, actor } = await this.authorizeJoin(callId, actorId);

    const ttl = await this.config.get('call.token_ttl_seconds');
    // RT-032: minted while the actor is live under lock, so a token is never
    // issued after a deactivation committed. (Once issued it is a bearer
    // credential until it expires -- see RT-037.)
    const issued = await this.prisma.$transaction(async (tx) => {
      await this.conversations.assertActorLive(tx, actor);
      return this.media.issue({
        roomName: call.roomName,
        identity: actor.actorId,
        // The name other people in the room are shown: a covering colleague carries the supervisor's (owner, 2026-12-09),
        // so a family never reads a substitute's name on a call. The identity stays her own: it must be unique in the room.
        name: await this.shownCallName(actor, call.conversationId),
        canPublish: !membership?.isSilent,
        ttlSeconds: ttl,
      });
    });

    return { ...issued, roomName: call.roomName };
  }

  /**
   * Answer a call.
   *
   * AUTHORIZATION runs in full, through the same chain the media token uses --
   * see authorizeJoin(). Before this, accept checked only that the actor's id
   * appeared in call_participant.
   *
   * STATE is decided under a row lock, not from the read above. Two devices
   * answering at once, or an answer racing a decline or an end, must produce
   * one outcome and not a torn one. `SELECT ... FOR UPDATE` on the call row
   * serialises every accept/decline/end for that call, so the checks inside the
   * transaction are made against state nobody can change underneath them. A
   * check-then-update on a stale read is exactly how a call ends up ACTIVE after
   * it was ended.
   *
   * IDEMPOTENT. Answering twice is a retry, not an error: the second call finds
   * itself already joined and does nothing. `joined_at` is written once so the
   * history says when they actually answered, not when they last retried.
   *
   * A BOUNDED RACE, STATED RATHER THAN IMPLIED. Authorization happens before the
   * lock is taken, so a relationship revoked in that window can let an accept
   * through and move the call to ACTIVE. Call-state authorization and media
   * authorization are NOT one atomic transaction, and nothing here should be
   * read as claiming they are.
   *
   * What bounds it: `issueToken` re-resolves the relationship on every media
   * token, so the party whose relationship was revoked gets no audio — the call
   * shows as answered for as long as it takes them to fail to join, and then
   * ends. The exposure is a briefly wrong call record, never media access.
   *
   * Closing it completely would mean holding the relationship read inside the
   * same lock, which means doing identity and relationship resolution inside
   * the locked transaction and lengthening it for every call. That trade has
   * not been made deliberately yet, so it is documented rather than assumed
   * away.
   */
  async accept(callId: string, actorId: string): Promise<void> {
    const { actor, call } = await this.authorizeJoin(callId, actorId);

    await this.prisma.$transaction(async (tx) => {
      const { status } = await this.lockCall(tx, callId);
      if (status === CallStatus.ENDED) {
        throw new CommError(CommErrorCode.CALL_ALREADY_ENDED, 'this call has ended', 409);
      }
      // RT-032: the answering actor is still live under lock.
      await this.conversations.assertActorLive(tx, actor);

      // Re-read under the lock. The participant could have left, or every other
      // participant could have declined, between authorization and here.
      const participants = await tx.callParticipant.findMany({ where: { callId } });
      const mine = participants.find((p) => p.actorId === actor.actorId);
      if (!mine) {
        throw new CommError(
          CommErrorCode.CALL_NOT_A_PARTICIPANT,
          'actor is not a participant of this call',
        );
      }
      if (mine.leftAt !== null) {
        throw new CommError(
          CommErrorCode.CALL_PARTICIPANT_LEFT,
          'this participant has already left the call',
          409,
        );
      }

      // A call every other participant has left has been refused. Answering it
      // would record an answer nobody gave -- and for a direct call, the "other
      // participant" is the whole of the other side.
      //
      // A BACKSTOP SINCE W6, not the primary path. A decline now ends the call
      // itself, so the usual way to reach this state is refused above by the
      // terminal check. It stays because `left_at` is not written only by
      // decline: a direct row write, or a future "leave the call" operation that
      // does not end it, could still empty a ringing call, and answering such a
      // call must not be possible.
      const others = participants.filter((p) => p.actorId !== actor.actorId);
      if (others.length > 0 && others.every((p) => p.leftAt !== null)) {
        throw new CommError(
          CommErrorCode.CALL_ALREADY_DECLINED,
          'every other participant has left this call',
          409,
        );
      }

      if (mine.joinedAt !== null) return; // already answered; a retry, not a fault

      const now = new Date();
      await tx.callParticipant.updateMany({
        where: { callId, actorId: actor.actorId, leftAt: null, joinedAt: null },
        data: { joinedAt: now },
      });

      // RINGING -> ACTIVE happens once, for whoever answers first. A later
      // participant joining an already-active group call is not a transition.
      await tx.call.updateMany({
        where: { id: callId, status: CallStatus.RINGING },
        data: { status: CallStatus.ACTIVE, answeredAt: now },
      });

      // CALL_ACCEPTED, not CALL_PARTICIPANT_JOINED. This is an application-level
      // answer over HTTP; it says nothing about whether the device has reached
      // the media room. participant_joined means media presence and is emitted
      // only by something that has observed it -- a LiveKit webhook, which does
      // not exist yet. See contracts/events.ts.
      //
      // conversationId is what makes this event routable at all: without it the
      // outbox worker had nowhere to send it and dropped it, which is why the
      // caller never learned the call had been answered.
      await this.outbox.enqueue(tx, CommEvent.CALL_ACCEPTED, {
        callId,
        conversationId: call.conversationId,
        actorId: actor.actorId,
      });
    });
  }

  /**
   * Refuse a ringing call. THE CALL ENDS HERE -- W6's one deliberate lifecycle
   * correction, and the only behaviour change in this workstream.
   *
   * WHAT IT USED TO DO, MEASURED RATHER THAN ASSUMED. `decline` marked the
   * participant and left the CALL `ringing`. Nothing ended it, so the
   * ring-timeout sweep collected it seconds later and wrote
   * `outcome = 'missed'`:
   *
   *   decline()          -> {status: ringing, outcome: null}
   *   sweep, 45s later   -> {status: ended,   outcome: missed, duration: 0}
   *
   * Three things were wrong with that. History recorded a call the callee had
   * explicitly REFUSED as one they never saw. `notifyMissedCall` fires on that
   * outcome, so the sweep then pushed a "missed call" notification to the very
   * person who had just declined. And `declined` -- a value the schema defines
   * and the check constraint allows -- was unreachable from the decline
   * endpoint, leaving a vocabulary no code path could produce.
   *
   * WHAT IT DOES NOW
   *
   *   ringing --decline--> ended, outcome = 'declined', duration 0
   *
   * `answered_at` stays null and no `joined_at` is written: refusing is not
   * answering, and history must not be able to claim otherwise.
   *
   * UNCONDITIONAL, AND NOT QUALIFIED BY PARTICIPANT COUNT. A decline ends the
   * call, whoever declines and however many participants the call has. There is
   * no group-call exception here, deliberately: no product source defines one.
   * A W6 draft made the transition conditional on two participants remaining
   * live so that one parent's refusal would not end a Student Group call; that
   * was an inference, the product owner rejected it, and it is gone. If group
   * calls are to survive a refusal, that is a product decision with its own
   * authorization, and it will be a rule written here rather than one guessed.
   *
   * WHAT IT DOES NOT WRITE: a `left_at` for anybody but the decliner. A
   * participant who was still ringing did not leave, and a call becoming
   * terminal is not evidence that they did. `end()` and the ring-timeout sweep
   * stamp every open participant -- that is their existing, documented rule and
   * it is untouched -- but this path does not adopt it, because inventing a
   * departure for somebody who never departed would put a fact in the
   * participant lifecycle that nothing observed. An ended call may therefore
   * carry a participant whose `left_at` is null; terminal state is read from
   * `call.status`, which is what every guard already checks.
   *
   * THE SWEEP CAN NO LONGER TOUCH A DECLINED CALL, and needed no change to stop
   * it: `expireRingingCalls` matches `status = 'ringing'` and a declined call is
   * `ended`. Both orderings are safe because this holds the row lock -- a sweep
   * running concurrently either skips the locked row (`skip locked`) or claims it
   * first, in which case `lockCall` below reads `ended` and this refuses.
   * Exactly one terminal outcome, never two, and never a `missed` written over a
   * `declined`.
   *
   * Same authorization chain as accept: knowing a call id is not permission to
   * decline somebody's call, and a revoked relationship cannot act on it either.
   *
   * Only a RINGING call can be declined. Leaving a call already in progress is
   * `end`, and declining an ended one is refused -- allowing it would write a
   * leave time onto a finished call and make its history wrong.
   */
  async decline(callId: string, actorId: string): Promise<void> {
    const { actor, call } = await this.authorizeJoin(callId, actorId, { takesSeat: false });

    await this.prisma.$transaction(async (tx) => {
      const { status } = await this.lockCall(tx, callId);
      if (status === CallStatus.ENDED) {
        throw new CommError(CommErrorCode.CALL_ALREADY_ENDED, 'this call has ended', 409);
      }
      if (status !== CallStatus.RINGING) {
        throw new CommError(
          CommErrorCode.CALL_NOT_RINGING,
          'this call is no longer ringing and cannot be declined',
          409,
        );
      }

      // Every participant, read under the lock: the decision below is about who
      // is still live, and a stale read of that is how a group call gets hung up
      // on the people still ringing.
      const participants = await tx.callParticipant.findMany({ where: { callId } });
      const mine = participants.find((p) => p.actorId === actor.actorId);
      if (!mine) {
        throw new CommError(
          CommErrorCode.CALL_NOT_A_PARTICIPANT,
          'actor is not a participant of this call',
        );
      }
      // Reachable only in a race: two declines both pass authorizeJoin with
      // left_at null, one wins the lock and writes it, and the loser sees the
      // committed value here. A sequential second decline never reaches this
      // line -- the call is terminal by then and authorizeJoin refuses it with
      // CALL_ALREADY_ENDED. Either way the second decline changes nothing and
      // announces nothing.
      if (mine.leftAt !== null) return;

      const now = new Date();
      await tx.callParticipant.updateMany({
        where: { callId, actorId: actor.actorId, leftAt: null },
        data: { leftAt: now },
      });

      await this.outbox.enqueue(tx, CommEvent.CALL_DECLINED, {
        callId,
        conversationId: call.conversationId,
        actorId: actor.actorId,
      });

      // TERMINAL, in the same transaction as the refusal. The conditional
      // `status: RINGING` is belt-and-braces under a lock we already hold: it
      // means a concurrent transition could not be overwritten even if the lock
      // were removed.
      await tx.call.updateMany({
        where: { id: callId, status: CallStatus.RINGING },
        data: {
          status: CallStatus.ENDED,
          endedAt: now,
          outcome: CallOutcome.DECLINED,
          durationSeconds: 0,
        },
      });
      await tx.$executeRaw`update chat.call set end_reason = ${CallEndReason.DECLINED} where id = ${callId}::uuid and status = 'ended'`;

      // NOTHING ELSE IS STAMPED. Only the decliner's `left_at` was written, above.
      // The other participants keep whatever their rows already said: `joined_at`
      // null because nobody answered, and `left_at` null because nobody left.
      // See the note in this method's doc comment.

      // The SAME terminal event every other ending produces, so a client
      // follows one ending and no consumer needs to know decline exists. Both
      // rows are written in this transaction and therefore share `created_at`;
      // their relative delivery order is not a guarantee the outbox makes, and
      // nothing depends on it -- `call.declined` says who refused, `call.ended`
      // says the call is over.
      await this.outbox.enqueue(tx, CommEvent.CALL_ENDED, {
        callId,
        conversationId: call.conversationId,
        outcome: CallOutcome.DECLINED,
        durationSeconds: 0,
      });

      await this.audit.event(tx, {
        familyId: call.familyId,
        actorKind: actor.kind,
        actorId: actor.actorId,
        type: 'call_ended',
        payload: { callId, outcome: CallOutcome.DECLINED, reason: 'declined' },
      });
    });
  }

  /**
   * Take the call row's lock, and read the lifecycle through it.
   *
   * Every accept, decline and end for one call queues here, so the state each
   * one sees is the state it acts on. Without it two concurrent answers both
   * read RINGING and both believe they made the transition.
   *
   * IT RETURNS `answered_at` AS WELL AS `status`, because `end` derives the
   * outcome from it and must derive it from LOCKED state. Reading it before the
   * lock is what let an accept commit in the window and an end still record
   * `missed` for a call that had been answered a millisecond earlier.
   */
  private async lockCall(
    tx: Prisma.TransactionClient,
    callId: string,
  ): Promise<{ status: string; answeredAt: Date | null }> {
    const rows = await tx.$queryRaw<Array<{ status: string; answeredAt: Date | null }>>`
      select status, answered_at as "answeredAt"
        from chat.call where id = ${callId}::uuid for update
    `;
    if (rows.length === 0) {
      throw new CommError(CommErrorCode.CALL_NOT_FOUND, 'call not found', 404);
    }
    return rows[0];
  }

  /**
   * Ends the call and records its outcome.
   *
   * THE OUTCOME IS DERIVED FROM LOCKED STATE, not from the read above.
   * `answered_at` is re-read through the row lock, so an accept that commits
   * between the authorization check and here is seen: the call ends `answered`,
   * with a duration, instead of `missed` with none. Deriving it from a pre-lock
   * read is a lost update in the one field call history is made of.
   *
   * ALREADY ENDED IS A NO-OP, NOT A REWRITE. Before W6 this method had no
   * terminal guard at all -- `requireLiveParticipant` deliberately does not
   * check status -- so an `end` arriving after any other ending overwrote
   * `status`, `ended_at`, `outcome` and `duration_seconds` and enqueued a second
   * `call.ended`. That is a terminal state being mutated, and with decline now
   * terminal it is a live path: a client that declines and then hangs up would
   * have rewritten its own `declined` as `missed`. Hanging up twice is a retry,
   * so it succeeds and changes nothing.
   *
   * THERE IS NO `outcome` PARAMETER, AND THAT IS THE POINT. This used to take
   * one, and the controller forwarded a request field into it, so a participant
   * could POST {"outcome":"answered"} for a call nobody answered -- false history
   * through the front door -- or any other string and turn a check-constraint
   * violation into a 500. A W6 draft kept the parameter for one test's benefit;
   * a production signature that exists for a test is a signature that lies about
   * the contract, so it is gone. The domain API now expresses the locked state
   * machine and nothing else:
   *
   *   ACTIVE  --end--> ended, answered, duration = now - answered_at
   *   RINGING --end--> ended, missed,   duration = 0
   *
   * ENDING STILL NEVER FAILS FOR AUTHORIZATION REASONS. `requireLiveParticipant`
   * is unchanged and deliberately weaker than `authorizeJoin`: a call whose
   * relationship was revoked mid-conversation must still be hangable, or it sits
   * ACTIVE forever. See that method for the full reasoning.
   */
  async end(callId: string, actorId: string, opts: { connectionLost?: boolean } = {}): Promise<void> {
    const actor = await this.conversations.requireActor(actorId);
    const call = await this.requireLiveParticipant(callId, actor);
    const graceSeconds = opts.connectionLost ? await this.config.get('call.reconnect_grace_seconds') : 0;

    await this.prisma.$transaction(async (tx) => {
      const locked = await this.lockCall(tx, callId);

      // Terminal. Whatever ended it -- a decline, a sweep, another device's
      // hang-up -- owns the outcome, and this does not get to relabel it.
      if (locked.status === CallStatus.ENDED) return;

      // CHATSCHED-013 (review 2 of #367): a client that gave up rejoining ends
      // the call as `connection_lost` -- otherwise, with the room's `left` never
      // delivered, it stays active for ever. Only for a live (answered) call,
      // and only from a participant still on it; it is never a hang-up.
      if (opts.connectionLost) {
        if (locked.status !== CallStatus.ACTIVE) {
          throw new CommError(CommErrorCode.VALIDATION, 'connection_lost ends only a call that was answered', 400);
        }
        if (call.participants.find((p) => p.actorId === actor.actorId)?.leftAt) {
          throw new CommError(CommErrorCode.CALL_PARTICIPANT_LEFT, 'this participant has already left the call', 409);
        }
      }
      const reason = opts.connectionLost ? CallEndReason.CONNECTION_LOST : CallEndReason.HUNG_UP;
      const duration = opts.connectionLost ? durationLost(graceSeconds + CLIENT_GIVE_UP_SLACK_SECONDS) : DURATION_AT_END;

      const now = new Date();
      // Duration is connected time when both sides reached the room (the gap
      // of a drop is not counted, CHATSCHED-013), else measured from
      // `answered_at` -- the application answer -- as before: see DURATION_AT_END.
      const [ended] = await tx.$queryRaw<Array<{ outcome: string; duration: number }>>`
        update chat.call c
           set status = 'ended',
               ended_at = ${now},
               outcome = case when c.answered_at is null then 'missed' else 'answered' end,
               end_reason = ${reason},
               duration_seconds = ${duration},
               interrupted_at = null
         where c.id = ${callId}::uuid
        returning outcome, duration_seconds as duration`;
      const resolved = ended!.outcome;
      const seconds = ended!.duration;

      await tx.callParticipant.updateMany({
        where: { callId, leftAt: null },
        data: { leftAt: now },
      });
      await this.outbox.enqueue(tx, CommEvent.CALL_ENDED, {
        callId,
        conversationId: call.conversationId,
        outcome: resolved,
        durationSeconds: seconds,
        reason,
      });
      await this.audit.event(tx, {
        familyId: call.familyId,
        actorKind: actor.kind,
        actorId: actor.actorId,
        type: 'call_ended',
        payload: { callId, outcome: resolved, durationSeconds: seconds, reason },
      });
    });
  }

  /**
   * Expire the calls that have been ringing past the configured timeout.
   *
   * A SERVER-OWNED LIFECYCLE OPERATION. It takes no actor and answers to no
   * request. Nothing about it is influenced by a client: not the call id, not
   * the status, not the outcome, and above all not the time -- the deadline is
   * computed by the database, from the database's clock, against the row's own
   * `started_at`. An API replica with a skewed clock cannot expire a call early
   * or late, because no application clock is consulted.
   *
   * WHY ONE STATEMENT. The claim and the transition are the same UPDATE:
   *
   *   update chat.call set ... where status = 'ringing' and started_at < deadline
   *
   * There is no read, no decision, no later write -- so there is no window in
   * which the state can change underneath a decision already taken. Postgres
   * takes a row lock per matching row and, if another transaction holds it,
   * waits and then RE-EVALUATES the WHERE clause against the committed row. So:
   *
   *   * sweep vs accept -- accept holds the row via `SELECT ... FOR UPDATE`
   *     (see accept()). The sweep blocks, then re-checks, sees `status =
   *     'active'`, and does not match. The call stays answered.
   *   * sweep vs end -- same shape: `status = 'ended'` no longer matches.
   *   * sweep vs decline -- since W6 a decline ends the call, so this is the
   *     same shape again and needed no change here: the row is `ended` with
   *     `outcome = 'declined'` and does not match, which is what stops a
   *     refused call being relabelled `missed`. Both orderings are safe -- the
   *     inner select takes the row `for update skip locked`, so a sweep meeting
   *     a decline in progress skips the row entirely rather than waiting to
   *     overwrite it, and a decline meeting a committed sweep reads `ended` and
   *     refuses.
   *   * sweep vs sweep, on two workers -- the first to take the lock updates the
   *     row; the second re-checks and finds `status = 'ended'`. Exactly one
   *     worker gets the row back from RETURNING, so exactly one enqueues the
   *     terminal event.
   *
   * That last property is what makes it safe to run this on every replica
   * simultaneously, which is the deployment shape: the worker runs from the
   * same image as the API and may be scaled to any number of copies.
   *
   * IDEMPOTENT BY CONSTRUCTION. A second pass over an already-expired call
   * matches nothing -- it is no longer ringing -- so it writes nothing and
   * enqueues nothing. Running the sweep once, a thousand times, or from ten
   * workers at once produces the same database.
   *
   * The terminal event is `call.ended` with `outcome: 'missed'`, enqueued in
   * the same transaction as the transition. A caller therefore learns about a
   * timeout through the event it already handles for every other ending, and no
   * client needs to know that a sweep exists.
   */
  async expireRingingCalls(limit = 200): Promise<number> {
    const timeoutSeconds = await this.config.get('call.ring_timeout_seconds');

    return this.prisma.$transaction(async (tx) => {
      // One statement: claim and transition together. `duration_seconds = 0`
      // because nobody answered -- see the history note in end().
      const expired = await tx.$queryRaw<Array<{ id: string; conversation_id: string; family_id: string | null }>>`
        update chat.call
           set status = 'ended',
               ended_at = now(),
               outcome = 'missed',
               end_reason = 'ring_timeout',
               duration_seconds = 0
         where id in (
           select id from chat.call
            where status = 'ringing'
              and started_at < now() - make_interval(secs => ${timeoutSeconds}::double precision)
            order by started_at
            limit ${limit}
            for update skip locked
         )
        returning id, conversation_id, family_id
      `;

      for (const call of expired) {
        // Mirrors end(): a participant who never answered still stops being on
        // the call. `joined_at` is untouched and stays null, so the history says
        // plainly that nobody picked up.
        await tx.callParticipant.updateMany({
          where: { callId: call.id, leftAt: null },
          data: { leftAt: new Date() },
        });

        await this.outbox.enqueue(tx, CommEvent.CALL_ENDED, {
          callId: call.id,
          conversationId: call.conversation_id,
          outcome: CallOutcome.MISSED,
          durationSeconds: 0,
          reason: CallEndReason.RING_TIMEOUT,
        });

        await this.audit.event(tx, {
          familyId: call.family_id,
          actorKind: SYSTEM_ACTOR.kind,
          actorId: null,
          type: 'call_ended',
          payload: { callId: call.id, outcome: CallOutcome.MISSED, reason: 'ring_timeout' },
        });
      }

      if (expired.length > 0) {
        this.log.log(`ring timeout expired ${expired.length} call(s) after ${timeoutSeconds}s`);
      }
      return expired.length;
    });
  }

  /**
   * CHATSCHED-013: end the calls that dropped and were not rejoined within
   * the grace (owner: 60 s), as `connection_lost`.
   *
   * Only whole calls. A group member who dropped while the rest carried on is
   * NOT taken out of the call (review of #367): before this a member could
   * rejoin a live group call at any time, the owner's requirement is "rejoin
   * the same call", and a `left_at` would make authorizeJoin refuse them for
   * good. The call itself ends them when it ends.
   *
   * The same shape as expireRingingCalls, for the same reasons: one statement
   * claims and transitions, on the database's clock, so it is safe on every
   * worker at once. A REJOIN RACING IT settles on one outcome: the media join
   * locks the call row (MediaPresenceService) before it clears
   * `interrupted_at`, and this statement's inner select takes rows `for update
   * skip locked` -- so either the rejoin commits first and the row no longer
   * matches, or this commits first and the rejoin finds the call ended.
   * Never both.
   *
   * Duration is connected time: the gap since the drop is not counted.
   */
  async endInterruptedCalls(limit = 200): Promise<number> {
    const graceSeconds = await this.config.get('call.reconnect_grace_seconds');

    return this.prisma.$transaction(async (tx) => {
      const ended = await tx.$queryRaw<
        Array<{ id: string; conversation_id: string; family_id: string | null; outcome: string; duration: number }>
      >`
        update chat.call c
           set status = 'ended',
               ended_at = now(),
               outcome = case when c.answered_at is null then 'missed' else 'answered' end,
               end_reason = ${CallEndReason.CONNECTION_LOST},
               duration_seconds = ${durationLost(graceSeconds + CLIENT_GIVE_UP_SLACK_SECONDS)}
         where c.id in (
           select id from chat.call
            where status = 'active'
              and interrupted_at < now() - make_interval(secs => ${graceSeconds}::double precision)
            order by interrupted_at
            limit ${limit}
            for update skip locked
         )
        returning c.id, c.conversation_id, c.family_id, c.outcome, c.duration_seconds as duration`;

      for (const call of ended) {
        // The database's clock, as the statement above: one clock for one ending.
        await tx.$executeRaw`
          update chat.call_participant set left_at = now() where call_id = ${call.id}::uuid and left_at is null`;
        await this.outbox.enqueue(tx, CommEvent.CALL_ENDED, {
          callId: call.id,
          conversationId: call.conversation_id,
          outcome: call.outcome,
          durationSeconds: call.duration,
          reason: CallEndReason.CONNECTION_LOST,
        });
        await this.audit.event(tx, {
          familyId: call.family_id,
          actorKind: SYSTEM_ACTOR.kind,
          actorId: null,
          type: 'call_ended',
          payload: { callId: call.id, outcome: call.outcome, durationSeconds: call.duration, reason: CallEndReason.CONNECTION_LOST },
        });
      }

      if (ended.length > 0) {
        this.log.log(`connection grace ended ${ended.length} call(s) after ${graceSeconds}s`);
      }
      return ended.length;
    });
  }

  /** The end reason of each call, for history (CHATSCHED-013). */
  private async endReasons(ids: string[]): Promise<Map<string, string | null>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<Array<{ id: string; end_reason: string | null }>>`
      select id::text as id, end_reason from chat.call where id = any(${ids}::uuid[])`;
    return new Map(rows.map((r) => [r.id, r.end_reason]));
  }

  /**
   * THE FAMILY'S VIEW OF A CALL (owner, 2026-12-09). A parent or a student never learns a supervisor is covered, so in
   * THEIR history a substitute is the supervisor she stands in for: the same id and name the live call showed them.
   * Anyone else gets the rows as they are. Returns, per call, who is displayed as whom, and the people to name them.
   */
  private async familyMask(
    viewer: Actor,
    calls: Array<Call & { participants: CallParticipant[] }>,
    directory: ResolvedActors,
  ): Promise<{ byCall: Map<string, Map<string, string>>; directory: ResolvedActors }> {
    const byCall = new Map<string, Map<string, string>>();
    if (viewer.kind !== ActorKind.CONTACT || calls.length === 0) return { byCall, directory };
    const perConversation = new Map<string, Set<string>>();
    for (const c of calls) {
      const staff = perConversation.get(c.conversationId) ?? new Set<string>();
      for (const p of c.participants) if (p.actorKind === ActorKind.STAFF) staff.add(p.actorId);
      if (staff.size > 0) perConversation.set(c.conversationId, staff);
    }
    const shown = new Map<string, Map<string, string>>();
    for (const [conversationId, staff] of perConversation) shown.set(conversationId, await displayedAsPrimary(this.prisma, conversationId, [...staff]));
    const primaries = new Set<string>();
    for (const c of calls) {
      const map = shown.get(c.conversationId);
      if (map && map.size > 0) {
        byCall.set(c.id, map);
        for (const id of map.values()) primaries.add(id);
      }
    }
    if (primaries.size === 0) return { byCall, directory };
    const named = await this.identity.resolveActors([...primaries].map((actorId) => ({ actorId, actorKind: ActorKind.STAFF })));
    return { byCall, directory: new Map([...directory, ...named]) as ResolvedActors };
  }

  /** The name a participant carries in the media room: the supervisor she stands in for, else her own. */
  private async shownCallName(actor: Actor, conversationId: string): Promise<string> {
    if (actor.kind !== ActorKind.STAFF) return actor.displayName;
    const primaryId = (await displayedAsPrimary(this.prisma, conversationId, [actor.actorId])).get(actor.actorId);
    if (!primaryId) return actor.displayName;
    return (await this.identity.resolveActor(primaryId))?.displayName ?? actor.displayName;
  }

  /** Call history. Scoped to conversations the actor may read. */
  async history(conversationId: string, actorId: string) {
    const actor = await this.conversations.requireActor(actorId);
    const conv = await this.conversations.requireConversation(conversationId);
    this.requireConversationOrganization(actor, conv.organizationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
    const readable = await this.conversations.canReadResolved(actor, conv, membership);
    if (!readable.allowed) throw new CommError(readable.code, readable.reason);

    const calls = await this.prisma.call.findMany({
      where: { conversationId },
      include: CallService.HISTORY_INCLUDE,
      orderBy: { startedAt: 'desc' },
      take: 100,
    });

    // Named in one batch, exactly as the account-scoped history above: both
    // feed the same row shape, so both resolve the same way.
    const directory = await this.identity.resolveActors(
      calls.flatMap((c) =>
        c.participants.map((p) => ({ actorId: p.actorId, actorKind: p.actorKind })),
      ),
    );
    const reasons = await this.endReasons(calls.map((c) => c.id));
    const masked = await this.familyMask(actor, calls, directory);
    return calls.map((c) => this.toHistoryRow(c, masked.directory, reasons.get(c.id) ?? null, masked.byCall.get(c.id)));
  }

  /**
   * THIS ACTOR'S calls, across every conversation they may read (W8-W2).
   *
   * WHY IT EXISTS. `GET /calls/history/:conversationId` is per-conversation, so
   * the Calls screen -- which is the ACCOUNT's call list and has no conversation
   * to ask about -- had nothing it could honestly request and said so. This is
   * the endpoint that answers it.
   *
   * AUTHORIZATION IS NOT RE-DERIVED HERE, and that is the whole design. It calls
   * `ConversationService.listForActor`, which IS the canonical "conversations
   * this actor may read" surface: family-facing staff are probed through
   * `AuthorizationService.canRead` and then see the conversation set, while a
   * contact or a teacher gets live membership and nothing else. Calls follow from
   * that set. There is no second authorization model here and no `canRead`
   * reimplementation to drift from the original.
   *
   * IT NEVER QUERIES BY FAMILY. A family-scoped query -- `where family_id = ...`,
   * filtered afterwards -- would be the natural shortcut and is exactly the
   * defect this avoids: one family holds conversations a given parent is NOT a
   * member of (the second parent's 1:1, a teacher/admin thread about the
   * learner), so family membership is not permission to read their calls. The
   * authorization contract for family-scoped history is UNDEFINED in this
   * repository and W8-W2 does not invent one; see the W8-W2 closeout.
   *
   * KEYSET PAGINATION, SERVER-OWNED. Ordering is `started_at desc, id desc` and
   * the cursor carries both, so a page boundary cannot repeat or skip a row when
   * two calls share a timestamp. The client never merges, sorts or pages
   * anything itself.
   *
   * A BOUND INHERITED, NOT INVENTED. `listForActor` takes at most 200
   * conversations, so an actor with more than that would not see calls from the
   * remainder. That cap belongs to the conversation surface, not to this method,
   * and is recorded as a carry-forward rather than worked around here -- working
   * around it would mean re-deriving the authorization set, which is the one
   * thing this method must not do.
   */
  async historyForActor(
    actorId: string,
    options: { cursor?: string; limit?: number } = {},
  ): Promise<{ items: ReturnType<CallService['toHistoryRow']>[]; nextCursor: string | null }> {
    const actor = await this.conversations.requireActor(actorId);

    // THE SAME FIRST CHECK `canRead` MAKES, at this boundary.
    //
    // `history(conversationId, actorId)` reaches `AuthorizationService.canRead`,
    // whose very first line refuses an inactive actor. The account scope reaches
    // `listForActor`, which probes `canRead` for STAFF but goes straight to the
    // membership query for a contact or a teacher -- so without this line a
    // deactivated parent would receive an account history that the
    // per-conversation endpoint refuses them. Measured, not assumed: the test
    // "a deactivated actor is refused" fails without it.
    //
    // This mirrors the canonical rule at a new entry point; it does not restate
    // or replace it. That a deactivated contact can still LIST conversations
    // through `listForActor` is a separate observation about a closed file and is
    // reported in the W8-W2 closeout rather than changed here.
    if (!actor.isActive) {
      throw new CommError(CommErrorCode.ACTOR_INACTIVE, 'actor is inactive', 403);
    }

    const conversations = await this.conversations.listForActor(actorId);
    if (conversations.length === 0) return { items: [], nextCursor: null };

    const limit = Math.min(Math.max(options.limit ?? DEFAULT_HISTORY_PAGE, 1), MAX_HISTORY_PAGE);
    const after = decodeHistoryCursor(options.cursor);

    const calls = await this.prisma.call.findMany({
      where: {
        conversationId: { in: conversations.map((c) => c.id) },
        ...(after
          ? {
              OR: [
                { startedAt: { lt: after.startedAt } },
                { startedAt: after.startedAt, id: { lt: after.id } },
              ],
            }
          : {}),
      },
      include: CallService.HISTORY_INCLUDE,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      // One more than asked for, to know whether another page exists without a
      // second count query.
      take: limit + 1,
    });

    const page = calls.slice(0, limit);
    const last = page.at(-1);

    // Every participant in the page, named in one batch. Per row it would be a
    // lookup per call per person, which is the cost that kept names off this
    // payload; resolveActors spends at most one query per actor kind for the whole page.
    const directory = await this.identity.resolveActors(
      page.flatMap((c) =>
        c.participants.map((p) => ({ actorId: p.actorId, actorKind: p.actorKind })),
      ),
    );

    const reasons = await this.endReasons(page.map((c) => c.id));
    const masked = await this.familyMask(actor, page, directory);
    return {
      items: page.map((c) => this.toHistoryRow(c, masked.directory, reasons.get(c.id) ?? null, masked.byCall.get(c.id))),
      nextCursor:
        calls.length > limit && last ? encodeHistoryCursor(last.startedAt, last.id) : null,
    };
  }

  /**
   * The participant include BOTH history routes use.
   *
   * THE ORDER IS PART OF THE RESPONSE. Neither query said how to order the
   * relation, so neither got a guarantee: Postgres returns an unordered result
   * in whatever order the chosen plan produces. The two routes select different
   * sets of calls -- one conversation against a cursor-paged window -- so they
   * can be planned differently and return the same participants in different
   * orders. They did: four failures in twelve full integration runs,
   * transposing in BOTH directions, which is what rules out one route being
   * consistently reversed and leaves "no order was specified" as the cause.
   *
   * That is a defect in the RESPONSE, not in the test that noticed it. Two
   * identical requests must not produce different JSON, or a client that
   * caches, diffs or renders a participant list sees it reshuffle for no
   * reason.
   *
   * `invitedAt` is the meaningful order -- who was brought onto the call first.
   * It is not sufficient alone: participants are created by one `createMany`
   * inside a transaction, so they share `now()` to the microsecond. `actorId`
   * breaks that tie deterministically, which is all a tiebreak has to do.
   *
   * Declared once because the two routes are documented to share a mapper;
   * sharing the mapper and not the query is exactly how they came to disagree.
   */
  private static readonly HISTORY_INCLUDE = {
    participants: {
      orderBy: [{ invitedAt: 'asc' }, { actorId: 'asc' }],
    },
  } as const satisfies Prisma.CallInclude;

  /**
   * ONE history row, and the only place a call becomes one.
   *
   * THE PRIVACY BOUNDARY IS THIS FUNCTION. The mapping is explicit field by
   * field: no phone number exists on these rows and none can appear, and nothing
   * that is not listed here reaches a client -- not `room_name`, not a media
   * credential, not an internal column added later. G-07 is enforced by there
   * being exactly one mapping, which is why the account-scoped history above
   * shares it rather than writing a second one.
   */
  private toHistoryRow(
    call: Call & { participants: CallParticipant[] },
    directory?: ResolvedActors,
    endReason: string | null = null,
    /** A FAMILY viewer's mask: staff id -> the supervisor she stands in for (see familyMask). */
    shownAs?: Map<string, string>,
  ): {
    id: string;
    conversationId: string;
    type: string;
    status: string;
    outcome: string | null;
    initiatorId: string;
    startedAt: string;
    endedAt: string | null;
    durationSeconds: number | null;
    /** CHATSCHED-013: why it ended (hung_up | declined | ring_timeout | connection_lost); null while live. */
    endReason: string | null;
    participants: {
      actorId: string;
      actorKind: string;
      /**
       * Resolved for the page in one batch, or null when the principal could
       * not be resolved. Closes O3 for calls: a history row carried an actor id
       * and no name, so the Calls tab drew a placeholder avatar and no title
       * for every call a parent had ever made. An id is never the fallback.
       */
      displayName: string | null;
      joinedAt: string | null;
      leftAt: string | null;
    }[];
  } {
    return {
      id: call.id,
      conversationId: call.conversationId,
      type: call.type,
      status: call.status,
      outcome: call.outcome,
      initiatorId: shownAs?.get(call.initiatorId) ?? call.initiatorId,
      startedAt: call.startedAt.toISOString(),
      endedAt: call.endedAt?.toISOString() ?? null,
      durationSeconds: call.durationSeconds,
      endReason,
      participants: call.participants
        .map((p) => {
          const actorId = shownAs?.get(p.actorId) ?? p.actorId;
          return {
            actorId,
            actorKind: p.actorKind,
            displayName: directory?.get(actorRefKey({ actorId, actorKind: p.actorKind }))?.displayName ?? null,
            joinedAt: p.joinedAt?.toISOString() ?? null,
            leftAt: p.leftAt?.toISOString() ?? null,
          };
        })
        // The substitute and the supervisor she stands in for are ONE person to a family: never two rows.
        .filter((row, i, all) => all.findIndex((o) => o.actorId === row.actorId) === i),
    };
  }

  /**
   * THE join authorization chain, for every operation that joins or answers a
   * call: `issueToken`, `accept` and `decline`.
   *
   * WHY ONE METHOD. These three used to disagree. `issueToken` ran the full
   * chain; `accept` and `decline` ran `requireLiveParticipant`, which checked
   * only that the actor's id appeared in `call_participant` -- no conversation
   * membership, no communication matrix, no PD-6 relationship. So a parent
   * whose relationship had been revoked could still ANSWER: the call flipped to
   * ACTIVE, `answered_at` was stamped, and `end()` later recorded
   * `outcome = 'answered'` for a call they could never have obtained a token
   * for. No media leaked; the history simply lied.
   *
   * Three call sites sharing one chain is the fix. A future operation that
   * joins a call should call this rather than re-deriving the checks.
   *
   * STARTING A CALL DOES NOT GUARANTEE IT MAY BE ANSWERED. Every check runs
   * again here, against the state as it is now.
   *
   * `left_at` IS CHECKED, and was not before -- by `issueToken` either. A
   * participant row survives leaving, so a participant who declined could still
   * mint a media token. "Is a participant" and "is still on the call" are
   * different questions; this asks the second.
   */
  private async authorizeJoin(callId: string, actorId: string, opts: { takesSeat: boolean } = { takesSeat: true }) {
    const now = new Date();
    const actor = await this.conversations.requireActor(actorId);

    const call = await this.findCall(callId);
    if (!call) throw new CommError(CommErrorCode.CALL_NOT_FOUND, 'call not found', 404);
    // D3: another organization's call reads exactly as an unknown one, before
    // its status or its participants can be read off the refusal.
    this.requireCallOrganization(actor, call.organizationId);
    if (call.status === CallStatus.ENDED) {
      // Review 2 of #367: a participant rejoining after it ended (offline, it
      // never heard `call.ended`) is told how it ended -- a hang-up while they
      // were away is a hang-up, not "connection lost". Anyone else, only that
      // it ended.
      const mine = call.participants.some((p) => p.actorId === actor.actorId);
      throw new CommError(
        CommErrorCode.CALL_ALREADY_ENDED,
        'this call has ended',
        409,
        mine ? { endReason: call.endReason, outcome: call.outcome, durationSeconds: call.durationSeconds } : undefined,
      );
    }

    const participant = call.participants.find((p) => p.actorId === actor.actorId);
    if (!participant) {
      throw new CommError(
        CommErrorCode.CALL_NOT_A_PARTICIPANT,
        'actor is not a participant of this call',
      );
    }
    if (participant.leftAt !== null) {
      // OA-12: a guardian taken off a lesson call by the one-learner rule is
      // told so while the lesson window is open, so their app's rejoin shows
      // why instead of ending as "connection lost". Otherwise: they left.
      if (opts.takesSeat) {
        const { type } = await this.conversations.requireConversation(call.conversationId);
        await this.oneLearnerAtJoin(actor, call, type, await this.participantActorsOf(call), now);
      }
      throw new CommError(
        CommErrorCode.CALL_PARTICIPANT_LEFT,
        'this participant has already left the call',
        409,
      );
    }

    const conv = await this.conversations.requireConversation(call.conversationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);

    const participantActors = await this.participantActorsOf(call);

    // OA-12: one learner per paid lesson call. Answering and media take a seat;
    // declining does not, so a refused guardian can still turn the ring down.
    if (opts.takesSeat) await this.oneLearnerAtJoin(actor, call, conv.type, participantActors, now);

    const family = conv.familyId
      ? await this.prisma.family.findUnique({
          where: { id: conv.familyId },
          select: { ownerId: true },
        })
      : null;

    const decision = await this.authz.canCall(
      actor,
      conv,
      membership,
      participantActors,
      now,
      family?.ownerId ?? null,
      // C-4: the call path runs the same admin-presence check as the message
      // path. Calling is never more permissive than messaging.
      await this.conversations.liveMembersOf(conv.id),
      // Joining an existing call.
      CallIntent.JOIN,
    );
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);

    return { actor, call, participant, conv, membership };
  }

  /** Every participant of the call, resolved (one that no longer resolves is left out). */
  private async participantActorsOf(call: { participants: CallParticipant[] }): Promise<Actor[]> {
    const participantActors: Actor[] = [];
    for (const p of call.participants) {
      const a = await this.identity.resolveActor(p.actorId);
      if (a) participantActors.push(a);
    }
    return participantActors;
  }

  /**
   * The participant check for ENDING a call. Deliberately weaker than
   * authorizeJoin(), and deliberately still used here.
   *
   * Ending is cleanup, not a new authorization. If a revoked relationship could
   * block `end`, a call whose learner was reassigned mid-conversation could
   * never be hung up and would sit ACTIVE forever -- the stuck-call failure the
   * whole calling effort exists to avoid. PD-6 makes the same choice in the
   * database: the relationship is asserted when a pairing is created, never on
   * a later UPDATE, which is what lets `end` always succeed.
   *
   * So this asks one question -- is the actor on this call at all -- and that is
   * the right question for hanging up. Joining, answering and obtaining media
   * go through authorizeJoin() instead.
   */
  private async requireLiveParticipant(callId: string, actor: Actor) {
    const call = await this.findCall(callId);
    if (!call) throw new CommError(CommErrorCode.CALL_NOT_FOUND, 'call not found', 404);
    this.requireCallOrganization(actor, call.organizationId);
    if (!call.participants.some((p) => p.actorId === actor.actorId)) {
      throw new CommError(
        CommErrorCode.CALL_NOT_A_PARTICIPANT,
        'actor is not a participant of this call',
      );
    }
    return call;
  }

  /**
   * A call addressed by id, with its participants. Every `/calls/:id` route
   * reaches the call through here. An id that is not a uuid names nothing: it
   * is an unknown call, never handed to Postgres, whose type error (Prisma
   * P2023) used to answer `/calls/None/accept` with a 500.
   */
  private async findCall(callId: string) {
    if (!isUuid(callId)) return null;
    return this.prisma.call.findUnique({
      where: { id: callId },
      include: { participants: true },
    });
  }

  /**
   * D3 (ported from 33a347a; RT-030's rule). Every call operation first
   * establishes the conversation's organization: another organization's
   * conversation is answered exactly like an unknown one (404), before
   * membership, scope or call state can be read off the refusal.
   */
  private requireConversationOrganization(actor: Actor, organizationId: string): void {
    const tenant = this.authz.canActInOrganization(actor, organizationId);
    if (!tenant.allowed) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
  }

  /** The same for a call addressed by id: another organization's call is an unknown call. */
  private requireCallOrganization(actor: Actor, organizationId: string): void {
    const tenant = this.authz.canActInOrganization(actor, organizationId);
    if (!tenant.allowed) throw new CommError(CommErrorCode.CALL_NOT_FOUND, 'call not found', 404);
  }
}
