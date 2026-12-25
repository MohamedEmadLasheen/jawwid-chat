/** The emoji data: one file (public/emoji/emoji-data.json, built by scripts/build-emoji-data.mjs), loaded the first time a picker opens. */
export interface EmojiSkin {
  emoji: string
  /** 1..5 (light .. dark); an array for a pair of people, each with a tone (those are not offered as a choice). */
  tone: number | number[]
  version: number
}
export interface EmojiRow {
  /** The name in Arabic. */
  annotation: string
  emoji: string
  /** 0 smileys, 1 people, 3 animals, 4 food, 5 travel, 6 activities, 7 objects, 8 symbols, 9 flags. */
  group: number
  order: number
  shortcodes: string[]
  /** Arabic and English search words. */
  tags: string[]
  version: number
  skins?: EmojiSkin[]
}

export const EMOJI_DATA_URL = '/emoji/emoji-data.json'

let loading: Promise<EmojiRow[]> | null = null
export function loadEmojiData(url = EMOJI_DATA_URL): Promise<EmojiRow[]> {
  loading ??= fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`emoji data ${r.status}`)
      return r.json() as Promise<EmojiRow[]>
    })
    .catch((e) => {
      loading = null // a later open tries again
      throw e
    })
  return loading
}

/** Drops what was loaded (for tests, and a way to retry by hand). */
export function forgetEmojiData() {
  loading = null
}

/** Groups in picker order, with a name in each language. */
export const EMOJI_GROUPS: Array<{ group: number; ar: string; en: string }> = [
  { group: 0, ar: 'الوجوه والمشاعر', en: 'Smileys & emotion' },
  { group: 1, ar: 'الناس والجسم', en: 'People & body' },
  { group: 3, ar: 'الحيوانات والطبيعة', en: 'Animals & nature' },
  { group: 4, ar: 'الطعام والشراب', en: 'Food & drink' },
  { group: 5, ar: 'السفر والأماكن', en: 'Travel & places' },
  { group: 6, ar: 'الأنشطة', en: 'Activities' },
  { group: 7, ar: 'الأشياء', en: 'Objects' },
  { group: 8, ar: 'الرموز', en: 'Symbols' },
  { group: 9, ar: 'الأعلام', en: 'Flags' },
]

/** The skin-tone variants a person can choose for a single emoji (a pair of people is left at its default). */
export function toneChoices(row: EmojiRow): EmojiSkin[] {
  return (row.skins ?? []).filter((s) => typeof s.tone === 'number')
}
