import { ActorKind, StaffRole } from '../../communication/contracts/vocab';
import type { Actor } from '../types';

/**
 * PD-23 (owner decision 2026-10-22): how long a session lives, by who holds it
 * and where.
 *
 *   idle      unused for this long -> the session ends. Every refresh moves it.
 *   absolute  this long after the PASSWORD was entered -> the session ends,
 *             however active. Counted from chat.session.authenticated_at,
 *             which rotation copies forward. null = no absolute limit.
 *
 * | who                         | where                     | idle | absolute |
 * |-----------------------------|---------------------------|------|----------|
 * | parent, teacher, student    | app                       | never (10 y) | none |
 * | parent, teacher             | web, kept signed in       |  7 d | 30 d     |
 * | parent, teacher             | web, this tab only        | 12 h |  7 d     |
 * | staff (not super admin)     | app                       | 14 d | 30 d     |
 * | staff (not super admin)     | Admin Web, kept signed in |  7 d | 30 d     |
 * | staff (not super admin)     | Admin Web, this tab only  | 12 h |  7 d     |
 * | super admin                 | anywhere                  | 12 h |  7 d     |
 * | super admin, manager (PD-104)| app (device lock in the app)| never (10 y) | none |
 *
 * PD-28 (owner decision 2026-10-24): a teacher may use the app in a browser
 * (the Flutter web build under /teacher/). A browser gets the browser limits
 * whoever holds it, the same ones Admin Web has; the 30-day family policy is
 * for the phone, whose token sits in the keychain, not in web storage.
 *
 * The super admin is never "kept signed in": the strongest account gets the
 * shortest session until it has a second factor (passkeys, PD-23 phase B).
 *
 * Re-evaluated at EVERY refresh from the CURRENT principal, so a promotion to
 * super admin shortens a session at its next refresh instead of at its next
 * login. `client` and `remembered` are read back from the session row, never
 * restated by the client on refresh.
 *
 * JWT_REFRESH_TTL still caps the idle window of every policy EXCEPT family_app
 * (it is how a deployment or a test shortens every session at once); it never
 * lengthens one.
 *
 * Owner rule (2026-12): a parent, teacher or student on the app stays signed in
 * like WhatsApp and is signed out only by signing out themselves, an administrator,
 * or a security event (a password change, a disabled account, token theft). So
 * the family app policy has a practically unlimited idle window (10 years), and
 * the deployment cap does NOT shorten it -- the 30-day default of JWT_REFRESH_TTL
 * is what used to cut it to 30 days. A family session is therefore still
 * re-evaluated at every refresh and still ends the moment it is revoked.
 */

const HOUR = 3600;
const DAY = 24 * HOUR;

export type SessionClient = 'app' | 'web';

export interface SessionPolicy {
  /** A stable name, for logs and tests. */
  readonly name:
    | 'family_app'
    | 'family_web_remembered'
    | 'family_web'
    | 'staff_app'
    | 'staff_web_remembered'
    | 'staff_web'
    | 'super_admin'
    | 'management_app';
  readonly idleSeconds: number;
  /** false: JWT_REFRESH_TTL does not shorten this policy's idle window (family_app only). */
  readonly honoursIdleCap: boolean;
  readonly absoluteSeconds: number | null;
  /** Whether "keep me signed in" is in effect -- the request, granted or not. */
  readonly remembered: boolean;
}

export const SESSION_POLICIES = {
  family_app: { name: 'family_app', idleSeconds: 3650 * DAY, honoursIdleCap: false, absoluteSeconds: null, remembered: false },
  family_web_remembered: { name: 'family_web_remembered', idleSeconds: 7 * DAY, honoursIdleCap: true, absoluteSeconds: 30 * DAY, remembered: true },
  family_web: { name: 'family_web', idleSeconds: 12 * HOUR, honoursIdleCap: true, absoluteSeconds: 7 * DAY, remembered: false },
  staff_app: { name: 'staff_app', idleSeconds: 14 * DAY, honoursIdleCap: true, absoluteSeconds: 30 * DAY, remembered: false },
  staff_web_remembered: { name: 'staff_web_remembered', idleSeconds: 7 * DAY, honoursIdleCap: true, absoluteSeconds: 30 * DAY, remembered: true },
  staff_web: { name: 'staff_web', idleSeconds: 12 * HOUR, honoursIdleCap: true, absoluteSeconds: 7 * DAY, remembered: false },
  // PD-104: management on the phone app, behind the device lock (Face ID / passcode). No idle end and no absolute
  // limit: ending is by revoking the device, a password change or closing the account (all revoke the session row).
  management_app: { name: 'management_app', idleSeconds: 3650 * DAY, honoursIdleCap: false, absoluteSeconds: null, remembered: false },
  super_admin: { name: 'super_admin', idleSeconds: 12 * HOUR, honoursIdleCap: true, absoluteSeconds: 7 * DAY, remembered: false },
} as const satisfies Record<string, SessionPolicy>;

/**
 * PD-104: the staff roles that may keep a phone-app session with no idle end, because the app opens behind the
 * device lock. Not the supervisors, finance, technical or academic staff: they keep staff_app (14 d / 30 d).
 */
export const MANAGEMENT_APP_ROLES: ReadonlySet<string> = new Set([StaffRole.SUPER_ADMIN, StaffRole.MANAGER]);

/** The device platform a login named, as a policy client. Unknown -> null. */
export function clientOfPlatform(platform: string | undefined): SessionClient | null {
  if (platform === 'web') return 'web';
  if (platform === 'ios' || platform === 'android') return 'app';
  return null;
}

/**
 * The policy for `actor` on `client`. `rememberRequested` is honoured only on
 * the web, and never for the super admin. PD-104: management on the app client
 * gets `management_app` whatever `rememberRequested` says (the session row can
 * carry no "locked" flag: `remembered` is web-only by a database check, and a
 * migration was not worth it -- the lock itself is the app's job).
 *
 * A staff login that names no platform gets the STRICTER staff policy (this
 * tab only): a missing field must never buy a longer session.
 */
export function sessionPolicyFor(
  actor: Pick<Actor, 'kind' | 'staffRole'>,
  client: SessionClient | null,
  rememberRequested: boolean,
): SessionPolicy {
  if (actor.kind !== ActorKind.STAFF) {
    // PD-28: only a login that NAMED the web gets the browser limits. A family
    // login naming no platform keeps the app policy it always had, so no
    // existing phone build changes behaviour.
    if (client !== 'web') return SESSION_POLICIES.family_app;
    return rememberRequested ? SESSION_POLICIES.family_web_remembered : SESSION_POLICIES.family_web;
  }
  if (client === 'app' && MANAGEMENT_APP_ROLES.has(actor.staffRole ?? '')) {
    return SESSION_POLICIES.management_app;
  }
  if (actor.staffRole === StaffRole.SUPER_ADMIN) return SESSION_POLICIES.super_admin;
  if (client === 'app') return SESSION_POLICIES.staff_app;
  if (client === 'web' && rememberRequested) return SESSION_POLICIES.staff_web_remembered;
  return SESSION_POLICIES.staff_web;
}

export interface SessionWindow {
  readonly expiresAt: Date;
  /** authenticated_at + absolute, or null when the policy has none. */
  readonly absoluteExpiresAt: Date | null;
}

/**
 * expires_at for a session issued NOW: the earlier of the idle window and the
 * absolute limit. The caller refuses to issue when this is not in the future.
 */
export function sessionWindow(
  policy: SessionPolicy,
  authenticatedAt: Date,
  now: Date,
  idleCapSeconds: number,
): SessionWindow {
  const idle = new Date(now.getTime() + (policy.honoursIdleCap ? Math.min(policy.idleSeconds, idleCapSeconds) : policy.idleSeconds) * 1000);
  const absoluteExpiresAt =
    policy.absoluteSeconds === null ? null : new Date(authenticatedAt.getTime() + policy.absoluteSeconds * 1000);
  const expiresAt = absoluteExpiresAt && absoluteExpiresAt < idle ? absoluteExpiresAt : idle;
  return { expiresAt, absoluteExpiresAt };
}
