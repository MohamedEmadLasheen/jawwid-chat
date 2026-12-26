import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Icon } from '@/shared/components/Icon'
import { stickerCopyFor } from './stickerCopy'
import './stickerVideo.css'

/** Only one video sticker may have sound at a time: the id of the one that does (module-wide, across threads and panel). */
let soundOwner: string | null = null
const listeners = new Set<() => void>()
const setSoundOwner = (id: string | null) => {
  soundOwner = id
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
const getOwner = () => soundOwner
/** Test helper: nobody has sound. */
export const resetStickerSound = () => setSoundOwner(null)

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** play() may reject (Low Power Mode, no gesture) or not exist (old engines): never an error, the poster stays. */
function tryPlay(el: HTMLVideoElement): void {
  try {
    const p = el.play?.() as Promise<void> | undefined
    p?.catch?.(() => undefined)
  } catch {
    // the still poster stays
  }
}

/**
 * A video sticker: its still poster until the clip loads, then the clip plays by itself, looping, muted. A speaker
 * mark (only when the clip has sound) turns the sound on; a second tap turns it off. Off-screen it pauses; with
 * reduced motion it stays a poster until tapped. A clip that will not load leaves the poster.
 */
export function StickerClipPlayer({
  video,
  poster,
  alt,
  className,
  autoplay = true,
  showSound = true,
  testId = 'sticker-video',
}: {
  video: { url: string; durationMs?: number; hasAudio?: boolean }
  poster: string | undefined
  alt: string
  className?: string
  /** A small tile in the panel passes false past the first few, so only a handful play at once. */
  autoplay?: boolean
  showSound?: boolean
  testId?: string
}) {
  const { locale } = useI18n()
  const copy = stickerCopyFor(locale)
  const id = useId()
  const el = useRef<HTMLVideoElement>(null)
  const [failed, setFailed] = useState(false)
  const [visible, setVisible] = useState(true)
  const [manual, setManual] = useState(false) // reduced motion: the person asked it to play
  const owner = useSyncExternalStore(subscribe, getOwner, getOwner)
  const unmuted = owner === id
  const wantsPlay = autoplay && (!reducedMotion() || manual)

  // iPhone Safari needs muted + playsinline as DOM properties (and attributes) BEFORE play().
  useEffect(() => {
    const v = el.current
    if (!v) return
    v.muted = !unmuted
    v.defaultMuted = !unmuted
    if (!unmuted) v.setAttribute('muted', '')
    else v.removeAttribute('muted')
    v.playsInline = true
    v.setAttribute('playsinline', '')
    v.setAttribute('webkit-playsinline', '')
    v.disablePictureInPicture = true
  }, [unmuted, failed])

  useEffect(() => {
    const v = el.current
    if (!v || failed) return
    if (wantsPlay && visible) tryPlay(v)
    else v.pause?.()
  }, [wantsPlay, visible, failed, video.url])

  useEffect(() => {
    const v = el.current
    if (!v || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => entries.forEach((e) => setVisible(e.isIntersecting)), { threshold: 0.1 })
    io.observe(v)
    return () => io.disconnect()
  }, [failed])

  // Leaving the screen (or being removed) gives up the sound.
  useEffect(() => {
    if (!visible && getOwner() === id) setSoundOwner(null)
  }, [visible, id])
  useEffect(() => () => {
    if (getOwner() === id) setSoundOwner(null)
  }, [id])

  if (failed) return <img className={className} src={poster} alt={alt} data-testid={`${testId}-poster`} />

  const toggleSound = (e: React.SyntheticEvent) => {
    e.stopPropagation()
    e.preventDefault()
    const v = el.current
    if (unmuted) {
      setSoundOwner(null)
      return
    }
    // This tap is the gesture that lets the browser play with sound.
    setSoundOwner(id)
    if (v) {
      v.muted = false
      v.defaultMuted = false
      v.removeAttribute('muted')
      v.currentTime = 0
      tryPlay(v)
    }
  }

  return (
    <span className={`stkv ${className ?? ''}`} data-testid={`${testId}-wrap`}>
      <video
        ref={el}
        className="stkv__video"
        src={video.url}
        poster={poster}
        aria-label={alt}
        data-testid={testId}
        autoPlay={wantsPlay}
        loop
        muted
        playsInline
        preload="metadata"
        disablePictureInPicture
        controlsList="nodownload noremoteplayback"
        onError={() => setFailed(true)}
        onClick={() => {
          if (!wantsPlay) setManual(true)
        }}
      />
      {showSound && video.hasAudio === true && (
        <button
          type="button"
          className="stkv__sound"
          data-testid="sticker-video-sound"
          aria-label={unmuted ? copy.muteSound : copy.playSound}
          aria-pressed={unmuted}
          onClick={toggleSound}
          onContextMenu={(e) => e.stopPropagation()}
        >
          <Icon name={unmuted ? 'speaker' : 'speakerOff'} size={16} />
        </button>
      )}
    </span>
  )
}
