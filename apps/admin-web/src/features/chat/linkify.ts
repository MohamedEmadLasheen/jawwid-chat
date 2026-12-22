/**
 * Links in a message's text (owner, 2026-12-22): any http(s) address, or one that starts "www.", is a tappable link for
 * every sender -- the fixed Zoom lesson link above all. Pure, so it is tested on its own. It only SPLITS the text: it never
 * changes a character, so what a viewer reads, copies and searches is exactly what was sent. Nothing but http and https
 * ever becomes an href (no javascript:, no data:). Whether a message is held is decided before it reaches a screen and is
 * not touched here.
 */
export interface TextPart {
  text: string
  /** Present for a link: the address to open. */
  href?: string
}

const URL_AT = /(?:https?:\/\/|www\.)[^\s<>"'`]+/giu
/** Punctuation that ends a sentence, not an address (Latin and Arabic). */
const TRAILING = /[.,;:!?)\]}»"'،؛؟…]+$/u

export function linkParts(text: string): TextPart[] {
  const out: TextPart[] = []
  let last = 0
  for (const match of text.matchAll(URL_AT)) {
    let raw = match[0]
    const start = match.index ?? 0
    // A closing bracket belongs to the address only when it opened inside it: "(https://a.b/c)" ends before ")".
    raw = raw.replace(TRAILING, (tail) => {
      let keep = ''
      for (const ch of tail) {
        const open = ch === ')' ? '(' : ch === ']' ? '[' : ch === '}' ? '{' : null
        if (open && raw.slice(0, raw.length - tail.length + keep.length).split(open).length > raw.slice(0, raw.length - tail.length + keep.length).split(ch).length) keep += ch
        else break
      }
      return keep
    })
    if (raw.replace(/^(?:https?:\/\/|www\.)/i, '').length < 3 || !/[.]/.test(raw.replace(/^https?:\/\//i, ''))) continue
    if (start > last) out.push({ text: text.slice(last, start) })
    out.push({ text: raw, href: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` })
    last = start + raw.length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out.length > 0 ? out : [{ text }]
}

export function hasLink(text: string): boolean {
  return linkParts(text).some((p) => p.href)
}
