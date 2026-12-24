import { Logger } from '@nestjs/common';
import type { Notification } from '@prisma/client';
import type { PrismaService } from '../../platform/prisma.service';
import { ACADEMY_ZONE, canonicalZone, zoneLabel } from '../../platform/time-zone';
import { displayedAsPrimary } from '../conversations/display-identity';
import {
  GENERIC_MESSAGE_PUSH,
  baseKey,
  composeCardPush,
  composeHeldPush,
  composeMessagePush,
  composeNoticePush,
  type PushText,
  type ZoneCtx,
} from './push-details';

/** Variables a delivery row carries for a held push: which chats, how many messages. */
interface HeldVars {
  held?: boolean;
  count?: number;
  chats?: Record<string, unknown>;
  lastSeq?: string | number | null;
}

/**
 * Reads, at SEND time, what a push's details need, and has `push-details.ts` write them.
 *
 * Nothing is stored on the delivery row: the sender's name and the message text are read when the push goes, so a message
 * deleted, hidden for the recipient, or moderated away in the meantime is NOT put on a lock screen (the generic Arabic line
 * goes instead). Any failure returns null: the caller then sends the plain Arabic template. A push never fails for details.
 */
export class PushDetailsService {
  private readonly log = new Logger(PushDetailsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** The details for a non-call push, or null for "send the plain template". */
  async compose(n: Notification, itemRefs: Record<string, unknown> | null): Promise<PushText | null> {
    try {
      const vars = (n.variables ?? {}) as Record<string, unknown>;
      if (n.eventType === 'message_published') return await this.messagePush(n, vars as HeldVars);
      if (n.eventType === 'mention' || n.eventType === 'mention_group' || n.ruleKey === 'mention' || n.ruleKey === 'mention_group') {
        return await this.mentionPush(n);
      }
      const zone = await this.zoneOf(n.recipientId);
      const key = baseKey(n.templateKey, n.eventType);
      const facts: Parameters<typeof composeNoticePush>[0] = { key, vars, zone };
      if (key.startsWith('task_')) {
        const taskId = typeof itemRefs?.taskId === 'string' ? itemRefs.taskId : null;
        facts.task = taskId ? await this.taskOf(taskId, n.recipientId) : null;
      } else if (key.startsWith('case_')) {
        const caseId = typeof itemRefs?.caseId === 'string' ? itemRefs.caseId : null;
        facts.caseTitle = caseId ? await this.caseTitle(caseId) : null;
      } else if (key === 'missed_call' || key === 'call_connection_lost') {
        Object.assign(facts, await this.callParty(n));
      }
      return composeNoticePush(facts);
    } catch (e) {
      this.log.warn(`push details not composed for ${n.eventType}: ${(e as Error).name}`);
      return null;
    }
  }

  // ------------------------------------------------------------------
  // Context
  // ------------------------------------------------------------------

  /** The recipient's own zone, else the academy's (named in the text, so it is never taken for their own clock). */
  async zoneOf(recipientId: string): Promise<ZoneCtx> {
    const own = await this.prisma.actorTimeZone.findUnique({ where: { actorId: recipientId }, select: { timeZone: true } });
    if (own) return { zone: own.timeZone, own: true, label: zoneLabel(own.timeZone, 'ar') };
    const row = await this.prisma.config.findUnique({ where: { key: 'schedule.timezone' } });
    const academy = canonicalZone(row?.value) ?? ACADEMY_ZONE;
    return { zone: academy, own: false, label: zoneLabel(academy, 'ar') };
  }

  private async nameOf(kind: string, id: string): Promise<string | null> {
    if (kind === 'staff') return (await this.prisma.staff.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
    if (kind === 'teacher') return (await this.prisma.teacher.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
    if (kind === 'contact') return (await this.prisma.contact.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
    return null;
  }

  /**
   * The sender as the RECIPIENT is shown them: a substitute who wrote as the covered supervisor is the supervisor, never the
   * substitute (PD-61, ADR-017) -- the same masking as the chat itself and the call card.
   */
  private async senderName(conversationId: string, m: { authorType: string; authorId: string | null; displayAuthorId: string | null }): Promise<string | null> {
    if (!m.authorId) return null;
    let shownId = m.displayAuthorId ?? m.authorId;
    let kind = m.authorType;
    if (kind === 'staff') {
      shownId = (await displayedAsPrimary(this.prisma, conversationId, [shownId])).get(shownId) ?? shownId;
    }
    if (kind !== 'staff' && kind !== 'teacher' && kind !== 'contact') return null;
    if (m.displayAuthorId) kind = 'staff';
    return this.nameOf(kind, shownId);
  }

  // ------------------------------------------------------------------
  // Messages
  // ------------------------------------------------------------------

  private async messagePush(n: Notification, vars: HeldVars): Promise<PushText | null> {
    // One push standing for several chats (held by quiet hours or the cap): counts only.
    if (vars.held === true) {
      const chats = Object.keys(vars.chats ?? {}).length;
      return composeHeldPush(Math.max(1, Number(vars.count ?? 1)), Math.max(1, chats));
    }
    if (!n.conversationId) return null;
    const firstId = n.dedupeKey.split(':')[1] ?? null;
    const first = firstId && /^[0-9a-f-]{36}$/i.test(firstId)
      ? await this.prisma.message.findUnique({ where: { id: firstId }, select: { seq: true, createdAt: true } })
      : null;
    // The newest message this push stands for (coalescing moves lastSeq up); else the one it was keyed on.
    const lastSeq = vars.lastSeq !== undefined && vars.lastSeq !== null ? BigInt(String(vars.lastSeq)) : null;
    const latest = lastSeq !== null
      ? await this.prisma.message.findFirst({ where: { conversationId: n.conversationId, seq: lastSeq }, include: { attachments: { take: 1, orderBy: { createdAt: 'asc' } }, card: true } })
      : firstId
        ? await this.prisma.message.findUnique({ where: { id: firstId }, include: { attachments: { take: 1, orderBy: { createdAt: 'asc' } }, card: true } })
        : null;
    if (!latest || !(await this.mayShow(latest, n.recipientId))) return GENERIC_MESSAGE_PUSH;

    if (latest.type === 'card' && latest.card) {
      const card = composeCardPush(latest.card.kind, (latest.card.payload ?? {}) as Record<string, unknown>, await this.zoneOf(n.recipientId));
      if (card) return card;
      return GENERIC_MESSAGE_PUSH;
    }

    const conv = await this.prisma.conversation.findUnique({ where: { id: n.conversationId }, select: { type: true, title: true } });
    const unread = first?.seq !== null && first?.seq !== undefined && latest.seq !== null
      ? Math.max(1, await this.prisma.message.count({
          where: { conversationId: n.conversationId, seq: { gte: first.seq, lte: latest.seq }, moderation: 'published', deletedAt: null, NOT: { authorId: n.recipientId } },
        }))
      : 1;
    const a = latest.attachments[0];
    return composeMessagePush({
      sender: await this.senderName(n.conversationId, latest),
      group: conv && conv.type !== 'direct' ? conv.title : null,
      message: { type: latest.type, body: latest.body, sticker: !!latest.stickerId, attachment: a ? { kind: a.kind, originalName: a.originalName, durationMs: a.durationMs } : null },
      unread,
    });
  }

  private async mentionPush(n: Notification): Promise<PushText | null> {
    const messageId = n.dedupeKey.split(':')[1];
    if (!messageId || !n.conversationId || !/^[0-9a-f-]{36}$/i.test(messageId)) return null;
    const m = await this.prisma.message.findUnique({ where: { id: messageId }, include: { attachments: { take: 1 } } });
    if (!m || !(await this.mayShow(m, n.recipientId))) return null;
    const conv = await this.prisma.conversation.findUnique({ where: { id: n.conversationId }, select: { type: true, title: true } });
    const a = m.attachments[0];
    return composeMessagePush({
      sender: await this.senderName(n.conversationId, m),
      group: conv && conv.type !== 'direct' ? conv.title : null,
      message: { type: m.type, body: m.body, sticker: !!m.stickerId, attachment: a ? { kind: a.kind, originalName: a.originalName, durationMs: a.durationMs } : null },
      unread: 1,
      mention: true,
    });
  }

  /** The content may be shown only while it is still a published, undeleted message this person can see. */
  private async mayShow(m: { id: string; moderation: string; deletedAt: Date | null; visibility: string; type: string }, recipientId: string): Promise<boolean> {
    if (m.deletedAt || m.moderation !== 'published' || m.visibility === 'internal' || m.type === 'system') return false;
    const hidden = await this.prisma.messageHiddenFor.findUnique({ where: { messageId_actorId: { messageId: m.id, actorId: recipientId } }, select: { messageId: true } });
    return !hidden;
  }

  // ------------------------------------------------------------------
  // Staff notices and calls
  // ------------------------------------------------------------------

  private async taskOf(taskId: string, recipientId: string): Promise<{ title: string | null } | null> {
    const rows = await this.prisma.$queryRaw<Array<{ title: string | null }>>`
      SELECT title FROM chat.work_task
       WHERE id = ${taskId}::uuid AND (assignee_staff_id = ${recipientId}::uuid OR assignee_teacher_id = ${recipientId}::uuid
          OR organization_id IN (SELECT organization_id FROM chat.staff WHERE id = ${recipientId}::uuid))`;
    return rows[0] ? { title: rows[0].title?.trim() || null } : null;
  }

  private async caseTitle(caseId: string): Promise<string | null> {
    const rows = await this.prisma.$queryRaw<Array<{ title: string }>>`SELECT title FROM chat.supervision_case WHERE id = ${caseId}::uuid`;
    return rows[0]?.title ?? null;
  }

  /** Who the call was with (or the group's name), from the recipient's side. */
  private async callParty(n: Notification): Promise<{ callParty?: string | null; callIsGroup?: boolean }> {
    const callId = n.dedupeKey.split(':')[1];
    if (!callId || !/^[0-9a-f-]{36}$/i.test(callId)) return {};
    const call = await this.prisma.call.findUnique({
      where: { id: callId },
      select: { type: true, conversationId: true, initiatorId: true, participants: { select: { actorId: true, actorKind: true } } },
    });
    if (!call) return {};
    if (call.type === 'group') {
      const conv = await this.prisma.conversation.findUnique({ where: { id: call.conversationId }, select: { title: true } });
      return { callParty: conv?.title ?? null, callIsGroup: true };
    }
    const other = n.eventType === 'call_connection_lost'
      ? call.participants.find((p) => p.actorId !== n.recipientId)
      : (call.participants.find((p) => p.actorId === call.initiatorId) ?? null);
    if (!other) return {};
    let kind = other.actorKind;
    let id = other.actorId;
    if (kind === 'staff') id = (await displayedAsPrimary(this.prisma, call.conversationId, [id])).get(id) ?? id;
    return { callParty: await this.nameOf(kind, id), callIsGroup: false };
  }
}
