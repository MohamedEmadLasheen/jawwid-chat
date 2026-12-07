/**
 * THE SOUND OF AN INCOMING CALL IN THE BROWSER.
 *
 * Until now the incoming-call window appeared and nothing made a sound, so an
 * admin who was not looking at the tab never knew. This rings, looping, for as
 * long as a call rings here, and stops the instant the phase changes.
 *
 * Synthesised with the Web Audio API (two-tone bursts, the classic phone ring):
 * no audio file, no download, no permission. Browsers keep an AudioContext
 * SUSPENDED until the person has interacted with the page, so the context is
 * unlocked on the first click, tap or key press anywhere in Admin Web, which an
 * admin signing in has long since made. If a call rings before any interaction
 * the browser cannot be made to play it; the ring then starts the moment the
 * person touches the page, and the tab title says a call is waiting meanwhile.
 *
 * Presentation only. It reads the phase and decides nothing about the call.
 */

export interface Ringtone {
  start(): void
  stop(): void
}

/** The minimal slice of AudioContext used, so tests can fake it. */
export interface RingContext {
  readonly state: string
  readonly currentTime: number
  readonly destination: unknown
  resume(): Promise<void>
  close(): Promise<void>
  createOscillator(): {
    type: string
    frequency: { value: number }
    connect(node: unknown): unknown
    start(when?: number): void
    stop(when?: number): void
  }
  createGain(): {
    gain: { value: number; setValueAtTime(v: number, t: number): unknown; linearRampToValueAtTime(v: number, t: number): unknown }
    connect(node: unknown): unknown
  }
}

const LOOP_MS = 3000
/** Two bursts per loop, each 0.4 s, 0.6 s apart. */
const BURSTS = [0, 0.6]
const BURST_SECONDS = 0.4
const FREQUENCIES = [480, 620]
const LEVEL = 0.35

type Gesture = 'pointerdown' | 'keydown' | 'touchstart'
const GESTURES: Gesture[] = ['pointerdown', 'keydown', 'touchstart']

export function createRingtone(
  makeContext: () => RingContext | null = () => {
    const Ctor = (globalThis as { AudioContext?: new () => RingContext; webkitAudioContext?: new () => RingContext }).AudioContext
      ?? (globalThis as { webkitAudioContext?: new () => RingContext }).webkitAudioContext
    return Ctor ? new Ctor() : null
  },
  doc: Pick<Document, 'addEventListener' | 'removeEventListener' | 'title'> | null = typeof document === 'undefined' ? null : document,
): Ringtone {
  let ctx: RingContext | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let ringing = false
  let titleBefore: string | null = null
  const unlock = () => {
    void ctx?.resume().then(() => {
      // A ring that was waiting for the first gesture starts now.
      if (ringing) burst()
    })
    for (const g of GESTURES) doc?.removeEventListener(g, unlock)
  }

  function burst(): void {
    if (!ctx || ctx.state !== 'running') return
    const c = ctx
    const now = c.currentTime
    for (const offset of BURSTS) {
      const start = now + offset
      const gain = c.createGain()
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(LEVEL, start + 0.015)
      gain.gain.setValueAtTime(LEVEL, start + BURST_SECONDS - 0.03)
      gain.gain.linearRampToValueAtTime(0, start + BURST_SECONDS)
      gain.connect(c.destination)
      for (const f of FREQUENCIES) {
        const osc = c.createOscillator()
        osc.type = 'sine'
        osc.frequency.value = f
        osc.connect(gain)
        osc.start(start)
        osc.stop(start + BURST_SECONDS)
      }
    }
  }

  return {
    start() {
      if (ringing) return
      ringing = true
      try {
        ctx = ctx ?? makeContext()
      } catch {
        ctx = null
      }
      if (doc && titleBefore === null) {
        titleBefore = doc.title
        doc.title = '☎ ' + titleBefore
      }
      if (!ctx) return
      if (ctx.state !== 'running') {
        // Suspended until the person touches the page: resume now (works if they
        // already have) and again on the next gesture.
        for (const g of GESTURES) doc?.addEventListener(g, unlock)
        void ctx.resume().then(() => {
          if (ringing) burst()
        }).catch(() => undefined)
      } else {
        burst()
      }
      timer = setInterval(burst, LOOP_MS)
    },
    stop() {
      ringing = false
      if (timer) clearInterval(timer)
      timer = null
      for (const g of GESTURES) doc?.removeEventListener(g, unlock)
      if (doc && titleBefore !== null) {
        doc.title = titleBefore
        titleBefore = null
      }
      const c = ctx
      ctx = null
      void c?.close().catch(() => undefined)
    },
  }
}
