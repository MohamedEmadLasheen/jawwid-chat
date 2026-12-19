import { APP_DOMAINS, CHECKED_KINDS, LINK_TLDS, MAX_SCAN_CHARS } from '../contact-shield.config';
import { Normalized, normalize, originalSpan } from './normalize';
import { numberWordDigit } from './number-words';

/**
 * THE DETECTOR. Pure: no network, no database, no external AI, no logging.
 * `detect()` answers one question: does this text carry a way to reach someone
 * outside Jawwid Chat?
 *
 * The rule that shapes everything: a number is held only when it is PHONE-SHAPED
 * (Egypt 01[0125]xxxxxxxx, UAE/KSA 05xxxxxxxx, +971/+966, any + or 00 with 8-15
 * digits). Dates, times, prices, Quran references and counting never are.
 */

export type FindingKind = 'phone' | 'phone_split' | 'email' | 'link' | 'handle' | 'intent';
/** The kinds that hold a message. `intent` is logged and never holds. */
export const HOLDING_KINDS: ReadonlySet<FindingKind> = new Set(['phone', 'phone_split', 'email', 'link', 'handle']);

export interface Finding {
  kind: FindingKind;
  /** Offsets in the ORIGINAL body (UTF-16). */
  start: number;
  end: number;
}

export interface Allowlist {
  /** Lower-case addresses. */
  emails?: readonly string[];
  /** Any formatting of a phone number. */
  phones?: readonly string[];
  /** Links as written (the org lesson link): matched without scheme, `www.` or trailing slash. */
  links?: readonly (string | null | undefined)[];
}

export interface HistoryMessage {
  id: string;
  body: string;
}

export interface DetectInput {
  body: string | null | undefined;
  /** ActorKind of the sender. Staff and system are never held. */
  senderKind: string;
  allowlist?: Allowlist;
  /** Where the sender really @mentioned members in `body` (original offsets): those are not handles. */
  mentionRanges?: ReadonlyArray<{ start: number; length: number }>;
  /** The sender's earlier text messages in this conversation, oldest first (the caller bounds them: 5, 10 minutes). */
  history?: readonly HistoryMessage[];
}

export interface DetectResult {
  verdict: 'allow' | 'hold' | 'log';
  findings: Finding[];
  fragmentIds: string[];
  /**
   * What the HMAC runs over: the canonical form of each phone and e-mail found. The caller hashes these and
   * must never log or store them.
   */
  canon: Array<{ kind: 'phone' | 'email'; value: string }>;
}

const EMPTY: DetectResult = { verdict: 'allow', findings: [], fragmentIds: [], canon: [] };

// --------------------------------------------------------------------------------------------------------------------
// Phone shapes
// --------------------------------------------------------------------------------------------------------------------

const EGYPT_NATIONAL = /^01[0125]\d{8}$/;
const EGYPT_INTL = /^(?:00)?200?1[0125]\d{8}$/;
const GULF_NATIONAL = /^05\d{8}$/;
const GULF_INTL = /^(?:00)?(?:971|966)0?5\d{8}$/;
const INTL_PLUS = /^[1-9]\d{7,14}$/;
// Written without the leading 0 (how many people type a number after "call me on"). Same canonical value as the
// national form, so one number hashes the same however it is written.
const EGYPT_BARE = /^1[0125]\d{8}$/;
const GULF_BARE = /^5\d{8}$/;
// Any other bare run of 9 to 13 digits (a UK number without the + is 12: 447...) is phone-shaped (dates, prices, Quran references and counting are masked or
// excluded before this is asked).
const BARE_RUN = /^\d{9,13}$/;
const INTL_00 = /^00[1-9]\d{6,13}$/;

/** The canonical form of a phone-shaped digit string, or null when it is not phone-shaped. */
export function phoneCanon(digits: string, plus: boolean): string | null {
  if (EGYPT_NATIONAL.test(digits)) return `EG${digits.slice(-10)}`;
  if (EGYPT_INTL.test(digits)) return `EG${digits.slice(-10)}`;
  if (GULF_NATIONAL.test(digits)) return `GULF${digits.slice(-9)}`;
  if (GULF_INTL.test(digits)) return `GULF${digits.slice(-9)}`;
  if (plus && INTL_PLUS.test(digits)) return digits;
  if (INTL_00.test(digits)) return digits.slice(2);
  if (EGYPT_BARE.test(digits)) return `EG${digits}`;
  if (GULF_BARE.test(digits)) return `GULF${digits}`;
  if (BARE_RUN.test(digits)) return `BARE${digits}`;
  return null;
}

/** The canonical form of a number as an organization wrote it in its allowlist (any formatting). */
export function allowlistPhoneCanon(raw: string): string | null {
  const n = normalize(raw).text;
  const digits = n.replace(/\D/g, '');
  return phoneCanon(digits, /\+/.test(n)) ?? phoneCanon(digits, true);
}

// --------------------------------------------------------------------------------------------------------------------
// Patterns (compiled once)
// --------------------------------------------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const EMAIL_STD = /(?<![a-z0-9._%+\-])[a-z0-9][a-z0-9._%+\-]*@[a-z0-9\-]+(?:\.[a-z0-9\-]+)*\.[a-z]{2,}/g;

const AT = String.raw`(?:@|\(at\)|\[at\]|\{at\}|\[@\]|\(@\)|(?<![\p{L}\p{N}])at(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])ات(?![\p{L}\p{N}]))`;
const DOT = String.raw`(?:\.|\(dot\)|\[dot\]|\{dot\}|\[\.\]|\(\.\)|(?<![\p{L}\p{N}])dot(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])دوت(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])نقطه(?![\p{L}\p{N}]))`;
const PROVIDER = String.raw`(?:gmail|hotmail|yahoo|outlook|icloud|protonmail|جيميل|هوتميل|ياهو|اوتلوك|ايكلاود|جي ?ميل)`;
const TLD_WORD = String.raw`(?:com|net|org|edu|co|info|ae|sa|eg|me|io|كوم|نت|اورج)`;
const LOCAL = String.raw`[\p{L}\p{N}._\-]{2,}`;
const EMAIL_OBF_A = new RegExp(`(?<![\\p{L}\\p{N}._\\-])${LOCAL}\\s*${AT}\\s*(?:${PROVIDER}|[a-z0-9\\-]+)\\s*${DOT}\\s*${TLD_WORD}(?![\\p{L}\\p{N}])`, 'giu');
const EMAIL_OBF_B = new RegExp(`(?<![\\p{L}\\p{N}._\\-])${LOCAL}\\s*${AT}\\s*${PROVIDER}(?![\\p{L}\\p{N}])`, 'giu');
const EMAIL_OBF_C = new RegExp(`(?<![\\p{L}\\p{N}])${PROVIDER}\\s*${DOT}\\s*${TLD_WORD}(?![\\p{L}\\p{N}])`, 'giu');

const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'،]+/g;
const domainAlternation = [...APP_DOMAINS.map(esc)].join('|');
const tldAlternation = LINK_TLDS.map(esc).join('|');
const BARE_DOMAIN = new RegExp(
  `(?<![a-z0-9@._\\-/])(?:(?:${domainAlternation})|(?:[a-z0-9][a-z0-9\\-]*\\.)+(?:${tldAlternation}))(?![a-z0-9_\\-]|\\.[a-z0-9])(?:/[^\\s<>"'،]*)?`,
  'g',
);

const APP_WORDS = [
  'whatsapp', 'whatsap', 'whats app', 'watsapp', 'واتساب', 'واتس اب', 'واتسب', 'واتس',
  'telegram', 'تليجرام', 'تيليجرام', 'تلجرام', 'تيليغرام', 'تليغرام',
  'instagram', 'insta', 'انستجرام', 'انستغرام', 'انستا', 'انستقرام',
  'facebook', 'messenger', 'فيسبوك', 'فيس بوك', 'فيس', 'ماسنجر',
  'snapchat', 'snap', 'سناب شات', 'سناب',
  'tiktok', 'tik tok', 'تيك توك', 'تيكتوك',
  'botim', 'بوتيم', 'imo', 'ايمو', 'skype', 'سكايب', 'viber', 'فايبر', 'signal', 'discord',
].sort((a, b) => b.length - a.length);
const APP_RE = new RegExp(`(?<![\\p{L}\\p{N}])[وبلفك]?(?:ال)?(?:${APP_WORDS.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const HANDLE_AFTER = /^[^@\n]{0,25}?(@[a-z0-9_.]{3,})/;
const HANDLE_BEFORE = /(@[a-z0-9_.]{3,})[^@\n]{0,25}$/;
const HANDLE_COLON = /^\s?[:=\-–]\s*@?([a-z0-9_.]{3,})/;
const HANDLE_SPACE = /^\s+@?([a-z0-9]+[_.][a-z0-9_.]*[a-z0-9])/;
const HANDLE_STOP = new Set(['yes', 'no', 'ok', 'okay', 'me', 'you', 'the', 'and', 'for', 'now', 'id', 'not', 'off', 'chat', 'call']);

const INTENT_RES: RegExp[] = [
  /ابعت(?:لي|ي لي| لي)?\s*رقم(?:ك|ي)/u,
  /رقم(?:ك|كم)\s*(?:كام|ايه|اي|فين)/u,
  /رقم\s*(?:تليفون|موبايل|جوال|هاتف|واتس)(?:ك|كم)/u,
  /(?:كلمني|كلميني|كلمنا|كلموني|كلمني|تواصل(?:ي)? معايا|تواصل(?:ي)? معي)\s*(?:على|ع)?\s*(?:ال)?(?:واتس|واتساب|تليجرام|تلجرام|انستا|سناب)/u,
  /(?:send|give|text|share)\s+me\s+your\s+(?:phone\s+)?(?:number|whatsapp|email)/,
  /what(?:'s|s| is)\s+your\s+(?:phone\s+)?(?:number|whatsapp)/,
  /(?:whatsapp|text|dm)\s+me\b/,
];

const CURRENCY = String.raw`(?:aed|usd|egp|sar|eur|gbp|kwd|qar|omr|bhd|jod|le|\$|€|£|درهم|دراهم|دولار|دولارا|جنيه|جنيها|ريال|دي${'نار'}|ج\.?م|د\.?ا)`;
const AMOUNT = String.raw`\d[\d,.\u066b\u066c]*`;
const PRICE_AFTER_CUR = new RegExp(`(?<![\\p{L}\\p{N}])${CURRENCY}\\s*(${AMOUNT})`, 'giu');
const PRICE_BEFORE_CUR = new RegExp(`(${AMOUNT})\\s*${CURRENCY}(?![\\p{L}\\p{N}])`, 'giu');
const Y = String.raw`(?:19|20)\d{2}`;
const M = String.raw`(?:0?[1-9]|1[0-2])`;
const D = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const SEP = String.raw`[\/\-.]`;
/** A Quran reference, chapter:verse (or a verse range): "2:255", "2:255-257". Never a number to call. */
const QURAN_REF_RE = /(?<![0-9])\d{1,3}\s*[:：]\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?(?![0-9])/g;
/** A number grouped in thousands with commas: "1,234,567,890" is an amount, not a phone. */
const GROUPED_AMOUNT_RE = /(?<![0-9,])\d{1,3}(?:,\d{3})+(?![0-9])/g;
const DATE_RE = new RegExp(
  `(?<![0-9])(?:${Y}${SEP}${M}${SEP}${D}|${D}${SEP}${M}${SEP}${Y}|${M}${SEP}${D}${SEP}${Y})(?![0-9])`,
  'g',
);

/** Characters that sit BETWEEN the digits of a number without ending it. Everything else ends the run. */
const SEPARATOR = /^[\s.\-–—\/\\,،_()[\]{}*|~•·'"‘’“”+\u200d\p{Extended_Pictographic}\p{So}\p{Sk}]$/u;
const PLUS_BEFORE = /\+[\s()\-]*$/;

// --------------------------------------------------------------------------------------------------------------------
// Tokens
// --------------------------------------------------------------------------------------------------------------------

interface Token {
  digits: string;
  start: number; // in the normalized text
  end: number;
  plus: boolean;
}

/** Splits the normalized text into runs of digit tokens; anything that is not a separator ends the run. */
function digitRuns(n: Normalized, masked: Uint8Array): { runs: Token[][]; lettersOutside: boolean } {
  const text = n.text;
  const runs: Token[][] = [];
  let run: Token[] = [];
  let lettersOutside = false;
  const endRun = () => {
    if (run.length > 0) runs.push(run);
    run = [];
  };
  let cursor = 0;
  const gapBreaks = (from: number, to: number): { breaks: boolean; plus: boolean } => {
    let plus = false;
    for (let k = from; k < to; k += 1) {
      if (masked[k]) return { breaks: true, plus: false };
      const ch = text[k];
      if (!SEPARATOR.test(ch)) return { breaks: true, plus: false };
    }
    if (to > from) plus = PLUS_BEFORE.test(text.slice(Math.max(from, to - 8), to));
    return { breaks: false, plus };
  };
  const wordRe = /[\p{L}\p{M}\p{N}]+/gu;
  let m: RegExpExecArray | null;
  while ((m = wordRe.exec(text)) !== null) {
    const wStart = m.index;
    const gap = gapBreaks(cursor, wStart);
    if (gap.breaks) endRun();
    cursor = wStart + m[0].length;
    if (masked[wStart]) {
      endRun();
      continue;
    }
    let word = m[0];
    // O->0 and l/I->1, only inside a digit run: a word made of digits and those letters.
    if (word.length >= 2 && /^[0-9oli]+$/.test(word) && /[0-9]/.test(word) && /[oli]/.test(word)) {
      word = word.replace(/o/g, '0').replace(/[li]/g, '1');
    }
    // Split digit groups from letter groups ("010واحد").
    const parts = word.match(/\d+|\D+/g) ?? [];
    let offset = wStart;
    let first = true;
    for (const part of parts) {
      const pStart = offset;
      offset += part.length;
      if (/^\d/.test(part)) {
        run.push({ digits: part, start: pStart, end: offset, plus: first ? gap.plus : false });
      } else {
        const digit = numberWordDigit(part);
        if (digit !== null) run.push({ digits: digit, start: pStart, end: offset, plus: first ? gap.plus : false });
        else {
          endRun();
          lettersOutside = true;
        }
      }
      first = false;
    }
  }
  if (gapBreaks(cursor, text.length).breaks) endRun();
  endRun();
  return { runs, lettersOutside };
}

/** True when the tokens are a counting sequence: 3 or more groups, each exactly one more than the one before. */
function isCounting(tokens: readonly Token[]): boolean {
  if (tokens.length < 3) return false;
  for (let k = 1; k < tokens.length; k += 1) {
    const a = tokens[k - 1].digits;
    const b = tokens[k].digits;
    if (a.length > 9 || b.length > 9) return false;
    if (Number(b) !== Number(a) + 1) return false;
  }
  return true;
}

interface PhoneWindow {
  i: number;
  j: number;
  canon: string;
}

/** The phone-shaped windows of one run (leftmost first, longest from each start, never overlapping). */
function phoneWindows(run: readonly Token[], minEnd = 0): PhoneWindow[] {
  const found: PhoneWindow[] = [];
  let i = 0;
  while (i < run.length) {
    let digits = '';
    let best: PhoneWindow | null = null;
    for (let j = i; j < run.length && j < i + 24; j += 1) {
      digits += run[j].digits;
      if (digits.length > 17) break;
      const canon = phoneCanon(digits, run[i].plus);
      if (canon !== null && j >= minEnd && !isCounting(run.slice(i, j + 1))) best = { i, j, canon };
    }
    if (best) {
      found.push(best);
      i = best.j + 1;
    } else i += 1;
  }
  return found;
}

// --------------------------------------------------------------------------------------------------------------------
// The detector
// --------------------------------------------------------------------------------------------------------------------

interface Hit {
  kind: FindingKind;
  a: number; // normalized offsets
  b: number;
  canon?: string;
}

const stripScheme = (s: string) => s.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[.,!?)\]'"،]+$/, '').replace(/\/+$/, '');

function linkAllowed(found: string, allowed: readonly (string | null | undefined)[] | undefined): boolean {
  if (!allowed) return false;
  const f = stripScheme(found.toLowerCase());
  for (const raw of allowed) {
    if (!raw) continue;
    const a = stripScheme(normalize(raw).text);
    if (a.length === 0) continue;
    if (f === a) return true;
    // The same link with more after it (a query, a trailing path): only past a boundary, never a longer id.
    if (f.startsWith(a) && /[?#/&]/.test(f[a.length] ?? '')) return true;
  }
  return false;
}

export function detect(input: DetectInput): DetectResult {
  const body = input.body;
  if (typeof body !== 'string' || body.length === 0) return EMPTY;
  const n = normalize(body.length > MAX_SCAN_CHARS ? body.slice(0, MAX_SCAN_CHARS) : body);
  const text = n.text;
  if (text.length === 0) return EMPTY;
  const checked = CHECKED_KINDS.has(input.senderKind);
  const masked = new Uint8Array(text.length);
  const mask = (a: number, b: number) => masked.fill(1, a, b);
  const hits: Hit[] = [];

  // --- e-mail ---------------------------------------------------------------------------------------------------
  const takeAll = (re: RegExp, kind: FindingKind, canon?: (m: string) => string | undefined) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex += 1;
        continue;
      }
      const a = m.index;
      const b = a + m[0].length;
      if (masked[a]) continue;
      hits.push({ kind, a, b, canon: canon?.(m[0]) });
      mask(a, b);
    }
  };
  const emailCanon = (raw: string): string => {
    const s = raw
      .replace(/\s+/g, '')
      .replace(/\(at\)|\[at\]|\{at\}|\[@\]|\(@\)|(?<![a-z])at(?![a-z])|ات/g, '@')
      .replace(/\(dot\)|\[dot\]|\{dot\}|\[\.\]|\(\.\)|dot|دوت|نقطه/g, '.')
      .replace(/كوم/g, 'com')
      .replace(/نت$/g, 'net')
      .replace(/جيميل/g, 'gmail')
      .replace(/هوتميل/g, 'hotmail')
      .replace(/ياهو/g, 'yahoo')
      .replace(/اوتلوك/g, 'outlook');
    return s;
  };
  takeAll(EMAIL_STD, 'email', (m) => m);
  takeAll(EMAIL_OBF_A, 'email', emailCanon);
  takeAll(EMAIL_OBF_B, 'email', emailCanon);
  takeAll(EMAIL_OBF_C, 'email', emailCanon);

  // Spaced-out letters: "a h m e d @ g m a i l . c o m"
  {
    const re = /(?<![^\s])(?:[a-z0-9@._\-]|at|dot)(?:\s(?:[a-z0-9@._\-]|at|dot)(?![^\s])){4,}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const joined = m[0]
        .split(/\s+/)
        .map((t) => (t === 'at' ? '@' : t === 'dot' ? '.' : t))
        .join('');
      EMAIL_STD.lastIndex = 0;
      const e = EMAIL_STD.exec(joined);
      if (e && e[0].length === joined.length && !masked[m.index]) {
        hits.push({ kind: 'email', a: m.index, b: m.index + m[0].length, canon: joined });
        mask(m.index, m.index + m[0].length);
      }
    }
  }

  // --- links ----------------------------------------------------------------------------------------------------
  takeAll(URL_RE, 'link', (m) => stripScheme(m));
  takeAll(BARE_DOMAIN, 'link', (m) => stripScheme(m));

  // --- app handles ----------------------------------------------------------------------------------------------
  const mentioned = (a: number, b: number): boolean => {
    if (!input.mentionRanges || input.mentionRanges.length === 0) return false;
    const { start, end } = originalSpan(n, a, b);
    return input.mentionRanges.some((r) => start < r.start + r.length && end > r.start);
  };
  {
    APP_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    const taken: Array<[number, number]> = [];
    while ((m = APP_RE.exec(text)) !== null) {
      const a = m.index;
      const b = a + m[0].length;
      const after = text.slice(b, b + 45);
      const before = text.slice(Math.max(0, a - 45), a);
      let hit: [number, number] | null = null;
      const pick = (re: RegExp, from: string, base: number): [number, number] | null => {
        const g = re.exec(from);
        if (!g) return null;
        const handle = g[1];
        const idx = base + g[0].lastIndexOf(handle);
        return [idx, idx + handle.length];
      };
      const viaAfter = pick(HANDLE_AFTER, after, b);
      const viaBefore = pick(HANDLE_BEFORE, before, Math.max(0, a - 45));
      const viaColon = pick(HANDLE_COLON, after, b);
      const viaSpace = pick(HANDLE_SPACE, after, b);
      for (const c of [viaAfter, viaBefore, viaColon, viaSpace]) {
        if (!c) continue;
        const word = text.slice(c[0], c[1]).replace(/^@/, '');
        if (HANDLE_STOP.has(word)) continue;
        if (masked[c[0]] || mentioned(c[0], c[1])) continue;
        hit = c;
        break;
      }
      if (hit && !taken.some(([x, y]) => hit![0] < y && hit![1] > x)) {
        taken.push(hit);
        hits.push({ kind: 'handle', a: Math.min(a, hit[0]), b: Math.max(b, hit[1]) });
        mask(hit[0], hit[1]);
      }
    }
  }

  // --- what a number may be and is not a phone: dates, prices -----------------------------------------------------
  {
    DATE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = DATE_RE.exec(text)) !== null) mask(m.index, m.index + m[0].length);
    for (const re of [QURAN_REF_RE, GROUPED_AMOUNT_RE]) {
      re.lastIndex = 0;
      while ((m = re.exec(text)) !== null) mask(m.index, m.index + m[0].length);
    }
    for (const re of [PRICE_AFTER_CUR, PRICE_BEFORE_CUR]) {
      re.lastIndex = 0;
      while ((m = re.exec(text)) !== null) {
        const g = m[1];
        const at = m[0].indexOf(g);
        mask(m.index + at, m.index + at + g.length);
      }
    }
  }

  // --- phones ---------------------------------------------------------------------------------------------------
  const { runs } = digitRuns(n, masked);
  for (const run of runs) {
    for (const w of phoneWindows(run)) {
      hits.push({ kind: 'phone', a: run[w.i].start, b: run[w.j].end, canon: w.canon });
    }
  }

  // --- a number split across messages ---------------------------------------------------------------------------------
  const fragmentIds: string[] = [];
  if (input.history && input.history.length > 0 && !hits.some((h) => h.kind === 'phone')) {
    const own = digitRuns(n, masked);
    const onlyDigits = own.runs.length === 1 && !own.lettersOutside && fragmentOnly(text, own.runs[0]);
    if (onlyDigits) {
      const earlier = input.history
        .map((h) => ({ id: h.id, n: normalize(h.body) }))
        .map((h) => ({ id: h.id, runs: digitRuns(h.n, new Uint8Array(h.n.text.length)), n: h.n }));
      // The trailing run of earlier messages that are nothing but digits.
      const trail: Array<{ id: string; tokens: Token[] }> = [];
      for (let k = earlier.length - 1; k >= 0; k -= 1) {
        const e = earlier[k];
        if (e.runs.runs.length === 1 && !e.runs.lettersOutside && fragmentOnly(e.n.text, e.runs.runs[0])) {
          trail.unshift({ id: e.id, tokens: e.runs.runs[0] });
        } else break;
      }
      for (let s = trail.length - 1; s >= 0; s -= 1) {
        const parts = trail.slice(s);
        const tokens = [...parts.flatMap((p) => p.tokens), ...own.runs[0]];
        const firstOwn = tokens.length - own.runs[0].length;
        const wins = phoneWindows(tokens, firstOwn).filter((w) => w.j >= firstOwn);
        if (wins.length > 0) {
          const win = wins[0];
          // Which earlier fragments the number reaches into.
          let idx = 0;
          for (const p of parts) {
            const lo = idx;
            idx += p.tokens.length;
            if (idx - 1 >= win.i && lo <= win.j) fragmentIds.push(p.id);
          }
          hits.push({ kind: 'phone_split', a: own.runs[0][0].start, b: own.runs[0][own.runs[0].length - 1].end, canon: win.canon });
          break;
        }
      }
    }
  }

  // --- intent (logged, never held) ----------------------------------------------------------------------------------
  for (const re of INTENT_RES) {
    const m = re.exec(text);
    if (m) {
      hits.push({ kind: 'intent', a: m.index, b: m.index + m[0].length });
      break;
    }
  }

  // --- the allowlist ------------------------------------------------------------------------------------------------
  const allow = input.allowlist ?? {};
  const allowedEmails = new Set((allow.emails ?? []).map((e) => e.toLowerCase()));
  const allowedPhones = new Set(
    (allow.phones ?? []).map(allowlistPhoneCanon).filter((c): c is string => c !== null),
  );
  const kept = hits.filter((h) => {
    if (h.kind === 'email') return !(h.canon && allowedEmails.has(h.canon));
    if (h.kind === 'phone' || h.kind === 'phone_split') return !(h.canon && allowedPhones.has(h.canon));
    if (h.kind === 'link') {
      return !linkAllowed(text.slice(h.a, h.b), allow.links);
    }
    return true;
  });
  // A split number that is allowlisted frees its fragments too.
  const findings: Finding[] = kept
    .sort((x, y) => x.a - y.a)
    .map((h) => ({ kind: h.kind, ...originalSpan(n, h.a, h.b) }));
  const canon: DetectResult['canon'] = [];
  for (const h of kept) {
    if ((h.kind === 'phone' || h.kind === 'phone_split') && h.canon) canon.push({ kind: 'phone', value: h.canon });
    else if (h.kind === 'email' && h.canon) canon.push({ kind: 'email', value: h.canon.toLowerCase() });
  }
  const holding = findings.some((f) => HOLDING_KINDS.has(f.kind));
  const verdict: DetectResult['verdict'] = checked && holding ? 'hold' : findings.length > 0 ? 'log' : 'allow';
  return {
    verdict,
    findings,
    fragmentIds: verdict === 'hold' && kept.some((h) => h.kind === 'phone_split') ? fragmentIds : [],
    canon,
  };
}

/** A message that is only digits (or number words) and separators: a possible fragment of a number. */
function fragmentOnly(text: string, run: readonly Token[]): boolean {
  if (run.length === 0) return false;
  const covered = run.reduce((s, t) => s + (t.end - t.start), 0);
  const rest = text.length - covered;
  // Anything left must be separators.
  return text.slice(0, run[0].start).split('').every((c) => SEPARATOR.test(c)) &&
    text.slice(run[run.length - 1].end).split('').every((c) => SEPARATOR.test(c)) &&
    rest >= 0;
}
