/**
 * WHICH DEVICE A NOTIFICATION MAY REACH, and what a call push may carry.
 *
 * One module, three pure functions, no I/O. Everything about "is this a call,
 * and may this token receive it" lives here so the rule is stated once and can
 * be tested without a database, a provider or a device.
 *
 * ## The guarantee this exists for
 *
 * A **VoIP token must never receive a non-call payload.** On iOS a PushKit
 * delivery that does not immediately report a call to CallKit does not merely
 * fail — the system terminates the app, and repeat offences revoke the VoIP
 * entitlement. Sending a new-message notification to a VoIP token is therefore
 * a crash loop and an App Review rejection, not an inefficiency.
 *
 * Before this module, `NotificationService.deliver` sent every notification to
 * every active token of the recipient, so exactly that happened.
 *
 * ## Why `eventType` and not priority or quiet hours
 *
 * `incoming_call` and `group_call_started` are also the only rules with
 * `priority = 'critical'` and `respect_quiet_hours = false`, so either would
 * work today and both would be wrong tomorrow: they describe how urgent a
 * notification is, not what it is. A future critical non-call rule would
 * silently start routing to PushKit. `event_type` names the thing itself.
 */

/**
 * The event types that mean "a call is ringing". From the seeded rules:
 * `incoming_call → call_started` and `group_call_started → group_call_started`.
 *
 * `call_missed` is deliberately NOT here. A missed call is an ordinary
 * notification about something that already finished: there is no call to
 * report to CallKit, so a PushKit delivery for it would be the exact violation
 * described above.
 */
export const CALL_EVENT_TYPES: ReadonlySet<string> = new Set([
  'call_started',
  'group_call_started',
]);

/**
 * The call template that names the ACADEMY (with its check). The outbox worker picks it only when the caller is the
 * official academy account (chat.staff.is_official_academy); every call template, this one included, names no person.
 */
export const ACADEMY_CALL_TEMPLATE = 'incoming_call_academy';

export function isCallNotification(eventType: string): boolean {
  return CALL_EVENT_TYPES.has(eventType);
}

/** The shape of a device row this module needs. Nothing else is consulted. */
export interface RoutableToken {
  platform: string;
  isVoip: boolean;
}

/**
 * May this notification be delivered to this device?
 *
 * ```
 *   VoIP token (iOS PushKit)   call only            — the absolute guarantee
 *   iOS standard token         non-call only        — the call goes to PushKit
 *   Android / web token        anything             — FCM has no VoIP channel
 * ```
 *
 * ## Why a call is not "VoIP tokens only"
 *
 * The one-line version of this rule would be `isVoip === isCall`, and it would
 * silently break Android: FCM has no VoIP channel at all, so every Android
 * token has `is_voip = false` and no Android device would ever be told about a
 * call. The PRD requires FCM for Android calls (§12), so the rule is stated as
 * what it actually is — a constraint on the **VoIP** channel, not a symmetry.
 *
 * ## Why an iOS standard token does not also get the call
 *
 * It would ring twice: once as a CallKit screen from the VoIP push and once as
 * a banner. Apple's guidance is that the VoIP push is the call on iOS.
 *
 * An iOS device holding only a standard token therefore receives no call push.
 * That is correct rather than unfortunate: an incoming-call banner with no
 * CallKit screen behind it is the degraded experience the platform rules exist
 * to prevent, and W8-W1 does not ship one.
 */
export function mayDeliverTo(isCall: boolean, token: RoutableToken): boolean {
  if (token.isVoip) return isCall;
  if (token.platform === 'ios') return !isCall;
  return true;
}

/**
 * The call this notification is about, or null.
 *
 * ## Where the id comes from, and why it is read out of the dedupe key
 *
 * `chat.notification` has no `call_id` column and W8-W1 adds no migration. The
 * producers that schedule call notifications are frozen — `notifyIncomingCall`
 * and `notifyMissedCall` are correct and must not be touched — so the id cannot
 * be added to `variables` either. It is, however, already present: those
 * producers build the dedupe key as
 *
 *   `${ruleKey}:${callId}:${recipientActorId}`
 *
 * and that key is the deduplication contract, which makes it the most stable
 * string in the pipeline rather than an incidental one.
 *
 * ## It is parsed defensively, and only for calls
 *
 * The middle segment must be a uuid and there must be exactly three segments.
 * Anything else yields null and the payload simply carries no `callId` — a push
 * that wakes the app is still useful, and a malformed id in a payload the
 * native layer trusts would be worse than an absent one. Other rules (
 * `new_message:${messageId}:${actorId}`, the reminder keys) are never parsed,
 * because the caller only asks about call event types.
 *
 * Recorded as a carry-forward: a `call_id` column would be cleaner, and it needs
 * a migration nobody has authorized.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function callIdFromDedupeKey(dedupeKey: string): string | null {
  const parts = dedupeKey.split(':');
  if (parts.length !== 3) return null;
  const candidate = parts[1];
  return UUID.test(candidate) ? candidate : null;
}

/**
 * The `data` a device receives.
 *
 * MINIMAL BY CONSTRUCTION. Only these keys exist; `callId`, `officialAcademy`, `locale` and, for a recipient who turned lock-screen
 * names on, `callerDisplayName` and `callerRole` only for a call.
 * Everything else the client fetches over the authenticated API.
 *
 * `callId` IS NOT A CAPABILITY. It exists because the native call layer must
 * report a specific call to CallKit and later correlate an accept or a decline
 * to it. It is never rendered, and it authorizes nothing: `POST
 * /calls/:id/accept`, `/decline` and `/end` each re-run the full server-side
 * chain, and `POST /calls/:id/token` is the only route to media. Someone
 * holding a call id and no session can do nothing with it.
 *
 * What may never appear here, and cannot: a LiveKit token, a room name, an
 * access token, any media credential, or a contact channel. This function
 * builds the object; it does not copy one.
 */
/**
 * Chat pushes the phone may answer from the notification itself (inline Reply). Never a call, never a feedback or
 * a lesson notice: only a chat message (or an @mention in one) that names its conversation. The flag is a hint for
 * drawing the Reply button; the app re-checks the conversation's own write rules before it sends anything, and the
 * server's send route is the authority. `REPLY_CATEGORY` is the iOS UNNotificationCategory id (registered at launch
 * in AppDelegate.swift) and `REPLY_ACTION` the text-input action inside it.
 */
export const REPLY_EVENT_TYPES: readonly string[] = ['message_published', 'mention_created'];
export const REPLY_CATEGORY = 'JAWWID_MESSAGE_REPLY';
export const REPLY_ACTION = 'JAWWID_REPLY';

export function isReplyable(data: Record<string, string>): boolean {
  return data.replyable === '1' && REPLY_EVENT_TYPES.includes(data.eventType ?? '') && !!data.conversationId;
}

/** The academy line of a management account's call card, with its marks. */
export const CARD_BRAND_MANAGEMENT = 'جَوِّد';

export function buildPushData(input: {
  eventType: string;
  notificationId: string;
  conversationId?: string | null;
  dedupeKey: string;
  /**
   * The recipient's own Notification Center entry's button (PD-34): what a tap
   * on the push opens. Never for a call -- a call's payload is unchanged.
   */
  action?: unknown;
  /**
   * A call from the official academy account. Carries "1" and nothing else about the caller: it lets the native call
   * card draw the academy's label without a name ever travelling. Only for a call; never a person.
   */
  officialAcademy?: boolean;
  /**
   * The caller is staff or a teacher of the verified organization (`verifiedOrganization`): carries "1" and nothing else about
   * the caller, so the native card can draw the check. Only for a call; never a person, never a name.
   */
  verified?: boolean;
  /**
   * The recipient's language ("ar" | "en"). Only for a call: the locked-phone screen is drawn by the system before the app
   * starts, so the academy's name on its top line must be chosen from the payload itself. A language is not personal data.
   */
  locale?: string;
  /**
   * The caller's name and role, for a call, and ONLY for a recipient who turned lock-screen names on (the privacy policy,
   * 4.12.4; `recipientShowsNames`). The caller is who the recipient is SHOWN (a covered supervisor, never her substitute).
   * Absent otherwise, and the card then carries the academy's name alone.
   */
  callerDisplayName?: string | null;
  callerRole?: string | null;
  /**
   * PD-104: the recipient is a management account, so the card's academy line reads «جَوِّد» instead of «أكاديمية جود».
   * A brand word, not personal data. Only for a call.
   */
  cardBrand?: boolean;
}): Record<string, string> {
  const isCall = isCallNotification(input.eventType);
  const callId = isCall ? callIdFromDedupeKey(input.dedupeKey) : null;
  const name = isCall ? cleanCallerText(input.callerDisplayName) : '';
  const role = isCall && name ? cleanCallerText(input.callerRole) : '';

  return {
    eventType: input.eventType,
    notificationId: input.notificationId,
    ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    ...(callId ? { callId } : {}),
    ...(isCall && input.officialAcademy ? { officialAcademy: '1' } : {}),
    ...(isCall && input.verified ? { verified: '1' } : {}),
    ...(isCall && (input.locale === 'ar' || input.locale === 'en') ? { locale: input.locale } : {}),
    ...(isCall && input.cardBrand ? { cardBrand: CARD_BRAND_MANAGEMENT } : {}),
    ...(name ? { callerDisplayName: name } : {}),
    ...(role ? { callerRole: role } : {}),
    ...(isCall ? {} : pushAction(input.action)),
    ...(!isCall && REPLY_EVENT_TYPES.includes(input.eventType) && input.conversationId ? { replyable: '1' } : {}),
  };
}

/** A caller's name or role as it may travel: one line, trimmed, bounded. Anything else is dropped, never passed through. */
function cleanCallerText(value: string | null | undefined): string {
  if (typeof value !== 'string') return '';
  // Control characters and line/paragraph separators become spaces; whitespace collapses; one bounded line.
  return value.replace(/[\x00-\x1f\x7f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/**
 * The role as the card says it, in the recipient's language. The same words the app's call screen uses
 * (`callRoleSupervisor`, `callRoleManager`, `callRoleTeacher` in the l10n files), so the lock screen and the app agree.
 * A role with no label is simply omitted: the card shows the name alone.
 */
export function callerRoleLabel(role: string | null | undefined, locale: string): string | null {
  const ar = locale !== 'en';
  switch (role) {
    case 'admin':
      return ar ? 'مشرف' : 'Supervisor';
    case 'manager':
      return ar ? 'مدير' : 'Manager';
    case 'teacher':
      return ar ? 'معلّم' : 'Teacher';
    default:
      return null;
  }
}

/**
 * The ids a tap may open, and nothing else (PD-32 amendment, 2026-11-03).
 *
 * A push is not behind sign-in, so only the action's KIND and the ids its
 * screen needs travel: never a name, text or amount. Every id opens a screen
 * that re-reads it through the signed-in account's own authorized route, so an
 * id is a pointer, not a permission. Anything not on the list, or not shaped
 * like an id, is dropped rather than passed through.
 */
export const PUSH_ACTION_IDS = ['feedbackId', 'conversationId', 'learnerId', 'lessonId', 'taskId'] as const;
const ACTION_KIND = /^[a-z][a-z0-9_]{0,39}$/;
const ACTION_ID = /^[0-9A-Za-z-]{1,64}$/;

export function pushAction(action: unknown): Record<string, string> {
  if (!action || typeof action !== 'object' || Array.isArray(action)) return {};
  const a = action as Record<string, unknown>;
  if (typeof a.kind !== 'string' || !ACTION_KIND.test(a.kind)) return {};
  const out: Record<string, string> = { actionKind: a.kind };
  for (const key of PUSH_ACTION_IDS) {
    const v = a[key];
    if (typeof v === 'string' && ACTION_ID.test(v)) out[key] = v;
  }
  return out;
}
