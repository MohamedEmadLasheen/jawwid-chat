import { CommError, CommErrorCode } from '../../platform/errors';
import { AuthError, AuthErrorCode } from '../../platform/auth/auth.errors';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { actorIsLive } from '../../platform/liveness';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { AppConfigService } from '../../platform/app-config.service';
import { PUSH_PROVIDER } from '../../platform/tokens';
import type { PushProvider } from './push.provider';
import { TemplateService } from './template.service';
import { QuietHoursService } from './quiet-hours.service';
import { NotificationStatus } from '../contracts/vocab';
import { ACADEMY_CALL_TEMPLATE, buildPushData, callIdFromDedupeKey, callerRoleLabel, isCallNotification, mayDeliverTo } from './call-push-routing';
import { DEFAULT_RING_WINDOW_SECONDS, callRingWindowPassed, retryWouldRingTooLate } from './call-ring-window';
import { deviceStateColumns, type DeviceState } from './device-state';
import { displayedAsPrimary } from '../conversations/display-identity';
import { parentCallerLine, recipientAllowsDetails, recipientGetsCardBrand, recipientSeesParentNames, recipientShowsNames } from './lock-screen-names';
import { PushDetailsService } from './push-details.service';
import { ACADEMY_ZONE, canonicalZone, clockIn as clockInEn, dayIn as dayInEn, zoneLabel } from '../../platform/time-zone';
import { clock12, day12 } from './push-details';

export interface ScheduleInput {
  /**
   * Deterministic and stable. Same logical notification -> same key, forever.
   * e.g. class_reminder_t30m:session_123:contact_45
   */
  dedupeKey: string;
  ruleKey?: string | null;
  templateKey: string;
  eventType: string;
  recipientId: string;
  locale?: string;
  channel?: string;
  priority?: string;
  familyId?: string | null;
  conversationId?: string | null;
  variables?: Record<string, unknown>;
  scheduledAt: Date;
  respectQuietHours?: boolean;
  /** The caller already wrote the Center entry and links it (the PD-34 pipeline's own emits). */
  entryWritten?: boolean;
}

/**
 * ADMIN-011: told of every delivery row scheduled by a producer not on the
 * PD-34 pipeline, so the person's Center entry exists when the row does --
 * not when its push goes or finally fails. The pipeline registers itself; in
 * a process without one, its adoption sweep is the backstop.
 */
export interface ScheduledDeliveryListener {
  scheduled(deliveryId: string, intendedAt: Date): Promise<void>;
}

/**
 * The notification engine.
 *
 * DEDUPLICATION is the central guarantee: chat.notification.dedupe_key is
 * UNIQUE, and schedule() treats a duplicate key as success rather than as an
 * error. That makes the whole pipeline safe to retry - worker restarts, replayed
 * outbox events, re-run reminder sweeps and duplicate source events all
 * converge on exactly one delivery.
 */
/** An id from a URL that is not a uuid names no row; it is answered as one that does not exist. */
const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** The language of a CALL push and its call card (owner, 2026-12-12). See `deliver`. */
const PUSH_LOCALE = 'en' as const;
/** The language of every other push (owner, 2026-12-17): Arabic, the push title is «Jawwid» (owner, 2026-12-19). */
const NOTICE_LOCALE = 'ar' as const;

@Injectable()
export class NotificationService {
  private readonly log = new Logger(NotificationService.name);
  private listener: ScheduledDeliveryListener | null = null;

  /** PUSH DETAILS: who and what, read at send time (push-details.service.ts). */
  private readonly details: PushDetailsService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly templates: TemplateService,
    private readonly quietHours: QuietHoursService,
    private readonly config: AppConfigService,
    @Inject(PUSH_PROVIDER) private readonly push: PushProvider,
  ) {
    this.details = new PushDetailsService(prisma);
  }

  /**
   * The organization a notification is filed under, from server-owned rows.
   *
   * RT-031. It used to be the column default (organization A) for everyone.
   * It is the RECIPIENT's organization, read from their own principal row; and
   * when the notification concerns a conversation, that conversation must be
   * in the same organization. Anything else -- an unknown recipient, or a
   * conversation of another tenant -- is refused (null): a notification is a
   * side effect and must never be the way content crosses a tenant boundary.
   */
  private async organizationFor(recipientId: string, conversationId: string | null | undefined): Promise<string | null> {
    const rows = await this.prisma.$queryRaw<Array<{ organization_id: string }>>`
      SELECT organization_id FROM chat.contact WHERE id = ${recipientId}::uuid
      UNION ALL SELECT organization_id FROM chat.staff WHERE id = ${recipientId}::uuid
      UNION ALL SELECT organization_id FROM chat.teacher WHERE id = ${recipientId}::uuid`;
    const orgs = new Set(rows.map((r) => r.organization_id));
    if (orgs.size !== 1) return null;
    const [org] = orgs;
    if (conversationId) {
      const conv = await this.prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { organizationId: true },
      });
      if (!conv || conv.organizationId !== org) return null;
    }
    return org;
  }

  /** ADMIN-011: the PD-34 pipeline, told of each row scheduled outside it. */
  onScheduled(listener: ScheduledDeliveryListener): void {
    this.listener = listener;
  }

  /**
   * Idempotent. Returns the notification id whether it was created now or
   * already existed -- or null when the recipient cannot be placed in the
   * notification's organization (RT-031), in which case nothing is written.
   */
  async schedule(input: ScheduleInput): Promise<string | null> {
    const organizationId = await this.organizationFor(input.recipientId, input.conversationId);
    if (!organizationId) {
      this.log.error(`notification ${input.ruleKey ?? input.templateKey} refused: recipient not in the conversation's organization`);
      return null;
    }
    const scheduledAt = await this.quietHours.adjust(
      input.recipientId,
      input.scheduledAt,
      input.respectQuietHours ?? true,
    );

    try {
      const created = await this.prisma.notification.create({
        data: {
          organizationId,
          dedupeKey: input.dedupeKey,
          ruleKey: input.ruleKey ?? null,
          templateKey: input.templateKey,
          eventType: input.eventType,
          recipientId: input.recipientId,
          locale: input.locale ?? 'ar',
          channel: input.channel ?? 'push',
          priority: input.priority ?? 'normal',
          familyId: input.familyId ?? null,
          conversationId: input.conversationId ?? null,
          variables: (input.variables ?? {}) as Prisma.InputJsonValue,
          status: NotificationStatus.SCHEDULED,
          scheduledAt,
        },
      });
      await this.tellScheduled(created.id, input);
      return created.id;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        // Already accounted for. This is the dedupe guarantee doing its job.
        const existing = await this.prisma.notification.findUnique({
          where: { dedupeKey: input.dedupeKey },
          select: { id: true },
        });
        if (existing) {
          // A replay also mends an entry the first call failed to write; the entry is idempotent.
          await this.tellScheduled(existing.id, input);
          return existing.id;
        }
      }
      throw e;
    }
  }

  /** The Center entry is a side effect of the delivery: its failure is logged and left to the adoption sweep. */
  private async tellScheduled(deliveryId: string, input: ScheduleInput): Promise<void> {
    if (!this.listener || input.entryWritten) return;
    try {
      await this.listener.scheduled(deliveryId, input.scheduledAt);
    } catch (e) {
      this.log.error(`center entry for ${input.ruleKey ?? input.templateKey} not written: ${(e as Error).name}`);
    }
  }

  /** Claims and delivers everything due. Safe to run concurrently. */
  async dispatchDue(now = new Date(), batchSize = 100): Promise<number> {
    const due = await this.prisma.notification.findMany({
      where: { status: NotificationStatus.SCHEDULED, scheduledAt: { lte: now } },
      orderBy: { scheduledAt: 'asc' },
      take: batchSize,
    });

    let delivered = 0;
    for (const n of due) {
      // Claim it first. If another worker got there, updateMany reports 0 and
      // this worker moves on without double-sending.
      const claimed = await this.prisma.notification.updateMany({
        where: { id: n.id, status: NotificationStatus.SCHEDULED },
        data: { status: NotificationStatus.SENT, sentAt: now, attempts: { increment: 1 } },
      });
      if (claimed.count === 0) continue;

      try {
        const ok = await this.deliver(n.id);
        if (ok) delivered += 1;
      } catch (err) {
        await this.fail(n.id, 'DISPATCH_ERROR');
        this.log.warn(`notification ${n.id} failed to dispatch`);
      }
    }
    return delivered;
  }

  private async deliver(notificationId: string): Promise<boolean> {
    const n = await this.prisma.notification.findUnique({ where: { id: notificationId } });
    if (!n) return false;

    // A CALL push (and its call card) stays ENGLISH (owner, 2026-12-12). Every other push is ARABIC with its details -- who and
    // what -- (owner, 2026-12-17): composed here at SEND time from what the push is about (push-details.ts), so nothing a person
    // could later delete or hide is stored on the delivery row. The row's own `locale` still drives the in-app Center.
    const callPush = isCallNotification(n.eventType);
    const pushLocale = callPush ? PUSH_LOCALE : NOTICE_LOCALE;
    let rendered = await this.templates.render(
      n.templateKey,
      pushLocale,
      await this.inRecipientZone(n.recipientId, pushLocale, (n.variables ?? {}) as Record<string, unknown>),
    );
    if (!callPush && n.channel !== 'in_app' && (await recipientAllowsDetails(this.prisma, this.config, n.recipientId))) {
      const item = n.itemId
        ? await this.prisma.notificationItem.findFirst({ where: { id: n.itemId, recipientId: n.recipientId }, select: { refs: true } })
        : null;
      const detailed = await this.details.compose(n, (item?.refs ?? null) as Record<string, unknown> | null);
      if (detailed) rendered = detailed;
    }
    if (!rendered) {
      await this.fail(notificationId, 'TEMPLATE_MISSING');
      return false;
    }

    if (n.channel === 'in_app') {
      // In-app notifications are delivered over the realtime channel by the
      // outbox worker; there is nothing to push.
      return true;
    }

    // RT-032: liveness is re-read at SEND time, not trusted from when the
    // notification was scheduled (quiet hours and retries can put a long gap
    // in between). A recipient taken out of service since then gets nothing,
    // and the notification is cancelled rather than retried -- a later
    // re-activation must not replay it. (A push already handed to the provider
    // cannot be recalled: RT-037.)
    if (!(await actorIsLive(this.prisma, n.recipientId))) {
      await this.prisma.notification.updateMany({
        where: { id: notificationId },
        data: { status: NotificationStatus.CANCELLED, failureCode: 'RECIPIENT_INACTIVE' },
      });
      return false;
    }

    // A CALL PUSH IS NEVER SENT AFTER ITS RING (PD-64). Past the window, or once the call is no longer ringing, a ring would
    // only put a dead call on a lock screen: the push ends here, as failed, and is not retried.
    if (isCallNotification(n.eventType)) {
      const stale = await this.callPushIsStale(n);
      if (stale) {
        await this.endWithoutRetry(notificationId, stale);
        return false;
      }
    }

    const active = await this.liveDeviceTokens(n.recipientId);

    // WHICH DEVICES MAY RECEIVE THIS. A VoIP token takes call pushes and
    // nothing else: on iOS a PushKit delivery that does not report a call to
    // CallKit terminates the app. The rule lives in one place -- see
    // `call-push-routing.ts` -- so it can be read, tested and changed without
    // touching this loop.
    const isCall = isCallNotification(n.eventType);
    const tokens = active.filter((t) => mayDeliverTo(isCall, t));

    if (tokens.length === 0) {
      // Covers both "no device at all" and "no device of the right kind" -- an
      // iOS user who has not registered a VoIP token yet cannot be sent a call,
      // and that is a missing registration rather than a delivery failure.
      await this.fail(notificationId, 'NO_DEVICE_TOKEN');
      return false;
    }

    // What a tap opens: the button of this delivery's own Center entry -- the
    // recipient's, never anyone else's (a call carries none).
    const entry =
      !isCall && n.itemId
        ? await this.prisma.notificationItem.findFirst({
            where: { id: n.itemId, recipientId: n.recipientId },
            select: { action: true },
          })
        : null;
    const data = buildPushData({
      eventType: n.eventType,
      notificationId: n.id,
      conversationId: n.conversationId,
      dedupeKey: n.dedupeKey,
      action: entry?.action,
      officialAcademy: isCall && n.templateKey === ACADEMY_CALL_TEMPLATE,
      verified: isCall && (await this.callerIsVerified(n)),
      cardBrand: isCall && (await recipientGetsCardBrand(this.prisma, n.recipientId)),
      ...(isCall ? { locale: PUSH_LOCALE, ...(await this.callerCard({ ...n, locale: PUSH_LOCALE })) } : {}),
    });

    let anyOk = false;
    for (const t of tokens) {
      const result = await this.push.send({
        token: t.token,
        title: rendered.title,
        body: rendered.body,
        data,
        isVoip: t.isVoip,
        platform: t.platform,
      });
      if (result.ok) anyOk = true;
      if (isCall) await this.recordAttempt(n, t, result);
      if (result.tokenInvalid) {
        await this.prisma.deviceToken.update({
          where: { id: t.id },
          data: { isActive: false },
        });
      }
    }

    if (!anyOk) {
      await this.fail(notificationId, 'PUSH_REJECTED');
      return false;
    }

    // Status stays SENT. It is NOT promoted to DELIVERED: no platform
    // acknowledgement has been received, and fabricating one would make the
    // delivery metrics lie. DELIVERED/OPENED are set only by markDelivered /
    // markOpened, driven by a real client or provider callback.
    return true;
  }

  /**
   * Is the caller (as the recipient is SHOWN: the covered supervisor, never her substitute) staff or a teacher of the
   * organization that has its official academy account? Read at send time from the one organization-level flag; a group
   * call included. False on any failure: the call must still ring.
   */
  private async callerIsVerified(n: { dedupeKey: string }): Promise<boolean> {
    try {
      const callId = callIdFromDedupeKey(n.dedupeKey);
      if (!callId) return false;
      const call = await this.prisma.call.findUnique({ where: { id: callId }, select: { conversationId: true, initiatorId: true, organizationId: true } });
      if (!call) return false;
      const shownId = (await displayedAsPrimary(this.prisma, call.conversationId, [call.initiatorId])).get(call.initiatorId) ?? call.initiatorId;
      const staff = await this.prisma.staff.findUnique({ where: { id: shownId }, select: { organizationId: true } });
      const teacher = staff ? null : await this.prisma.teacher.findUnique({ where: { id: shownId }, select: { organizationId: true } });
      const org = staff?.organizationId ?? teacher?.organizationId;
      if (!org || org !== call.organizationId) return false;
      return (await this.prisma.staff.count({ where: { organizationId: org, isOfficialAcademy: true } })) > 0;
    } catch (e) {
      this.log.warn(`call card verified flag not resolved; none sent: ${(e as Error).name}`);
      return false;
    }
  }

  /**
   * THE CALLER'S LINE FOR THE LOCKED-PHONE CALL CARD -- resolved at SEND time and never stored (the notification row keeps
   * no name). The system draws that card before the app starts, so the name has to be in the push itself.
   *
   * Three conditions, all required, else `{}` and the card carries the academy's name alone:
   *   1. the recipient turned lock-screen names on (privacy policy 4.12.4; the same switch every other push follows);
   *   2. the call is a direct call (a group call announces itself generically);
   *   3. the caller is staff or a teacher -- a family member's name never goes to a staff phone's lock screen, EXCEPT a
   *      parent calling a management account (super admin, manager): «ولي أمر فلان», name only (PD-104).
   * The caller is who the recipient is SHOWN: the covered supervisor, never her substitute (ADR-017), exactly as the in-app
   * call and the call history are masked.
   */
  private async callerCard(n: { recipientId: string; dedupeKey: string; locale: string }): Promise<{ callerDisplayName?: string; callerRole?: string }> {
    try {
      const callId = callIdFromDedupeKey(n.dedupeKey);
      if (!callId) return {};
      if (!(await recipientShowsNames(this.prisma, this.config, n.recipientId))) return {};
      const call = await this.prisma.call.findUnique({ where: { id: callId }, select: { type: true, conversationId: true, initiatorId: true, organizationId: true } });
      if (!call || call.type === 'group') return {};
      const shownId = (await displayedAsPrimary(this.prisma, call.conversationId, [call.initiatorId])).get(call.initiatorId) ?? call.initiatorId;
      const staff = await this.prisma.staff.findUnique({ where: { id: shownId }, select: { name: true, role: true, organizationId: true } });
      if (staff && staff.organizationId === call.organizationId) {
        const role = callerRoleLabel(staff.role, n.locale);
        return { callerDisplayName: staff.name, ...(role ? { callerRole: role } : {}) };
      }
      const teacher = await this.prisma.teacher.findUnique({ where: { id: shownId }, select: { name: true, organizationId: true } });
      if (teacher && teacher.organizationId === call.organizationId) {
        const role = callerRoleLabel('teacher', n.locale);
        return { callerDisplayName: teacher.name, ...(role ? { callerRole: role } : {}) };
      }
      // PD-104: a PARENT calling a MANAGEMENT phone is shown as «ولي أمر فلان» (name only, no role, no number). Nobody
      // else's lock screen gets a family name: the check is on the recipient, and the names switch above already held.
      if (await recipientSeesParentNames(this.prisma, n.recipientId)) {
        const contact = await this.prisma.contact.findUnique({ where: { id: shownId }, select: { name: true, organizationId: true, purgedAt: true } });
        if (contact && contact.organizationId === call.organizationId && !contact.purgedAt) {
          const line = parentCallerLine(contact.name);
          if (line) return { callerDisplayName: line };
        }
      }
      return {};
    } catch (e) {
      // The card is better without a name than not at all: a call must still ring.
      this.log.warn(`call card caller line not resolved; academy name only: ${(e as Error).name}`);
      return {};
    }
  }

  /**
   * PD-22: `{time}` is the clock time of `startsAt` for THIS recipient, worked out
   * at send time, so a parent who travelled since the reminder was scheduled is
   * told their new local time. Someone whose phone never reported a zone is told
   * the academy's time with its name ("17:00 (Cairo time)"), never a bare clock
   * they could take for their own. `{day}` is the same moment's local date
   * ("Sunday 1 November"), for a text that names the day (the daylight-saving
   * warning).
   */
  private async inRecipientZone(
    recipientId: string,
    locale: string,
    variables: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const at = typeof variables.startsAt === 'string' ? new Date(variables.startsAt) : null;
    if (!at || Number.isNaN(at.getTime())) return variables;
    const lang = locale === 'en' ? 'en' : 'ar';
    // Arabic pushes read 12-hour with Western digits ("3:00 م"), the same as the composed details (push-details.ts).
    const clockIn = lang === 'ar' ? (d: Date, z: string, l: 'ar' | 'en') => clock12(d, z) : clockInEn;
    const dayIn = lang === 'ar' ? (d: Date, z: string, l: 'ar' | 'en') => day12(d, z) : dayInEn;
    const own = await this.prisma.actorTimeZone.findUnique({ where: { actorId: recipientId }, select: { timeZone: true } });
    if (own) return { ...variables, time: clockIn(at, own.timeZone, lang), day: dayIn(at, own.timeZone, lang) };
    const row = await this.prisma.config.findUnique({ where: { key: 'schedule.timezone' } });
    const academy = canonicalZone(row?.value) ?? ACADEMY_ZONE;
    return {
      ...variables,
      time: `${clockIn(at, academy, lang)} (${zoneLabel(academy, lang)})`,
      day: dayIn(at, academy, lang),
    };
  }

  private async fail(notificationId: string, code: string): Promise<void> {
    const maxAttempts = await this.config.get('notification.max_attempts');
    const n = await this.prisma.notification.findUnique({ where: { id: notificationId } });
    if (!n) return;

    if (n.attempts >= maxAttempts) {
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: {
          status: NotificationStatus.FAILED,
          failedAt: new Date(),
          failureCode: code,
        },
      });
      return;
    }

    // Retry with exponential backoff. The dedupe key is unchanged, so a retry
    // can never become a second delivery.
    const backoffMs = Math.min(2 ** n.attempts * 30_000, 30 * 60_000);

    // A CALL IS NOT RETRIED PAST ITS RING WINDOW (PD-64): a retry that can only ring a call that has already ended is worse
    // than none. This attempt was the last; the failure code stays the cause.
    if (isCallNotification(n.eventType) && retryWouldRingTooLate(n.createdAt, new Date(), backoffMs, await this.ringWindowSeconds())) {
      await this.prisma.notification.update({
        where: { id: notificationId },
        data: { status: NotificationStatus.FAILED, failedAt: new Date(), failureCode: code },
      });
      return;
    }
    await this.prisma.notification.update({
      where: { id: notificationId },
      data: {
        status: NotificationStatus.SCHEDULED,
        scheduledAt: new Date(Date.now() + backoffMs),
        failureCode: code,
      },
    });
  }

  /** Called by a client or a provider webhook. Never inferred. */
  /**
   * Only the RECIPIENT reports their own notification delivered (as for
   * opened). It used to take the id alone, so any authenticated caller could
   * rewrite another person's delivery state (ported from the parallel branch's
   * scoped-read work). A foreign or malformed id changes nothing and says so to
   * nobody: the response is the same either way.
   */
  async markDelivered(notificationId: string, actorId: string): Promise<void> {
    if (!isUuid(notificationId)) return;
    await this.prisma.notification.updateMany({
      where: { id: notificationId, recipientId: actorId, status: NotificationStatus.SENT },
      data: { status: NotificationStatus.DELIVERED, deliveredAt: new Date() },
    });
  }

  async markOpened(notificationId: string, actorId: string): Promise<void> {
    if (!isUuid(notificationId)) return;
    await this.prisma.notification.updateMany({
      where: {
        id: notificationId,
        recipientId: actorId,
        status: { in: [NotificationStatus.SENT, NotificationStatus.DELIVERED] },
      },
      data: { status: NotificationStatus.OPENED, openedAt: new Date() },
    });
  }

  /**
   * LR-46: the recipient's active tokens that may still be pushed to.
   *
   * A token bound to a session that is no longer live -- revoked, or expired
   * without ever being revoked (no trigger fires for an expiry) -- is skipped:
   * that sign-in has ended, so its phone gets no push and no call ring, even if
   * the app never got to unregister. A row with no session (registered before
   * LR-46, or by an internal caller) keeps today's behaviour.
   */
  private async liveDeviceTokens(actorId: string) {
    const rows = await this.prisma.deviceToken.findMany({ where: { actorId, isActive: true } });
    const bound = [...new Set(rows.map((t) => t.sessionId).filter((id): id is string => id !== null))];
    if (bound.length === 0) return rows;
    const live = await this.prisma.session.findMany({
      where: { id: { in: bound }, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    const liveIds = new Set(live.map((x) => x.id));
    return rows.filter((t) => t.sessionId === null || liveIds.has(t.sessionId));
  }

  /**
   * Registers a device. Multi-device is the norm, not the exception.
   *
   * LR-46 (#537): the token is bound to `sessionId`, the caller's CURRENT session, so revoking
   * that session deactivates it (a trigger on chat.session). A refresh rotation moves it to the
   * successor session (AuthService). A session that ended before this commits is refused
   * (401 AUTH.UNAUTHENTICATED). A token moves to another account only once the session that
   * registered it has ended; while it is live the answer is 409 COMM.DEVICE_TOKEN_IN_USE.
   */
  async registerDevice(input: {
    actorId: string;
    token: string;
    platform: string;
    isVoip?: boolean;
    locale?: string;
    /** What the phone says about itself (PD-64). Optional and lenient: telemetry never blocks a registration. */
    state?: DeviceState;
    sessionId?: string | null;
  }): Promise<void> {
    // The actor's own organization, SET EXPLICITLY (as auth.service.ts does for
    // device and session): the column default is the DEFAULT tenant, so a
    // token of any other organization's member -- the store review accounts,
    // the first one -- was stamped with Jawwid's (found 2026-11-07).
    const [row] = await this.prisma.$queryRaw<Array<{ organization_id: string }>>`
      SELECT organization_id::text FROM chat.staff WHERE id = ${input.actorId}::uuid
      UNION ALL SELECT organization_id::text FROM chat.contact WHERE id = ${input.actorId}::uuid
      UNION ALL SELECT organization_id::text FROM chat.teacher WHERE id = ${input.actorId}::uuid
      LIMIT 1`;
    if (!row) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    const organizationId = row.organization_id;
    const sessionId = input.sessionId ?? null;
    await this.prisma.$transaction(async (tx) => {
      // The caller's session, LOCKED FIRST and re-checked: a sign-out, revocation or rotation can
      // commit between authenticate() and here. FOR SHARE conflicts with the revocation's UPDATE,
      // so the two are ordered. Lock order: session, then token row (as a revocation takes them).
      if (sessionId !== null) {
        const [session] = await tx.$queryRaw<Array<{ live: boolean }>>`
          SELECT (revoked_at IS NULL AND expires_at > now()) AS live
            FROM chat.session
           WHERE id = ${sessionId}::uuid
             FOR SHARE`;
        if (!session?.live) throw new AuthError(AuthErrorCode.UNAUTHENTICATED);
      }
      const [existing] = await tx.$queryRaw<Array<{ actor_id: string; is_active: boolean; bound_live: boolean }>>`
        SELECT d.actor_id::text, d.is_active,
               (s.id IS NOT NULL AND s.revoked_at IS NULL AND s.expires_at > now()) AS bound_live
          FROM chat.device_token d
          LEFT JOIN chat.session s ON s.id = d.session_id
         WHERE d.token = ${input.token}
           FOR UPDATE OF d`;
      if (existing && existing.actor_id !== input.actorId && existing.is_active && existing.bound_live) {
        throw new CommError(
          CommErrorCode.DEVICE_TOKEN_IN_USE,
          'this device is registered to an account that is still signed in on it',
          409,
        );
      }
      await tx.deviceToken.upsert({
        where: { token: input.token },
        create: {
          organizationId,
          actorId: input.actorId,
          token: input.token,
          platform: input.platform,
          isVoip: input.isVoip ?? false,
          locale: input.locale ?? 'ar',
          ...deviceStateColumns(input.state),
          sessionId,
        },
        // A token can move between accounts when a device is handed over.
        //
        // `platform` AND `isVoip` ARE UPDATED TOO. They were not, so a token
        // re-registered with a different kind kept the kind it was first seen
        // with. Harmless while nothing read `is_voip`; now that it decides
        // whether a device may receive a call push, a stale value is the
        // difference between a phone that rings and one that does not.
        update: {
          organizationId,
          actorId: input.actorId,
          platform: input.platform,
          isVoip: input.isVoip ?? false,
          isActive: true,
          lastSeenAt: new Date(),
          locale: input.locale ?? 'ar',
          ...deviceStateColumns(input.state),
          sessionId,
        },
      });
    });
  }

  /** The server's own ring window, in seconds (call.ring_timeout_seconds). */
  private async ringWindowSeconds(): Promise<number> {
    try {
      const v = Number(await this.config.get('call.ring_timeout_seconds'));
      return Number.isFinite(v) && v > 0 ? v : DEFAULT_RING_WINDOW_SECONDS;
    } catch {
      return DEFAULT_RING_WINDOW_SECONDS;
    }
  }

  /**
   * Why a call push must not be sent now, or null when it may. Two reasons, both about the call and not the device:
   * its ring window has closed, measured from when the push was FIRST created, since a retry moves scheduledAt (RING_WINDOW_PASSED), or the call is no longer ringing -- answered, declined, ended or
   * missed (CALL_NOT_RINGING).
   */
  private async callPushIsStale(n: { dedupeKey: string; createdAt: Date }): Promise<'RING_WINDOW_PASSED' | 'CALL_NOT_RINGING' | null> {
    if (callRingWindowPassed(n.createdAt, new Date(), await this.ringWindowSeconds())) return 'RING_WINDOW_PASSED';
    const callId = callIdFromDedupeKey(n.dedupeKey);
    if (!callId) return null;
    const call = await this.prisma.call.findUnique({ where: { id: callId }, select: { status: true } });
    return call && call.status !== 'ringing' ? 'CALL_NOT_RINGING' : null;
  }

  /** A terminal failure with no retry. */
  private async endWithoutRetry(notificationId: string, code: string): Promise<void> {
    await this.prisma.notification.update({
      where: { id: notificationId },
      data: { status: NotificationStatus.FAILED, failedAt: new Date(), failureCode: code },
    });
  }

  /**
   * ONE ROW PER CALL PUSH PER DEVICE (PD-64): what the provider answered for this token. The notification keeps one status
   * for all of a person's devices; this is how a call that rang on one phone and not on the other can be told apart. Never
   * the token value, only the device row. A failure to record is logged and never stops a push.
   */
  private async recordAttempt(
    n: { id: string; eventType: string; dedupeKey: string },
    t: { id: string; platform: string; isVoip: boolean; appVersion: string | null; organizationId: string },
    result: { ok: boolean; tokenInvalid?: boolean; failureCode?: string },
  ): Promise<void> {
    try {
      await this.prisma.pushAttempt.create({
        data: {
          organizationId: t.organizationId,
          notificationId: n.id,
          deviceTokenId: t.id,
          eventType: n.eventType,
          callId: callIdFromDedupeKey(n.dedupeKey),
          platform: t.platform,
          isVoip: t.isVoip,
          appVersion: t.appVersion,
          outcome: result.ok ? 'accepted' : result.tokenInvalid ? 'rejected' : 'error',
          failureCode: result.ok ? null : (result.failureCode ?? 'UNKNOWN'),
          tokenInvalidated: result.tokenInvalid === true,
        },
      });
    } catch (e) {
      this.log.warn(`push attempt not recorded: ${(e as Error).name}`);
    }
  }

  /**
   * THE PHONE'S OWN WORD about one call's ring (PD-64): it posted the ring, or it could not and why. Only a participant of
   * that call may report on it, from one of their OWN registered tokens; anything else is answered like an unknown call, so
   * the endpoint cannot be used to probe call ids or tokens. One row per call per device: a later report replaces an earlier
   * one (a ring re-posted after Android dropped it).
   */
  async recordRingReport(input: {
    actorId: string;
    callId: string;
    token: string;
    outcome: string;
    reason?: string;
    appVersion?: string;
    buildSha?: string;
    deviceAt?: Date;
  }): Promise<void> {
    const device = await this.prisma.deviceToken.findFirst({
      where: { token: input.token, actorId: input.actorId },
      select: { id: true, platform: true, organizationId: true },
    });
    const seat = device
      ? await this.prisma.callParticipant.findFirst({ where: { callId: input.callId, actorId: input.actorId }, select: { callId: true } })
      : null;
    if (!device || !seat) throw new CommError(CommErrorCode.CALL_NOT_FOUND, 'unknown call or device', 404);
    // A phone clock that is wrong by minutes is kept out rather than trusted.
    const skew = input.deviceAt ? Math.abs(input.deviceAt.getTime() - Date.now()) : Infinity;
    const data = {
      organizationId: device.organizationId,
      actorId: input.actorId,
      platform: device.platform,
      appVersion: input.appVersion ?? null,
      buildSha: input.buildSha ?? null,
      outcome: input.outcome,
      reason: input.reason ?? null,
      deviceAt: skew < 10 * 60_000 ? input.deviceAt : null,
      reportedAt: new Date(),
    };
    await this.prisma.callRingReport.upsert({
      where: { callId_deviceTokenId: { callId: input.callId, deviceTokenId: device.id } },
      create: { ...data, callId: input.callId, deviceTokenId: device.id },
      update: data,
    });
  }

  /**
   * Retire one of the CALLER'S OWN device tokens.
   *
   * `actorId` is the authenticated actor, and the update is scoped to it. This
   * used to take the token alone, so any authenticated caller who knew or
   * guessed a token could deactivate it -- silencing that person's push,
   * including the incoming-call push, from an account with no relationship to
   * them at all. The mobile contract already said "never unregister another
   * device's token"; the server did not enforce it.
   *
   * A token that is not the caller's matches nothing and the call is a no-op.
   * Deliberately NOT a 404 or a 403: either would answer "does this token
   * exist?" for an attacker enumerating tokens, and the honest response to
   * "delete a thing that is not yours" is that nothing happened. The endpoint
   * is idempotent for the owner too -- deleting twice is success both times.
   */
  async unregisterDevice(token: string, actorId: string): Promise<void> {
    await this.prisma.deviceToken.updateMany({
      where: { token, actorId },
      data: { isActive: false },
    });
  }

  /**
   * Schedule a notification FROM ITS SEEDED RULE.
   *
   * chat.notification_rule already carries everything that governs delivery --
   * the template, the channel, the priority, whether quiet hours apply, an
   * offset, and an `enabled` switch. Hard-coding any of that at a call site
   * would make the row decorative and would mean an administrator disabling a
   * rule changed nothing.
   *
   * So the rule is read and obeyed. `incoming_call` is `critical` and
   * quiet-hours exempt because the row says so, not because this function
   * knows what a call is.
   *
   * A missing or disabled rule is a skip, not an error: notifications are a
   * side effect of the lifecycle and must never fail the operation that caused
   * them.
   */
  async scheduleByRule(
    ruleKey: string,
    input: {
      recipientId: string;
      dedupeKey: string;
      locale?: string;
      familyId?: string | null;
      conversationId?: string | null;
      variables?: Record<string, unknown>;
      /**
       * Render another template than the rule's own (the call push names the academy when the server says the caller is
       * the official academy account). Never a way to name a person: every template for a call is generic.
       */
      templateKey?: string;
      now?: Date;
    },
  ): Promise<string | null> {
    const rule = await this.prisma.notificationRule.findUnique({ where: { key: ruleKey } });
    if (!rule || !rule.enabled) {
      this.log.debug(`notification rule ${ruleKey} is missing or disabled; nothing scheduled`);
      return null;
    }

    const base = input.now ?? new Date();
    return this.schedule({
      dedupeKey: input.dedupeKey,
      ruleKey: rule.key,
      templateKey: input.templateKey ?? rule.templateKey,
      eventType: rule.eventType,
      recipientId: input.recipientId,
      locale: input.locale,
      channel: rule.channel,
      priority: rule.priority,
      familyId: input.familyId ?? null,
      conversationId: input.conversationId ?? null,
      variables: input.variables,
      scheduledAt: new Date(base.getTime() + rule.offsetSeconds * 1000),
      respectQuietHours: rule.respectQuietHours,
    });
  }
}
