import { useEffect, useRef, useState } from 'react'
import { COPY } from './copy'

const MAX_SECONDS = 120

/** The recording formats, best first: Safari records audio/mp4, Chrome and Firefox audio/webm (or ogg). */
export function pickRecordingType(): string | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return null
  for (const t of ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']) {
    try {
      if (MediaRecorder.isTypeSupported(t)) return t
    } catch {
      // Older engines throw on an unknown type; try the next.
    }
  }
  return ''
}

const extOf = (mime: string) => (mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm')
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

interface Props {
  disabled?: boolean
  onRecorded: (file: File) => void
}

/** Records a short voice in the browser (microphone permission is asked on the first tap) and hands it over as a File. */
export function AudioRecorder({ disabled, onRecorded }: Props) {
  const [state, setState] = useState<'idle' | 'recording' | 'denied' | 'error'>('idle')
  const [seconds, setSeconds] = useState(0)
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  const release = () => {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
  }
  useEffect(() => release, [])

  const supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && pickRecordingType() !== null
  if (!supported) return <p className="ap-help" data-testid="no-recorder">{COPY.audio.unsupported}</p>

  const stop = () => {
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop()
  }

  const start = async () => {
    setState('idle')
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.current = media
      const type = pickRecordingType() ?? ''
      const rec = type ? new MediaRecorder(media, { mimeType: type }) : new MediaRecorder(media)
      chunks.current = []
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.current.push(e.data)
      }
      rec.onstop = () => {
        const mime = (rec.mimeType || type || 'audio/webm').split(';')[0]!
        const blob = new Blob(chunks.current, { type: mime })
        release()
        setState('idle')
        setSeconds(0)
        if (blob.size > 0) onRecorded(new File([blob], `voice-${Date.now()}.${extOf(mime)}`, { type: mime }))
        else setState('error')
      }
      recorder.current = rec
      rec.start()
      setSeconds(0)
      setState('recording')
      timer.current = setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= MAX_SECONDS) stop()
          return s + 1
        })
      }, 1000)
    } catch (e) {
      release()
      setState(e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'error')
    }
  }

  return (
    <div className="ap-rec" data-state={state}>
      {state === 'recording' ? (
        <button type="button" className="ap-btn ap-btn--primary ap-rec__btn" onClick={stop} data-testid="rec-stop">
          <span className="ap-rec__dot" aria-hidden="true" /> {COPY.audio.stop} · <span dir="ltr">{clock(seconds)}</span>
        </button>
      ) : (
        <button type="button" className="ap-btn ap-btn--soft ap-rec__btn" onClick={() => void start()} disabled={disabled} data-testid="rec-start">
          🎙️ {COPY.audio.record}
        </button>
      )}
      {state === 'recording' && <p className="ap-help" role="status">{COPY.audio.recording(MAX_SECONDS)}</p>}
      {state === 'denied' && <p className="ap-error" role="alert">{COPY.audio.denied}</p>}
      {state === 'error' && <p className="ap-error" role="alert">{COPY.audio.failed}</p>}
    </div>
  )
}
