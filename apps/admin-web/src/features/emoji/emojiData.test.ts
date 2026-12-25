import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { EmojiRow } from './emojiData'
import { buildIndex, foldQuery, searchEmoji } from './emojiSearch'

const root = resolve(__dirname, '../../..')
const { version: VERSION } = JSON.parse(readFileSync(resolve(root, 'emoji.config.json'), 'utf8')) as { version: number }
const rows = JSON.parse(readFileSync(resolve(root, 'public/emoji/emoji-data.json'), 'utf8')) as EmojiRow[]

/**
 * What WhatsApp ships today is Emoji 17.0 (2026-12-25; 18.0 is expected on Android in Q1 2027). To move up, change
 * emoji.config.json, run `npm run emoji:build`, then update the numbers and the new emoji below -- nothing else.
 */
const EXPECTED = { version: 17, emoji: 1914, withSkinTones: 3944 }
/** The eight emoji Emoji 17.0 added: if the data (or an old library) lacks them, this fails. */
const NEWEST = {
  '🫪': 'distorted face',
  '🫯': 'fight cloud',
  '🫈': 'hairy creature',
  '🧑‍🩰': 'person with ballet dress',
  '🫍': 'orca',
  '🛘': 'landslide',
  '🪊': 'trombone',
  '🪎': 'treasure chest',
}

describe('the emoji data', () => {
  it('is the version WhatsApp ships, and no newer', () => {
    expect(VERSION).toBe(EXPECTED.version)
    expect(Math.max(...rows.flatMap((r) => [r.version, ...(r.skins ?? []).map((s) => s.version)]))).toBe(VERSION)
  })

  it('holds every emoji of that version, skin tones included', () => {
    const total = rows.length + rows.reduce((n, r) => n + (r.skins?.length ?? 0), 0)
    expect(rows).toHaveLength(EXPECTED.emoji)
    expect(total).toBe(EXPECTED.withSkinTones)
  })

  it('has the newest emoji of the version (a library with older data would not)', () => {
    const have = new Set(rows.map((r) => r.emoji))
    for (const emoji of Object.keys(NEWEST)) expect(have.has(emoji), `${emoji} ${NEWEST[emoji as keyof typeof NEWEST]}`).toBe(true)
  })

  it('has every row named in Arabic, in a picker category, with no repeats', () => {
    for (const r of rows) {
      expect(r.annotation, r.emoji).toMatch(/[\u0600-\u06FF]/)
      expect([0, 1, 3, 4, 5, 6, 7, 8, 9]).toContain(r.group)
    }
    expect(new Set(rows.map((r) => r.emoji)).size).toBe(rows.length)
  })

  it('keeps long emoji whole: families, flags, keycaps, ZWJ people', () => {
    const have = new Set(rows.flatMap((r) => [r.emoji, ...(r.skins ?? []).map((s) => s.emoji)]))
    for (const e of ['👨‍👩‍👧‍👦', '🇪🇬', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '1️⃣', '🏳️‍🌈', '👍🏽', '🧑🏽‍🦱', '❤️‍🔥']) expect(have.has(e), e).toBe(true)
  })
})

describe('searching the emoji', () => {
  const index = buildIndex(rows)
  const find = (q: string) => searchEmoji(index, q).map((r) => r.emoji)

  it('finds by Arabic', () => {
    expect(find('ضحك')).toContain('😂')
    expect(find('قلب')).toContain('❤️')
    expect(find('علم مصر')).toContain('🇪🇬')
  })
  it('finds by English', () => {
    expect(find('thumbs up')).toContain('👍')
    expect(find('trombone')).toContain('🪊')
    expect(find('heart')).toContain('❤️')
  })
  it('does not care which alef, ya or ta marbuta a person types, or about vowel marks', () => {
    expect(foldQuery('إِبْهَام')).toBe(foldQuery('ابهام'))
    expect(find('ابهام').length).toBeGreaterThan(0)
    expect(find('أب')).toEqual(find('اب'))
  })
  it('finds nothing for nonsense and for an empty box', () => {
    expect(find('zzzzqq')).toEqual([])
    expect(find('   ')).toEqual([])
  })
})
