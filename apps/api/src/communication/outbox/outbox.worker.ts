import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma.service';
import { IDENTITY_SERVICE, REALTIME_PUBLISHER } from '../../platform/tokens';
import type { IdentityService } from '../../platform/identity.service';
import { actorRefKey } from '../../platform/identity.service';
import type { RealtimePublisher } from '../realtime/realtime.publisher';
import { CommEvent, CommEventName, room } from '../contracts/events';
import { NotificationService } from '../notifications/notification.service';
import { ACADEMY_CALL_TEMPLATE } from '../notifications/call-push-routing';
import { displayedAsPrimary } from '../conversations/display-identity';
import { statusUpdatesByAuthor } from '../messages/receipt-status';
import { mentionRuleFor } from '../mentions/mention-policy';
import { NotificationPipeline } from '../notifications/notification-pipeline.service';
import { LessonNotices } from '../notifications/lesson-notices.service';
import { messageAudience } from './message-audience';
import { blockersOf, hasBlocked, hideableByBlock } from '../../platform/blocks';
import { ActorKind, CallOutcome, CallType, StoryState, Visibility } from '../contracts/vocab';

/**
 * Drains the transactional outbox.
 *
 * Delivery is at-least-once, so every consumer is idempotent: realtime emits
 * are naturally so, and notifications dedupe on dedupe_key. A row is claimed
 * with a conditional update, so two workers never publish the same event twice.
 */
/** PD-32 amendment: a FamilyFeedbackNoticePayload's `notice` -> its notification rule. */
const FEEDBACK_NOTICE_RULES: Readonly<Record<string, string>> = {
  replied: 'feedback_replied',
  complaint_in_review: 'feedback_complaint_in_review',
  complaint_resolved: 'feedback_complaint_resolved',
  complaint_closed: 'feedback_complaint_closed',
};

@Injectable()
export class OutboxWorker {
  private readonly log = new Logger(OutboxWorker.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    @Inject(REALTIME_PUBLISHER) private readonly realtime: RealtimePublisher,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    // PD-34. Optional so a suite that builds a worker by hand (the call and
    // revocation suites) gets exactly the delivery it always had.
    @Optional() private readonly pipeline?: NotificationPipeline,
    // PD-72 phase 5: a lesson cancelled by staff, or marked absent, tells the family. Optional for the same reason.
    @Optional() private readonly lessonNotices?: LessonNotices,
  ) {}

  /** PD-46: who besides the teacher hears of a lesson change (CalendarModule registers it at start). */
  private lessonAudience: LessonAudience | null = null;
  useLessonAudience(audience: LessonAudience): void {
    this.lessonAudience = audience;
  }

  /** PD-57 ENG-04: who hears of a report (ModerationModule registers it at start). */
  private reportDelivery: ReportDelivery | null = null;
  useReportDelivery(delivery: ReportDelivery): void {
    this.reportDelivery = delivery;
  }

  async drain(batchSize = 100, now = new Date()): Promise<number> {
    // CLAIM PRECISION (issue #29). `availableAt` is written by Prisma's
    // client-side default and lands up to ONE millisecond after a clock read
    // taken in the same millisecond (measured: 12.7% of inserts on Linux), so a
    // row enqueued and drained within one millisecond failed `<= now` and waited
    // for the next pass -- up to OUTBOX_IDLE_BACKOFF_MS when no wake hint
    // arrived. One millisecond of tolerance claims it now. It cannot claim a row
    // early in any way that matters: a retry's backoff is seconds.
    const claimableUntil = new Date(now.getTime() + 1);
    const batch = await this.prisma.outboxEvent.findMany({
      where: { status: 'pending', availableAt: { lte: claimableUntil } },
      orderBy: { createdAt: 'asc' },
      take: batchSize,
    });

    let published = 0;
    for (const event of batch) {
      const claimed = await this.prisma.outboxEvent.updateMany({
        where: { id: event.id, status: 'pending' },
        data: { status: 'published', publishedAt: now, attempts: { increment: 1 } },
      });
      if (claimed.count === 0) continue;

      try {
        await this.publish(event.type as CommEventName, event.payload as Record<string, unknown>);
        published += 1;
      } catch (err) {
        // Return it to the queue with backoff rather than losing it.
        await this.prisma.outboxEvent.update({
          where: { id: event.id },
          data: {
            status: event.attempts >= 5 ? 'failed' : 'pending',
            lastError: err instanceof Error ? err.message : 'unknown',
            availableAt: new Date(Date.now() + Math.min(2 ** event.attempts * 5_000, 300_000)),
            publishedAt: null,
          },
        });
        this.log.warn(`outbox ${event.id} (${event.type}) failed to publish`);
      }
    }
    return published;
  }

  private async publish(type: CommEventName, payload: Record<string, unknown>): Promise<void> {
    const conversationId = payload.conversationId as string | undefined;

    switch (type) {
      case CommEvent.MESSAGE_CREATED: {
        if (!conversationId) return;
        // Internal notes are broadcast only to staff rooms, never to the
        // conversation room where a parent is listening.
        if (payload.visibility === Visibility.INTERNAL) {
          const staff = await this.staffMemberIds(conversationId);
          await this.realtime.toUsers(staff, type, payload as never);
        } else {
          await this.toThreadMarkingBlocked(conversationId, payload);
        }
        await this.notifyNewMessage(conversationId, payload);
        return;
      }

      /**
       * PD-36: to the mentioned person's own actor room (a summoned non-member
       * is in no thread room, and their chat list must move the row to the top
       * now), and their push. One event per person.
       */
      case CommEvent.MENTION_CREATED: {
        const target = payload.targetActorId as string | undefined;
        if (!target || !conversationId) return;
        // PD-57: a mention by someone the target blocked reaches them in no way.
        if (await hasBlocked(this.prisma, target, payload.mentionedBy as string | undefined)) return;
        await this.realtime.toUsers([target], type, payload as never);
        await this.notifyMention(conversationId, payload);
        return;
      }

      /**
       * PD-35 B5: an escalation case opened, assigned or due tomorrow. No
       * conversation: to the people it is for, by actor room (a signal) and the
       * PD-34 pipeline (a 'task' entry and a generic push). See deliverCase.
       */
      case CommEvent.CASE_OPENED:
      case CommEvent.CASE_ASSIGNED:
      case CommEvent.CASE_DUE_SOON: {
        await this.deliverCase(type, payload);
        return;
      }

      /**
       * PD-52 (plan §7): a complaint about a teacher, or a parent's praise. No
       * conversation: a Center entry for the people who follow it up, through
       * the PD-34 pipeline. See deliverTeacherRecord.
       */
      case CommEvent.TEACHER_COMPLAINT_RECEIVED:
      case CommEvent.TEACHER_PRAISE_RECEIVED: {
        await this.deliverTeacherRecord(type, payload);
        return;
      }

      /**
       * PD-32 amendment: the administration answered a parent's feedback. To
       * the parent who filed it, through the PD-34 pipeline. See deliverFeedbackNotice.
       */
      case CommEvent.FAMILY_FEEDBACK_NOTICE: {
        await this.deliverFeedbackNotice(payload);
        return;
      }

      /**
       * PD-47 PR-4: a task changed. No conversation: to the people whose lists
       * change, by actor room (ids only), and to the one who must act now
       * through the PD-34 pipeline. See deliverTask.
       */
      case CommEvent.TASK_CHANGED: {
        await this.deliverTask(payload);
        return;
      }

      /**
       * PD-57 closure plan §4: the reported person is reminded of the Code of
       * Conduct. No conversation; a Center entry and a push through the PD-34
       * pipeline. See deliverConductWarning.
       */
      case CommEvent.CONDUCT_WARNING: {
        await this.deliverConductWarning(payload);
        return;
      }

      /** PD-57 WP-2 (roadmap §6.3): the responsible managers newly told of a block. */
      case CommEvent.BLOCK_CREATED: {
        await this.deliverBlockNotice(payload);
        return;
      }

      /**
       * PD-57 ENG-04: a report filed or raised, past an SLA stage, or answered.
       * No conversation (the reported person must never hear of it): staff and
       * the reporter through the PD-34 pipeline. See ReportEscalationService.
       */
      case CommEvent.REPORT_CREATED:
      case CommEvent.REPORT_ESCALATED:
      case CommEvent.REPORT_ANSWERED: {
        if (this.reportDelivery) await this.reportDelivery.deliver(type, payload);
        return;
      }

      /** PD-36: a summons answered or closed -- Group Info re-reads; so does the target's list. */
      case CommEvent.MENTION_UPDATED: {
        const target = payload.targetActorId as string | undefined;
        if (!conversationId) return;
        await this.realtime.toThread(conversationId, type, payload as never);
        if (target) await this.realtime.toUsers([target], type, payload as never);
        return;
      }

      case CommEvent.MESSAGE_UPDATED: {
        if (!conversationId) return;
        // An edited internal note is announced to staff only, like its creation.
        if (payload.visibility === Visibility.INTERNAL) {
          await this.realtime.toUsers(await this.staffMemberIds(conversationId), type, payload as never);
        } else {
          await this.realtime.toThread(conversationId, type, payload as never);
        }
        return;
      }

      case CommEvent.MEMBERSHIP_CHANGED: {
        if (!conversationId) return;
        // Existing members watching the thread, exactly as before.
        await this.realtime.toThread(conversationId, type, payload as never);
        // And the people just added, who are not in that room yet. Their copy
        // names the conversation only: who else joined is theirs to read from
        // the conversation itself, through the authorized REST path.
        const added = Array.isArray(payload.added)
          ? (payload.added as unknown[]).filter((id): id is string => typeof id === 'string')
          : [];
        if (added.length > 0) {
          await this.realtime.toUsers(added, CommEvent.CONVERSATION_ADDED, { conversationId });
        }
        return;
      }

      case CommEvent.APPROVAL_REQUESTED: {
        if (!conversationId) return;
        // Never broadcast to the group: only staff who may decide see it.
        const staff = await this.staffMemberIds(conversationId);
        await this.realtime.toUsers(staff, type, payload as never);
        return;
      }

      case CommEvent.APPROVAL_DECIDED: {
        if (!conversationId) return;
        await this.realtime.toThread(conversationId, type, payload as never);
        return;
      }

      /**
       * THE CALL LIFECYCLE GOES TO THE PARTICIPANTS, not to the conversation.
       *
       * It used to go to `conversation:<id>`, and that was wrong in two
       * directions at once (W8-W0b):
       *
       * TOO NARROW. A socket is only in a conversation room after it has sent
       * `conversation.subscribe`, and a client cannot subscribe to a call it
       * does not yet know exists. A phone that was asleep, backgrounded or
       * terminated has subscribed to nothing, so the one event that has to
       * reach it -- `call.incoming` -- was the one it could not receive.
       *
       * TOO BROAD. The conversation room is every member who passed `canRead`,
       * and `CallService.start` deliberately excludes SILENT members from a
       * call's participants. A silent member was therefore told about a call
       * they were not part of and could not join.
       *
       * So the recipients are the call's own participant rows -- the set the
       * server derived when it authorized the call, under PD-6, PD-2 and C-4 --
       * and each one is reached in its own actor room, which
       * `RealtimeGateway.handleConnection` joins from the RESOLVED actor. A
       * forged handshake cannot put a socket in someone else's actor room, so
       * no client can name its own audience here or anywhere downstream.
       *
       * Media presence is NOT part of this. `participant_joined` /
       * `participant_left` say what LiveKit observed, they are only meaningful
       * to a client already in the call, and they keep the conversation-room
       * routing they have always had.
       */
      case CommEvent.CALL_INCOMING:
      case CommEvent.CALL_ACCEPTED:
      case CommEvent.CALL_DECLINED:
      case CommEvent.CALL_ENDED:
      // CHATSCHED-013: to the participants, like the rest of the lifecycle.
      case CommEvent.CALL_INTERRUPTED:
      case CommEvent.CALL_RESUMED: {
        // Push, for the two lifecycle moments that have a seeded rule. A socket
        // only reaches a client that is already connected; these are how a call
        // reaches a phone in someone's pocket.
        if (type === CommEvent.CALL_INCOMING) await this.notifyIncomingCall(payload);
        if (type === CommEvent.CALL_ENDED) await this.notifyMissedCall(payload);
        if (type === CommEvent.CALL_ENDED) await this.notifyConnectionLost(payload);

        const participants = await this.callParticipantIds(payload);
        if (participants.length === 0) {
          // Unroutable, and said out loud. This is the shape of the defect that
          // hid here for so long: CALL_ACCEPTED and CALL_DECLINED carried no
          // conversationId, fell through to `default`, and were discarded
          // without a trace while the outbox row was marked `published`.
          this.log.error(
            `${type} resolved no call participants and was NOT delivered`,
          );
          return;
        }
        await this.deliverCallEvent(type, payload, participants);
        return;
      }

      case CommEvent.CALL_PARTICIPANT_JOINED:
      case CommEvent.CALL_PARTICIPANT_LEFT: {
        // OA-12: a participant_left WITH a reason is not presence -- the server
        // took them off a call that goes on. It is lifecycle for the people on
        // the call, the removed one above all (their app shows why instead of
        // "connection lost"), so it goes where call.ended goes: each
        // participant's own actor room, read from the call's rows.
        if (type === CommEvent.CALL_PARTICIPANT_LEFT && typeof payload.reason === 'string') {
          const participants = await this.callParticipantIds(payload);
          if (participants.length === 0) {
            this.log.error(`${type} resolved no call participants and was NOT delivered`);
            return;
          }
          await this.realtime.toUsers(participants, type, payload as never);
          return;
        }
        // Media presence, unchanged: the conversation room, exactly as before.
        if (!conversationId) {
          this.log.error(
            `${type} has no conversationId and cannot be routed; it was NOT delivered`,
          );
          return;
        }
        await this.deliverPresence(type, payload, conversationId);
        return;
      }

      case CommEvent.STORY_PUBLISHED: {
        // Fanned out to the RESOLVED AUDIENCE and nobody else, one actor room
        // each. Never a broadcast: there is no room that means "everyone", and
        // introducing one for stories would make the fan-out itself a place a
        // publication could leak from.
        const storyId = payload.storyId as string | undefined;
        if (!storyId) return;
        const recipients = await this.storyRecipientIds(storyId);
        await this.realtime.toUsers(recipients, type, payload as never);
        await this.notifyStoryPublished(storyId);
        return;
      }

      // PD-34: a person's own Notification Center and read state, to their own
      // actor room and nobody else's -- never the conversation room.
      // PD-72 phase 5: a lesson cancelled by staff or marked absent tells its family (and the teacher). Nothing else here.
      case CommEvent.LESSON_CLOSED: {
        await this.lessonNotices?.onLessonClosed(payload as unknown as { lessonId: string; outcome: string; correction?: boolean });
        return;
      }

      case CommEvent.LESSON_CHANGED: {
        // PD-46 §3.3: a signal to the teacher, the staff whose scope covers the
        // lesson (decided now), and the family's conversations -- each socket
        // there is authorized at delivery (RT-009), never by the room alone.
        const teacherId = payload.teacherId as string;
        const learnerId = (payload.learnerId as string | null) ?? null;
        const readers = this.lessonAudience
          ? await this.lessonAudience.staffFor(payload.organizationId as string, [{ teacherId, learnerId }])
          : [];
        const told = [...new Set([teacherId, ...readers])];
        await this.realtime.toUsers(told, type, payload as never);
        // CHATSCHED-015: the teacher and the staff above are members of the family's
        // conversations too; told once already, the room pass skips them. Without
        // the audience variant (a recording fake) the room gets it as before.
        for (const id of (payload.conversationIds as string[] | undefined) ?? []) {
          if (this.realtime.toThreadAudience) await this.realtime.toThreadAudience(id, type, payload as never, { exceptActors: told });
          else await this.realtime.toThread(id, type, payload as never);
        }
        return;
      }

      case CommEvent.SCHEDULE_REFRESHED: {
        // One batched refresh for many lessons (weekly materialization): their
        // teachers and the staff whose scope covers any of those teachers.
        const teacherIds = (payload.teacherIds as string[] | undefined) ?? [];
        const learnerIds = (payload.learnerIds as string[] | undefined) ?? [];
        if (teacherIds.length === 0) return;
        const readers = this.lessonAudience
          ? await this.lessonAudience.staffFor(payload.organizationId as string, [
              ...teacherIds.map((t) => ({ teacherId: t, learnerId: null })),
              // A learner's own line names no teacher a scope could match on its own.
              ...learnerIds.map((l) => ({ teacherId: '', learnerId: l })),
            ])
          : [];
        await this.realtime.toUsers([...new Set([...teacherIds, ...readers])], type, payload as never);
        return;
      }

      // PD-80: a held message appeared or was decided. STAFF only (never the thread room, where the sender and the family
      // listen): the chat's staff, its seats and substitutes, and the organization's deciders. The payload names the chat.
      case CommEvent.SHIELD_CHANGED: {
        if (!conversationId) return;
        await this.realtime.toUsers(await this.shieldAudience(conversationId), type, payload as never);
        return;
      }

      case CommEvent.INBOX_CHANGED: {
        const recipientId = payload.recipientId as string | undefined;
        if (recipientId) await this.realtime.toUsers([recipientId], type, payload as never);
        return;
      }

      // PD-91: the person's own devices only (never the thread, never a push).
      case CommEvent.CONVERSATION_UNREAD_MARKED: {
        const actorId = payload.actorId as string | undefined;
        if (actorId) await this.realtime.toUsers([actorId], type, payload as never);
        return;
      }

      case CommEvent.CONVERSATION_READ: {
        const actorId = payload.actorId as string | undefined;
        if (!actorId || !conversationId) return;
        // With the pipeline: withdraw the waiting push, read the entry, and tell
        // the reader's other devices (it emits conversation.read itself).
        if (this.pipeline) {
          const seq = typeof payload.lastReadSeq === 'string' ? BigInt(payload.lastReadSeq) : BigInt(0);
          await this.pipeline.conversationRead(conversationId, actorId, seq);
          return;
        }
        await this.realtime.toUsers([actorId], type, payload as never);
        return;
      }

      // PD-55: a child's reward, to that child's family's LIVE contacts and to
      // the teacher who gave it -- each to their own actor room, never a
      // conversation. Resolved here, at delivery: a contact removed or
      // deactivated after the award is not told.
      case CommEvent.LEARNER_REWARD_GIVEN:
      case CommEvent.LEARNER_REWARD_UNDONE: {
        const learnerId = payload.learnerId as string | undefined;
        const lessonId = payload.lessonId as string | undefined;
        if (!learnerId || !lessonId) return;
        const recipients = await this.rewardRecipientIds(learnerId, lessonId);
        if (recipients.length > 0) await this.realtime.toUsers(recipients, type, payload as never);
        return;
      }

      case CommEvent.STORY_RETIRED: {
        // Same audience. A client that is showing an expired or deleted story
        // gets told to drop it rather than finding out on its next refetch --
        // and the refetch it then makes is itself audience- and expiry-checked,
        // so this event grants nothing.
        const storyId = payload.storyId as string | undefined;
        if (!storyId) return;
        await this.realtime.toUsers(await this.storyRecipientIds(storyId), type, payload as never);
        return;
      }

      /**
       * PD-37. A seated reader's cursor moved; tell each AUTHOR whose messages
       * it covers what their ticks are now. Never the room: the payload this
       * row carries names the reader, and the ticks are the author's alone.
       * An explicit case so it can never reach the thread fan-out below.
       */
      case CommEvent.RECEIPTS_ADVANCED: {
        if (!conversationId) return;
        const send = this.realtime.toThreadAudience?.bind(this.realtime);
        // Without an audience path the only fallback is the whole room, which
        // is the leak itself: fail, and let the row retry.
        if (!send) throw new Error('this realtime publisher cannot address part of a conversation');
        const byAuthor = await statusUpdatesByAuthor(
          this.prisma,
          conversationId,
          BigInt(payload.fromSeq as string),
          BigInt(payload.toSeq as string),
        );
        // ONE delivery for every author it covers: one pass of the RT-009
        // checks over the room, each author receiving only their own ticks
        // (perActor). The reader's own messages are not changed by their read.
        const perActor: Record<string, { conversationId: string; items: typeof byAuthor extends Map<string, infer I> ? I : never }> = {};
        for (const [authorId, items] of byAuthor) {
          if (authorId !== payload.actorId) perActor[authorId] = { conversationId, items };
        }
        const authors = Object.keys(perActor);
        if (authors.length === 0) return;
        await send(conversationId, CommEvent.MESSAGE_STATUS, { conversationId, items: [] }, { onlyActors: authors, perActor });
        return;
      }

      default: {
        if (conversationId) {
          await this.realtime.toThread(conversationId, type, payload as never);
          return;
        }
        // Some events legitimately have no conversation -- presence is about an
        // actor, a notification about a recipient. They are not delivered by
        // this branch, and saying so is better than a silent `return`.
        this.log.debug(`${type} has no conversationId; no conversation fan-out`);
      }
    }
  }

  private async storyRecipientIds(storyId: string): Promise<string[]> {
    const rows = await this.prisma.storyRecipient.findMany({
      where: { storyId },
      select: { actorId: true },
    });
    return rows.map((r) => r.actorId);
  }

  /**
   * One push per recipient per story.
   *
   * The recipient set is read from chat.story_recipient -- the same rows the feed
   * joins against -- so a notification can never reach somebody the story was not
   * published to. It carries no story content: since 2026-10-17 a story has no
   * title, and the active `story_published` template (20261017120000) says only
   * that a new story is waiting. Never the body, never a media URL: a lock-screen
   * preview is not the place to spend a publication's privacy, and the client
   * refetches the feed (audience-checked) to render anything more.
   *
   * Muting: story notifications honour quiet hours through
   * NotificationService.schedule like every other notification. There is no
   * per-story mute, because there is no per-story conversation to hang one on.
   */
  private async notifyStoryPublished(storyId: string): Promise<void> {
    const story = await this.prisma.story.findUnique({
      where: { id: storyId },
      select: { id: true, title: true, state: true, expiresAt: true, organizationId: true },
    });
    // Retired between publish and drain: do not announce it.
    if (!story || story.state !== StoryState.PUBLISHED) return;
    if (story.expiresAt && story.expiresAt <= new Date()) return;

    const organization = await this.prisma.organization.findUnique({
      where: { id: story.organizationId },
      select: { displayName: true },
    });

    const recipients = await this.prisma.storyRecipient.findMany({
      where: { storyId },
      select: { actorId: true },
    });

    for (const r of recipients) {
      const actor = await this.identity.resolveActor(r.actorId);
      // An actor deactivated between publish and drain gets nothing.
      if (!actor || !actor.isActive) continue;

      await this.notifications.schedule({
        // One notification per story per recipient, forever.
        dedupeKey: `story_published:${storyId}:${r.actorId}`,
        ruleKey: 'story_published',
        templateKey: 'story_published',
        eventType: 'story_published',
        recipientId: r.actorId,
        locale: actor.locale,
        variables: {
          organization_name: organization?.displayName ?? 'Jawwid',
          story_title: story.title ?? '',
        },
        scheduledAt: new Date(),
      });
    }
  }

  /**
   * The live staff members, plus (PD-33) the backup covering for any of them --
   * approvals and internal notes go to them; a covering backup decides
   * approvals and reads internal notes on the PD-8 `backup` basis. PD-35: a seat
   * is presence, never charge, so a member row a seat opened (or an effective
   * seat in a 1:1) is not one.
   */
  private async shieldAudience(conversationId: string): Promise<string[]> {
    const reach = [...(await this.staffMemberIds(conversationId)), ...(await messageAudience(this.prisma, conversationId, null))];
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT s.id::text AS id
        FROM chat.staff s JOIN chat.conversation c ON c.id = ${conversationId}::uuid AND c.organization_id = s.organization_id
       WHERE s.is_active AND s.left_at IS NULL
         AND (s.id = ANY(${reach}::uuid[]) OR s.role IN ('super_admin', 'manager', 'admin', 'coverage'))`;
    return rows.map((r) => r.id);
  }

  private async staffMemberIds(conversationId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ actor_id: string }>>`
      SELECT cm.actor_id::text AS actor_id FROM chat.conversation_member cm
       WHERE cm.conversation_id = ${conversationId}::uuid AND cm.left_at IS NULL AND cm.actor_kind = 'staff'
         AND NOT EXISTS (SELECT 1 FROM chat.conversation_seat st WHERE st.member_id = cm.id AND st.left_at IS NULL)`;
    const ids = rows.map((r) => r.actor_id);
    const covers = await this.coversFor(ids);
    return [...new Set([...ids, ...covers.values()])];
  }

  /**
   * PD-33: for each of these staff members who is away under a live cover, the
   * backup covering for them (chat.live_covers -- the cover window AND a live
   * backup link, the same moment access ends).
   */
  private async coversFor(staffIds: readonly string[]): Promise<Map<string, string>> {
    if (staffIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<Array<{ primary_id: string; backup_id: string }>>`
      SELECT primary_id::text AS primary_id, backup_id::text AS backup_id
        FROM chat.live_covers(now())
       WHERE primary_id = ANY(${[...staffIds]}::uuid[])`;
    return new Map(rows.map((r) => [r.primary_id, r.backup_id]));
  }



  /**
   * MEDIA PRESENCE, MASKED FOR A FAMILY (owner, 2026-12-09). Someone joining or leaving the call's media room is announced
   * to the conversation by her actor id. When she is a covering colleague, a FAMILY member is told it is the supervisor she
   * stands in for -- and told once: if the supervisor is already in the room, her colleague's arrival or departure is not
   * announced to the family at all. Everyone else gets the event as it is.
   */
  private async deliverPresence(type: CommEventName, payload: Record<string, unknown>, conversationId: string): Promise<void> {
    const actorId = payload.actorId;
    const callId = payload.callId;
    const shown = typeof actorId === 'string' ? (await displayedAsPrimary(this.prisma, conversationId, [actorId])).get(actorId) : undefined;
    if (!shown || typeof callId !== 'string' || !this.realtime.toThreadAudience) {
      await this.realtime.toThread(conversationId, type, payload as never);
      return;
    }
    const family = (await this.prisma.conversationMember.findMany({ where: { conversationId, actorKind: 'contact', leftAt: null }, select: { actorId: true } })).map((m) => m.actorId);
    await this.realtime.toThreadAudience(conversationId, type, payload as never, { exceptActors: family });
    const supervisor = await this.prisma.callParticipant.findFirst({ where: { callId, actorId: shown }, select: { mediaJoinedAt: true, mediaLeftAt: true } });
    const supervisorInRoom = !!supervisor?.mediaJoinedAt && !supervisor.mediaLeftAt;
    if (family.length > 0 && !supervisorInRoom) await this.realtime.toUsers(family, type, { ...payload, actorId: shown } as never);
  }

  /**
   * DELIVER A CALL EVENT, MASKED PER RECIPIENT (owner, 2026-12-09). A parent or a student never learns that a supervisor
   * is covered, and a voice is the one place it would be heard first: when the person on the other end of the call is a
   * substitute (a shift handover, or a live PD-33 cover), a FAMILY recipient is told it is the supervisor she stands in
   * for -- her id, name, role and academy flag. Every other recipient (staff, the teacher) gets the truth, unchanged.
   *
   * The masked fields are the ones that carry the identity: `initiatorId/Name/Role/OfficialAcademy` on `call.incoming`,
   * and `actorId` (an id, never a name) on `call.accepted` / `call.declined`.
   */
  private async deliverCallEvent(type: CommEventName, payload: Record<string, unknown>, participantIds: string[]): Promise<void> {
    const subjectKey = type === CommEvent.CALL_INCOMING ? 'initiatorId' : type === CommEvent.CALL_ACCEPTED || type === CommEvent.CALL_DECLINED ? 'actorId' : null;
    const subjectId = subjectKey ? payload[subjectKey] : null;
    const callId = payload.callId;
    if (!subjectKey || typeof subjectId !== 'string' || typeof callId !== 'string') {
      await this.realtime.toUsers(participantIds, type, payload as never);
      return;
    }
    const call = await this.prisma.call.findUnique({
      where: { id: callId },
      select: { conversationId: true, participants: { select: { actorId: true, actorKind: true } } },
    });
    const family = new Set((call?.participants ?? []).filter((p) => p.actorKind === 'contact').map((p) => p.actorId));
    const familyIds = participantIds.filter((id) => family.has(id));
    const primaryId = call && familyIds.length > 0 ? (await displayedAsPrimary(this.prisma, call.conversationId, [subjectId])).get(subjectId) : undefined;
    const primary = primaryId ? await this.identity.resolveActor(primaryId) : null;
    if (!primaryId || !primary) {
      await this.realtime.toUsers(participantIds, type, payload as never);
      return;
    }
    const masked =
      subjectKey === 'initiatorId'
        ? {
            ...payload,
            initiatorId: primary.actorId,
            initiatorName: primary.displayName,
            initiatorRole: primary.kind === 'staff' ? (primary.staffRole ?? null) : null,
            initiatorOfficialAcademy: primary.kind === 'staff' && primary.officialAcademy === true,
            initiatorVerified: primary.verifiedOrganization === true,
          }
        : { ...payload, actorId: primary.actorId };
    const rest = participantIds.filter((id) => !family.has(id));
    if (rest.length > 0) await this.realtime.toUsers(rest, type, payload as never);
    await this.realtime.toUsers(familyIds, type, masked as never);
  }

  /**
   * WHO MAY RECEIVE A CALL EVENT. The single source of that answer.
   *
   * It reads `chat.call_participant` for the call the event names, and nothing
   * else. Not the payload's `conversationId`, not conversation membership, not
   * anything a client sent: those rows were written by `CallService.start`
   * from live, active, NON-SILENT members after the relationship predicate
   * (PD-6), PD-2 and C-4 had all been satisfied. Reusing them inherits that
   * decision instead of re-deriving it, which is the only way the two can
   * never drift apart.
   *
   * A call that cannot be found yields nobody, and the caller logs and drops
   * the event. Delivering to a conversation because a call row is missing
   * would be exactly the widening this exists to prevent.
   *
   * The INITIATOR IS INCLUDED. They are a participant row like any other, and
   * they are the one who most needs `call.accepted` and `call.ended` -- the
   * caller has to learn the outcome. (Push is different: `notifyIncomingCall`
   * skips them, because a person does not need telling they are calling.)
   */
  private async callParticipantIds(
    payload: Record<string, unknown>,
  ): Promise<string[]> {
    const callId = payload.callId;
    if (typeof callId !== 'string' || callId.length === 0) return [];

    const call = await this.prisma.call.findUnique({
      where: { id: callId },
      select: { organizationId: true, participants: { select: { actorId: true, actorKind: true } } },
    });
    if (!call) return [];

    // RT-031. A participant row is trusted for WHO, never for WHERE: an actor
    // whose own row is in another organization than the call (a forged or
    // stale row the database guard did not see) is not told about it.
    const actors = await this.identity.resolveActors(
      call.participants.map((p) => ({ actorId: p.actorId, actorKind: p.actorKind })),
    );
    const allowed: string[] = [];
    for (const p of call.participants) {
      const actor = actors.get(actorRefKey({ actorId: p.actorId, actorKind: p.actorKind }));
      if (actor && actor.organizationId === call.organizationId) {
        allowed.push(p.actorId);
      } else {
        this.log.error(`call ${callId}: a participant outside the call's organization was not delivered to`);
      }
    }
    return allowed;
  }

  /**
   * Notify the people being called.
   *
   * RECIPIENTS COME FROM THE CALL, not from the event payload and never from a
   * client. The participant set was derived from conversation membership when
   * the call was authorized (CallService.start), so consuming it here inherits
   * that decision rather than re-deriving it -- and in particular the PD-6
   * relationship check that produced it. A revoked relationship cannot create a
   * call, so it cannot create this notification either.
   *
   * The initiator is excluded. They know they are calling.
   */
  private async notifyIncomingCall(payload: Record<string, unknown>): Promise<void> {
    const callId = payload.callId as string | undefined;
    if (!callId) return;

    const call = await this.prisma.call.findUnique({
      where: { id: callId },
      include: { participants: true },
    });
    if (!call) return;

    // A direct call rings its callee; a group call announces itself to the
    // group. The rules differ in template, priority and quiet-hours treatment,
    // and the rule rows say which -- this only picks between them.
    const ruleKey = call.type === CallType.GROUP ? 'group_call_started' : 'incoming_call';

    // THE PUSH NAMES THE ACADEMY; a PERSON only for a recipient who turned lock-screen names on, and then only at send time
    // (NotificationService.callerCard; ADR-016 amendment, 2026-12-10). Nothing is stored here. When the server says the
    // caller is the official academy account the card reads "Jawwid Academy" with its check; for anybody else it is the
    // neutral label. Read from the caller's row, not from a name; a group call keeps its own generic text.
    let academyCall = false;
    if (call.type !== CallType.GROUP) {
      // The card shows who the PARENT is shown: the covered supervisor when a substitute is calling.
      const shownId = (await displayedAsPrimary(this.prisma, call.conversationId, [call.initiatorId])).get(call.initiatorId) ?? call.initiatorId;
      const initiator = await this.identity.resolveActor(shownId);
      academyCall = initiator?.officialAcademy === true;
    }

    for (const participant of call.participants) {
      if (participant.actorId === call.initiatorId) continue;

      const recipient = await this.identity.resolveActor(participant.actorId);
      if (!recipient || !recipient.isActive) continue;
      // RT-031: never a push across a tenant boundary.
      if (recipient.organizationId !== call.organizationId) continue;

      await this.notifications.scheduleByRule(ruleKey, {
        // One notification per call per recipient, forever. A replayed outbox
        // row converges on the same key and therefore the same notification.
        dedupeKey: `${ruleKey}:${callId}:${participant.actorId}`,
        recipientId: participant.actorId,
        locale: recipient.locale,
        familyId: call.familyId,
        conversationId: call.conversationId,
        // Push privacy (owner decision 2026-10-14): no caller name is stored
        // or rendered -- the templates are generic.
        variables: {},
        ...(academyCall ? { templateKey: ACADEMY_CALL_TEMPLATE } : {}),
      });
    }
  }

  /**
   * Notify the people who missed a call.
   *
   * Driven by the SAME `call.ended` event every other ending produces, filtered
   * on its outcome -- Phase 11 deliberately added no timeout-specific event, so
   * there is nothing else to listen to and no second lifecycle to keep in step.
   *
   * Only participants who never answered are notified, and never the initiator:
   * a caller whose call went unanswered does not need telling.
   */
  private async notifyMissedCall(payload: Record<string, unknown>): Promise<void> {
    if (payload.outcome !== CallOutcome.MISSED) return;

    const callId = payload.callId as string | undefined;
    if (!callId) return;

    const call = await this.prisma.call.findUnique({
      where: { id: callId },
      include: { participants: true },
    });
    if (!call) return;


    for (const participant of call.participants) {
      if (participant.actorId === call.initiatorId) continue;
      // Answered it; it was not missed for them.
      if (participant.joinedAt !== null) continue;

      const recipient = await this.identity.resolveActor(participant.actorId);
      if (!recipient || !recipient.isActive) continue;
      if (recipient.organizationId !== call.organizationId) continue; // RT-031

      await this.notifications.scheduleByRule('missed_call', {
        // Keyed on the call, so re-running reconciliation -- or replaying the
        // outbox row -- can never produce a second missed-call notification.
        dedupeKey: `missed_call:${callId}:${participant.actorId}`,
        recipientId: participant.actorId,
        locale: recipient.locale,
        familyId: call.familyId,
        conversationId: call.conversationId,
        // Push privacy (owner decision 2026-10-14): no caller name is stored
        // or rendered -- the templates are generic.
        variables: {},
      });
    }
  }

  /**
   * CHATSCHED-013 (owner requirement 4): a 1:1 call that ended because the
   * connection was lost is pushed to both people, so a phone in the background
   * learns it too (the in-app `call.ended` carries the reason for an open
   * one). Group calls are not pushed: the group carried on, or emptied
   * together. Generic text, no name (push privacy, 2026-10-14).
   */
  private async notifyConnectionLost(payload: Record<string, unknown>): Promise<void> {
    if (payload.reason !== 'connection_lost') return;
    const callId = payload.callId as string | undefined;
    if (!callId) return;

    const call = await this.prisma.call.findUnique({ where: { id: callId }, include: { participants: true } });
    if (!call || call.type !== 'direct') return;

    for (const participant of call.participants) {
      const recipient = await this.identity.resolveActor(participant.actorId);
      if (!recipient || !recipient.isActive) continue;
      if (recipient.organizationId !== call.organizationId) continue; // RT-031
      await this.notifications.scheduleByRule('call_connection_lost', {
        dedupeKey: `call_connection_lost:${callId}:${participant.actorId}`,
        recipientId: participant.actorId,
        locale: recipient.locale,
        familyId: call.familyId,
        conversationId: call.conversationId,
        variables: {},
      });
    }
  }

  /** Fan out a push for a published customer-visible message. */
  private async notifyNewMessage(
    conversationId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    if (payload.visibility === Visibility.INTERNAL) return;
    // PD-33 / PD-35: an announcement line is seen, not pushed.
    if (payload.silent === true) return;

    const authorId = payload.authorId as string | null;
    // PD-35 seat rules and PD-33 cover substitution, in one place shared with
    // the pipeline's send-time check (message-audience.ts).
    const members = (await messageAudience(this.prisma, conversationId, authorId, { messageType: payload.type as string | undefined })).map((actorId) => ({ actorId }));
    // PD-36: someone mentioned in THIS message has the mention push (rule
    // `mention`, through a mute); the message itself still lists in their
    // Notification Center, but is not pushed a second time.
    const mentioned = new Set(
      (
        await this.prisma.messageMention.findMany({
          where: { messageId: payload.messageId as string },
          select: { targetActorId: true },
        })
      ).map((m) => m.targetActorId),
    );

    const state = await this.prisma.conversationParticipantState.findMany({
      where: { conversationId },
    });
    const mutedUntil = new Map(state.map((s) => [s.actorId, s.mutedUntil]));
    const now = new Date();

    // PD-34: the Notification Center entries and coalesced pushes, for the whole
    // audience at once (one batch of reads, not ~20 queries per member). A muted
    // chat still counts in the Center; it is only not pushed.
    if (this.pipeline) {
      await this.pipeline.messagePublishedMany({
        conversationId,
        messageId: payload.messageId as string,
        seq: typeof payload.seq === 'string' ? BigInt(payload.seq) : null,
        recipients: members.map((m) => {
          const muted = mutedUntil.get(m.actorId);
          return { actorId: m.actorId, muted: Boolean(muted && muted > now) || mentioned.has(m.actorId) };
        }),
        now,
      });
      return;
    }

    for (const m of members) {
      if (m.actorId === authorId || mentioned.has(m.actorId)) continue;
      const muted = mutedUntil.get(m.actorId);

      if (muted && muted > now) continue;

      const recipient = await this.identity.resolveActor(m.actorId);
      if (!recipient || !recipient.isActive) continue;

      await this.notifications.schedule({
        // One notification per message per recipient, forever.
        dedupeKey: `new_message:${payload.messageId as string}:${m.actorId}`,
        ruleKey: 'new_message',
        templateKey: 'new_message',
        eventType: 'message_published',
        recipientId: m.actorId,
        locale: recipient.locale,
        conversationId,
        // Push privacy (owner decision 2026-10-14): no sender name and no
        // preview are stored or rendered -- the template is generic.
        variables: {},
        scheduledAt: now,
      });
    }
  }

  /**
   * PD-36: the mention push. Lock-screen safe like every message push: no
   * name and no text -- "You were mentioned in a family group" (rule
   * `mention_group`) or "...in a conversation" (`mention`). It BREAKS THROUGH
   * the person's mute for this chat (owner decision 2026-10-26); quiet hours
   * still hold (the rule's respect_quiet_hours). A mention the author took back
   * before this ran (edited or deleted away) sends nothing.
   */
  /**
   * PD-35 B5. Who a case event is for, read LIVE from the case (an owner who no
   * longer fits it -- chat.case_owner_fits -- is not told; B5 R2):
   *
   *   case.opened    told: the owner and the target department's manager
   *   case.assigned  told: the new owner. Signalled: also the previous owner
   *                  and the manager, whose lists change
   *   case.due_soon  told: the owner, or the manager when there is none; never
   *                  for a closed case
   *
   * Never told: the person who did it. "Told" is a PD-34 entry (category 'task',
   * action open_case) with a generic push; every recipient's actor room gets
   * the event itself, ids only, so Escalations refreshes.
   */
  /**
   * PD-52 (plan §7). Who is told, read now:
   *   complaint  the teacher's PD-35 supervisor (else the Teachers manager,
   *              chat.work_task_teacher_owner) and the PD-8 supervisor of the
   *              child -- or of each child of the family -- it is about; an
   *              entry with a generic push, quiet hours kept
   *   praise     the teacher's supervisor (else the Teachers manager): an
   *              entry only, no push
   * Never the teacher (the teacher is not a staff recipient here), never the
   * one who filed it, once per record and recipient (the dedupe key). The texts
   * are generic: no teacher, child, family or words of the parent.
   */
  private async deliverTeacherRecord(type: CommEventName, payload: Record<string, unknown>): Promise<void> {
    if (!this.pipeline) return;
    const teacherId = payload.teacherId as string | undefined;
    const record = (payload.entryId ?? payload.feedbackId) as string | undefined;
    if (!teacherId || !record) return;
    const complaint = type === CommEvent.TEACHER_COMPLAINT_RECEIVED;
    const ruleKey = complaint ? 'teacher_complaint_received' : 'teacher_praise_received';
    const learnerId = (payload.learnerId as string | null) ?? null;
    const familyId = (payload.familyId as string | null) ?? null;
    const [{ owner }] = await this.prisma.$queryRaw<Array<{ owner: string | null }>>`
      SELECT chat.work_task_teacher_owner(${teacherId}::uuid)::text AS owner`;
    const supervisors =
      complaint && (learnerId || familyId)
        ? await this.prisma.$queryRaw<Array<{ id: string }>>`
            SELECT DISTINCT ls.supervisor_id::text AS id
              FROM chat.learner_supervision ls
              JOIN chat.learner l ON l.id = ls.learner_id
             WHERE (${learnerId}::uuid IS NOT NULL AND l.id = ${learnerId}::uuid)
                OR (${learnerId}::uuid IS NULL AND l.family_id = ${familyId}::uuid)`
        : [];
    const by = (payload.recordedBy as string | null) ?? null;
    const told = [...new Set([owner, ...supervisors.map((x) => x.id)].filter((x): x is string => !!x && x !== by))];
    for (const recipientId of told) {
      const recipient = await this.identity.resolveActor(recipientId);
      if (!recipient || !recipient.isActive || recipient.kind !== ActorKind.STAFF) continue;
      await this.pipeline.emit({
        dedupeKey: `${ruleKey}:${record}:${recipientId}`,
        ruleKey,
        eventType: ruleKey,
        templateKey: ruleKey,
        recipientId,
        locale: recipient.locale,
        priority: complaint ? 'normal' : 'low',
        // Praise is an entry only (plan §7): no push.
        push: complaint,
        // The record's kind only; the page reads the record (PD-32 confinement: src/teacher-file).
        subject: { type: complaint ? 'teacher_complaint' : 'teacher_praise', id: record },
        refs: { teacherId, page: complaint ? 'attendance' : 'grants' },
        scheduledAt: new Date(),
      });
    }
  }

  /**
   * PD-32 amendment (owner, 2026-11-03). Told: the parent who filed the item,
   * if still an active parent -- never the family's other parent, the teacher
   * or staff. A Center entry that opens that one item (open_feedback) and a
   * push, under the parent's own 'conversation' push switch and quiet hours
   * (the pipeline's). Once per item, kind and parent (the dedupe key): a
   * changed reply, a retried event, two staff racing to the first reply are
   * one notification. Off when the rule is switched off. The text is generic.
   * A failure here throws, and the outbox retries the event; the reply that
   * caused it is already committed and is never undone.
   */
  private async deliverFeedbackNotice(payload: Record<string, unknown>): Promise<void> {
    if (!this.pipeline) return;
    const feedbackId = payload.feedbackId as string | undefined;
    const contactId = payload.contactId as string | undefined;
    const ruleKey = FEEDBACK_NOTICE_RULES[payload.notice as string];
    if (!feedbackId || !contactId || !ruleKey) return;
    const rule = await this.prisma.notificationRule.findUnique({ where: { key: ruleKey } });
    if (!rule || !rule.enabled) return;
    const recipient = await this.identity.resolveActor(contactId);
    if (!recipient || !recipient.isActive || recipient.kind !== ActorKind.CONTACT) return;
    await this.pipeline.emit({
      dedupeKey: `${ruleKey}:${feedbackId}:${contactId}`,
      ruleKey,
      eventType: ruleKey,
      templateKey: rule.templateKey,
      recipientId: contactId,
      locale: recipient.locale,
      priority: rule.priority,
      respectQuietHours: rule.respectQuietHours,
      push: rule.channel === 'push',
      // The item's id only; the parent reads it through /me/feedback (PD-32 confinement: src/teacher-file).
      subject: { type: 'feedback', id: feedbackId },
      refs: { feedbackId },
      scheduledAt: new Date(),
    });
  }

  /**
   * PD-57 (closure plan §4, `warned`): the fixed bilingual Code of Conduct
   * reminder to the warned person, once per warning (the dedupe key). The
   * texts take no variables and the entry carries no refs: nothing names the
   * report, the reporter, the message or the conversation. Someone no longer
   * live is not told.
   */
  private async deliverConductWarning(payload: Record<string, unknown>): Promise<void> {
    if (!this.pipeline) return;
    const recipientId = payload.recipientId as string | undefined;
    const warningId = payload.warningId as string | undefined;
    if (!recipientId || !warningId) return;
    const recipient = await this.identity.resolveActor(recipientId);
    if (!recipient || !recipient.isActive || recipient.kind !== payload.recipientKind) return;
    await this.pipeline.emit({
      dedupeKey: `conduct_warning:${warningId}:${recipientId}`,
      ruleKey: null,
      eventType: 'conduct_warning',
      templateKey: 'conduct_warning',
      recipientId,
      locale: recipient.locale,
      priority: 'normal',
      scheduledAt: new Date(),
    });
  }

  /**
   * PD-57 (roadmap §6.2): `message.created` to the conversation room. It never
   * carries a body; whoever blocked the author of a text, image, video, voice
   * or file message receives their own copy marked `hiddenByBlock`, so the
   * placeholder is drawn. Only the payload differs (perActor): who receives the
   * event is decided by the gateway exactly as before. Not realtime.gateway.ts
   * (#439's).
   */
  private async toThreadMarkingBlocked(conversationId: string, rawPayload: Record<string, unknown>): Promise<void> {
    // The REAL author decides who blocked them; PD-61: what a client is sent names the covered supervisor
    // when someone substituted (the substitute's own id never reaches a parent's socket).
    const authorId = rawPayload.authorId as string | null;
    const { displayAuthorId, ...rest } = rawPayload;
    const payload: Record<string, unknown> = typeof displayAuthorId === 'string' ? { ...rest, authorId: displayAuthorId } : rest;
    const blockers = authorId && hideableByBlock(payload.type as string) ? await blockersOf(this.prisma, authorId) : [];
    if (blockers.length === 0 || !this.realtime.toThreadAudience) {
      await this.realtime.toThread(conversationId, CommEvent.MESSAGE_CREATED, payload as never);
      return;
    }
    const perActor = Object.fromEntries(blockers.map((id) => [id, { ...payload, hiddenByBlock: true }]));
    await this.realtime.toThreadAudience(conversationId, CommEvent.MESSAGE_CREATED, payload as never, { perActor });
  }

  /**
   * PD-57 WP-2 (roadmap §6.3, A-2a): `block_created_manager` to each manager
   * whose notice was just written, once per (case, manager) -- the dedupe key.
   * In-app (the names, behind sign-in) and a push that names nobody, under the
   * normal quiet hours. Refs: the case only; being told grants nothing.
   */
  private async deliverBlockNotice(payload: Record<string, unknown>): Promise<void> {
    if (!this.pipeline) return;
    const reportId = payload.reportId as string | undefined;
    const managers = Array.isArray(payload.managerStaffIds) ? (payload.managerStaffIds as string[]) : [];
    if (!reportId || managers.length === 0) return;
    const [blocker, blocked] = await Promise.all([
      this.identity.resolveActor(payload.blockerId as string),
      this.identity.resolveActor(payload.blockedId as string),
    ]);
    const family = blocker?.kind === ActorKind.CONTACT && blocker.familyId
      ? await this.prisma.family.findUnique({ where: { id: blocker.familyId }, select: { displayName: true } })
      : null;
    for (const managerId of managers) {
      const recipient = await this.identity.resolveActor(managerId);
      if (!recipient || !recipient.isActive || recipient.kind !== ActorKind.STAFF || recipient.organizationId !== payload.organizationId) continue;
      await this.pipeline.emit({
        dedupeKey: `block_created_manager:${reportId}:${managerId}`,
        ruleKey: null,
        eventType: 'block_created_manager',
        templateKey: 'block_created_manager',
        recipientId: managerId,
        locale: recipient.locale,
        priority: 'normal',
        subject: { type: 'content_report', id: reportId },
        refs: { reportId },
        variables: {
          blocker_name: blocker?.displayName ?? '',
          blocked_name: blocked?.displayName ?? '',
          party_name: family?.displayName ?? blocker?.displayName ?? '',
        },
        scheduledAt: new Date(),
      });
    }
  }

  private async deliverCase(type: CommEventName, payload: Record<string, unknown>): Promise<void> {
    const caseId = payload.caseId as string | undefined;
    if (!caseId) return;
    const [c] = await this.prisma.$queryRaw<Array<{ status: string; owner_id: string | null; owner_fits: boolean; manager_id: string | null }>>`
      SELECT c.status, c.owner_id::text AS owner_id, d.manager_id::text AS manager_id,
             (c.owner_id IS NOT NULL AND chat.case_owner_fits(c.owner_id, c.target_department_id, c.teacher_id, c.learner_id)) AS owner_fits
        FROM chat.supervision_case c JOIN chat.department d ON d.id = c.target_department_id
       WHERE c.id = ${caseId}::uuid`;
    if (!c) return;
    const owner = c.owner_fits ? c.owner_id : null;
    const by = (payload.openedBy ?? payload.assignedBy ?? null) as string | null;
    const without = (ids: Array<string | null>) => [...new Set(ids.filter((x): x is string => !!x && x !== by))];

    let told: string[];
    let signalled: string[];
    let dedupe: (recipient: string) => string;
    let ruleKey: 'case_opened' | 'case_assigned' | 'case_due_soon';
    if (type === CommEvent.CASE_OPENED) {
      ruleKey = 'case_opened';
      told = without([owner, c.manager_id]);
      signalled = told;
      dedupe = (r) => `case_opened:${caseId}:${r}`;
    } else if (type === CommEvent.CASE_ASSIGNED) {
      ruleKey = 'case_assigned';
      // The owner the event named -- unless the case has since moved on.
      const named = payload.ownerId as string | null;
      told = named && named === owner ? without([named]) : [];
      // Every list that changed, the assigner's included (they may be the previous owner).
      signalled = [...new Set([owner, payload.previousOwnerId as string | null, c.manager_id].filter((x): x is string => !!x))];
      dedupe = (r) => `case_assigned:${caseId}:${r}:${String(payload.assignedAt ?? '')}`;
    } else {
      if (c.status === 'resolved' || c.status === 'cancelled') return;
      ruleKey = 'case_due_soon';
      told = without([owner ?? c.manager_id]);
      signalled = told;
      dedupe = (r) => `case_due_soon:${caseId}:${String(payload.dueOn ?? '')}:${r}`;
    }

    if (signalled.length > 0) await this.realtime.toUsers(signalled, type, payload as never);
    if (!this.pipeline) return;
    for (const recipientId of told) {
      const recipient = await this.identity.resolveActor(recipientId);
      if (!recipient || !recipient.isActive || recipient.kind !== ActorKind.STAFF) continue;
      await this.pipeline.emit({
        dedupeKey: dedupe(recipientId),
        ruleKey,
        eventType: ruleKey,
        templateKey: ruleKey,
        recipientId,
        locale: recipient.locale,
        priority: 'normal',
        subject: { type: 'supervision_case', id: caseId },
        refs: { caseId },
        scheduledAt: new Date(),
      });
    }
  }

  /**
   * PD-47 PR-4 (plan §3.10-§3.11). The task's STATE is read now; WHO did the
   * change, and for a hand-on whom it left and reached, come from the payload,
   * written with the change -- the task may have moved on since, and its
   * newest event is not this one.
   *
   *   signalled  every list that changed: the assignee, the person it left (a
   *              hand-on), the responsible managers, a teacher's supervisors
   *              (who read their tasks), and the super admin while it waits on
   *              a decision -- `task.changed`, ids only
   *   told       the one who must act now, a PD-34 'task' entry (action
   *              open_task) with a generic push:
   *                created, reassigned  the person it reached, if it is still
   *                                     theirs (a lesson report is not
   *                                     announced when raised: the teacher
   *                                     just taught it; it is when overdue)
   *                returned             the assignee
   *                out_of_scope         the responsible managers, else the
   *                                     super admin
   *                overdue              the assignee, once per due date; the
   *                                     decider while it waits on a decision
   *   settled    entries stop asking anything of whoever no longer must act:
   *              the person it left, the deciders once decided, everyone once
   *              closed, the old "overdue" once re-dated
   *
   * Never told: the person who did it. Never in any text: the task's title, an
   * amount, a card, a family or a child (a lock screen is not behind sign-in).
   */
  /** PD-55: the learner's family's active contacts, and the lesson's teacher if still the learner's. */
  private async rewardRecipientIds(learnerId: string, lessonId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      select c.id from chat.learner l
        join chat.contact c on c.family_id = l.family_id and c.is_active
       where l.id = ${learnerId}::uuid
      union
      select ls.teacher_id from chat.lesson ls
        join chat.learner l on l.id = ls.learner_id and l.teacher_id = ls.teacher_id
        join chat.teacher t on t.id = ls.teacher_id and t.is_active
       where ls.id = ${lessonId}::uuid and ls.learner_id = ${learnerId}::uuid`;
    return rows.map((r) => r.id);
  }

  private async deliverTask(payload: Record<string, unknown>): Promise<void> {
    const taskId = payload.taskId as string | undefined;
    const change = payload.change as string | undefined;
    const revision = Number(payload.revision ?? 0);
    if (!taskId || !change) return;
    const actor = typeof payload.actorId === 'string' ? payload.actorId : null;
    const left = typeof payload.fromAssignee === 'string' ? payload.fromAssignee : null;
    const reached = typeof payload.toAssignee === 'string' ? payload.toAssignee : null;
    // An overdue signal names the due date it was for; a task re-dated since is not overdue for it.
    const dueFor = typeof payload.dueAt === 'string' ? new Date(payload.dueAt).getTime() : null;
    const [t] = await this.prisma.$queryRaw<Array<{
      state: string; source_type: string | null; assignee: string; due_at: Date | null; overdue: boolean;
      unmanaged: boolean; managers: string[]; readers: string[]; admins: string[]; left_watchers: string[];
    }>>`
      SELECT t.state, t.source_type, t.due_at,
             (SELECT e.overdue FROM chat.work_task_effective(t.priority, t.floor_rule, t.due_at, t.source_floor, t.state,
                                                             now(), chat.work_task_academy_zone()) e) AS overdue,
             coalesce(t.assignee_staff_id, t.assignee_teacher_id)::text AS assignee,
             chat.work_task_unmanaged(t.organization_id, t.assignee_staff_id, t.assignee_teacher_id, t.created_by) AS unmanaged,
             ARRAY(SELECT s.id::text FROM chat.staff s
                    WHERE s.organization_id = t.organization_id AND s.is_active AND s.left_at IS NULL
                      AND chat.work_task_standing(s.id, t.organization_id, t.assignee_staff_id, t.assignee_teacher_id, t.created_by) = 'manager'
                    ORDER BY s.id) AS managers,
             -- A teacher's supervisors read their tasks (owner Q3): their lists change too.
             ARRAY(SELECT s.id::text FROM chat.staff s
                    WHERE s.organization_id = t.organization_id AND s.is_active AND s.left_at IS NULL
                      AND chat.work_task_standing(s.id, t.organization_id, t.assignee_staff_id, t.assignee_teacher_id, t.created_by) = 'supervisor'
                    ORDER BY s.id) AS readers,
             ARRAY(SELECT s.id::text FROM chat.staff s
                    WHERE s.organization_id = t.organization_id AND s.role = 'super_admin' AND s.is_active AND s.left_at IS NULL
                    ORDER BY s.id) AS admins,
             -- A hand-on changes the lists of whoever watched the person it LEFT too
             -- (their managers, a teacher's supervisors): ids only.
             ARRAY(SELECT s.id::text FROM chat.staff s
                    WHERE ${left}::uuid IS NOT NULL
                      AND s.organization_id = t.organization_id AND s.is_active AND s.left_at IS NULL
                      AND chat.work_task_standing(s.id, t.organization_id,
                            (SELECT x.id FROM chat.staff x WHERE x.id = ${left}::uuid),
                            (SELECT x.id FROM chat.teacher x WHERE x.id = ${left}::uuid), t.created_by) IN ('manager', 'supervisor')
                    ORDER BY s.id) AS left_watchers
        FROM chat.work_task t
       WHERE t.id = ${taskId}::uuid`;
    if (!t) return;
    const pending = t.state === 'open' || t.state === 'awaiting_decision';
    const deciding = t.state === 'awaiting_decision' || t.unmanaged;
    const signalled = [...new Set([t.assignee, left, ...t.managers, ...t.readers, ...t.left_watchers, ...(deciding ? t.admins : [])]
      .filter((x): x is string => !!x))];
    if (signalled.length > 0) {
      await this.realtime.toUsers(signalled, CommEvent.TASK_CHANGED, { taskId, revision, change } as never);
    }
    if (!this.pipeline) return;

    // Settled first.
    if (t.state === 'completed') await this.pipeline.taskLeft(taskId, 'done');
    else if (t.state === 'removed') await this.pipeline.taskLeft(taskId, 'cancelled');
    else if (change === 'reassigned') await this.pipeline.taskLeft(taskId, 'cancelled', t.assignee);
    // Decided: the deciders' "decision waiting" and "decision overdue" stop asking.
    else if (change === 'returned') await this.pipeline.taskLeft(taskId, 'done', t.assignee, ['task_out_of_scope', 'task_overdue_decision']);
    else if (change === 'due_changed') await this.pipeline.taskLeft(taskId, 'done', null, ['task_overdue', 'task_overdue_decision']);
    if (!pending) return;
    // A case's task is the owner's pointer; the case announces itself
    // (PD-35 case_opened / case_assigned / case_due_soon) -- never twice.
    // PD-57: so does a report (report_received_staff / _due_soon / _overdue).
    if (t.source_type === 'case' || t.source_type === 'content_report') return;

    const notFor = (ids: Array<string | null>) => [...new Set(ids.filter((x): x is string => !!x && x !== actor))];
    // The deciders: the responsible managers, else the super admin.
    const deciders = (() => {
      const pool = notFor(t.managers);
      return pool.length > 0 ? pool : notFor(t.admins);
    })();
    let told: string[] = [];
    let ruleKey: 'task_assigned' | 'task_returned' | 'task_out_of_scope' | 'task_overdue' | 'task_overdue_decision' | null = null;
    let key = String(revision);
    let status: 'open' | 'escalated' = 'open';
    let alsoOverdue = false;
    if ((change === 'created' && t.source_type !== 'lesson_report') || change === 'reassigned') {
      // Only if it is still theirs: a later hand-on tells whoever it reached then.
      const to = reached ?? t.assignee;
      ruleKey = 'task_assigned';
      told = to === t.assignee ? notFor([to]) : [];
    } else if (change === 'returned') {
      ruleKey = 'task_returned';
      told = notFor([t.assignee]);
      // Returned past its due date: the assignee also hears it is overdue, once
      // per due date (the deciders heard it while it waited on them) -- after
      // "returned", below.
      alsoOverdue = t.overdue && !!t.due_at;
    } else if (change === 'out_of_scope' && t.state === 'awaiting_decision') {
      ruleKey = 'task_out_of_scope';
      status = 'escalated';
      told = deciders;
    } else if (change === 'overdue' && t.due_at && (dueFor === null || dueFor === t.due_at.getTime())) {
      // Once per due date: re-dated and overdue again is a new notice. While it
      // waits on a decision, it is the decision that is overdue.
      key = String(t.due_at.getTime());
      if (t.state === 'awaiting_decision') {
        ruleKey = 'task_overdue_decision';
        status = 'escalated';
        told = deciders;
      } else {
        ruleKey = 'task_overdue';
        told = [t.assignee];
      }
    }
    if (!ruleKey) return;
    await this.tellTask(taskId, ruleKey, key, told, t.due_at, status);
    if (alsoOverdue && t.due_at) await this.tellTask(taskId, 'task_overdue', String(t.due_at.getTime()), [t.assignee], t.due_at, 'open');
  }

  /** One PD-47 task entry and its push per person; a "given" that still asks is not repeated. */
  private async tellTask(
    taskId: string,
    ruleKey: 'task_assigned' | 'task_returned' | 'task_out_of_scope' | 'task_overdue' | 'task_overdue_decision',
    key: string,
    told: readonly string[],
    dueAt: Date | null,
    status: 'open' | 'escalated',
  ): Promise<void> {
    if (!this.pipeline) return;
    for (const recipientId of told) {
      const recipient = await this.identity.resolveActor(recipientId);
      if (!recipient || !recipient.isActive) continue;
      // Handed away and back before reading it: one "given" that still asks is enough.
      if (ruleKey === 'task_assigned') {
        const asking = await this.prisma.notificationItem.findFirst({
          where: { subjectType: 'task', subjectId: taskId, recipientId, eventType: 'task_assigned', actedAt: null },
          select: { id: true },
        });
        if (asking) continue;
      }
      await this.pipeline.emit({
        dedupeKey: `${ruleKey}:${taskId}:${key}:${recipientId}`,
        ruleKey,
        eventType: ruleKey,
        templateKey: ruleKey,
        recipientId,
        locale: recipient.locale,
        priority: 'normal',
        subject: { type: 'task', id: taskId },
        refs: { taskId },
        scheduledAt: new Date(),
        task: { ownerId: recipientId, dueAt, status },
      });
    }
  }

  private async notifyMention(conversationId: string, payload: Record<string, unknown>): Promise<void> {
    const mentionId = payload.mentionId as string;
    const target = payload.targetActorId as string;
    const row = await this.prisma.messageMention.findUnique({ where: { id: mentionId }, select: { state: true } });
    if (!row || row.state === 'removed') return;
    const recipient = await this.identity.resolveActor(target);
    if (!recipient || !recipient.isActive) return;
    const ruleKey = mentionRuleFor(String(payload.conversationType ?? ''));
    // One per message per person: a role and a name reaching the same person are one ping.
    const dedupeKey = `mention:${payload.messageId as string}:${target}`;
    // PD-34 amendment (owner 2026-10-27): with the pipeline, a mention takes the
    // chat quiet hours (the person's own, else the chat default), never the cap.
    if (this.pipeline) {
      // Who mentioned them, by name, for the Center (behind sign-in) -- the push stays generic.
      const by = typeof payload.mentionedBy === 'string' ? (await this.identity.resolveActor(payload.mentionedBy))?.displayName ?? null : null;
      await this.pipeline.mentionPublished({
        ruleKey, recipientId: target, dedupeKey, locale: recipient.locale, conversationId,
        messageId: payload.messageId as string, mentionId, by,
      });
      return;
    }
    await this.notifications.scheduleByRule(ruleKey, {
      recipientId: target,
      dedupeKey,
      locale: recipient.locale,
      conversationId,
      variables: {},
    });
  }
}

/** PD-46: resolves who besides a lesson's teacher hears that it changed. */
/** PD-57 ENG-04: ReportEscalationService. */
export interface ReportDelivery {
  deliver(type: string, payload: Record<string, unknown>): Promise<void>;
}

export interface LessonAudience {
  staffFor(organizationId: string, lessons: ReadonlyArray<{ teacherId: string; learnerId: string | null }>): Promise<string[]>;
}
