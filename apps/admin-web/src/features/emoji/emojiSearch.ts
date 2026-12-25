import type { EmojiRow } from './emojiData'

/** Lower case, no vowel marks or tatweel, the Arabic letters people mix (أ إ آ ا, ة ه, ى ي) made one. */
export function foldQuery(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و')
    .trim()
}
const tokens = (s: string) => foldQuery(s).split(/[\s_\-:]+/).filter(Boolean)

export interface EmojiIndex {
  rows: EmojiRow[]
  words: string[][]
}
export function buildIndex(rows: EmojiRow[]): EmojiIndex {
  return { rows, words: rows.map((r) => [...new Set([...tokens(r.annotation), ...r.tags.flatMap(tokens), ...r.shortcodes.flatMap(tokens)])]) }
}

/** Every word typed must start some word of the emoji (Arabic or English); whole-word and name matches first. */
export function searchEmoji(index: EmojiIndex, query: string, limit = 160): EmojiRow[] {
  const q = tokens(query)
  if (q.length === 0) return []
  const hits: Array<{ row: EmojiRow; score: number }> = []
  index.rows.forEach((row, i) => {
    const words = index.words[i]!
    let score = 0
    for (const t of q) {
      if (words.includes(t)) score += 2
      else if (words.some((w) => w.startsWith(t))) score += 1
      else return
    }
    if (foldQuery(row.annotation).startsWith(foldQuery(query))) score += 3
    hits.push({ row, score })
  })
  return hits.sort((a, b) => b.score - a.score || a.row.order - b.row.order).slice(0, limit).map((h) => h.row)
}
