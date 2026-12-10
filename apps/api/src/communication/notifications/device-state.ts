/**
 * WHAT A PHONE SAYS ABOUT ITSELF (PD-63), at registration and on every app start.
 *
 * It is telemetry for explaining a call that did not ring, so it is read LENIENTLY: a value that is not one of the known
 * ones is dropped, never an error. Registering the device is what makes a phone ring at all, and a bad diagnostic field must
 * never be the reason it does not.
 */
export const CALL_CHANNEL_IMPORTANCE = ['none', 'min', 'low', 'default', 'high', 'unknown'] as const;
export const RINGER_MODES = ['normal', 'vibrate', 'silent', 'unknown'] as const;
export const DND_FILTERS = ['all', 'priority', 'alarms', 'none', 'unknown'] as const;

/** Why a ring was posted silent or not posted at all. The same words the Android app uses (RingReport.kt). */
export const RING_REPORT_REASONS = [
  'notifications_denied',
  'channel_muted',
  'channel_importance_low',
  'do_not_disturb',
  'no_ringtone',
  'app_in_foreground',
  'notify_failed',
  'dropped_by_system',
] as const;
export const RING_REPORT_OUTCOMES = ['posted', 'not_posted'] as const;

export interface DeviceState {
  appVersion?: string;
  buildSha?: string;
  notificationsEnabled?: boolean;
  callChannelImportance?: (typeof CALL_CHANNEL_IMPORTANCE)[number];
  callChannelSound?: boolean;
  ringerMode?: (typeof RINGER_MODES)[number];
  dndFilter?: (typeof DND_FILTERS)[number];
  fullScreenOk?: boolean;
}

const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/;

function oneOf<T extends string>(list: readonly T[], v: unknown): T | undefined {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : undefined;
}
function text(v: unknown): string | undefined {
  return typeof v === 'string' && VERSION.test(v) ? v : undefined;
}
function flag(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

export function parseDeviceState(raw: unknown): DeviceState {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: DeviceState = {};
  const set = <K extends keyof DeviceState>(k: K, v: DeviceState[K] | undefined) => {
    if (v !== undefined) out[k] = v;
  };
  set('appVersion', text(r.appVersion));
  set('buildSha', text(r.buildSha));
  set('notificationsEnabled', flag(r.notificationsEnabled));
  set('callChannelImportance', oneOf(CALL_CHANNEL_IMPORTANCE, r.callChannelImportance));
  set('callChannelSound', flag(r.callChannelSound));
  set('ringerMode', oneOf(RINGER_MODES, r.ringerMode));
  set('dndFilter', oneOf(DND_FILTERS, r.dndFilter));
  set('fullScreenOk', flag(r.fullScreenOk));
  return out;
}

/** The `chat.device_token` columns for a reported state; `stateReportedAt` only when something was reported. */
export function deviceStateColumns(state: DeviceState | undefined): Record<string, unknown> {
  if (!state || Object.keys(state).length === 0) return {};
  return { ...state, stateReportedAt: new Date() };
}
