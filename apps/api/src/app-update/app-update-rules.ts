/** The two stores the app ships to. The wire name is the platform's, as the app reports it. */
export const APP_UPDATE_PLATFORMS = ['ios', 'android'] as const;
export type AppUpdatePlatform = (typeof APP_UPDATE_PLATFORMS)[number];

/** `normal` = a small dismissible bar; `required` = a full screen the person cannot dismiss. */
export const APP_UPDATE_TYPES = ['normal', 'required'] as const;
export type AppUpdateType = (typeof APP_UPDATE_TYPES)[number];

export interface AppUpdateSetting {
  /** The latest version live in that store, e.g. "1.0.3". Empty = no notice. */
  version: string;
  type: AppUpdateType;
}

export const EMPTY_SETTING: AppUpdateSetting = { version: '', type: 'normal' };

/** 2 to 4 dot-separated numbers ("1.0", "1.0.3", "1.0.3.1"), each at most 6 digits. */
const VERSION = /^\d{1,6}(\.\d{1,6}){1,3}$/;

export function isValidVersion(raw: unknown): raw is string {
  return typeof raw === 'string' && VERSION.test(raw);
}

/**
 * -1 / 0 / 1, comparing number by number: 1.0.10 is newer than 1.0.9. A missing part counts as 0 (1.0 equals 1.0.0).
 * Anything that is not a valid version compares as 0 -- unknown is never "older".
 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  if (!isValidVersion(a) || !isValidVersion(b)) return 0;
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export function parsePlatform(raw: unknown): AppUpdatePlatform | null {
  return (APP_UPDATE_PLATFORMS as readonly unknown[]).includes(raw) ? (raw as AppUpdatePlatform) : null;
}

/** A stored or submitted setting; an empty version is allowed (no notice), a malformed one is not. Null when invalid. */
export function parseSetting(raw: unknown): AppUpdateSetting | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const version = typeof o.version === 'string' ? o.version.trim() : o.version == null ? '' : null;
  if (version === null) return null;
  if (version !== '' && !isValidVersion(version)) return null;
  const type = o.type == null ? 'normal' : o.type;
  if (!(APP_UPDATE_TYPES as readonly unknown[]).includes(type)) return null;
  return { version, type: type as AppUpdateType };
}

/** What the app is told: the setting, or nothing when no notice is set. */
export function noticeFor(setting: AppUpdateSetting): AppUpdateSetting | null {
  return setting.version === '' ? null : setting;
}
