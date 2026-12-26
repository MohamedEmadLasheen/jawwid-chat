/** What the picker remembers on this device: the emoji last used (newest first) and the skin tone chosen for each emoji. */
const RECENT_KEY = 'jawwid.emoji.recent'
const TONE_KEY = 'jawwid.emoji.tones'
export const RECENT_MAX = 32

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* a full or blocked store: the picker still works, it just forgets */
  }
}

export const loadRecent = (): string[] => {
  const list = read<unknown>(RECENT_KEY, [])
  return Array.isArray(list) ? list.filter((e): e is string => typeof e === 'string').slice(0, RECENT_MAX) : []
}
/** Puts `emoji` (as inserted, tone and all) first. */
export function pushRecent(emoji: string): string[] {
  const next = [emoji, ...loadRecent().filter((e) => e !== emoji)].slice(0, RECENT_MAX)
  write(RECENT_KEY, next)
  return next
}

/** The base emoji -> tone (1..5), for the emoji a tone was chosen for. */
export const loadTones = (): Record<string, number> => {
  const m = read<unknown>(TONE_KEY, {})
  return m && typeof m === 'object' && !Array.isArray(m) ? (m as Record<string, number>) : {}
}
/** tone 0 = back to the default (yellow). */
export function saveTone(base: string, tone: number): Record<string, number> {
  const next = { ...loadTones() }
  if (tone > 0) next[base] = tone
  else delete next[base]
  write(TONE_KEY, next)
  return next
}
