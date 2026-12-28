/**
 * Realtime event contracts.
 *
 * Every event has a named constant and a typed payload. No code in this repo
 * emits a raw string event. AI #3 (mobile) and AI #4 (admin web) generate their
 * client types from this file; see docs/communication/realtime-events.md.
 *
 * PRIVACY: no payload carries a phone number, email or address. Actors appear
 * as opaque ids plus a display name.
 */

export const CommEvent = {
  MESSAGE_CREATED: 'message.created',
  MESSAGE_DELETED: 'message.deleted',
  /**
   * The author edited a message. Carries no body: a client re-reads the message
   * through the authorized REST path. An internal note's edit reaches staff only.
   */
  MESSAGE_UPDATED: 'message.updated',
  /**
   * DEPRECATED, never emitted. It would have fanned one recipient's read of
   * one message out to the whole room -- the roster RT-012 removed. PD-37
   * replaced it with MESSAGE_STATUS, to the author only.
   */
  MESSAGE_RECEIPT_UPDATED: 'message.receipt.updated',
  /**
   * PD-37: the ticks on the RECIPIENT'S OWN messages changed (sent ->
   * delivered -> read, the WhatsApp group rule over countable readers). To the
   * author's sockets only, through the conversation's delivery-time checks;
   * never to the room. Carries no reader: who read it is Message info.
   */
  MESSAGE_STATUS: 'message.status',
  /**
   * PD-37, OUTBOX ONLY -- never emitted to a client. A countable reader's read
   * or delivery cursor moved forward; the worker turns it into MESSAGE_STATUS
   * for the authors whose messages it covers. It names the reader, so it must
   * never reach the worker's default thread fan-out.
   */
  RECEIPTS_ADVANCED: 'receipts.advanced',
  REACTION_ADDED: 'reaction.added',
  REACTION_REMOVED: 'reaction.removed',
  TYPING_STARTED: 'typing.started',
  TYPING_STOPPED: 'typing.stopped',
  PRESENCE_CHANGED: 'presence.changed',
  CONVERSATION_UPDATED: 'conversation.updated',
  /** PD-80: a held message appeared or was decided. STAFF ONLY; names the chat, never a message or what was found. */
  SHIELD_CHANGED: 'shield.changed',
  MEMBERSHIP_CHANGED: 'conversation.membership_changed',
  /**
   * To each ADDED member's own actor room: "a conversation you belong to now
   * exists for you". The thread-room copy of MEMBERSHIP_CHANGED cannot reach
   * them -- a client subscribes only to conversations it already knows -- so
   * without this a parent learns of a new conversation only on a manual
   * refresh. Carries the id and nothing else; the client re-reads its list.
   */
  CONVERSATION_ADDED: 'conversation.added',
  APPROVAL_REQUESTED: 'approval.requested',
  APPROVAL_DECIDED: 'approval.decided',
  /** A call was created and is ringing. */
  CALL_INCOMING: 'call.incoming',
  /** A participant ANSWERED, at the application level (POST /calls/:id/accept). */
  CALL_ACCEPTED: 'call.accepted',
  /** A participant refused a ringing call. */
  CALL_DECLINED: 'call.declined',
  /** The call reached a terminal state and carries its outcome. */
  CALL_ENDED: 'call.ended',
  /**
   * CHATSCHED-013: an active call fell below two connected participants by an
   * unexpected media departure. It ends as `connection_lost` at `until` unless
   * somebody rejoins first.
   */
  CALL_INTERRUPTED: 'call.interrupted',
  /** CHATSCHED-013: a rejoin within the grace brought the call back. */
  CALL_RESUMED: 'call.resumed',
  /**
   * MEDIA PRESENCE, not application acceptance: this participant is actually
   * connected to the LiveKit room.
   *
   * NOT EMITTED TODAY, deliberately. Only the media server knows it, and the
   * only honest source is a LiveKit webhook, which does not exist yet. Emitting
   * it from `POST /calls/:id/accept` would assert a media connection nobody has
   * observed — a client would render "connected" for a participant whose device
   * had not joined, or never could. `call.accepted` is the event that HTTP
   * accept legitimately produces, and it is what the API emits.
   */
  CALL_PARTICIPANT_JOINED: 'call.participant_joined',
  /** The media-presence counterpart of the above. Also not emitted yet. */
  CALL_PARTICIPANT_LEFT: 'call.participant_left',
  NOTIFICATION_CREATED: 'notification.created',
  /**
   * PD-34: the person's Notification Center changed (an entry appeared, was
   * read or withdrawn). To that person's actor room only; carries the unread
   * count and nothing else -- the client refetches through the authorized REST
   * path.
   */
  INBOX_CHANGED: 'notification.inbox_changed',
  /**
   * PD-34: a person read a conversation up to a point, so their OTHER devices
   * clear the badge. To that person's actor room only, never the thread.
   */
  CONVERSATION_READ: 'conversation.read',
  /**
   * PD-91: a person marked a conversation unread (or took the mark off) -- to that person's actor room only, so their
   * other devices show it. A signal like conversation.read: the client re-reads the list.
   */
  CONVERSATION_UNREAD_MARKED: 'conversation.unread_marked',
  STORY_PUBLISHED: 'story.published',
  STORY_RETIRED: 'story.retired',
  /**
   * PD-55: a teacher rewarded a learner during their lesson (or celebrated
   * them). To the learner's live family contacts and the teacher, each to
   * their own actor room -- never a conversation room. Resolved when the
   * outbox drains, so a contact removed meanwhile is not told.
   */
  LEARNER_REWARD_GIVEN: 'learner.reward_given',
  /** PD-55: the teacher withdrew a mistaken reward (within 2 minutes). Same audience. */
  LEARNER_REWARD_UNDONE: 'learner.reward_undone',
  /**
   * PD-9: a lesson closed with its outcome -- what Core needs to keep billing,
   * credits and payroll right. Carries no conversationId on purpose: it is for
   * Core, never fanned out to a thread.
   */
  LESSON_CLOSED: 'lesson.closed',
  /**
   * PD-11 T2: what a supervisor did about a teacher-cancelled lesson nobody
   * replaced -- a family credit or a package extension is Core's to apply.
   * For Core; no conversationId.
   */
  LESSON_MAKEUP_RESOLVED: 'lesson.makeup_resolved',
  /**
   * PD-46: a lesson changed (created, moved, closed, paused, transferred...). A
   * SIGNAL, not content: to the lesson's teacher, the staff whose calendar scope
   * covers it (decided at delivery) and the family's conversations. Clients
   * refetch through their own authorized routes; `revision` orders signals.
   */
  LESSON_CHANGED: 'lesson.changed',
  /**
   * PD-46: many lessons of these teachers changed at once (weekly
   * materialization) -- refresh their calendars. One per batch, never one per lesson.
   */
  SCHEDULE_REFRESHED: 'schedule.refreshed',
  /**
   * PD-35 B5, for PD-34 to deliver: an escalation case was opened (to its
   * owner), assigned to someone else (to the new owner), or is due tomorrow.
   * No conversationId and no title or body: a consumer reads the case.
   */
  CASE_OPENED: 'case.opened',
  CASE_ASSIGNED: 'case.assigned',
  CASE_DUE_SOON: 'case.due_soon',
  /**
   * PD-52 (plan §7), for PD-34 to deliver: a complaint about a teacher arrived
   * -- a parent's from the app, or a staff complaint that names a family -- and
   * a parent praised a teacher. Ids only; the worker reads the record. The
   * teacher is never told.
   */
  TEACHER_COMPLAINT_RECEIVED: 'teacher_records.complaint_received',
  TEACHER_PRAISE_RECEIVED: 'teacher_records.praise_received',
  /**
   * PD-32 amendment, for PD-34 to deliver to the parent who filed a feedback
   * item: the first reply to it, and an app complaint going into review or
   * being resolved. Ids only; the parent reads the item through /me/feedback.
   */
  FAMILY_FEEDBACK_NOTICE: 'family_feedback.notice',
  /**
   * PD-47: a task changed (created, commented, disputed, returned, reassigned,
   * completed, removed, its due date). A refetch signal, not content: ids and
   * the revision only. No conversationId.
   * TODO(PD-47 PR-4): delivered by OutboxWorker to the assignee, the previous
   * assignee and the responsible managers' actor rooms, beside #223's
   * deliverCase; until then it falls to the worker's default branch and reaches
   * no one.
   */
  TASK_CHANGED: 'task.changed',
  /**
   * PD-57 WP-2 (roadmap §6.3, A-2a): a block was made and these responsible
   * managers were newly told of it (chat.actor_block_manager_notice rows just
   * inserted; a re-block while the case is open names nobody and is not sent).
   * Ids only, NEVER a conversation: the worker sends each one
   * `block_created_manager` (in-app + push, normal quiet hours).
   */
  BLOCK_CREATED: 'moderation.block_created',
  /**
   * PD-57 ENG-04: a report reached an SLA stage unresolved (`due_soon` at 18 h,
   * `overdue` at 24 h), written once per stage by the sweep with its marker
   * (chat.content_report_alert). Ids only; ReportEscalationService delivers it.
   */
  REPORT_ESCALATED: 'report.escalated',
  /**
   * PD-57 (roadmap §5.4): a report was filed (`change: created`), or an open one
   * was raised to child_safety by a duplicate (`change: raised`). Ids and the
   * priority only: NEVER the conversation (the worker would fan it out to the
   * conversation's room, where the reported person listens), the target, the
   * reporter or any content.
   * Delivered by ReportEscalationService (ENG-04): report_received_staff to the
   * responsible managers, or report_child_safety at once to every Super Admin
   * and holder of moderation.child_safety.
   */
  REPORT_CREATED: 'report.created',
  /**
   * PD-57: a report was closed with its answer to the reporter. Ids only.
   * Delivered to the reporter as report_answered by ReportEscalationService (ENG-04).
   */
  REPORT_ANSWERED: 'report.answered',
  /**
   * PD-57 closure plan §4: a report was resolved as `warned`. The worker sends
   * the reported person the fixed Code of Conduct reminder (`conduct_warning`).
   * The payload names the recipient and a warning id of its own, NEVER the
   * report, the reporter, the message or the conversation.
   */
  CONDUCT_WARNING: 'moderation.conduct_warning',
  /**
   * PD-68, for Core: a supervisor decided whether a lesson counts (counted / not counted). Core holds the package and the
   * payment, so it must hear that one lesson went back to the package, or was taken from it, and why. Ids, the decision and
   * the reason code only: never the supervisor's free text, a child's name or a family.
   */
  LESSON_COUNTING_CHANGED: 'lesson.counting_changed',
  /**
   * PD-79, for Core: a supervisor merged a lesson with the next one (the package loses two lessons, not one), extended its
   * minutes, or undid either. Ids, numbers and the kind only: never a name or the supervisor's free text.
   */
  LESSON_LENGTH_CHANGED: 'lesson.length_changed',
  /** PD-11 T3, for Core: a learner changed teacher in Chat. */
  LEARNER_TRANSFERRED: 'learner.transferred',
  /** PD-11 T3, for Core: a learner's study paused, resumed or stopped -- Core holds the package. */
  LEARNER_ENROLLMENT_CHANGED: 'learner.enrollment_changed',
  /** PD-11 T3, for Core/HR: a teacher bonus was recorded. The amount is payroll's, not Chat's. */
  TEACHER_BONUS_RECORDED: 'teacher.bonus_recorded',
  /** PD-12 S2, for Core payroll: a deduction step was confirmed. The amount is payroll's, never Chat's. */
  TEACHER_DEDUCTION_APPLIED: 'teacher.deduction_applied',
  /** PD-12 S2, for Core/HR: a teacher was suspended, temporarily (with dates) or permanently. */
  TEACHER_SUSPENDED: 'teacher.suspended',
  /**
   * PD-36: someone was @mentioned -- one event per mentioned person. The push
   * is scheduled from it (rule `mention` / `mention_group`); PD-34's
   * notification pipeline subscribes to it. To the target's own actor room as
   * well, so their chat list moves the conversation to the top at once.
   */
  MENTION_CREATED: 'mention.created',
  /**
   * PD-36: a summons changed state (joined, dismissed, expired, void, removed) -- to the thread, so an open Group Info re-reads its
   * "Mentioned -- waiting" rows, and to the target's actor room.
   */
  MENTION_UPDATED: 'mention.updated',
  /**
   * PD-94: a message draft was saved, sent or deleted. A refetch signal for the people who may see that draft (its writer
   * and, for a shared staff draft, staff who may open the chat), never a teacher or a parent who is not its writer. Ids,
   * the revision and the kind of change only: NEVER the text, a name or the media.
   */
  DRAFT_CHANGED: 'draft.changed',
} as const;

export type CommEventName = (typeof CommEvent)[keyof typeof CommEvent];

export interface MessageCreatedPayload {
  conversationId: string;
  messageId: string;
  seq: string;
  authorKind: string;
  authorId: string | null;
  /** PD-61: the covered supervisor a substitute wrote as; the client copy shows this as the author. */
  displayAuthorId?: string;
  type: string;
  visibility: string;
  moderation: string;
  createdAt: string;
  /**
   * PD-33 / PD-35: an announcement line (a cover starting or ending, a seat
   * taken or left) that reaches open screens but sends no push -- one per
   * conversation would be a push storm. Absent = an ordinary message.
   */
  silent?: boolean;
  /**
   * PD-57: set only on the copy a blocker of the author receives (the author's
   * text, image, video, voice or file message), so the placeholder is drawn.
   * The payload never carries a body for anyone.
   */
  hiddenByBlock?: boolean;
}

export interface MentionCreatedPayload {
  mentionId: string;
  conversationId: string;
  messageId: string;
  /** The conversation's type, so a consumer words the push without a read. */
  conversationType: string;
  targetActorId: string;
  targetKind: string;
  mentionedBy: string;
  /** 'member': a highlight and a ping. 'summons': a non-member staff member asked to step in. */
  kind: 'member' | 'summons';
  viaRole: 'supervisor' | 'admin' | null;
  createdAt: string;
}

export interface MentionUpdatedPayload {
  mentionId: string;
  conversationId: string;
  targetActorId: string;
  state: string;
}

export interface MessageDeletedPayload {
  conversationId: string;
  messageId: string;
  deletedForAll: boolean;
}

export interface MessageUpdatedPayload {
  conversationId: string;
  messageId: string;
  visibility: string;
  editedAt: string;
  /** The message's seq, when a client may hold it outside its newest page and should re-read just it. */
  seq?: string;
}

export interface MessageReceiptUpdatedPayload {
  conversationId: string;
  messageId: string;
  actorId: string;
  state: string;
  at: string;
}

export interface ReactionPayload {
  conversationId: string;
  messageId: string;
  actorId: string;
  emoji: string;
}

/** PD-37: new ticks on the recipient's own messages. */
export interface MessageStatusPayload {
  conversationId: string;
  items: Array<{ messageId: string; seq: string; status: 'sent' | 'delivered' | 'read' }>;
}

/** PD-37, outbox only: a reader's cursor moved from `fromSeq` (exclusive) to `toSeq`. */
export interface ReceiptsAdvancedPayload {
  conversationId: string;
  actorId: string;
  kind: 'delivered' | 'read';
  fromSeq: string;
  toSeq: string;
}

export interface TypingPayload {
  conversationId: string;
  actorId: string;
  displayName: string;
  /** Chat basics: 'typing' (absent = typing, for old clients) or 'recording' a voice note. */
  activity?: 'typing' | 'recording';
}

export interface PresencePayload {
  actorId: string;
  state: 'online' | 'offline';
  lastSeenAt: string | null;
}

export interface ShieldChangedPayload {
  conversationId: string;
}

export interface ConversationUpdatedPayload {
  conversationId: string;
  familyId: string | null;
  state: string;
  needsReply: boolean;
  lastActivityAt: string;
  handlerId: string | null;
}

export interface MembershipChangedPayload {
  conversationId: string;
  added: string[];
  removed: string[];
}

export interface ConversationAddedPayload {
  conversationId: string;
}

export interface ApprovalRequestedPayload {
  conversationId: string;
  messageId: string;
  approvalId: string;
  requestedBy: string;
}

export interface ApprovalDecidedPayload {
  conversationId: string;
  messageId: string;
  approvalId: string;
  decision: string;
  rejectionReason: string | null;
}

/**
 * `call.incoming`.
 *
 * `roomName` is deliberately NOT here. The room handle comes back from
 * `POST /calls/:id/token` together with the token that makes it usable, which
 * is the authorized path; broadcasting it to a room as well adds nothing a
 * participant can act on and puts a media handle in a fan-out payload. The
 * fewer places it appears, the less a future routing mistake can leak.
 */
export interface CallPayload {
  callId: string;
  conversationId: string;
  type: string;
  initiatorId: string;
  /** Never a phone number. */
  initiatorName: string;
  /**
   * The caller's OWN role (staff: the role key, e.g. "supervisor"; teacher: "teacher"; null otherwise). A substitute is
   * shown as herself -- the message mask (PD-61) deliberately does NOT apply to a voice.
   */
  initiatorRole: string | null;
  /** True only for the official academy account (chat.staff.is_official_academy). Never derived from a name or a role. */
  initiatorOfficialAcademy: boolean;
  /**
   * True for the official academy account AND for any staff member or teacher of the organization that has it
   * (`Actor.verifiedOrganization`): the call screen draws the verified check. Derived, never stored per person.
   */
  initiatorVerified: boolean;
}

export interface CallEndedPayload {
  callId: string;
  conversationId: string;
  outcome: string;
  durationSeconds: number | null;
  /**
   * CHATSCHED-013: why it ended (CallEndReason). Optional on the wire: a
   * client from before it ignores the field and still reads the outcome.
   */
  reason?: string;
}

/** CHATSCHED-013: `call.interrupted` (with `until`) and `call.resumed`. */
export interface CallConnectionPayload {
  callId: string;
  conversationId: string;
  /** When the call ends as connection_lost unless someone rejoins (ISO). */
  until?: string;
}

/**
 * `call.accepted`, `call.declined`, `call.participant_joined`,
 * `call.participant_left`.
 *
 * `conversationId` is the ROUTING field and is not optional. The outbox worker
 * routes a call event to `conversation:<id>`; an event that arrives without one
 * cannot be routed and used to be discarded in silence — which is precisely why
 * a caller never learned that the callee had answered or refused.
 *
 * Every field is server-derived: `conversationId` from `chat.call`, `actorId`
 * from the authenticated actor. Nothing here is taken from the request.
 */
export interface CallParticipantPayload {
  callId: string;
  conversationId: string;
  actorId: string;
  /**
   * OA-12, `call.participant_left` only: set when the SERVER took this
   * participant off a call that goes on (CallParticipantLeftReason), and then
   * delivered to every participant's own room -- the removed one included --
   * rather than the conversation room. Absent on media presence.
   */
  reason?: string;
}

export interface InboxChangedPayload {
  recipientId: string;
  unread: number;
}

export interface ConversationReadPayload {
  conversationId: string;
  actorId: string;
  lastReadSeq: string;
}

export interface ConversationUnreadMarkedPayload {
  conversationId: string;
  actorId: string;
  marked: boolean;
}

export interface NotificationCreatedPayload {
  notificationId: string;
  recipientId: string;
  eventType: string;
  title: string;
  body: string;
  conversationId: string | null;
}

/**
 * A story went live.
 *
 * Carries NO story body, NO title and NO media URL, and no recipient list. It is
 * a nudge to refetch `/stories/feed`, which re-runs the audience join and the
 * expiry check for whoever is asking. Putting the content here would mean the
 * fan-out itself had to be audience-correct, and a bug in the fan-out would leak
 * a publication rather than merely fail to announce it.
 *
 * `recipientCount` is for the publisher's own screen; it names nobody.
 */
export interface StoryPublishedPayload {
  storyId: string;
  publishedAt: string;
  /** Null: stories published since 2026-10-17 do not expire. */
  expiresAt: string | null;
  hasMedia: boolean;
  recipientCount: number;
}

/** A story stopped being readable -- expired by the sweep, or deleted by an operator. */
export interface StoryRetiredPayload {
  storyId: string;
  reason: 'expired' | 'deleted';
  at: string;
}

/** PD-55: what the family's app needs to celebrate -- nothing about anyone else's child. */
export interface LearnerRewardGivenPayload {
  learnerId: string;
  lessonId: string;
  eventId: string;
  kind: 'star' | 'sticker' | 'praise' | 'celebration';
  stickerKey: string | null;
  praiseKey: string | null;
  praiseText: string | null;
  /** This learner's stars in this lesson, after this reward. */
  stars: number;
  /** PD-55 PR-5: the badge those stars earned, and the stars the next one needs. */
  badge: 'bronze' | 'silver' | 'gold' | null;
  nextBadgeAt: number | null;
}

export interface LearnerRewardUndonePayload {
  learnerId: string;
  lessonId: string;
  /** The reward withdrawn. */
  eventId: string;
  stars: number;
}

export interface DraftChangedPayload {
  conversationId: string;
  draftId: string;
  ownerId: string;
  change: 'saved' | 'deleted' | 'sent';
  rev: number;
}

export interface CommEventPayloads {
  [CommEvent.MESSAGE_CREATED]: MessageCreatedPayload;
  [CommEvent.MESSAGE_DELETED]: MessageDeletedPayload;
  [CommEvent.MESSAGE_UPDATED]: MessageUpdatedPayload;
  [CommEvent.MESSAGE_RECEIPT_UPDATED]: MessageReceiptUpdatedPayload;
  [CommEvent.MESSAGE_STATUS]: MessageStatusPayload;
  [CommEvent.RECEIPTS_ADVANCED]: ReceiptsAdvancedPayload;
  [CommEvent.REACTION_ADDED]: ReactionPayload;
  [CommEvent.REACTION_REMOVED]: ReactionPayload;
  [CommEvent.TYPING_STARTED]: TypingPayload;
  [CommEvent.TYPING_STOPPED]: TypingPayload;
  [CommEvent.PRESENCE_CHANGED]: PresencePayload;
  [CommEvent.CONVERSATION_UPDATED]: ConversationUpdatedPayload;
  [CommEvent.SHIELD_CHANGED]: ShieldChangedPayload;
  [CommEvent.MEMBERSHIP_CHANGED]: MembershipChangedPayload;
  [CommEvent.CONVERSATION_ADDED]: ConversationAddedPayload;
  [CommEvent.APPROVAL_REQUESTED]: ApprovalRequestedPayload;
  [CommEvent.APPROVAL_DECIDED]: ApprovalDecidedPayload;
  [CommEvent.CALL_INCOMING]: CallPayload;
  [CommEvent.CALL_ACCEPTED]: CallParticipantPayload;
  [CommEvent.CALL_DECLINED]: CallParticipantPayload;
  [CommEvent.CALL_ENDED]: CallEndedPayload;
  [CommEvent.CALL_INTERRUPTED]: CallConnectionPayload;
  [CommEvent.CALL_RESUMED]: CallConnectionPayload;
  [CommEvent.CALL_PARTICIPANT_JOINED]: CallParticipantPayload;
  [CommEvent.CALL_PARTICIPANT_LEFT]: CallParticipantPayload;
  [CommEvent.NOTIFICATION_CREATED]: NotificationCreatedPayload;
  [CommEvent.INBOX_CHANGED]: InboxChangedPayload;
  [CommEvent.CONVERSATION_READ]: ConversationReadPayload;
  [CommEvent.CONVERSATION_UNREAD_MARKED]: ConversationUnreadMarkedPayload;
  [CommEvent.STORY_PUBLISHED]: StoryPublishedPayload;
  [CommEvent.STORY_RETIRED]: StoryRetiredPayload;
  [CommEvent.LEARNER_REWARD_GIVEN]: LearnerRewardGivenPayload;
  [CommEvent.LEARNER_REWARD_UNDONE]: LearnerRewardUndonePayload;
  [CommEvent.LESSON_CLOSED]: LessonClosedPayload;
  [CommEvent.LESSON_MAKEUP_RESOLVED]: LessonMakeupResolvedPayload;
  [CommEvent.LESSON_CHANGED]: LessonChangedPayload;
  [CommEvent.SCHEDULE_REFRESHED]: ScheduleRefreshedPayload;
  [CommEvent.LESSON_COUNTING_CHANGED]: LessonCountingChangedPayload;
  [CommEvent.LESSON_LENGTH_CHANGED]: LessonLengthChangedPayload;
  [CommEvent.LEARNER_TRANSFERRED]: LearnerTransferredPayload;
  [CommEvent.LEARNER_ENROLLMENT_CHANGED]: LearnerEnrollmentChangedPayload;
  [CommEvent.TEACHER_BONUS_RECORDED]: TeacherBonusRecordedPayload;
  [CommEvent.TEACHER_DEDUCTION_APPLIED]: TeacherDeductionAppliedPayload;
  [CommEvent.TEACHER_SUSPENDED]: TeacherSuspendedPayload;
  [CommEvent.MENTION_CREATED]: MentionCreatedPayload;
  [CommEvent.MENTION_UPDATED]: MentionUpdatedPayload;
  [CommEvent.DRAFT_CHANGED]: DraftChangedPayload;
  [CommEvent.CASE_OPENED]: CaseOpenedPayload;
  [CommEvent.CASE_ASSIGNED]: CaseAssignedPayload;
  [CommEvent.CASE_DUE_SOON]: CaseDueSoonPayload;
  [CommEvent.TEACHER_COMPLAINT_RECEIVED]: TeacherRecordReceivedPayload;
  [CommEvent.TEACHER_PRAISE_RECEIVED]: TeacherRecordReceivedPayload;
  [CommEvent.FAMILY_FEEDBACK_NOTICE]: FamilyFeedbackNoticePayload;
  [CommEvent.TASK_CHANGED]: TaskChangedPayload;
  [CommEvent.REPORT_ESCALATED]: ReportEscalatedPayload;
  [CommEvent.REPORT_CREATED]: ReportCreatedPayload;
  [CommEvent.REPORT_ANSWERED]: ReportAnsweredPayload;
  [CommEvent.CONDUCT_WARNING]: ConductWarningPayload;
  [CommEvent.BLOCK_CREATED]: BlockCreatedPayload;
}

/** PD-57 ENG-04. Ids and the stage only. */
export interface ReportEscalatedPayload {
  organizationId: string;
  reportId: string;
  stage: 'due_soon' | 'overdue';
}

/** PD-57. No conversationId, no content: ENG-04 reads the report through its own path. */
export interface ReportCreatedPayload {
  organizationId: string;
  reportId: string;
  priority: 'urgent' | 'normal';
  change: 'created' | 'raised';
}

/** PD-57. Ids only. */
export interface ReportAnsweredPayload {
  organizationId: string;
  reportId: string;
}

/** PD-57. The warned person; `warningId` is the notification's own key, unrelated to the report. */
export interface ConductWarningPayload {
  organizationId: string;
  warningId: string;
  recipientKind: 'contact' | 'teacher' | 'staff';
  recipientId: string;
}

/** PD-57 WP-2. Ids only. */
export interface BlockCreatedPayload {
  organizationId: string;
  blockId: string;
  reportId: string;
  blockerKind: 'contact' | 'teacher';
  blockerId: string;
  blockedKind: 'contact' | 'teacher' | 'staff';
  blockedId: string;
  managerStaffIds: string[];
}

/** PD-47. A client drops a revision lower than one it has; it refetches through its own authorized route. */
export interface TaskChangedPayload {
  taskId: string;
  revision: number;
  change: 'created' | 'commented' | 'out_of_scope' | 'returned' | 'reassigned' | 'completed' | 'removed' | 'due_changed' | 'priority_changed' | 'source_withdrawn' | 'source_restored' | 'source_raised'
    /** PD-47 PR-4: not a change of the row -- it passed its due date (TaskService.sweepOverdue, once per due date). */
    | 'overdue';
  /**
   * PD-47 PR-4, written WITH the change (never read back later, when the task
   * may have moved on): who did it (null: the system), and for a hand-on whom
   * it left and whom it reached. Ids only.
   */
  actorId?: string | null;
  fromAssignee?: string | null;
  toAssignee?: string | null;
  /** 'overdue': the due date it is overdue for (a task re-dated since is not). */
  dueAt?: string | null;
}

/**
 * PD-52. Ids only. `entryId` is the supervision entry (a complaint);
 * `feedbackId` the parent's feedback (an app complaint or praise). Who filed
 * it (`recordedBy`, null for a parent) is not told about it.
 */
export interface TeacherRecordReceivedPayload {
  organizationId: string;
  teacherId: string;
  entryId: string | null;
  feedbackId: string | null;
  learnerId: string | null;
  familyId: string | null;
  recordedBy: string | null;
}

/**
 * PD-32 amendment. Ids only -- never the feedback's words or the reply.
 * `contactId` is the parent who filed it (the one told); `notice` what happened.
 */
export interface FamilyFeedbackNoticePayload {
  organizationId: string;
  feedbackId: string;
  contactId: string;
  /** complaint_resolved: resolved with a reply to read; complaint_closed: resolved without one. */
  notice: 'replied' | 'complaint_in_review' | 'complaint_resolved' | 'complaint_closed';
}

/** PD-35 B5. Ids only: PD-34 reads the case through its own authorized path. */
export interface CaseOpenedPayload {
  caseId: string;
  organizationId: string;
  targetDepartmentId: string;
  ownerId: string | null;
  openedBy: string;
}

export interface CaseAssignedPayload {
  caseId: string;
  organizationId: string;
  ownerId: string | null;
  previousOwnerId: string | null;
  assignedBy: string;
  /** When, so each assignment (back and forth too) is its own notification. */
  assignedAt: string;
}

export interface CaseDueSoonPayload {
  caseId: string;
  organizationId: string;
  ownerId: string | null;
  /** YYYY-MM-DD, the academy's calendar. */
  dueOn: string;
}

export interface LearnerTransferredPayload {
  transferId: string;
  learnerId: string;
  fromTeacherId: string | null;
  toTeacherId: string;
  reasonCode: string;
}

export interface LessonCountingChangedPayload {
  lessonId: string;
  learnerId: string;
  teacherId: string;
  /** The append-only chat.lesson_count_decision row: one event per decision, so Core can de-duplicate on it. */
  decisionId: string;
  /** What the lesson is now: taken from the package (true) or returned to it (false). */
  counts: boolean;
  wasCounted: boolean;
  /** The lesson's recorded outcome (what happened); a decision never changes it. */
  outcome: string;
  /** The supervisor's reason, a code of chat.lesson_reason (kind counting). */
  reasonCode: string;
  startsAt: string;
  decidedAt: string;
}

export interface LessonLengthChangedPayload {
  lessonId: string;
  learnerId: string;
  teacherId: string;
  /** One id per supervisor action (merge, extension of one or all remaining, or the undo of one): Core de-duplicates on it. */
  batchId: string;
  action: 'merge' | 'extend' | 'undo';
  /** Lessons changed by this action: 1, or every remaining lesson of the package for an extension to "all". */
  lessonIds: string[];
  /** The lesson a merge removed from the schedule (restored again by the undo); null otherwise. */
  mergedLessonId: string | null;
  /** Package lessons the lesson costs now / before: 2 / 1 after a merge. */
  weight: number;
  previousWeight: number;
  minutes: number;
  previousMinutes: number;
  /** Whether the lesson counts toward the package right now (chat.lesson_counts). */
  counts: boolean;
  startsAt: string;
}

export interface LearnerEnrollmentChangedPayload {
  learnerId: string;
  suspensionId: string;
  status: 'paused' | 'resumed' | 'left';
  startsOn: string;
  returnOn: string | null;
  /** PD-63 stage 5: why (the suspension's reason code), so Core can tell an exam break from a teacher's emergency. */
  reasonCode?: string;
}

export interface TeacherBonusRecordedPayload {
  teacherId: string;
  entryId: string;
}

export interface TeacherDeductionAppliedPayload {
  teacherId: string;
  violationId: string;
  /** 1 or 2: the first or second deduction of the month. */
  step: 1 | 2;
  /** YYYY-MM, the payroll month it belongs to. */
  month: string;
}

export interface TeacherSuspendedPayload {
  teacherId: string;
  suspensionId: string;
  violationId: string;
  kind: 'temporary' | 'permanent';
  startsOn: string;
  endsOn: string | null;
}

export interface LessonMakeupResolvedPayload {
  lessonId: string;
  learnerId: string;
  teacherId: string;
  action: string;
  durationMinutes: number;
}

/** PD-46 §3.3. What changed: `external` is a change the safety net found (a writer that did not announce). */
export type LessonChange = 'created' | 'moved' | 'cancelled' | 'outcome' | 'held' | 'paused' | 'transferred' | 'trial' | 'length' | 'external';

export interface LessonChangedPayload {
  lessonId: string;
  revision: number;
  change: LessonChange;
  teacherId: string;
  learnerId: string | null;
  organizationId: string;
  startsAt: string;
  /** For a move: where it was. Null otherwise. */
  previousStartsAt: string | null;
  /** The family's conversations that refresh (their lesson tickets and live card footers). */
  conversationIds: string[];
}

export interface ScheduleRefreshedPayload {
  organizationId: string;
  teacherIds: string[];
  /** Their learners in this batch, so a PD-8 supervisor (scoped by learner) hears it too. */
  learnerIds: string[];
}

export interface LessonClosedPayload {
  lessonId: string;
  /** Null for a trial (PD-11 T4), which is for a prospect. */
  learnerId: string | null;
  teacherId: string;
  kind: string;
  outcome: string;
  startsAt: string;
  endsAt: string;
  /** True when a ruling changed an outcome Core was already told about. */
  correction: boolean;
}

/** Rooms a socket may join. Never a client-supplied raw string. */
export const room = {
  conversation: (id: string) => `conversation:${id}`,
  actor: (id: string) => `actor:${id}`,
  /** RT-009: every socket of one session (rebound on refresh rotation). */
  session: (id: string) => `session:${id}`,
  /** RT-009: every socket of one account. */
  account: (id: string) => `account:${id}`,
};

/**
 * RT-009. Sent by the gateway itself -- never through the outbox -- to a socket
 * the moment it is removed from a conversation room because its access ended.
 * Clients that do not know it ignore it; the security property is the room
 * removal, not the notice.
 */
export const CONVERSATION_ACCESS_REVOKED = 'conversation.access_revoked';
