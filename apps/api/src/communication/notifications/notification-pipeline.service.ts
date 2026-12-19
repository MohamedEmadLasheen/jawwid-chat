import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type Notification, type NotificationItem } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { AppConfigService } from '../../platform/app-config.service';
import { IDENTITY_SERVICE, REALTIME_PUBLISHER } from '../../platform/tokens';
import type { IdentityService } from '../../platform/identity.service';
import type { RealtimePublisher } from '../realtime/realtime.publisher';
import { CommEvent } from '../contracts/events';
import { ActorKind, NotificationStatus } from '../contracts/vocab';
import { NotificationService, type ScheduledDeliveryListener } from './notification.service';
import { QuietHoursService } from './quiet-hours.service';
import { suppressedByBlock, catalogEntry, severityOf, type ActionKind, type NotificationCategory } from './notification-catalog';
import { ACADEMY_ZONE } from '../../platform/time-zone';
import { blockedBy, hasBlocked, notHiddenByBlock } from '../../platform/blocks';
import { messageAudience } from '../outbox/message-audience';
import { recipientShowsNames } from './lock-screen-names';
import { capFreesAt, chatPushLimits, deferForQuiet, heldAdd, heldCount, heldKeep, heldRead, heldTemplate, type HeldChats } from './chat-push-policy';

/** One logical notification for one person. */
export interface EmitInput {
  /**
   * `${rule}:${subject}:${recipient}` -- the SAME key the delivery row has
   * always had (ReminderService.dedupeKey), so a producer moved onto the
   * pipeline converges on a row its old code already scheduled.
   */
  dedupeKey: string;
  ruleKey?: string | null;
  eventType: string;
  /** The push (lock-screen) template. */
  templateKey: string;
  recipientId: string;
  locale?: string;
  channel?: string;
  priority?: string;
  respectQuietHours?: boolean;
  /** false: a Center entry only, never a push (push_state 'none'). Default true. */
  push?: boolean;
  familyId?: string | null;
  conversationId?: string | null;
  subject?: { type: string; id: string } | null;
  /** Ids only: learnerId, lessonId, instalmentId, conversationId... */
  refs?: Record<string, string | null | undefined>;
  /** Rendered into the push AND the Center; the push template decides what it shows. */
  variables?: Record<string, unknown>;
  /** The intended moment. The Center shows it then; quiet hours may push it later. */
  scheduledAt: Date;
  /**
   * PD-47 PR-4: the entry asks its recipient to act on a task (the Center's
   * Action tab): who must act, by when, and where it stands. The Center mirrors
   * the task; the Tasks page is the truth.
   */
  task?: { ownerId: string; dueAt: Date | null; status: 'open' | 'escalated' } | null;
  basis?: string | null;
  /**
   * A delivery a lifecycle change cancelled (a teacher transfer clears a
   * lesson's reminders and the sweep schedules them again) is revived rather
   * than left cancelled under its never-reusable key.
   */
  reviveCancelled?: boolean;
  /** PD-57: who the entry is from, when a person (a block may suppress it; see emit). */
  author?: string | null;
  /** PD-72: the button this entry carries when it is chosen per send (an announcement's link kind), over the catalog's. */
  actionKind?: ActionKind | null;
}

export interface MessageEmitInput {
  conversationId: string;
  messageId: string;
  seq: bigint | null;
  recipientId: string;
  locale: string;
  muted: boolean;
  now?: Date;
}

const DAY_MS = 86_400_000;

/** Delivery rows the Center never adopts: messages have their own entries; a ringing call is live, not a record. */
const LIVE_ONLY_EVENTS = ['message_published', 'call_started', 'group_call_started'];

/**
 * PD-34: the notification pipeline.
 *
 *   domain fact -> rule (chat.notification_rule + notification-catalog.ts)
 *     -> chat.notification_item (what the person's Notification Center shows)
 *     -> chat.notification delivery rows (push today) via NotificationService
 *     -> quiet hours, preferences, rate limits, message coalescing
 *
 * NotificationService stays the only path to a push transport, and its
 * dispatcher is untouched: every call push still goes the way W8-W1 closed it.
 * The pipeline decides WHETHER and WHEN a delivery row exists; the dispatcher
 * sends what is due.
 *
 * Everything here is idempotent on the dedupe key and is a side effect: a
 * failure is logged by the caller and never undoes the change that caused it.
 */
@Injectable()
export class NotificationPipeline implements ScheduledDeliveryListener {
  private readonly log = new Logger(NotificationPipeline.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly quietHours: QuietHoursService,
    private readonly config: AppConfigService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(REALTIME_PUBLISHER) private readonly realtime: RealtimePublisher,
  ) {
    // ADMIN-011: a producer not on the pipeline still gets its Center entry at once.
    this.notifications.onScheduled(this);
  }

  // ------------------------------------------------------------------
  // Emit
  // ------------------------------------------------------------------

  /** Creates (or finds) the item and, when the person should be pushed, its delivery. Returns the item id. */
  async emit(input: EmitInput): Promise<string | null> {
    // PD-57 (roadmap §6.2, D-6 exception 3): nothing from a person the recipient
    // blocked -- except the lesson, schedule and administrative kinds
    // (notification-catalog.ts BLOCK_EXEMPT_CATEGORIES), which always go.
    if (input.author && suppressedByBlock(input.ruleKey, input.eventType) && (await hasBlocked(this.prisma, input.recipientId, input.author))) {
      return null;
    }
    const organizationId = await this.organizationFor(input.recipientId, input.conversationId);
    if (!organizationId) {
      this.log.error(`notification ${input.ruleKey ?? input.eventType} refused: recipient not placeable in an organization`);
      return null;
    }
    const entry = catalogEntry(input.ruleKey, input.eventType);
    const severity = severityOf(input.priority);
    const pushState = input.push === false ? 'none' : await this.pushDecision(input.recipientId, entry.category, severity, input.scheduledAt);

    const item = await this.upsertItem({
      organizationId,
      dedupeKey: input.dedupeKey,
      recipientId: input.recipientId,
      ruleKey: input.ruleKey ?? null,
      ruleVersion: entry.version,
      eventType: input.eventType,
      category: entry.category,
      severity,
      basis: input.basis ?? null,
      subjectType: input.subject?.type ?? null,
      subjectId: input.subject?.id ?? null,
      refs: compact({ ...input.refs, conversationId: input.conversationId ?? input.refs?.conversationId }),
      action: (input.actionKind ?? entry.action) ? { kind: (input.actionKind ?? entry.action) as ActionKind, ...compact({ ...input.refs, conversationId: input.conversationId ?? input.refs?.conversationId }) } : null,
      templateKey: entry.inbox,
      locale: input.locale === 'en' ? 'en' : 'ar',
      variables: input.variables ?? {},
      pushState,
      visibleAt: input.scheduledAt,
      ...(input.task
        ? { requiresAction: true, ownerId: input.task.ownerId, dueAt: input.task.dueAt, taskStatus: input.task.status }
        : {}),
    }, input.reviveCancelled ?? false);
    if (!item) return null;

    if (pushState === 'scheduled') {
      const pushAt = await this.quietHours.adjustWithDefault(
        input.recipientId,
        input.scheduledAt,
        input.respectQuietHours ?? true,
        await this.quietDefaults(),
      );
      const named = entry.namedPush && (await this.showsNames(input.recipientId));
      const deliveryId = await this.notifications.schedule({
        dedupeKey: input.dedupeKey,
        ruleKey: input.ruleKey ?? null,
        templateKey: named ? (entry.namedPush as string) : input.templateKey,
        eventType: input.eventType,
        recipientId: input.recipientId,
        locale: input.locale,
        channel: input.channel,
        priority: input.priority,
        familyId: input.familyId ?? null,
        conversationId: input.conversationId ?? null,
        variables: input.variables,
        scheduledAt: pushAt,
        // Already applied above, with the academy default for someone who never chose.
        respectQuietHours: false,
        entryWritten: true,
      });
      if (deliveryId) await this.link(deliveryId, item.id, input.reviveCancelled ?? false, pushAt);
    }
    return item.id;
  }

  /** One recipient; see messagePublishedMany. */
  async messagePublished(input: MessageEmitInput): Promise<void> {
    await this.messagePublishedMany({
      conversationId: input.conversationId,
      messageId: input.messageId,
      seq: input.seq,
      recipients: [{ actorId: input.recipientId, muted: input.muted }],
      now: input.now,
    });
  }

  /**
   * A message was published, to everyone in its audience at once.
   *
   * The Center keeps ONE unread entry per person per conversation; its count
   * grows. The push is coalesced:
   *
   *   - a push for this chat is still waiting      -> nothing new, it goes as one
   *   - the person is reading this chat right now  -> a short delay, cancelled if they read it
   *   - a push went out for this chat a moment ago -> one trailing push after the window
   *   - otherwise                                   -> now
   *
   * Everything that is the same for every recipient (the conversation, the
   * rule, config) and everything that can be read for all of them in one query
   * (who they are, preferences, recent push counts, read state, quiet hours) is
   * read ONCE. What remains per person is two writes: an atomic upsert of the
   * entry, and the push decided under a per-(person, chat) advisory lock, so two
   * workers draining at once can neither double-count nor double-push.
   *
   * The delivery keeps the key it always had, `new_message:<message>:<actor>`,
   * and records the newest seq it stands for (variables.lastSeq) so a read of
   * seq N withdraws only what N covers.
   */
  async messagePublishedMany(input: {
    conversationId: string;
    messageId: string;
    seq: bigint | null;
    recipients: Array<{ actorId: string; muted: boolean }>;
    now?: Date;
  }): Promise<void> {
    const now = input.now ?? new Date();
    if (input.recipients.length === 0) return;
    const seq = input.seq === null ? null : input.seq.toString();

    const conv = await this.prisma.conversation.findUnique({ where: { id: input.conversationId }, select: { organizationId: true, type: true } });
    if (!conv) return;
    const ids = [...new Set(input.recipients.map((r) => r.actorId))];
    const actors = await this.liveActors(ids);
    const rule = await this.prisma.notificationRule.findUnique({ where: { key: 'new_message' } });
    const ruleOn = !rule || rule.enabled;
    const decisions = await this.pushDecisions(ids, 'conversation', 'normal', now);
    const states = new Map(
      (await this.prisma.conversationParticipantState.findMany({
        where: { conversationId: input.conversationId, actorId: { in: ids } },
        select: { actorId: true, lastReadSeq: true, updatedAt: true },
      })).map((x) => [x.actorId, x]),
    );
    const graceMs = Number(await this.config.get('notification.message_reading_grace_seconds')) * 1000;
    // PD-34 amendment (owner, 2026-10-27): chat pushes take quiet hours ON by
    // default and a rolling-hour cap whose excess is HELD into one summary,
    // never dropped. This path only; nothing else reads these two keys.
    const quiet = await this.quietWindows(ids, await this.chatQuietDefaults());
    // A person-to-person chat notifies promptly (owner, 2026-12-12): a few seconds of grouping and no hourly cap.
    const { windowMs, capPerHour } = chatPushLimits(conv.type, {
      windowSeconds: Number(await this.config.get('notification.message_coalesce_seconds')),
      capPerHour: Number(await this.config.get('notification.chat.pushes_per_hour')),
      promptWindowSeconds: Number(await this.config.get('notification.chat.prompt_coalesce_seconds')),
      promptCapPerHour: Number(await this.config.get('notification.chat.prompt_pushes_per_hour')),
    });
    const groupKey = `conversation:${input.conversationId}`;

    for (const r of input.recipients) {
      const actor = actors.get(r.actorId);
      // RT-031: never across a tenant boundary; a deactivated actor gets nothing.
      if (!actor || actor.organizationId !== conv.organizationId) continue;
      const pushState = r.muted ? 'muted' : (decisions.get(r.actorId) ?? 'scheduled');
      const dedupeKey = `new_message:${input.messageId}:${r.actorId}`;
      const itemId = await this.upsertMessageItem({
        organizationId: conv.organizationId,
        dedupeKey,
        recipientId: r.actorId,
        conversationId: input.conversationId,
        groupKey,
        messageId: input.messageId,
        locale: actor.locale === 'en' ? 'en' : 'ar',
        seq,
        pushState,
        now,
      });
      // null: this message was already counted (a replayed outbox row).
      if (!itemId || pushState !== 'scheduled' || !ruleOn) continue;

      const state = states.get(r.actorId);
      const reading = input.seq !== null && state !== undefined
        && now.getTime() - state.updatedAt.getTime() < 60_000 && state.lastReadSeq >= input.seq - BigInt(1);
      await this.prisma.$transaction(async (tx) => {
        // One person's chat pushes are decided one at a time, across all their
        // chats, so two workers can neither double-push nor split a summary.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${r.actorId}::text || ':chat'))`;

        // 1. A HELD push (quiet hours or the cap) takes every chat message that
        //    follows, from any chat: one combined push when it goes, not a burst.
        const held = await tx.notification.findFirst({
          where: { recipientId: r.actorId, eventType: 'message_published', status: NotificationStatus.SCHEDULED, variables: { path: ['held'], equals: true } },
          select: { id: true, variables: true },
        });
        if (held) {
          const v = (held.variables ?? {}) as Record<string, unknown>;
          const chats = heldAdd((v.chats ?? {}) as HeldChats, input.conversationId, seq);
          // Only while it is still waiting: the dispatcher may have claimed it
          // a moment ago (review P2-4). Then this message gets a push of its own.
          const folded = await tx.notification.updateMany({
            where: { id: held.id, status: NotificationStatus.SCHEDULED },
            data: {
              templateKey: heldTemplate(chats),
              variables: { ...v, chats, count: heldCount(chats) } as Prisma.InputJsonValue,
            },
          });
          if (folded.count === 1) return;
        }

        // 2. A push for this chat still waiting (coalescing, the reading grace)
        //    goes as one; it now stands for this message too -- if it is still waiting.
        const pending = await tx.notification.findFirst({
          where: { recipientId: r.actorId, conversationId: input.conversationId, eventType: 'message_published', status: NotificationStatus.SCHEDULED },
          select: { id: true, variables: true },
        });
        if (pending) {
          const folded = await tx.notification.updateMany({
            where: { id: pending.id, status: NotificationStatus.SCHEDULED },
            data: { variables: { ...((pending.variables ?? {}) as Record<string, unknown>), lastSeq: maxSeq((pending.variables as Record<string, unknown> | null)?.lastSeq, seq) } as Prisma.InputJsonValue },
          });
          if (folded.count === 1) return;
        }

        // 3. When it may go: the reading grace or the coalescing window, then
        //    the cap (the excess waits for the window to free up), then quiet
        //    hours (anything that would land in them waits for their end).
        let at = now;
        if (reading) at = new Date(now.getTime() + graceMs);
        else {
          const last = await tx.notification.findFirst({
            where: { recipientId: r.actorId, conversationId: input.conversationId, eventType: 'message_published', status: { not: NotificationStatus.CANCELLED } },
            orderBy: { createdAt: 'desc' },
            select: { scheduledAt: true, sentAt: true },
          });
          const lastAt = last ? (last.sentAt ?? last.scheduledAt) : null;
          if (lastAt && now.getTime() - lastAt.getTime() < windowMs) at = new Date(lastAt.getTime() + windowMs);
        }
        // Every chat push in the hour counts, a summary once it has gone included
        // (review P1-2: the owner's 6 is 6; a summary goes exactly when a slot
        // frees, so it fits). created_at bounds the scan: a held push is at most
        // a night plus an hour old when it goes. Measured from the EARLIER of
        // `at` and the database clock, so a push decided for later (or a test
        // on a fixed calendar) never excludes rows written now.
        const counted = await tx.$queryRaw<Array<{ t: Date }>>`
          SELECT coalesce(sent_at, scheduled_at) AS t FROM chat.notification
           WHERE recipient_id = ${r.actorId}::uuid AND event_type = 'message_published' AND status <> 'cancelled'
             AND created_at > least(${at}::timestamptz, now()) - interval '26 hours'
             AND coalesce(sent_at, scheduled_at) > ${new Date(at.getTime() - 3_600_000)}
             AND coalesce(sent_at, scheduled_at) <= ${at}`;
        const frees = capFreesAt(at, counted.map((c) => c.t), capPerHour);
        const capSummary = frees !== null;
        if (frees && frees > at) at = frees;
        const pushAt = (rule?.respectQuietHours ?? true) ? deferForQuiet(at, quiet.get(r.actorId)) : at;
        const isHeld = capSummary || pushAt.getTime() > at.getTime();
        const chats = heldAdd({}, input.conversationId, seq);
        await tx.notification.createMany({
          data: [{
            organizationId: conv.organizationId,
            dedupeKey,
            ruleKey: 'new_message',
            templateKey: rule?.templateKey ?? 'new_message',
            eventType: 'message_published',
            recipientId: r.actorId,
            locale: actor.locale === 'en' ? 'en' : 'ar',
            channel: rule?.channel ?? 'push',
            priority: rule?.priority ?? 'normal',
            conversationId: input.conversationId,
            // Push privacy (owner decision 2026-10-14): no sender, no preview --
            // only which messages it stands for, for the read and audience checks.
            // `notBefore`: the earliest it may go (the cap), for re-evaluation
            // when the person's settings or zone change (review P2-6).
            variables: (isHeld
              ? { lastSeq: seq, held: true, capSummary, notBefore: at.toISOString(), chats, count: heldCount(chats) }
              : { lastSeq: seq }) as Prisma.InputJsonValue,
            status: NotificationStatus.SCHEDULED,
            scheduledAt: pushAt,
            // A held push stands for several chats, so it is tied to none of
            // their Center entries (review P2-7): each chat's entry stands alone.
            itemId: isHeld ? null : itemId,
          }],
          skipDuplicates: true,
        });
      });
    }
  }

  /**
   * The person's open entry for this chat, and whether THIS message is new to
   * it. Safe under concurrent workers and in any commit order:
   *
   *   1. the open entry is created or found in one statement (unique open
   *      group_key); lastSeq only ever moves up (max), for the read rule;
   *   2. the message is recorded against the entry (primary key item+message);
   *      only a first recording counts it, so a replay -- however late, and
   *      whatever its seq -- adds nothing, and no message is mistaken for one.
   *
   * Returns the entry id, or null when this message was already counted.
   */
  private async upsertMessageItem(x: {
    organizationId: string;
    dedupeKey: string;
    recipientId: string;
    conversationId: string;
    groupKey: string;
    messageId: string;
    locale: 'ar' | 'en';
    seq: string | null;
    pushState: string;
    now: Date;
  }): Promise<string | null> {
    const refs = JSON.stringify({ conversationId: x.conversationId });
    const action = JSON.stringify({ kind: 'open_conversation', conversationId: x.conversationId });
    const variables = JSON.stringify({ count: 1, lastSeq: x.seq });
    try {
      return await this.prisma.$transaction(async (tx) => {
        const [entry] = await tx.$queryRaw<Array<{ id: string; created: boolean }>>`
          INSERT INTO chat.notification_item
            (organization_id, dedupe_key, recipient_id, rule_key, rule_version, event_type, category, severity, basis,
             subject_type, subject_id, refs, action, group_key, template_key, locale, variables, push_state, visible_at)
          VALUES
            (${x.organizationId}::uuid, ${x.dedupeKey}, ${x.recipientId}::uuid, 'new_message',
             ${catalogEntry('new_message', 'message_published').version}, 'message_published', 'conversation', 'normal', 'member',
             'conversation', ${x.conversationId}, ${refs}::jsonb, ${action}::jsonb, ${x.groupKey}, 'inbox.new_messages',
             ${x.locale}, ${variables}::jsonb, ${x.pushState}, ${x.now})
          ON CONFLICT (recipient_id, group_key) WHERE group_key IS NOT NULL AND read_at IS NULL AND cancelled_at IS NULL
          DO UPDATE SET
            variables = chat.notification_item.variables || jsonb_build_object('lastSeq',
              CASE WHEN (EXCLUDED.variables ->> 'lastSeq') IS NULL THEN chat.notification_item.variables -> 'lastSeq'
                   WHEN (chat.notification_item.variables ->> 'lastSeq') IS NULL
                     OR (EXCLUDED.variables ->> 'lastSeq')::numeric > (chat.notification_item.variables ->> 'lastSeq')::numeric
                   THEN EXCLUDED.variables -> 'lastSeq'
                   ELSE chat.notification_item.variables -> 'lastSeq' END),
            updated_at = now()
          RETURNING id::text AS id, (xmax = 0) AS created`;
        if (!entry) return null;
        const recorded = await tx.$executeRaw`
          INSERT INTO chat.notification_item_message (item_id, message_id)
          VALUES (${entry.id}::uuid, ${x.messageId}::uuid)
          ON CONFLICT DO NOTHING`;
        if (recorded === 0) return null; // this message was already counted
        if (!entry.created) {
          await tx.$executeRaw`
            UPDATE chat.notification_item
               SET item_count = item_count + 1,
                   variables = variables || jsonb_build_object('count', item_count + 1),
                   visible_at = ${x.now}, announced_at = NULL, updated_at = now()
             WHERE id = ${entry.id}::uuid`;
        }
        return entry.id;
      });
    } catch (e) {
      // The same message replayed after its entry was read: dedupe_key already
      // taken. Already counted; nothing to do.
      if (/23505|unique/i.test(String((e as Error).message))) return null;
      throw e;
    }
  }


  // ------------------------------------------------------------------
  // Cancel and read
  // ------------------------------------------------------------------

  /**
   * The reason is gone (a lesson cancelled, an instalment paid): withdraw what
   * has not been sent or shown yet. Already-shown entries stay as history.
   */
  async cancelSubject(subjectId: string, reason: string, db: Pick<PrismaService, 'notificationItem'> = this.prisma): Promise<number> {
    const result = await db.notificationItem.updateMany({
      where: { subjectId, cancelledAt: null, visibleAt: { gt: new Date() } },
      data: { cancelledAt: new Date(), cancelReason: reason },
    });
    return result.count;
  }

  /**
   * PD-47 PR-4: a task left these people (done, removed, or handed to someone
   * else): their entries about it no longer ask anything of them. Marked acted,
   * with where the task went; the entries stay as history. `keep` is the person
   * it is still with, whose entries stand; `only` narrows it to some kinds of
   * entry (a decision taken settles the deciders' "decision waiting"; a new due
   * date settles the old "overdue").
   */
  async taskLeft(taskId: string, status: 'done' | 'cancelled', keep: string | null = null, only?: readonly string[]): Promise<number> {
    const result = await this.prisma.notificationItem.updateMany({
      where: {
        subjectType: 'task', subjectId: taskId, actedAt: null,
        ...(keep ? { recipientId: { not: keep } } : {}),
        ...(only ? { eventType: { in: [...only] } } : {}),
      },
      data: { actedAt: new Date(), taskStatus: status },
    });
    return result.count;
  }

  /**
   * The person read a conversation (on any device): its waiting push is
   * withdrawn, its Center entry is read, and their other devices are told.
   */
  async conversationRead(conversationId: string, actorId: string, lastReadSeq: bigint): Promise<void> {
    // Only what the read covers: a push or an entry that also stands for a
    // later message (variables.lastSeq > the read) stays. A row with no seq
    // (written before PD-34 kept one) is covered by any read. A mention push
    // waiting out quiet hours is withdrawn by the read too (review P2-10).
    const seq = lastReadSeq.toString();
    await this.prisma.$executeRaw`
      UPDATE chat.notification SET status = 'cancelled', failure_code = 'READ'
       WHERE recipient_id = ${actorId}::uuid AND conversation_id = ${conversationId}::uuid
         AND event_type IN ('message_published', 'mention_created') AND status = 'scheduled'
         AND coalesce((variables ->> 'held')::boolean, false) = false
         AND coalesce((variables ->> 'lastSeq')::numeric, 0) <= ${seq}::numeric`;
    // A held push (quiet hours or the cap) loses what the read covers; it is
    // withdrawn only once nothing it stands for is still unread.
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${actorId}::text || ':chat'))`;
      const held = await tx.notification.findMany({
        where: { recipientId: actorId, eventType: 'message_published', status: NotificationStatus.SCHEDULED, variables: { path: ['held'], equals: true } },
        select: { id: true, conversationId: true, variables: true },
      });
      for (const h of held) {
        const v = (h.variables ?? {}) as Record<string, unknown>;
        const before = (v.chats ?? {}) as HeldChats;
        if (!before[conversationId]) continue;
        await this.reshapeHeld(tx, h, v, heldRead(before, conversationId, lastReadSeq), 'READ');
      }
    });
    const read = await this.prisma.$executeRaw`
      UPDATE chat.notification_item SET read_at = now(), updated_at = now()
       WHERE recipient_id = ${actorId}::uuid AND read_at IS NULL
         AND (group_key = ${`conversation:${conversationId}`}
              OR (event_type = 'mention_created' AND refs ->> 'conversationId' = ${conversationId}))
         AND coalesce((variables ->> 'lastSeq')::numeric, 0) <= ${seq}::numeric`;
    await this.tell(() => this.realtime.toUsers([actorId], CommEvent.CONVERSATION_READ, {
      conversationId,
      actorId,
      lastReadSeq: lastReadSeq.toString(),
    }));
    if (read > 0) await this.announceTo(actorId);
  }

  // ------------------------------------------------------------------
  // Worker passes
  // ------------------------------------------------------------------

  /**
   * PD-34 review P1: a chat push is re-authorized just before it can be sent.
   *
   * Coalescing, the reading grace and quiet hours defer message pushes -- by
   * seconds, or by a night. In that time a member may be removed or a seat may
   * stop holding (PD-35 P2-3). Leaving a conversation or closing a seat cancels
   * the waiting push by trigger; this covers everything else (a seat whose
   * access lapsed before the sweep ends it, a cover that ended). Run by the
   * worker immediately before NotificationService.dispatchDue, over every chat
   * push that will be due within `horizonMs`, against the SAME audience rule
   * the fan-out used (message-audience.ts). The dispatcher itself is unchanged.
   * PD-57: and while it still stands for an unread message no block of the
   * recipient's hides (else cancelled, failure BLOCKED); a mention by someone the
   * target has since blocked likewise.
   */
  async guardDueMessages(now = new Date(), horizonMs = 5_000, batch = 1_000): Promise<number> {
    const due = await this.prisma.notification.findMany({
      where: {
        status: NotificationStatus.SCHEDULED,
        eventType: { in: ['message_published', 'mention_created'] },
        scheduledAt: { lte: new Date(now.getTime() + horizonMs) },
        conversationId: { not: null },
      },
      select: { id: true, recipientId: true, conversationId: true, eventType: true, variables: true },
      take: batch,
    });
    const drop: string[] = [];
    const closed: string[] = [];
    const blockedOut: string[] = [];
    const audiences = new Map<string, Set<string>>();
    // PD-57 (ENG-03): a push queued before a block goes only while it still stands
    // for something the recipient may see -- an unread message there that no block
    // of theirs hides. Someone who blocked nobody costs one cached read.
    const blocks = new Map<string, ReadonlySet<string>>();
    const visibleUnread = async (recipientId: string, conversationId: string): Promise<boolean> => {
      if (!blocks.has(recipientId)) blocks.set(recipientId, await blockedBy(this.prisma, recipientId));
      const blocked = blocks.get(recipientId) as ReadonlySet<string>;
      if (blocked.size === 0) return true;
      return (await this.prisma.message.count({
        where: {
          conversationId,
          deletedForAll: false,
          hiddenFor: { none: { actorId: recipientId } },
          receipts: { some: { actorId: recipientId, state: { in: ['sent', 'delivered'] } } },
          ...notHiddenByBlock(blocked),
        },
        take: 1,
      })) > 0;
    };
    const audienceOf = async (conversationId: string) => {
      if (!audiences.has(conversationId)) audiences.set(conversationId, new Set(await messageAudience(this.prisma, conversationId, null)));
      return audiences.get(conversationId) as Set<string>;
    };
    for (const r of due) {
      const v = (r.variables ?? {}) as Record<string, unknown>;
      if (r.eventType === 'mention_created') {
        // Review P2-10: a mention waiting out quiet hours goes only while the
        // mention still stands -- not once it was answered, dismissed, expired,
        // voided or taken back. (One the target can no longer hear because
        // they left is withdrawn by the leave trigger.)
        if (typeof v.mentionId === 'string') {
          const m = await this.prisma.messageMention.findUnique({ where: { id: v.mentionId }, select: { state: true } });
          if (!m || (m.state !== 'notified' && m.state !== 'pending')) closed.push(r.id);
          // PD-57: a mention by someone the target has since blocked is not sent.
          else {
            const by = await this.prisma.messageMention.findUnique({ where: { id: v.mentionId }, select: { mentionedBy: true } });
            if (by && (await hasBlocked(this.prisma, r.recipientId, by.mentionedBy))) blockedOut.push(r.id);
          }
        }
        continue;
      }
      if (v.held === true) {
        // A held push answers for every chat it stands for, each re-checked --
        // against what it stands for NOW, re-read under the person's lock, so a
        // chat folded in since the scan is neither lost nor wrongly withdrawn
        // (review P2-3).
        await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${r.recipientId}::text || ':chat'))`;
          const fresh = await tx.notification.findFirst({
            where: { id: r.id, status: NotificationStatus.SCHEDULED },
            select: { id: true, conversationId: true, variables: true },
          });
          if (!fresh) return;
          const fv = (fresh.variables ?? {}) as Record<string, unknown>;
          const before = (fv.chats ?? {}) as HeldChats;
          const keep: Record<string, boolean> = {};
          for (const id of Object.keys(before)) keep[id] = (await audienceOf(id)).has(r.recipientId) && (await visibleUnread(r.recipientId, id));
          const after = heldKeep(before, (id) => keep[id] === true);
          if (Object.keys(after).length !== Object.keys(before).length) await this.reshapeHeld(tx, fresh, fv, after, 'AUDIENCE');
        });
        continue;
      }
      if (!(await audienceOf(r.conversationId as string)).has(r.recipientId)) drop.push(r.id);
      else if (!(await visibleUnread(r.recipientId, r.conversationId as string))) blockedOut.push(r.id);
    }
    const dropped = drop.length === 0 ? 0 : (await this.prisma.notification.updateMany({
      where: { id: { in: drop }, status: NotificationStatus.SCHEDULED },
      data: { status: NotificationStatus.CANCELLED, failureCode: 'AUDIENCE' },
    })).count;
    const ended = closed.length === 0 ? 0 : (await this.prisma.notification.updateMany({
      where: { id: { in: closed }, status: NotificationStatus.SCHEDULED },
      data: { status: NotificationStatus.CANCELLED, failureCode: 'MENTION_CLOSED' },
    })).count;
    const blockedDropped = blockedOut.length === 0 ? 0 : (await this.prisma.notification.updateMany({
      where: { id: { in: blockedOut }, status: NotificationStatus.SCHEDULED },
      data: { status: NotificationStatus.CANCELLED, failureCode: 'BLOCKED' },
    })).count;
    return dropped + ended + blockedDropped;
  }

  /**
   * Review P2-6: a push held for later follows the person's settings as they
   * are NOW, not as they were when it was held. Quiet hours switched off, a
   * new window, a new zone (PD-22): it goes at the new right time (now, if
   * nothing holds it any more). Chat pushes switched off: it is withdrawn
   * (OPTED_OUT). Covers held chat pushes and mention pushes waiting out quiet
   * hours. Run by the worker every minute, and at once for a person who
   * changes their notification settings.
   */
  async reevaluateHeld(now = new Date(), actorId?: string, batch = 1_000): Promise<number> {
    const rows = await this.prisma.notification.findMany({
      where: {
        status: NotificationStatus.SCHEDULED,
        eventType: { in: ['message_published', 'mention_created'] },
        scheduledAt: { gt: now },
        ...(actorId ? { recipientId: actorId } : {}),
        OR: [{ variables: { path: ['held'], equals: true } }, { variables: { path: ['quietDeferred'], equals: true } }],
      },
      select: { id: true, recipientId: true, eventType: true, scheduledAt: true, variables: true },
      take: batch,
    });
    if (rows.length === 0) return 0;
    const ids = [...new Set(rows.map((r) => r.recipientId))];
    const windows = await this.quietWindows(ids, await this.chatQuietDefaults());
    const off = new Set(
      (await this.prisma.notificationPreference.findMany({
        where: { actorId: { in: ids }, category: 'conversation', channel: 'push', enabled: false },
        select: { actorId: true },
      })).map((p) => p.actorId),
    );
    let changed = 0;
    for (const r of rows) {
      const v = (r.variables ?? {}) as Record<string, unknown>;
      if (off.has(r.recipientId)) {
        changed += (await this.prisma.notification.updateMany({
          where: { id: r.id, status: NotificationStatus.SCHEDULED },
          data: { status: NotificationStatus.CANCELLED, failureCode: 'OPTED_OUT' },
        })).count;
        continue;
      }
      const notBefore = typeof v.notBefore === 'string' ? new Date(v.notBefore) : now;
      const earliest = notBefore.getTime() > now.getTime() ? notBefore : now;
      const want = deferForQuiet(earliest, windows.get(r.recipientId));
      if (want.getTime() === r.scheduledAt.getTime()) continue;
      changed += (await this.prisma.notification.updateMany({
        where: { id: r.id, status: NotificationStatus.SCHEDULED },
        data: { scheduledAt: want },
      })).count;
    }
    return changed;
  }

  /** Tells each person whose Center gained a visible entry. Returns the people told. */
  async announceDue(now = new Date(), batch = 500): Promise<number> {
    const due = await this.prisma.notificationItem.findMany({
      where: { announcedAt: null, cancelledAt: null, visibleAt: { lte: now } },
      select: { id: true, recipientId: true },
      orderBy: { visibleAt: 'asc' },
      take: batch,
    });
    if (due.length === 0) return 0;
    await this.prisma.notificationItem.updateMany({
      where: { id: { in: due.map((d) => d.id) }, announcedAt: null },
      data: { announcedAt: now },
    });
    const people = [...new Set(due.map((d) => d.recipientId))];
    for (const p of people) await this.announceTo(p);
    return people.length;
  }

  /**
   * ADMIN-011: a delivery row a producer not yet on the pipeline (stories,
   * payment received / rejected, PD-30, cover and onboarding notices) just
   * scheduled becomes its Center entry NOW, whatever its push does after --
   * every parent without a device token used to see it only once five retries
   * had failed, about 15 minutes late. A row scheduled for later (a reminder)
   * is left to adoptLegacy once it is due: until then it may yet be cancelled.
   */
  async scheduled(deliveryId: string, intendedAt: Date): Promise<void> {
    const now = new Date();
    if (intendedAt.getTime() > now.getTime()) return;
    const n = await this.prisma.notification.findUnique({ where: { id: deliveryId } });
    if (!n || n.itemId || LIVE_ONLY_EVENTS.includes(n.eventType) || n.status === NotificationStatus.CANCELLED) return;
    // Announced by announceDue on the worker's next tick, as every entry is.
    await this.adoptRow(n, intendedAt);
  }

  /**
   * The backstop for scheduled(): adopts delivery rows written by producers
   * not yet on the pipeline (calls, stories, payment received / rejected,
   * PD-30) into Center entries once they are due -- sent, failed, or waiting
   * on a retry after a failed push (however far the retry moved it) -- so the
   * Center is complete without editing their code. A row not yet due is left
   * alone: it may yet be cancelled.
   */
  async adoptLegacy(now = new Date(), batch = 200): Promise<number> {
    const since = new Date(now.getTime() - 2 * DAY_MS);
    const rows = await this.prisma.notification.findMany({
      where: {
        itemId: null,
        eventType: { notIn: LIVE_ONLY_EVENTS },
        OR: [
          {
            scheduledAt: { lte: now, gt: since },
            status: { in: [NotificationStatus.SENT, NotificationStatus.DELIVERED, NotificationStatus.OPENED, NotificationStatus.FAILED] },
          },
          // An attempt was made, so it was due; its retry time says nothing about when it was meant.
          { status: NotificationStatus.SCHEDULED, failureCode: { not: null }, createdAt: { gt: since } },
        ],
      },
      orderBy: { scheduledAt: 'asc' },
      take: batch,
    });
    let adopted = 0;
    for (const n of rows) {
      const waiting = n.status === NotificationStatus.SCHEDULED;
      // A row waiting on a retry: its scheduled_at is the retry's, not the producer's.
      // Here (a process without the listener) every producer schedules "now", so
      // the row's creation is the producer's moment.
      if (await this.adoptRow(n, n.sentAt ?? (waiting ? n.createdAt : n.scheduledAt))) adopted += 1;
    }
    return adopted;
  }

  /** One delivery row's Center entry (idempotent on its dedupe key), linked to it. */
  private async adoptRow(n: Notification, visibleAt: Date): Promise<boolean> {
    const entry = catalogEntry(n.ruleKey, n.eventType);
    const subjectId = subjectOf(n.dedupeKey);
    const refs = compact({ conversationId: n.conversationId, familyId: n.familyId });
    const item = await this.upsertItem({
      organizationId: n.organizationId,
      dedupeKey: n.dedupeKey,
      recipientId: n.recipientId,
      ruleKey: n.ruleKey,
      ruleVersion: entry.version,
      eventType: n.eventType,
      category: entry.category,
      severity: severityOf(n.priority),
      basis: null,
      subjectType: null,
      subjectId,
      refs,
      action: entry.action ? { kind: entry.action, ...refs } : null,
      templateKey: entry.inbox,
      locale: n.locale === 'en' ? 'en' : 'ar',
      variables: (n.variables ?? {}) as Record<string, unknown>,
      pushState: 'scheduled',
      visibleAt,
    }, false);
    if (!item) return false;
    // Link only a delivery not yet cancelled. The trigger that makes an entry
    // follow its delivery (notification_item_follows_delivery) fires on a status
    // change; a delivery the worker cancelled (RECIPIENT_INACTIVE, AUDIENCE)
    // between our read and this write would leave the entry visible forever.
    // The row lock orders this UPDATE against the cancel: whichever is second
    // sees the other.
    const linked = await this.prisma.notification.updateMany({
      where: { id: n.id, itemId: null, status: { not: NotificationStatus.CANCELLED } },
      data: { itemId: item.id },
    });
    if (linked.count > 0) return true;
    // Cancelled first: withdraw the entry as the trigger would have (READ and MUTED
    // withdraw the push, never the entry), unless another live delivery holds it.
    await this.prisma.$executeRaw`
      UPDATE chat.notification_item i
         SET cancelled_at = now(), cancel_reason = coalesce(n.failure_code, 'delivery_cancelled'), updated_at = now()
        FROM chat.notification n
       WHERE n.id = ${n.id}::uuid AND n.status = 'cancelled' AND n.item_id IS NULL
         AND coalesce(n.failure_code, '') NOT IN ('READ', 'MUTED')
         AND i.id = ${item.id}::uuid AND i.cancelled_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM chat.notification o WHERE o.item_id = i.id AND o.status <> 'cancelled')`;
    return false;
  }

  /** Retention: delivery rows after notification.delivery_retention_days, entries after item_retention_days. */
  async purge(now = new Date()): Promise<{ deliveries: number; items: number }> {
    const deliveryDays = Number(await this.config.get('notification.delivery_retention_days'));
    const itemDays = Number(await this.config.get('notification.item_retention_days'));
    const deliveries = await this.prisma.notification.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - deliveryDays * DAY_MS) }, status: { not: NotificationStatus.SCHEDULED } },
    });
    // PD-64: the phones' ring reports follow the delivery rows' retention (push attempts go with their notification).
    await this.prisma.callRingReport.deleteMany({ where: { reportedAt: { lt: new Date(now.getTime() - deliveryDays * DAY_MS) } } });
    const items = await this.prisma.notificationItem.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - itemDays * DAY_MS) } },
    });
    return { deliveries: deliveries.count, items: items.count };
  }

  /** The person's unread count, to their own actor room. */
  async announceTo(recipientId: string): Promise<void> {
    const unread = await this.prisma.notificationItem.count({
      where: { recipientId, readAt: null, cancelledAt: null, visibleAt: { lte: new Date() } },
    });
    await this.tell(() => this.realtime.toUsers([recipientId], CommEvent.INBOX_CHANGED, { recipientId, unread }));
  }

  /**
   * A realtime hint is best-effort: the client refetches on resume and on its
   * next screen, so a node that heard nothing costs freshness, never data.
   */
  private async tell(send: () => Promise<void>): Promise<void> {
    try {
      await send();
    } catch (e) {
      this.log.debug(`inbox hint not delivered: ${(e as Error).name}`);
    }
  }

  // ------------------------------------------------------------------
  // Decisions
  // ------------------------------------------------------------------

  /**
   * A held push after some of what it stood for is gone (read, or no longer
   * audible): withdrawn when nothing is left, else re-counted and re-templated,
   * and filed under a chat it still stands for.
   */
  private async reshapeHeld(
    tx: Prisma.TransactionClient,
    h: { id: string; conversationId: string | null },
    v: Record<string, unknown>,
    chats: HeldChats,
    reason: 'READ' | 'AUDIENCE',
  ): Promise<void> {
    const left = Object.keys(chats);
    if (left.length === 0) {
      await tx.notification.updateMany({
        where: { id: h.id, status: NotificationStatus.SCHEDULED },
        data: { status: NotificationStatus.CANCELLED, failureCode: reason },
      });
      return;
    }
    await tx.notification.updateMany({
      where: { id: h.id, status: NotificationStatus.SCHEDULED },
      data: {
        conversationId: h.conversationId && chats[h.conversationId] ? h.conversationId : left[0],
        templateKey: heldTemplate(chats),
        variables: { ...v, chats, count: heldCount(chats) } as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * The chat default quiet window (owner 2026-10-27: ON; start moved from 22:00 to 00:00 on 2026-12-13, end 08:00), for
   * someone who never set their own. Its own keys: the generic
   * notification.quiet_hours.default_* (read by emit() for every other
   * category) stays off and is never consulted here.
   */
  async chatQuietDefaults(): Promise<{ enabled: boolean; startMinute: number; endMinute: number }> {
    return {
      enabled: Boolean(await this.config.get('notification.chat.quiet_hours.default_enabled')),
      startMinute: Number(await this.config.get('notification.chat.quiet_hours.default_start_minute')),
      endMinute: Number(await this.config.get('notification.chat.quiet_hours.default_end_minute')),
    };
  }

  /**
   * PD-36 mention push, under the chat policy: it takes the chat quiet hours
   * (the person's own, else the chat default) but is NEVER capped or folded
   * into a summary -- a mention is a summons. Someone who switched chat pushes
   * off gets none (review P2-8). Otherwise exactly what
   * NotificationService.scheduleByRule did: the rule's template, channel,
   * priority, offset and on/off switch. The row records which message and
   * mention it stands for (no content), so a read, the mention closing or the
   * person's settings changing can withdraw or move it before it goes
   * (review P2-10).
   */
  async mentionPublished(input: {
    ruleKey: string;
    recipientId: string;
    dedupeKey: string;
    locale?: string;
    conversationId: string;
    messageId?: string;
    mentionId?: string;
    /** Who mentioned them (a display name), for the Center only -- never the lock screen. */
    by?: string | null;
    now?: Date;
  }): Promise<string | null> {
    const rule = await this.prisma.notificationRule.findUnique({ where: { key: input.ruleKey } });
    if (!rule || !rule.enabled) return null;
    const organizationId = await this.organizationFor(input.recipientId, input.conversationId);
    if (!organizationId) return null;
    const optedOut = await this.prisma.notificationPreference.findFirst({
      where: { actorId: input.recipientId, category: 'conversation', channel: 'push', enabled: false },
      select: { actorId: true },
    });
    const at = new Date((input.now ?? new Date()).getTime() + rule.offsetSeconds * 1000);
    const message = input.messageId
      ? await this.prisma.message.findUnique({ where: { id: input.messageId }, select: { seq: true } })
      : null;
    const lastSeq = message?.seq != null ? message.seq.toString() : null;

    // PD-34 QA (2026-10-27): the mention is its OWN Center entry ("X mentioned
    // you"), not only a push -- whether or not a push goes, like every message.
    const entry = catalogEntry(rule.key, rule.eventType);
    const refs = { conversationId: input.conversationId, ...(input.messageId ? { messageId: input.messageId } : {}), ...(input.mentionId ? { mentionId: input.mentionId } : {}) };
    const item = await this.upsertItem({
      organizationId,
      dedupeKey: input.dedupeKey,
      recipientId: input.recipientId,
      ruleKey: rule.key,
      ruleVersion: entry.version,
      eventType: rule.eventType,
      category: entry.category,
      severity: severityOf(rule.priority),
      basis: 'mentioned',
      subjectType: 'mention',
      subjectId: input.mentionId ?? input.messageId ?? null,
      refs,
      action: { kind: 'open_conversation', conversationId: input.conversationId },
      templateKey: entry.inbox,
      locale: input.locale === 'en' ? 'en' : 'ar',
      variables: { ...(input.by ? { by: input.by } : {}), ...(lastSeq ? { lastSeq } : {}) },
      pushState: optedOut ? 'opted_out' : 'scheduled',
      visibleAt: at,
    }, false);
    if (optedOut || !item) return null;

    const windows = await this.quietWindows([input.recipientId], await this.chatQuietDefaults());
    const scheduledAt = rule.respectQuietHours ? deferForQuiet(at, windows.get(input.recipientId)) : at;
    const deliveryId = await this.notifications.schedule({
      dedupeKey: input.dedupeKey,
      ruleKey: rule.key,
      templateKey: rule.templateKey,
      eventType: rule.eventType,
      recipientId: input.recipientId,
      locale: input.locale,
      channel: rule.channel,
      priority: rule.priority,
      conversationId: input.conversationId,
      variables: {
        ...(lastSeq ? { lastSeq } : {}),
        ...(input.mentionId ? { mentionId: input.mentionId } : {}),
        ...(scheduledAt.getTime() > at.getTime() ? { quietDeferred: true, notBefore: at.toISOString() } : {}),
      },
      scheduledAt,
      respectQuietHours: false,
      entryWritten: true,
    });
    // Linked: a mention that closes before it goes (MENTION_CLOSED) or a person
    // who leaves (AUDIENCE) withdraws the entry with the push.
    if (deliveryId) await this.link(deliveryId, item.id, false, scheduledAt);
    return deliveryId;
  }

  /** The live actors among `ids`, in three queries whatever their number. */
  private async liveActors(ids: readonly string[]): Promise<Map<string, { organizationId: string; locale: string }>> {
    const resolved = await this.identity.resolveActors(
      ids.flatMap((actorId) => [ActorKind.STAFF, ActorKind.CONTACT, ActorKind.TEACHER].map((actorKind) => ({ actorId, actorKind }))),
    );
    const out = new Map<string, { organizationId: string; locale: string }>();
    for (const a of resolved.values()) {
      if (a.isActive && a.organizationId) out.set(a.actorId, { organizationId: a.organizationId, locale: a.locale });
    }
    return out;
  }

  /** pushDecision for many people at once: one preference read, one grouped count. */
  private async pushDecisions(
    ids: readonly string[],
    category: NotificationCategory,
    severity: string,
    at: Date,
  ): Promise<Map<string, 'scheduled' | 'opted_out' | 'rate_limited'>> {
    const out = new Map<string, 'scheduled' | 'opted_out' | 'rate_limited'>(ids.map((id) => [id, 'scheduled']));
    if (severity === 'critical' || ids.length === 0) return out;
    const locked = (await this.config.get('notification.locked_categories')) as readonly string[];
    if (!locked.includes(category)) {
      const off = await this.prisma.notificationPreference.findMany({
        where: { actorId: { in: [...ids] }, category, channel: 'push', enabled: false },
        select: { actorId: true },
      });
      for (const p of off) out.set(p.actorId, 'opted_out');
    }
    const limited = (await this.config.get('notification.rate_limited_categories')) as readonly string[];
    const cap = Number(await this.config.get('notification.push_per_hour'));
    // Chat has its own cap (held into a summary, never dropped: owner 2026-10-27),
    // so this dropping limit never applies to it.
    if (cap > 0 && category !== 'conversation' && limited.includes(category)) {
      const counts = await this.prisma.notification.groupBy({
        by: ['recipientId'],
        where: {
          recipientId: { in: [...ids] },
          channel: 'push',
          priority: { not: 'critical' },
          status: { not: NotificationStatus.CANCELLED },
          scheduledAt: { gt: new Date(at.getTime() - 3_600_000), lte: new Date(at.getTime() + 3_600_000) },
        },
        _count: { _all: true },
      });
      for (const c of counts) if (c._count._all >= cap && out.get(c.recipientId) === 'scheduled') out.set(c.recipientId, 'rate_limited');
    }
    return out;
  }

  /** Each person's quiet window and zone, in two queries. */
  private async quietWindows(
    ids: readonly string[],
    fallback: { enabled: boolean; startMinute: number; endMinute: number },
  ): Promise<Map<string, { enabled: boolean; startMinute: number; endMinute: number; zone: string }>> {
    const [own, zones] = await Promise.all([
      this.prisma.quietHours.findMany({ where: { actorId: { in: [...ids] } } }),
      this.prisma.actorTimeZone.findMany({ where: { actorId: { in: [...ids] } }, select: { actorId: true, timeZone: true } }),
    ]);
    const ownBy = new Map(own.map((q) => [q.actorId, q]));
    const zoneBy = new Map(zones.map((z) => [z.actorId, z.timeZone]));
    return new Map(ids.map((id) => {
      const q = ownBy.get(id);
      const w = q ?? fallback;
      return [id, { enabled: w.enabled, startMinute: w.startMinute, endMinute: w.endMinute, zone: zoneBy.get(id) ?? q?.timezone ?? ACADEMY_ZONE }];
    }));
  }

  /** scheduled | opted_out | rate_limited. Critical and locked categories are always pushed. */
  private async pushDecision(
    recipientId: string,
    category: NotificationCategory,
    severity: string,
    at: Date,
  ): Promise<'scheduled' | 'opted_out' | 'rate_limited'> {
    if (severity === 'critical') return 'scheduled';
    const locked = (await this.config.get('notification.locked_categories')) as readonly string[];
    if (!locked.includes(category)) {
      const pref = await this.prisma.notificationPreference.findUnique({
        where: { actorId_category_channel: { actorId: recipientId, category, channel: 'push' } },
      });
      if (pref && !pref.enabled) return 'opted_out';
    }
    const limited = (await this.config.get('notification.rate_limited_categories')) as readonly string[];
    const cap = Number(await this.config.get('notification.push_per_hour'));
    // 0 (the default until the owner decides): no cap.
    if (cap > 0 && limited.includes(category)) {
      const recent = await this.prisma.notification.count({
        where: {
          recipientId,
          channel: 'push',
          priority: { not: 'critical' },
          status: { not: NotificationStatus.CANCELLED },
          scheduledAt: { gt: new Date(at.getTime() - 3_600_000), lte: new Date(at.getTime() + 3_600_000) },
        },
      });
      if (recent >= cap) return 'rate_limited';
    }
    return 'scheduled';
  }

  /**
   * Did the recipient turn lock-screen names on (else the academy default)?
   * Public for producers that schedule on NotificationService directly
   * (billing/lock-screen-push.ts), so their pushes follow the same rule.
   */
  async showsNames(recipientId: string): Promise<boolean> {
    return recipientShowsNames(this.prisma, this.config, recipientId);
  }

  async quietDefaults(): Promise<{ enabled: boolean; startMinute: number; endMinute: number }> {
    return {
      enabled: Boolean(await this.config.get('notification.quiet_hours.default_enabled')),
      startMinute: Number(await this.config.get('notification.quiet_hours.default_start_minute')),
      endMinute: Number(await this.config.get('notification.quiet_hours.default_end_minute')),
    };
  }

  // ------------------------------------------------------------------
  // Rows
  // ------------------------------------------------------------------

  /**
   * RT-031 for the Center: the recipient's own organization, and the
   * conversation's must be the same. Anything else writes nothing.
   */
  private async organizationFor(recipientId: string, conversationId: string | null | undefined): Promise<string | null> {
    const actor = await this.identity.resolveActor(recipientId);
    if (!actor || !actor.organizationId) return null;
    if (conversationId) {
      const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { organizationId: true } });
      if (!conv || conv.organizationId !== actor.organizationId) return null;
    }
    return actor.organizationId;
  }

  private async upsertItem(
    data: {
      organizationId: string;
      dedupeKey: string;
      recipientId: string;
      ruleKey: string | null;
      ruleVersion: number;
      eventType: string;
      category: NotificationCategory;
      severity: string;
      basis: string | null;
      subjectType: string | null;
      subjectId: string | null;
      refs: Record<string, string>;
      action: Record<string, string> | null;
      groupKey?: string | null;
      templateKey: string;
      locale: 'ar' | 'en';
      variables: Record<string, unknown>;
      pushState: string;
      visibleAt: Date;
      requiresAction?: boolean;
      ownerId?: string;
      dueAt?: Date | null;
      taskStatus?: string;
    },
    revive: boolean,
  ): Promise<NotificationItem | null> {
    try {
      return await this.prisma.notificationItem.create({
        data: {
          ...data,
          groupKey: data.groupKey ?? null,
          refs: data.refs as Prisma.InputJsonValue,
          action: data.action === null ? Prisma.DbNull : (data.action as Prisma.InputJsonValue),
          variables: data.variables as Prisma.InputJsonValue,
        },
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      const existing = await this.prisma.notificationItem.findUnique({ where: { dedupeKey: data.dedupeKey } });
      // Only a lifecycle withdrawal is undone, never one for the recipient's own reason.
      if (existing && revive && existing.cancelledAt && existing.readAt === null
        && (existing.cancelReason === 'delivery_cancelled' || existing.cancelReason === 'subject_gone')) {
        return this.prisma.notificationItem.update({
          where: { id: existing.id },
          data: { cancelledAt: null, cancelReason: null, visibleAt: data.visibleAt, announcedAt: null, pushState: data.pushState },
        });
      }
      return existing;
    }
  }

  private async link(deliveryId: string, itemId: string, revive: boolean, pushAt: Date): Promise<void> {
    await this.prisma.notification.updateMany({ where: { id: deliveryId, itemId: null }, data: { itemId } });
    if (revive) {
      // Only a cancellation by the lifecycle (no failure code) is undone; one
      // for a reason of the recipient's (RECIPIENT_INACTIVE) or a read is not.
      await this.prisma.notification.updateMany({
        where: { id: deliveryId, status: NotificationStatus.CANCELLED, failureCode: null },
        data: { status: NotificationStatus.SCHEDULED, scheduledAt: pushAt, attempts: 0 },
      });
    }
  }
}

/** `rule:subject:recipient` -> subject (which may itself contain colons). */
export function subjectOf(dedupeKey: string): string | null {
  const first = dedupeKey.indexOf(':');
  const last = dedupeKey.lastIndexOf(':');
  return first >= 0 && last > first ? dedupeKey.slice(first + 1, last) : null;
}

function compact(o: Record<string, string | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) if (typeof v === 'string' && v.length > 0) out[k] = v;
  return out;
}


/** The larger of two seqs held as strings (null when neither is known). */
function maxSeq(a: unknown, b: string | null): string | null {
  const x = typeof a === 'string' ? a : null;
  if (x === null) return b;
  if (b === null) return x;
  return BigInt(b) > BigInt(x) ? b : x;
}
