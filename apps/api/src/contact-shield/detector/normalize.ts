/**
 * Step (a) of the detector: one canonical text to look at, plus a map from every
 * character of it back to the ORIGINAL text, so a finding can be highlighted in the
 * message exactly as the person typed it.
 *
 *   NFKC; Arabic-Indic / Persian / fullwidth digits -> ASCII; keycap-emoji digits
 *   -> digits; zero-width and bidi controls stripped; lower case. For the matching
 *   of number WORDS only (the text is never shown), Arabic is also folded: the alef
 *   forms to ا, ة to ه, ى to ي, and diacritics and tatweel are dropped.
 *
 * Pure. No I/O.
 */

export interface Normalized {
  readonly text: string;
  /** For each UTF-16 unit of `text`: where the character it came from starts / ends in the original. */
  readonly starts: readonly number[];
  readonly ends: readonly number[];
}

/** Zero-width, bidi, soft hyphen, word joiner, BOM, variation selectors, combining keycap. */
const STRIPPED = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD\u180E\uFE00-\uFE0F\u20E3]/;
/** Arabic diacritics, dagger alef and tatweel: dropped for matching. */
const ARABIC_MARKS = /[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/;

const ARABIC_INDIC_ZERO = 0x0660;
const PERSIAN_ZERO = 0x06f0;

function digitOf(cp: number): string | null {
  if (cp >= ARABIC_INDIC_ZERO && cp <= ARABIC_INDIC_ZERO + 9) return String(cp - ARABIC_INDIC_ZERO);
  if (cp >= PERSIAN_ZERO && cp <= PERSIAN_ZERO + 9) return String(cp - PERSIAN_ZERO);
  return null;
}

/** The Arabic folding the number words are matched under. Exported so the word lists fold the same way. */
export function foldArabic(s: string): string {
  return s
    .replace(ARABIC_MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و');
}

export function normalize(input: string): Normalized {
  const out: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let i = 0;
  while (i < input.length) {
    const cp = input.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    const start = i;
    i += ch.length;
    if (STRIPPED.test(ch) || ARABIC_MARKS.test(ch)) continue;
    let piece: string;
    const d = digitOf(cp);
    if (d !== null) piece = d;
    else if (cp === 0x1f51f) piece = '10'; // keycap ten
    else piece = ch.normalize('NFKC');
    piece = foldArabic(piece.toLowerCase());
    for (const unit of piece) {
      for (let k = 0; k < unit.length; k += 1) {
        out.push(unit[k]);
        starts.push(start);
        ends.push(i);
      }
    }
  }
  return { text: out.join(''), starts, ends };
}

/** The original-text span of norm[a, b). */
export function originalSpan(n: Normalized, a: number, b: number): { start: number; end: number } {
  const last = Math.max(a, b - 1);
  return { start: n.starts[a] ?? 0, end: n.ends[last] ?? n.ends[n.ends.length - 1] ?? 0 };
}
