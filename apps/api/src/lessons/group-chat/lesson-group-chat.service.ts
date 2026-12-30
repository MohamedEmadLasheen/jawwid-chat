import { Inject, Injectable, Optional } from '@nestjs/common';
import { Conversation, Prisma } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { AUDIT_SERVICE, REALTIME_REVOCATION } from '../../platform/tokens';
import type { AuditService } from '../../platform/audit.service';
import { NO_REALTIME_REVOCATION, type RealtimeRevocation } from '../../platform/realtime-revocation';
import type { Actor } from '../../platform/types';
import { ConversationService } from '../../communication/conversations/conversation.service';
import { OutboxService } from '../../communication/outbox/outbox.service';
import { CommEvent } from '../../communication/contracts/events';
import { ActorKind, CardKind, ConversationType, MemberRole } from '../../communication/contracts/vocab';
import { LessonService, type CardOptions } from '../lesson.service';
import type { CardLanguage } from '../lesson-card';

type Tx = Prisma.TransactionClient;

interface Wanted {
  actorId: string;
  actorKind: string;
  memberRole: string;
}

export interface GroupChatSyncResult {
  conversationId: string | null;
  created: boolean;
  added: string[];
  removed: string[];
  /** Call AFTER the transaction that ran `syncIn` has committed: evicts the removed members' live sockets. */
  finish(): Promise<void>;
}

/**
 * PD-94: the ONE chat of a lesson group (conversation type `class_group`).
 *
 * Members = the group's teacher, the parents (messaging contacts) of the families of its LIVE students, and its ONE
 * responsible supervisor (`lesson_group.supervisor_id`) as admin. Management reaches it through
 * chat.staff_conversation_standing, never through a member row. `sync` is idempotent: call it whenever a student joins or
 * leaves, the teacher or the supervisor changes, or a parent contact changes. A family with two children in the group stays
 * while one of them remains.
 */
@Injectable()
export class LessonGroupChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly outbox: OutboxService,
    private readonly lessons: LessonService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Optional() @Inject(REALTIME_REVOCATION) private readonly revocation: RealtimeRevocation = NO_REALTIME_REVOCATION,
  ) {}

  /** The group's live chat, or null. */
  async chatOf(groupId: string, db: Tx | PrismaService = this.prisma): Promise<Conversation | null> {
    return db.conversation.findFirst({
      where: { type: ConversationType.CLASS_GROUP, lessonGroupId: groupId, archivedAt: null },
    });
  }

  /**
   * Reconcile the chat with the group, in its own transaction (or the caller's, when `opts.tx` is given: then the caller
   * runs `result.finish()` after its commit). Creates the chat on first use; archives it when the group is closed.
   */
  async sync(groupId: string, opts: { tx?: Tx; by?: Actor | null } = {}): Promise<GroupChatSyncResult> {
    if (opts.tx) return this.syncIn(opts.tx, groupId, opts.by ?? null);
    let result!: GroupChatSyncResult;
    await this.prisma.$transaction(async (tx) => {
      result = await this.syncIn(tx, groupId, opts.by ?? null);
    });
    await result.finish();
    return result;
  }

  async syncIn(tx: Tx, groupId: string, by: Actor | null = null): Promise<GroupChatSyncResult> {
    const nothing = (conversationId: string | null): GroupChatSyncResult => ({
      conversationId, created: false, added: [], removed: [], finish: async () => undefined,
    });
    // One writer per group: two syncs of the same group queue here.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'class_group:' + groupId}, 0))`;
    const group = await tx.lessonGroup.findUnique({ where: { id: groupId } });
    if (!group) return nothing(null);
    let conv = await this.chatOf(groupId, tx);

    if (group.closedAt) {
      if (!conv) return nothing(null);
      await tx.conversation.update({ where: { id: conv.id }, data: { archivedAt: new Date() } });
      await this.conversations.postAnnouncement(tx, conv.id, 'group.archived', { reason: 'lesson_group_closed' });
      return nothing(conv.id);
    }

    const wanted = await this.wantedMembers(tx, group);
    let created = false;
    if (!conv) {
      conv = await tx.conversation.create({
        data: { organizationId: group.organizationId, type: ConversationType.CLASS_GROUP, lessonGroupId: group.id, title: group.name },
      });
      created = true;
    } else if (conv.title !== group.name) {
      conv = await tx.conversation.update({ where: { id: conv.id }, data: { title: group.name } });
    }

    const current = await tx.conversationMember.findMany({ where: { conversationId: conv.id, leftAt: null } });
    const currentIds = new Set(current.map((m) => m.actorId));
    // A member a seat holds (a standing seat, never `added` here) is not ours to remove.
    const seated = new Set(
      (
        await tx.$queryRaw<Array<{ member_id: string }>>`
          SELECT member_id::text AS member_id FROM chat.conversation_seat
           WHERE conversation_id = ${conv.id}::uuid AND left_at IS NULL AND member_id IS NOT NULL`
      ).map((r) => r.member_id),
    );
    const toAdd = [...wanted.values()].filter((w) => !currentIds.has(w.actorId));
    const toRemove = current.filter((m) => !wanted.has(m.actorId) && !seated.has(m.id));

    if (toRemove.length > 0) {
      await tx.conversationMember.updateMany({ where: { id: { in: toRemove.map((m) => m.id) } }, data: { leftAt: new Date() } });
    }
    if (toAdd.length > 0) {
      await tx.conversationMember.createMany({
        data: toAdd.map((m) => ({
          conversationId: conv!.id, actorId: m.actorId, actorKind: m.actorKind, memberRole: m.memberRole, addedBy: by?.actorId ?? null,
        })),
      });
    }
    const conversationId = conv.id;
    if (toAdd.length === 0 && toRemove.length === 0 && !created) return nothing(conversationId);

    await this.conversations.postAnnouncement(tx, conversationId, created ? 'group.created' : 'group.membership_changed', {
      group: group.name,
      added: toAdd.length,
      removed: toRemove.length,
    });
    await this.outbox.enqueue(tx, CommEvent.MEMBERSHIP_CHANGED, {
      conversationId,
      added: toAdd.map((m) => m.actorId),
      removed: toRemove.map((m) => m.actorId),
    });
    await this.audit.audit(tx, {
      actorId: by ? by.actorId : null,
      action: created ? 'class_group.created' : 'class_group.membership_synced',
      entity: 'conversation',
      entityId: conversationId,
      reason: 'the group chat follows its lesson group',
      after: { lessonGroupId: groupId, added: toAdd.length, removed: toRemove.length },
    });
    const removedIds = toRemove.map((m) => m.actorId);
    return {
      conversationId,
      created,
      added: toAdd.map((m) => m.actorId),
      removed: removedIds,
      finish: async () => {
        if (removedIds.length > 0) this.revocation.leaveConversation(removedIds, conversationId);
        await this.revocation.confirmRevoked();
      },
    };
  }

  /** Who the group's chat should hold right now, from the group's own rows. */
  private async wantedMembers(
    tx: Tx,
    group: { id: string; teacherId: string; supervisorId: string },
  ): Promise<Map<string, Wanted>> {
    const out = new Map<string, Wanted>();
    const [teacher, supervisor, contacts] = await Promise.all([
      tx.teacher.findUnique({ where: { id: group.teacherId }, select: { id: true, isActive: true } }),
      tx.staff.findUnique({ where: { id: group.supervisorId }, select: { id: true, isActive: true, leftAt: true } }),
      tx.$queryRaw<Array<{ id: string }>>`
        SELECT DISTINCT ct.id::text AS id
          FROM chat.lesson_group_member gm
          JOIN chat.learner l ON l.id = gm.learner_id AND l.purged_at IS NULL
          JOIN chat.contact ct ON ct.family_id = l.family_id AND ct.is_active AND ct.can_message AND ct.purged_at IS NULL
         WHERE gm.group_id = ${group.id}::uuid AND gm.left_on IS NULL`,
    ]);
    if (teacher?.isActive) out.set(teacher.id, { actorId: teacher.id, actorKind: ActorKind.TEACHER, memberRole: MemberRole.TEACHER });
    if (supervisor?.isActive && !supervisor.leftAt) {
      out.set(supervisor.id, { actorId: supervisor.id, actorKind: ActorKind.STAFF, memberRole: MemberRole.ADMIN });
    }
    // PD-94 (courses): the teachers of the course's other subjects and the other supervisors are in the chat too.
    const more = await tx.$queryRaw<Array<{ id: string; kind: string }>>`
      SELECT x.teacher_id::text AS id, 'teacher' AS kind FROM chat.lesson_group_subject x
        JOIN chat.teacher t ON t.id = x.teacher_id AND t.is_active AND t.left_at IS NULL
       WHERE x.group_id = ${group.id}::uuid AND x.removed_at IS NULL
      UNION
      SELECT x.staff_id::text, 'staff' FROM chat.lesson_group_supervisor x
        JOIN chat.staff s ON s.id = x.staff_id AND s.is_active AND s.left_at IS NULL
       WHERE x.group_id = ${group.id}::uuid AND x.removed_at IS NULL`;
    for (const m of more) {
      if (m.kind === 'teacher') out.set(m.id, { actorId: m.id, actorKind: ActorKind.TEACHER, memberRole: MemberRole.TEACHER });
      else out.set(m.id, { actorId: m.id, actorKind: ActorKind.STAFF, memberRole: MemberRole.ADMIN });
    }
    for (const c of contacts) out.set(c.id, { actorId: c.id, actorKind: ActorKind.CONTACT, memberRole: MemberRole.PARENT });
    return out;
  }

  /**
   * Post the group's lesson report ONCE into the group's chat, in the caller's transaction (the lessons builder calls this
   * when the teacher submits the group report). The existing `lesson_report` card, never a new kind; the payload carries no
   * price, absence or private note. Idempotent through `card.idempotencyKey`.
   */
  async postReport(
    tx: Tx,
    lesson: { id: string; groupId: string | null },
    card: { recorder: Actor | null; payload: Record<string, unknown>; lang: CardLanguage; idempotencyKey?: string },
  ): Promise<string | null> {
    if (!lesson.groupId) return null;
    const conv = (await this.chatOf(lesson.groupId, tx)) ?? (await this.syncIn(tx, lesson.groupId).then((r) => (r.conversationId ? tx.conversation.findUnique({ where: { id: r.conversationId } }) : null)));
    if (!conv) return null;
    const opts: CardOptions = { idempotencyKey: card.idempotencyKey ?? `group-report:${lesson.id}` };
    return this.lessons.postCardInto(tx, conv, lesson.id, card.recorder, CardKind.LESSON_REPORT, card.payload, card.lang, opts);
  }

  /** Any other card of a group lesson (postponed, cancelled, substitute...), into the group's chat; never carries a student's private data. */
  async postCard(
    tx: Tx,
    lesson: { id: string; groupId: string | null },
    kind: string,
    card: { recorder: Actor | null; payload: Record<string, unknown>; lang: CardLanguage; idempotencyKey?: string },
  ): Promise<string | null> {
    if (!lesson.groupId) return null;
    const conv = (await this.chatOf(lesson.groupId, tx)) ?? (await this.syncIn(tx, lesson.groupId).then((r) => (r.conversationId ? tx.conversation.findUnique({ where: { id: r.conversationId } }) : null)));
    if (!conv) return null;
    const opts: CardOptions = { ...(card.idempotencyKey ? { idempotencyKey: card.idempotencyKey } : {}) };
    return this.lessons.postCardInto(tx, conv, lesson.id, card.recorder, kind as never, card.payload, card.lang, opts);
  }
}
