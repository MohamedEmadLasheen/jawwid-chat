import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Icon } from '@/shared/components/Icon'
import { STICKER_MAX_CHARACTERS, STICKER_SIZE } from './stickerMath'
import { STICKER_FONTS, ensureFont, type StickerFont } from './stickerRender'
import { stickerCopyFor } from './stickerCopy'
import {
  CLIP_MAX_MS,
  CLIP_MAX_SOURCE_BYTES,
  clampStart,
  convertClip,
  needsTrim,
  normalizeVideoFile,
  pickRecorderMime,
  seconds,
  windowEnd,
  type StickerClip,
} from './stickerVideo'
import { drawVideoWords, makeOverlay, makePoster, readDuration, seekTo } from './stickerVideoRender'
import './sticker.css'
import './stickerVideo.css'

/** What the video maker hands back: the poster WebP, the typed words and the converted clip. */
export interface MadeVideoSticker {
  poster: File
  body: string
  clip: StickerClip
}

interface Source {
  file: File
  url: string
  durationMs: number
}

type Phase = 'pick' | 'recording' | 'edit'

/** "فيديو": record now (up to 6 s) or pick a video, choose the 6 s part, add words, send. */
export function StickerVideoMaker({
  conversationId,
  visibility,
  onBack,
  onMade,
}: {
  conversationId: string
  visibility: 'customer' | 'internal'
  onBack: () => void
  onMade: (made: MadeVideoSticker) => void
}) {
  const { locale } = useI18n()
  const copy = stickerCopyFor(locale)
  const [phase, setPhase] = useState<Phase>('pick')
  const [source, setSource] = useState<Source | null>(null)
  const [startMs, setStartMs] = useState(0)
  const [text, setText] = useState('')
  const [font] = useState<StickerFont>(STICKER_FONTS[0]!)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [left, setLeft] = useState(CLIP_MAX_MS)
  const input = useRef<HTMLInputElement>(null)
  const live = useRef<HTMLVideoElement>(null)
  const preview = useRef<HTMLVideoElement>(null)
  const words = useRef<HTMLCanvasElement>(null)
  const recorder = useRef<{ stop: () => void } | null>(null)

  // Every object URL and the camera are released when the maker goes away.
  useEffect(() => () => {
    recorder.current?.stop()
    if (source) URL.revokeObjectURL(source.url)
  }, [source])

  function setFile(file: File, durationMs: number) {
    setSource((old) => {
      if (old) URL.revokeObjectURL(old.url)
      return { file, url: URL.createObjectURL(file), durationMs }
    })
    setStartMs(0)
    setPhase('edit')
  }

  async function pick(raw: File | undefined) {
    if (!raw) return
    setError(null)
    const file = normalizeVideoFile(raw)
    if (!file) return setError(copy.notVideo)
    if (file.size > CLIP_MAX_SOURCE_BYTES) return setError(copy.videoTooBigSource)
    // Read the length with a throw-away element.
    const url = URL.createObjectURL(file)
    try {
      const probe = document.createElement('video')
      probe.preload = 'metadata'
      probe.muted = true
      probe.src = url
      const durationMs = await readDuration(probe)
      setFile(file, durationMs)
    } catch {
      setError(copy.videoCannotRead)
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  async function record() {
    setError(null)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return setError(copy.cameraUnavailable)
    let stream: MediaStream
    try {
      // Asked only now, when the person taps record. No sound is not a reason to stop.
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 720 }, height: { ideal: 720 } }, audio: true })
      } catch (e) {
        if ((e as DOMException)?.name === 'NotFoundError') stream = await navigator.mediaDevices.getUserMedia({ video: true })
        else throw e
      }
    } catch {
      return setError(copy.cameraDenied)
    }
    setPhase('recording')
    setLeft(CLIP_MAX_MS)
    const mime = pickRecorderMime(MediaRecorder.isTypeSupported?.bind(MediaRecorder))
    const chunks: Blob[] = []
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
    const startedAt = Date.now()
    let timer = 0
    let stopped = false
    const release = () => {
      window.clearInterval(timer)
      stream.getTracks().forEach((t) => t.stop())
    }
    const stop = () => {
      if (stopped) return
      stopped = true
      if (rec.state !== 'inactive') rec.stop()
      else release()
    }
    recorder.current = { stop }
    rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data)
    rec.onerror = () => {
      release()
      setPhase('pick')
      setError(copy.cameraUnavailable)
    }
    rec.onstop = () => {
      release()
      recorder.current = null
      const durationMs = Math.min(CLIP_MAX_MS, Date.now() - startedAt)
      const blob = new Blob(chunks, { type: rec.mimeType || mime || 'video/webm' })
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'
      const file = normalizeVideoFile(new File([blob], `clip.${ext}`, { type: blob.type }))
      if (!file || blob.size === 0) {
        setPhase('pick')
        return setError(copy.videoCannotRead)
      }
      setFile(file, Math.max(durationMs, 500))
    }
    if (live.current) {
      live.current.srcObject = stream
      live.current.muted = true
      live.current.playsInline = true
      void live.current.play?.()?.catch?.(() => undefined)
    }
    rec.start()
    timer = window.setInterval(() => {
      const remaining = CLIP_MAX_MS - (Date.now() - startedAt)
      setLeft(Math.max(0, remaining))
      if (remaining <= 0) stop()
    }, 100)
  }

  // The preview loops only the chosen window.
  useEffect(() => {
    const v = preview.current
    if (!v || !source) return
    const from = startMs / 1000
    const to = windowEnd(startMs, source.durationMs) / 1000
    v.currentTime = from
    const loop = () => {
      if (v.currentTime >= to || v.currentTime < from - 0.2) v.currentTime = from
    }
    v.addEventListener('timeupdate', loop)
    void v.play?.()?.catch?.(() => undefined)
    return () => v.removeEventListener('timeupdate', loop)
  }, [source, startMs])

  // The words over the preview: the same drawing that is burned into the clip.
  useEffect(() => {
    let alive = true
    void ensureFont(font, text).then(() => {
      const ctx = words.current?.getContext('2d')
      if (alive && ctx) drawVideoWords(ctx, text, font)
    })
    return () => {
      alive = false
    }
  }, [text, font, phase])

  async function send() {
    const v = preview.current
    if (!source || !v) return
    setBusy(true)
    setError(null)
    try {
      await ensureFont(font, text)
      v.pause?.()
      await seekTo(v, startMs / 1000)
      const made = await makePoster(v, text, font)
      if (!made.ok) {
        // The same honest reasons as the other makers: "too big" only when it really is, never for a browser that cannot encode.
        setError(made.reason === 'too-big' ? copy.tooBig : made.reason === 'encoder-load' ? copy.encoderLoad : made.reason === 'canvas' ? copy.cannotDraw : copy.cannotMake)
        return
      }
      const poster = made.file
      const overlay = await makeOverlay(text, font)
      const clip = await convertClip({ conversationId, visibility, original: source.file, startMs: clampStart(startMs, source.durationMs), overlay })
      onMade({ poster, body: text.trim(), clip })
    } catch {
      setError(copy.videoRefused)
    } finally {
      setBusy(false)
    }
  }

  const tooLong = text.trim().length > STICKER_MAX_CHARACTERS
  const last = source ? Math.max(0, source.durationMs - CLIP_MAX_MS) : 0
  return (
    <>
      <input ref={input} type="file" accept="video/*" hidden data-testid="sticker-video-input" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      {phase === 'pick' && (
        <>
          <div className="stkv-pick">
            <button type="button" className="stk-choice stk-choice--wide" data-testid="sticker-video-record" onClick={() => void record()}>
              <Icon name="video" size={32} />
              <span>{copy.recordNow}</span>
            </button>
            <button type="button" className="stk-choice stk-choice--wide" data-testid="sticker-video-pick" onClick={() => input.current?.click()}>
              <Icon name="upload" size={32} />
              <span>{copy.pickVideo}</span>
            </button>
          </div>
          <p className="stk-note">{copy.videoHint}</p>
        </>
      )}
      {phase === 'recording' && (
        <>
          <div className="stkv-frame">
            <video ref={live} muted playsInline data-testid="sticker-video-live" />
            <span className="stkv-count" data-testid="sticker-video-countdown" aria-live="off">{copy.secondsLeft(Math.ceil(left / 1000))}</span>
          </div>
          <button type="button" className="btn btn--primary" data-testid="sticker-video-stop" onClick={() => recorder.current?.stop()}>
            {copy.stopRecording}
          </button>
        </>
      )}
      {phase === 'edit' && source && (
        <>
          <div className="stkv-frame">
            <video ref={preview} src={source.url} muted loop playsInline autoPlay preload="auto" data-testid="sticker-video-preview" />
            <canvas ref={words} width={STICKER_SIZE} height={STICKER_SIZE} aria-hidden="true" />
          </div>
          {needsTrim(source.durationMs) && (
            <label className="stk-field">
              <span className="stk-field__label">{copy.trimHelp}</span>
              <input
                type="range"
                className="stkv-trim"
                data-testid="sticker-video-trim"
                min={0}
                max={last}
                step={100}
                value={startMs}
                aria-label={copy.trimHelp}
                onChange={(e) => setStartMs(clampStart(Number(e.target.value), source.durationMs))}
              />
              <span className="stkv-trim-label">{copy.trimRange(seconds(startMs), seconds(windowEnd(startMs, source.durationMs)))}</span>
            </label>
          )}
          <label className="stk-field">
            <span className="stk-field__label">{copy.videoWords}</span>
            <textarea className="stk-text" rows={2} value={text} dir="auto" data-testid="sticker-video-words" onChange={(e) => setText(e.target.value)} aria-label={copy.videoWords} />
          </label>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setSource(null); setPhase('pick') }}>{copy.changeVideo}</button>
        </>
      )}
      {tooLong && <p role="alert" className="stk-note">{copy.tooLong(STICKER_MAX_CHARACTERS)}</p>}
      {busy && <p className="stk-note" role="status">{copy.videoBusy}</p>}
      {error && <p role="alert" className="stk-note" data-testid="sticker-video-error">{error}</p>}
      <div className="stk-actions">
        <button type="button" className="btn btn--ghost" onClick={onBack} disabled={busy}>{copy.back}</button>
        <button type="button" className="btn btn--primary stk-send" data-testid="sticker-video-send" disabled={phase !== 'edit' || !source || busy || tooLong} onClick={() => void send()}>
          {busy ? copy.sending : copy.send}
        </button>
      </div>
    </>
  )
}
