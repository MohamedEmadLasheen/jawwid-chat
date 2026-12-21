import { useEffect, useRef, useState } from 'react'
import { useDirectoryAvatar, type DirectoryKind } from './directoryAvatars'

/**
 * A person's picture: their photo when the server supplies one (`src`, a
 * signed URL), otherwise generated initials -- never a placeholder silhouette
 * that suggests a photo is missing. A photo that fails to load falls back to
 * the initials. The tone is a stable hash of the id, so the same person keeps
 * the same colour across screens.
 */
const TONES = 5

/** A picture that fails to load is asked for again this many times (one lost request must not leave letters up). */
export const AVATAR_RETRIES = 2
const RETRY_PAUSE_MS = 600

export function initials(name: string): string {
  // Only words with a letter in them: "Parent — Salem family" is "PS", not "P—".
  const words = name.trim().split(/[\s_-]+/u).filter((w) => /\p{L}/u.test(w))
  const letters = words.slice(0, 2).map((w) => Array.from(w)[0] ?? '')
  // Two Arabic letters side by side join into a word ("مص", "سخ"): an Arabic name takes one.
  if (letters[0] && /\p{Script=Arabic}/u.test(letters[0])) return letters[0]
  return letters.join('').toLocaleUpperCase() || '?'
}

function toneFor(seed: string): number {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0
  return (Math.abs(h) % TONES) + 1
}

export function Avatar({
  name,
  seed,
  size = 'md',
  src,
  kind,
  id,
}: {
  name: string
  seed?: string
  size?: 'sm' | 'md' | 'lg'
  src?: string | null
  /** With `id`: no `src` given, the system's generated picture of this person or group is looked up. */
  kind?: DirectoryKind
  id?: string | null
}) {
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState<{ src: string | null; n: number }>({ src: null, n: 0 })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const looked = useDirectoryAvatar(src ? undefined : kind, id)
  src = src || looked
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  const sizeClass = size === 'md' ? '' : ` avatar--${size}`
  const photo = src && failed !== src ? src : null
  const tries = attempt.src === src ? attempt.n : 0
  // The same link with a throw-away parameter, so a failure is not answered from a cached failure. The server
  // reads only its own parameters.
  const shown = photo && tries > 0 ? `${photo}${photo.includes('?') ? '&' : '?'}r=${tries}` : photo
  const retry = () => {
    if (!photo) return
    if (tries >= AVATAR_RETRIES) return setFailed(photo)
    timer.current = setTimeout(() => setAttempt({ src: photo, n: tries + 1 }), RETRY_PAUSE_MS * (tries + 1))
  }
  // A malformed or partial record must not take the page down with it.
  const label = typeof name === 'string' ? name : ''
  return (
    <span className={`avatar avatar--t${toneFor(seed || label)}${sizeClass}${photo ? ' avatar--photo' : ''}`} aria-hidden="true">
      {shown ? <img src={shown} alt="" loading="lazy" onError={retry} /> : initials(label)}
    </span>
  )
}
