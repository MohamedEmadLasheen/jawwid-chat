// Builds public/emoji/emoji-data.json, the one data file of the emoji picker (emoji-picker-element's format):
// every emoji up to emoji.config.json's `version`, with Arabic names and search words (CLDR) and English ones.
//   emojibase-data (MIT)                      the emoji, their groups, order, versions and skin tones
//   cldr-annotations(-derived)-full (Unicode) Arabic names and keywords (the derived file holds flags, families, skin tones)
// Run: npm run emoji:build  (the output is committed, so a deploy needs no data step).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => JSON.parse(readFileSync(resolve(root, p), 'utf8'))
const { version: MAX } = read('emoji.config.json')

const base = read('node_modules/emojibase-data/en/data.json')
const cldr = {
  ...read('node_modules/cldr-annotations-derived-full/annotationsDerived/ar/annotations.json').annotationsDerived.annotations,
  ...read('node_modules/cldr-annotations-full/annotations/ar/annotations.json').annotations.annotations,
}
const shortcodes = read('node_modules/emojibase-data/en/shortcodes/cldr.json')

const VS16 = /\uFE0F/g
const note = (emoji) => cldr[emoji] ?? cldr[emoji.replace(VS16, '')] ?? cldr[emoji.replace(VS16, '') + '\uFE0F']

/** The Arabic spellings people mix (أ إ آ ا, ة ه, ى ي, vowel marks): keep both the CLDR spelling and the plain one. */
const foldArabic = (s) =>
  s.replace(/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ئ/g, 'ي').replace(/ؤ/g, 'و')

const out = []
for (const e of base) {
  // No group = the regional-indicator letters; group 2 = skin-tone and hair components: neither is picked on its own.
  if (e.group === undefined || e.group === 2 || e.version > MAX) continue
  const n = note(e.emoji) ?? (e.skins?.[0] && note(e.skins[0].emoji))
  const arKeywords = n?.default ?? []
  const arName = n?.tts?.[0]
  const words = new Set()
  for (const k of arKeywords) {
    words.add(k)
    words.add(foldArabic(k))
  }
  if (arName) words.add(foldArabic(arName))
  words.add(e.label)
  for (const t of e.tags ?? []) words.add(t)
  const codes = shortcodes[e.hexcode]
  const row = {
    annotation: arName ?? e.label,
    emoji: e.emoji,
    group: e.group,
    order: e.order,
    shortcodes: [codes ?? []].flat(),
    tags: [...words].filter((w) => w && w !== (arName ?? e.label)),
    version: e.version,
  }
  if (e.emoticon) row.emoticon = e.emoticon
  const skins = (e.skins ?? []).filter((s) => s.version <= MAX).map((s) => ({ emoji: s.emoji, tone: s.tone, version: s.version }))
  if (skins.length) row.skins = skins
  out.push(row)
}
out.sort((a, b) => a.order - b.order)

mkdirSync(resolve(root, 'public/emoji'), { recursive: true })
writeFileSync(resolve(root, 'public/emoji/emoji-data.json'), JSON.stringify(out))
const total = out.length + out.reduce((n, r) => n + (r.skins?.length ?? 0), 0)
console.log(`Emoji ${MAX}: ${out.length} emoji, ${total} with skin tones, ${out.filter((r) => /[\u0600-\u06FF]/.test(r.annotation)).length} named in Arabic`)
