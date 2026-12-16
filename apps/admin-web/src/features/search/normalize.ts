/**
 * Arabic-friendly matching for the search palette, done on the client.
 *
 * Folds the spellings people type interchangeably: alef forms, taa marbuta and
 * haa, alef maqsura and yaa, tashkeel and tatweel, Arabic-Indic and Western
 * digits, and letter case. Nothing here is sent anywhere; it only decides
 * whether text already on the page matches.
 */
const TASHKEEL = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g
const MARKS = /\p{M}/gu

export function foldChar(ch: string): string {
  const code = ch.charCodeAt(0)
  // Latin accents (Fâtma -> fatma): decompose and drop the combining marks. Arabic letters are folded below.
  if (code > 0x7f && code < 0x600) {
    const plain = ch.normalize('NFKD').replace(MARKS, '')
    if (plain !== ch) return plain.toLocaleLowerCase()
  }
  // Arabic-Indic and Extended Arabic-Indic digits.
  if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660)
  if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0)
  switch (ch) {
    case 'أ':
    case 'إ':
    case 'آ':
    case 'ٱ':
      return 'ا'
    case 'ة':
      return 'ه'
    case 'ى':
    case 'ی':
      return 'ي'
    case 'ؤ':
      return 'و'
    case 'ئ':
      return 'ي'
    default:
      return ch.toLocaleLowerCase()
  }
}

export function normalize(text: string): string {
  let out = ''
  for (const ch of text.replace(TASHKEEL, '')) out += foldChar(ch)
  return out.replace(/\s+/g, ' ').trim()
}

/** Digits only, in Western form: how a phone number is compared. */
export function digitsOf(text: string): string {
  return normalize(text).replace(/\D/g, '')
}

/**
 * One phone rule, the server's (apps/api/src/search/search-query.ts phoneMatch): "+", spaces, dashes, brackets, a leading
 * 00 or 0 and the country code do not matter. Under 7 digits typed: those digits anywhere in the number. 7 or more: the last
 * 7 digits agree and the shorter number (leading zeros dropped) ends the longer one, so 0544716883, +971 54 471 6883 and
 * 00971544716883 are one number.
 */
export function phoneDigitsMatch(typed: string, stored: string): boolean {
  const t = typed.replace(/\D/g, '')
  const s = stored.replace(/\D/g, '')
  if (t.length < 3 || s.length === 0) return false
  const tt = t.replace(/^0+/, '')
  const ss = s.replace(/^0+/, '')
  if (t.length >= 7 && tt.length >= 7) {
    return ss.length >= 7 && ss.slice(-7) === tt.slice(-7) && (ss.endsWith(tt) || tt.endsWith(ss))
  }
  return s.includes(t)
}

/** A query that is only a number (spaces, +, - and brackets aside) is matched by its digits. */
export function isNumeric(query: string): boolean {
  const n = normalize(query)
  return n.length > 0 && /^[\d\s+\-()]+$/.test(n)
}

export interface Match {
  /** Offsets into the ORIGINAL text, for highlighting. */
  start: number
  end: number
}

/**
 * Where `query` occurs in `text` after folding, as offsets into the original
 * text; null when it does not. Every word of the query must occur; the first
 * word's position is the one highlighted.
 */
export function findMatch(text: string, query: string): Match | null {
  const q = normalize(query)
  if (!q) return null
  // Fold the text one original character at a time so offsets map back.
  const folded: string[] = []
  const origin: number[] = []
  let i = 0
  for (const ch of text) {
    if (!TASHKEEL.test(ch)) {
      for (const unit of foldChar(ch)) {
        folded.push(unit)
        origin.push(i)
      }
    }
    TASHKEEL.lastIndex = 0
    i += ch.length
  }
  const hay = folded.join('')
  if (isNumeric(query)) {
    const d = q.replace(/\D/g, '')
    if (!d) return null
    // Compare digit runs, ignoring separators in the text.
    const digitIdx: number[] = []
    let digits = ''
    folded.forEach((c, k) => {
      if (/\d/.test(c)) {
        digits += c
        digitIdx.push(k)
      }
    })
    const at = digits.indexOf(d)
    if (at === -1) return null
    const s = origin[digitIdx[at]!]!
    const e = origin[digitIdx[at + d.length - 1]!]! + 1
    return { start: s, end: e }
  }
  const words = q.split(' ')
  let first: Match | null = null
  for (const w of words) {
    const at = hay.indexOf(w)
    if (at === -1) return null
    if (!first) {
      const last = at + w.length - 1
      first = { start: origin[at]!, end: origin[last]! + Array.from(text.slice(origin[last]!))[0]!.length }
    }
  }
  // The whole phrase, when it occurs as typed, is the better highlight.
  const whole = hay.indexOf(q)
  if (whole !== -1) {
    const last = whole + q.length - 1
    return { start: origin[whole]!, end: origin[last]! + Array.from(text.slice(origin[last]!))[0]!.length }
  }
  return first
}
