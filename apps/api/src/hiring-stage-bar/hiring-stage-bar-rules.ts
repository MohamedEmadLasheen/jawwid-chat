/**
 * The bar at the top of the app that tells a new teacher (or employee) which hiring stage they are in, and the one-time
 * celebration when the contract is done. Pure: the service and the tests share it.
 *
 * What management controls (all of it is server-side, so phones that already have the app change without a new build):
 *   - one main switch for every stage bar (`master`);
 *   - per audience (teacher / employee): per stage bar an on/off, a type and the text in Arabic and English, and the celebration's
 *     on/off and title.
 * Hiding a bar only changes what the app is told. It never touches the person's real stage, emails or tracking page.
 */
export const AUDIENCES = ['teacher', 'employee'] as const;
export type Audience = (typeof AUDIENCES)[number];

/** The only two stages that show a bar. Every other stage (and a rejection) shows nothing. */
export const BAR_STAGES = ['training', 'probation'] as const;
export type BarStage = (typeof BAR_STAGES)[number];

/** `normal` = the person can close it with an X, and it stays closed until their stage changes. `important` = no X. */
export const BAR_TYPES = ['normal', 'important'] as const;
export type BarType = (typeof BAR_TYPES)[number];

export interface BarSetting {
  enabled: boolean;
  type: BarType;
  textAr: string;
  textEn: string;
}
export interface CelebrationSetting {
  enabled: boolean;
  titleAr: string;
  titleEn: string;
}
export interface AudienceSettings {
  training: BarSetting;
  probation: BarSetting;
  celebration: CelebrationSetting;
}
export interface StageBarSettings {
  /** Hides or shows every stage bar at once. It does not govern the celebration, which has its own switch per audience. */
  master: boolean;
  teacher: AudienceSettings;
  employee: AudienceSettings;
}

export const TEXT_MAX = 120;

const bar = (textAr: string, textEn: string): BarSetting => ({ enabled: true, type: 'normal', textAr, textEn });
const celebration = (): CelebrationSetting => ({
  enabled: true,
  titleAr: 'مبارك انضمامك لأسرة جَوِّد',
  titleEn: 'Congratulations on joining the Jawwid family',
});
const audienceDefaults = (): AudienceSettings => ({
  training: bar('أنت الآن في فترة التدريب', 'You are now in your training period'),
  probation: bar('أنت الآن في فترة الاختبار', 'You are now in your probation period'),
  celebration: celebration(),
});

/** The original wording and switches ("restore the original text" returns to exactly this). A fresh object each call. */
export function defaultSettings(): StageBarSettings {
  return { master: true, teacher: audienceDefaults(), employee: audienceDefaults() };
}

/** The academy's name is always written "جَوِّد" with its diacritics; never "جويد", never a bare "جود", never Latin letters in Arabic. */
export function academyNameProblem(text: string, locale: 'ar' | 'en'): string | null {
  if (locale === 'ar') {
    if (/jawwid/i.test(text)) return 'the Arabic text writes the academy as "جَوِّد", not in Latin letters';
    const rest = text.split('جَوِّد').join('');
    if (/ج[\u064B-\u0652]*و[\u064B-\u0652]*ي[\u064B-\u0652]*د/.test(rest) || /ج[\u064B-\u0652]*و[\u064B-\u0652]*د/.test(rest)) {
      return `the academy's name is written "جَوِّد", with its diacritics`;
    }
  }
  return null;
}

function text(raw: unknown, locale: 'ar' | 'en', field: string): string {
  if (typeof raw !== 'string') throw new Invalid(`${field} must be text`);
  const v = raw.trim();
  if (v === '') throw new Invalid(`${field} must not be empty`);
  if ([...v].length > TEXT_MAX) throw new Invalid(`${field} is longer than ${TEXT_MAX} characters`);
  if (/[\u0000-\u001f\u007f]/.test(v)) throw new Invalid(`${field} has control characters`);
  const problem = academyNameProblem(v, locale);
  if (problem) throw new Invalid(`${field}: ${problem}`);
  return v;
}

export class Invalid extends Error {}

function flag(raw: unknown, field: string): boolean {
  if (typeof raw !== 'boolean') throw new Invalid(`${field} must be true or false`);
  return raw;
}

function parseBar(raw: unknown, name: string): BarSetting {
  if (!raw || typeof raw !== 'object') throw new Invalid(`${name} is missing`);
  const o = raw as Record<string, unknown>;
  const type = o.type ?? 'normal';
  if (!(BAR_TYPES as readonly unknown[]).includes(type)) throw new Invalid(`${name}.type must be normal or important`);
  return { enabled: flag(o.enabled, `${name}.enabled`), type: type as BarType, textAr: text(o.textAr, 'ar', `${name}.textAr`), textEn: text(o.textEn, 'en', `${name}.textEn`) };
}

function parseCelebration(raw: unknown, name: string): CelebrationSetting {
  if (!raw || typeof raw !== 'object') throw new Invalid(`${name} is missing`);
  const o = raw as Record<string, unknown>;
  return { enabled: flag(o.enabled, `${name}.enabled`), titleAr: text(o.titleAr, 'ar', `${name}.titleAr`), titleEn: text(o.titleEn, 'en', `${name}.titleEn`) };
}

/** A submitted settings document: complete and strict, or an Invalid error naming the first problem. */
export function parseSettings(raw: unknown): StageBarSettings {
  if (!raw || typeof raw !== 'object') throw new Invalid('settings are missing');
  const o = raw as Record<string, unknown>;
  const out = { master: flag(o.master, 'master') } as StageBarSettings;
  for (const audience of AUDIENCES) {
    const a = o[audience];
    if (!a || typeof a !== 'object') throw new Invalid(`${audience} is missing`);
    const ao = a as Record<string, unknown>;
    out[audience] = {
      training: parseBar(ao.training, `${audience}.training`),
      probation: parseBar(ao.probation, `${audience}.probation`),
      celebration: parseCelebration(ao.celebration, `${audience}.celebration`),
    };
  }
  return out;
}

/**
 * What is stored, read leniently: anything missing or unreadable falls back to the original for that piece, so one bad field
 * never takes the whole feature down and a document saved before a field existed still works.
 */
export function readStored(raw: unknown): StageBarSettings {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  const o = raw as Record<string, unknown>;
  const out: StageBarSettings = { master: typeof o.master === 'boolean' ? o.master : d.master, teacher: d.teacher, employee: d.employee };
  for (const audience of AUDIENCES) {
    const a = o[audience];
    if (!a || typeof a !== 'object') continue;
    const ao = a as Record<string, unknown>;
    const next = audienceDefaults();
    for (const stage of BAR_STAGES) {
      try { next[stage] = parseBar(ao[stage], stage); } catch { /* keep the original for this bar */ }
    }
    try { next.celebration = parseCelebration(ao.celebration, 'celebration'); } catch { /* keep the original */ }
    out[audience] = next;
  }
  return out;
}

/** The hiring stages, as the application stores them, that the bar knows about. */
export interface StageFacts {
  /** Where the account's own application is now, or null when the account has no application (hired before, or never applied). */
  stage: string | null;
  /** When the contract was confirmed (only meaningful at stage `contract`). */
  contractAt: Date | null;
  /** The person already saw the celebration. */
  celebrationSeen: boolean;
}

export interface StageBarAnswer {
  bar: { stage: BarStage; type: BarType; textAr: string; textEn: string } | null;
  celebration: { titleAr: string; titleEn: string } | null;
}
export const NOTHING: StageBarAnswer = { bar: null, celebration: null };

/**
 * Contracts confirmed before this moment never celebrate, and neither do contracts older than the window below: switching the
 * celebration back on later must not greet people whose contract was done long ago.
 */
export const CELEBRATION_SINCE = new Date('2026-12-31T00:00:00Z');
export const CELEBRATION_WINDOW_DAYS = 14;
/** The database's clock may run a little ahead of the API's; a contract "in the future" by less than this is still just done. */
export const CLOCK_SKEW_MS = 5 * 60_000;

export function decide(settings: StageBarSettings, audience: Audience, facts: StageFacts, now: Date): StageBarAnswer {
  const s = settings[audience];
  const stage = facts.stage;
  if (stage === 'training' || stage === 'probation') {
    const b = s[stage];
    if (!settings.master || !b.enabled) return NOTHING;
    return { bar: { stage, type: b.type, textAr: b.textAr, textEn: b.textEn }, celebration: null };
  }
  if (stage === 'contract' && s.celebration.enabled && !facts.celebrationSeen && facts.contractAt) {
    const age = now.getTime() - facts.contractAt.getTime();
    if (facts.contractAt >= CELEBRATION_SINCE && age >= -CLOCK_SKEW_MS && age <= CELEBRATION_WINDOW_DAYS * 86_400_000) {
      return { bar: null, celebration: { titleAr: s.celebration.titleAr, titleEn: s.celebration.titleEn } };
    }
  }
  // received, interviews, the management meeting, rejected (no negative wording anywhere), no application: nothing.
  return NOTHING;
}
