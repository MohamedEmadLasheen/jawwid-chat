import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Brief section 1: "All thresholds/weights/windows live in a config table."
 * Brief section 12: "Every number in this brief is treated as a config default
 * with a comment 'initial hypothesis'."
 *
 * Nothing in the communication engine may hardcode one of these numbers.
 */
/** PD-38: a category's default shift -- wall-clock "HH:MM" in the teacher's zone, ISO weekdays. */
export interface ShiftDefault {
  start: string;
  end: string;
  weekdays: number[];
}

export const COMMUNICATION_CONFIG_DEFAULTS = {
  /** initial hypothesis - window in which a sender may delete for everyone */
  'communication.delete_for_everyone_window_minutes': 60,
  /** initial hypothesis - window in which an author may edit a text message */
  'communication.edit_window_minutes': 15,
  /** initial hypothesis - brief section 4 handoff.grace_minutes */
  'handoff.grace_minutes': 15,
  /** initial hypothesis - brief section 9 "batch wait ~60s" */
  'automation.ack_batch_seconds': 60,
  /** initial hypothesis - brief section 9 no-reply reminders [24h, 72h] */
  'automation.no_reply_reminder_hours': [24, 72],
  /** initial hypothesis - brief section 9 operational auto-resolve after 168h */
  'automation.auto_resolve_hours': 168,
  /** initial hypothesis - brief section 9 reopen.window_hours */
  'automation.reopen_window_hours': 72,
  /** initial hypothesis - typing indicator TTL in Redis */
  'realtime.typing_ttl_seconds': 8,
  /** initial hypothesis - presence heartbeat TTL in Redis */
  'realtime.presence_ttl_seconds': 45,
  /**
   * PD-37: announce read/delivery ticks (receipts.advanced -> message.status).
   * OFF by default and turned ON only once the WORKER that knows the event is
   * deployed: a worker from before PD-37 has no case for it, and its default
   * branch would broadcast the reader's cursor to the whole room. Off, cursors
   * and receipts still move; only the live tick push waits. See the runbook.
   */
  'realtime.receipts_announce': false as boolean,
  /** initial hypothesis - max messages returned per page */
  'communication.page_size_max': 100,
  'communication.page_size_default': 50,
  /** initial hypothesis - LiveKit room token lifetime, short by design */
  'call.token_ttl_seconds': 120,
  /** initial hypothesis - unanswered call becomes a missed call */
  'call.ring_timeout_seconds': 45,
  /** CHATSCHED-013 (owner): a dropped call waits this long for a participant to come back */
  'call.reconnect_grace_seconds': 60,
  /** initial hypothesis - notification delivery retry budget */
  'notification.max_attempts': 5,
  /**
   * PD-34. Every value below is a PROPOSAL awaiting the owner (2026-10-26); an
   * answer changes these values, not code. Until then the two that would
   * change what people receive are OFF: no default quiet hours (a person may
   * still set their own) and no hourly push cap. Calls, the T-30/T-15 lesson
   * reminders and security are exempt from quiet hours by their rules anyway.
   */
  'notification.quiet_hours.default_enabled': false,
  /**
   * PD-34 amendment, DECIDED (owner, 2026-10-27), for CHAT pushes only (new
   * messages and PD-36 mentions): quiet hours ON by default (22:00-08:00 when decided, 00:00-08:00
   * since 2026-12-13) in each recipient's own zone; a person's own setting always wins, off
   * included. Lessons, payments, renewals, calls, cover lines, approvals and
   * administrative alerts keep their own rules and never read this.
   * Owner 2026-12-13: the window is 00:00-08:00 (it began at 22:00). Production
   * carries the same start as a chat.config row, so a redeploy cannot move it.
   */
  'notification.chat.quiet_hours.default_enabled': true,
  'notification.chat.quiet_hours.default_start_minute': 0,
  'notification.chat.quiet_hours.default_end_minute': 480,
  /**
   * PD-34 amendment, DECIDED (owner, 2026-10-27): at most this many chat-message
   * pushes per person per rolling hour. The excess is never dropped: it is held
   * into ONE summary push sent when the hour frees up (or when quiet hours end).
   * Mentions are exempt. Every message is in the Notification Center regardless.
   */
  'notification.chat.pushes_per_hour': 6,
  /**
   * Management app (owner, 2027-01-02): a family that has waited for a reply is announced ONCE to its supervisor (and backup) after
   * this many minutes, and ONCE to the supervisor's department manager after the second number. 0 switches a stage off. A wait
   * older than the third number (hours) is not announced any more. Same waiting rule as the chat list.
   */
  'notification.family_waiting.supervisor_minutes': 30,
  'notification.family_waiting.manager_minutes': 120,
  'notification.family_waiting.max_age_hours': 24,
  /**
   * Supervisor announcements (owner 2026-12-14): a family receives at most this many announcements sent by
   * supervisors (any sender who is not the super admin) in the rolling window below. Families at the limit are
   * skipped, never an error. The super admin's sends are not counted and not limited. initial hypothesis.
   */
  'announcement.supervisor_family_max': 3,
  'announcement.supervisor_family_window_hours': 24,
  /**
   * 2026-12-12 (owner): a person-to-person chat (direct, student group, family group, official) notifies PROMPTLY. A burst
   * of messages is grouped only within this many seconds, and the hourly cap does not apply (0 = no cap). Other chat
   * types (a class group, staff rooms) keep the two keys above. A push is never dropped either way.
   */
  'notification.chat.prompt_coalesce_seconds': 5,
  'notification.chat.prompt_pushes_per_hour': 0,
  'notification.quiet_hours.default_start_minute': 1320,
  'notification.quiet_hours.default_end_minute': 480,
  /** PD-34 (proposed: 6): pushes an hour per person in a rate-limited category before the rest go to the Center only. 0 = no cap. */
  'notification.push_per_hour': 0,
  'notification.rate_limited_categories': ['conversation', 'announcement', 'marketing'] as readonly string[],
  /** PD-34: categories a person cannot switch off (operational). Calls are NOT here (2026-12-04): a person may switch call pushes off. */
  'notification.locked_categories': ['lesson', 'payment', 'task', 'system'] as readonly string[],
  /** PD-34: after a message push, further messages in that chat wait this long and go out as one. */
  'notification.message_coalesce_seconds': 60,
  /** PD-34: someone reading the chat right now gets the push this late, and not at all if they read it. */
  'notification.message_reading_grace_seconds': 20,
  /** Details (a sender's or caller's name, a message's text, a child's name, a time) in notifications, for someone who has not chosen. ON since 2026-12-17 (owner); anyone may turn it off in Settings and an explicit off is kept. Privacy policy 4.12.4. */
  'notification.lock_screen_names_default': true,
  /** PD-34: delivery rows are kept this long; Center entries this long. */
  'notification.delivery_retention_days': 90,
  'notification.item_retention_days': 365,
  /**
   * LD-12 / MG-3: the pre-posting word filter on what parents and teachers
   * write (ContentFilterService). ON by default. An operator turns it off
   * without a deploy, should the list refuse ordinary text:
   *   insert into chat.config (key, value, scope) values
   *   ('moderation.content_filter.enabled', 'false'::jsonb, 'moderation')
   *   on conflict (key) do update set value = excluded.value;
   */
  /**
   * PD-74: automatic birthday and join-anniversary greetings. OFF until the super admin turns it on (Admin Web, Occasions): the
   * dates and the wording are checked first. A code default, never an environment value.
   */
  'occasions.greetings_enabled': false as boolean,
  /** PD-74: the local hour a person's greeting goes out at (each person's own zone). */
  'occasions.greeting_hour': 9,
  'moderation.content_filter.enabled': true as boolean,
  /** initial hypothesis - how long a published story stays readable */
  'story.default_lifetime_hours': 24,
  /** initial hypothesis - longest story body accepted */
  'story.max_body_length': 2000,
  /** initial hypothesis - stories returned in one feed page */
  'story.feed_page_size': 50,
  /**
   * initial hypothesis - how long story media survives in object storage after
   * access ends, before the sweep purges it. Access ends at expires_at
   * regardless of this value; this only governs the bytes.
   */
  'story.media_retention_hours': 72,
  /** PD-9: an open lesson this long after its end is escalated to the Teachers department. */
  'lesson.escalation_after_minutes': 1440,
  /** PD-12 default: a held lesson counts as late only from this many minutes. */
  'teacher.late_threshold_minutes': 10,
  /** PD-12 default: a temporary suspension's length when the approver does not change it. */
  'teacher.suspension_default_days': 7,
  /** PD-11 T2: a teacher-cancelled lesson with no make-up this many days later goes to a supervisor. */
  'lesson.makeup_window_days': 7,
  /** How far ahead lessons are materialized from regular times. */
  'lesson.materialize_weeks': 4,
  /** A family books a make-up at least this long ahead, and at most this many days out. */
  'lesson.booking_lead_minutes': 120,
  'lesson.makeup_horizon_days': 14,
  /** PD-31: a family moves at most this many of one child's lessons per calendar month (stats.zone). */
  'lesson.family_moves_per_month': 4,
  /** PD-31: a teacher moves one of their lessons at least this long before it starts. */
  'lesson.teacher_move_lead_minutes': 120,
  /** Free times are offered on this grid (minutes). */
  'lesson.slot_step_minutes': 30,
  /** PD-11 T3: the family and the team hear this many days before a paused learner returns. */
  'lesson.return_notice_days': 2,
  /** PD-11 T5: the academy's zone for calendar months in statistics. */
  'stats.zone': 'Africa/Cairo',
  /** A report is on time when submitted within this many hours of the lesson's end. */
  'stats.report_grace_hours': 24,
  /** A family message counts as answered when the teacher replied within this many hours. */
  'stats.reply_within_hours': 24,
  /**
   * PD-38: the shift a full-shift teacher gets when the category is chosen
   * (editable per teacher). ISO weekdays: Saturday-Thursday, Friday off.
   */
  'schedule.shift.full_shift': { start: '12:00', end: '19:00', weekdays: [6, 7, 1, 2, 3, 4] } as ShiftDefault,
  /** PD-38: the same for a part-shift teacher. */
  'schedule.shift.part_shift': { start: '14:00', end: '18:00', weekdays: [6, 7, 1, 2, 3, 4] } as ShiftDefault,
  /**
   * initial hypothesis - Phase 8 abuse limits (docs/security/ABUSE-LIMITS.md).
   * The fixed window every authenticated-action counter below is measured over.
   */
  'abuse.throttle.window_seconds': 60,
  /** initial hypothesis - message sends (and forwards) per actor per window. */
  'abuse.throttle.message_send_actor': 60,
  /** initial hypothesis - upload grants (attachments, story media) per actor per window. */
  'abuse.throttle.attachment_upload_actor': 30,
  /** initial hypothesis - story publications per actor per window. */
  'abuse.throttle.story_publish_actor': 20,
  /** initial hypothesis - call starts (and scheduled-call joins) per actor per window. */
  'abuse.throttle.call_start_actor': 20,
  /** initial hypothesis - PD-37 read/delivery cursor moves per actor per window. */
  'abuse.throttle.receipt_cursor_actor': 240,
  /** initial hypothesis - PD-37 presence questions (GET /presence) per actor per window. */
  'abuse.throttle.presence_read_actor': 60,
  /**
   * initial hypothesis - PD-37 typing pings over HTTP per actor per window. A
   * client pings every 3 s while typing (20 a minute) plus its stops. No seeded
   * row: the compiled default applies until an operator adds one to tune it.
   */
  'abuse.throttle.typing_actor': 40,
  /** initial hypothesis - PD-29 Quran text reads (GET /quran/*) per actor per window. */
  'abuse.throttle.quran_read_actor': 120,
  /** initial hypothesis - PD-48 lesson voice-over lists (GET /lesson-audio/:lesson) per actor per window. */
  'abuse.throttle.lesson_audio_read_actor': 60,
  /** initial hypothesis - PD-39 board writes (an autosave every ~2 s while drawing, plus page actions) per actor per window. */
  'abuse.throttle.whiteboard_write_actor': 240,
  /** PD-55: rewards per teacher per window -- a celebration for a class of six is six. */
  'abuse.throttle.reward_give_actor': 30,
  /** PD-45 PR-4: a parent's own location saves and Later answers (PUT /me/location, POST /me/location/later). A person does this once. */
  'abuse.throttle.location_write_actor': 10,
  /** PD-27: Stripe Checkouts a parent opens per window (each is a Stripe API call; a person opens one). */
  'abuse.throttle.checkout_start_actor': 10,
  /**
   * PD-39 PR-4: board images and PDF export. OFF until the environment's
   * bucket exists with object versioning on (design §11.3, a hard
   * precondition): an image kept without versioning has no backup. Turned on
   * by an operator per environment, together with
   * `whiteboards.assets_lifecycle_verified` below:
   *   insert into chat.config (key, value, scope, description) values
   *   ('whiteboards.assets_enabled', 'true'::jsonb, 'whiteboards', 'PD-39 images and export'),
   *   ('whiteboards.assets_lifecycle_verified', 'true'::jsonb, 'whiteboards', 'lifecycle rule on whiteboard-uploads/ checked')
   *   on conflict (key) do update set value = excluded.value;
   */
  'whiteboards.assets_enabled': false as boolean,
  /**
   * PD-39 PR-4 (review of #305): the operator's record that the bucket's
   * lifecycle rule expiring `whiteboard-uploads/` after 1 day is in place and
   * was checked. Images and export stay off until BOTH this and
   * `whiteboards.assets_enabled` are true: an upload never confirmed is
   * removed only by that rule.
   */
  'whiteboards.assets_lifecycle_verified': false as boolean,
  /**
   * PD-55: teacher rewards during a lesson (migration 20261102130000). Off
   * until QA has passed in an environment; off, every reward route is 404.
   */
  'rewards.enabled': false as boolean,
  /** PD-55: the stars in one lesson that earn Bronze, Silver and Gold. */
  'rewards.lesson_badge_thresholds': [3, 6, 10] as readonly number[],
  /** PD-55: rewards count from this many minutes before a lesson to this many after it. */
  'rewards.award_window_before_minutes': 10,
  'rewards.award_window_after_minutes': 30,
  /** initial hypothesis - inbound WebSocket frames one socket may send per minute. */
  'abuse.realtime.frames_per_socket_per_minute': 600,
  /** PD-33: how many supervisors one backup may cover at the same time. */
  'cover.max_concurrent': 2,
  /** PD-33: the longest a cover may run; longer is a change of supervisor (PD-24). */
  'cover.max_days': 30,
  /** PD-36: people one sender may mention in one conversation per hour; more stay plain text. */
  'mention.per_sender_hour': 5,
  /** PD-36: times the super admin may be mentioned in one conversation per day. */
  'mention.super_admin_day': 3,
  /** PD-36: "@supervisor" / "@admin" role mentions one parent may send in one conversation per day. */
  'mention.parent_role_day': 3,
  /** PD-36: an unanswered summons expires after this many days. */
  'mention.expiry_days': 7,
} as const;

export type CommunicationConfigKey = keyof typeof COMMUNICATION_CONFIG_DEFAULTS;

@Injectable()
export class AppConfigService {
  private cache = new Map<string, { value: unknown; at: number }>();
  private readonly ttlMs = 30_000;

  constructor(private readonly prisma: PrismaService) {}

  async get<K extends CommunicationConfigKey>(
    key: K,
  ): Promise<(typeof COMMUNICATION_CONFIG_DEFAULTS)[K]> {
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < this.ttlMs) {
      return cached.value as (typeof COMMUNICATION_CONFIG_DEFAULTS)[K];
    }
    const row = await this.prisma.config.findUnique({ where: { key } });
    const value = (row?.value ?? COMMUNICATION_CONFIG_DEFAULTS[key]) as (typeof COMMUNICATION_CONFIG_DEFAULTS)[K];
    this.cache.set(key, { value, at: Date.now() });
    return value;
  }

  /** Test/ops helper; invalidates the read-through cache. */
  invalidate(): void {
    this.cache.clear();
  }
}
