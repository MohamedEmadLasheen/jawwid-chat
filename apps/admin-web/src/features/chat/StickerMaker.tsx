import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import type { StickerShape } from './stickerApi'
import { STICKER_MAX_CHARACTERS, STICKER_SIZE, type Crop } from './stickerMath'
import { stickerCopyFor } from './stickerCopy'
import { StickerVideoMaker, type MadeVideoSticker } from './StickerVideoMaker'
import {
  PLAIN_SHAPES,
  STICKER_FONTS,
  drawPhotoSticker,
  drawWordsSticker,
  ensureFont,
  exportSticker,
  loadShapeImage,
  type ExportResult,
  plainArt,
  type ShapeArt,
  type StickerFont,
} from './stickerRender'
import './sticker.css'
import './stickerFonts.css'

/** What the maker hands back: the exported WebP and the words typed on it (the server checks them like a message). */
export interface MadeSticker {
  file: File
  body: string
}

type Choice = { id: string; nameAr: string; server?: StickerShape; plain?: PlainShape }
type PlainShape = (typeof PLAIN_SHAPES)[number]

const ACCEPTED = 'image/png,image/webp,image/jpeg,image/gif,image/*'

/** The one message for each way making the sticker can fail: "too big" only when it really is. */
function failureText(copy: ReturnType<typeof stickerCopyFor>, reason: Extract<ExportResult, { ok: false }>['reason']): string {
  switch (reason) {
    case 'too-big':
      return copy.tooBig
    case 'encoder-load':
      return copy.encoderLoad
    case 'canvas':
      return copy.cannotDraw
    default:
      return copy.cannotMake
  }
}

/**
 * On a phone the keyboard and the browser's bars shrink what can be seen without shrinking the page. This keeps the maker
 * exactly as tall as the visible area (and at its top), so its buttons are never behind the keyboard or the bottom bar.
 */
function useVisibleArea() {
  useEffect(() => {
    const vv = window.visualViewport
    const root = document.documentElement
    if (!vv) return
    const apply = () => {
      root.style.setProperty('--stk-vv-h', `${Math.round(vv.height)}px`)
      root.style.setProperty('--stk-vv-top', `${Math.round(vv.offsetTop)}px`)
    }
    apply()
    vv.addEventListener('resize', apply)
    vv.addEventListener('scroll', apply)
    return () => {
      vv.removeEventListener('resize', apply)
      vv.removeEventListener('scroll', apply)
      root.style.removeProperty('--stk-vv-h')
      root.style.removeProperty('--stk-vv-top')
    }
  }, [])
}

/** Create your own: "من صورة" or "كلام بس". Everything is optional except the words (words-only) or the photo. */
export function StickerMaker({ shapes, onClose, onMade, video }: { shapes: StickerShape[]; onClose: () => void; onMade: (made: MadeSticker) => void; video?: { conversationId: string; visibility: 'customer' | 'internal'; onMade: (made: MadeVideoSticker) => void } }) {
  const { locale } = useI18n()
  const copy = stickerCopyFor(locale)
  const [mode, setMode] = useState<'choose' | 'photo' | 'words' | 'video'>('choose')
  useVisibleArea()
  return (
    <Dialog title={copy.makeTitle} variant="sheet" onClose={onClose}>
      <div className="stk-maker" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
        {mode === 'choose' && (
          <div className="stk-choices">
            <button type="button" className="stk-choice" onClick={() => setMode('photo')}>
              <Icon name="image" size={32} />
              <span>{copy.fromPhoto}</span>
            </button>
            <button type="button" className="stk-choice" onClick={() => setMode('words')}>
              <Icon name="pencil" size={32} />
              <span>{copy.wordsOnly}</span>
            </button>
            {video && (
              <button type="button" className="stk-choice" data-testid="sticker-choice-video" onClick={() => setMode('video')}>
                <Icon name="video" size={32} />
                <span>{copy.fromVideo}</span>
              </button>
            )}
          </div>
        )}
        {mode === 'words' && <WordsMaker shapes={shapes} onBack={() => setMode('choose')} onMade={onMade} />}
        {mode === 'video' && video && <StickerVideoMaker conversationId={video.conversationId} visibility={video.visibility} onBack={() => setMode('choose')} onMade={video.onMade} />}
        {mode === 'photo' && <PhotoMaker onBack={() => setMode('choose')} onMade={onMade} />}
      </div>
    </Dialog>
  )
}

function useMakerFont() {
  const [fontKey, setFontKey] = useState(STICKER_FONTS[0]!.key)
  const font: StickerFont = STICKER_FONTS.find((f) => f.key === fontKey) ?? STICKER_FONTS[0]!
  return { font, fontKey, setFontKey }
}

function FontPicker({ value, onChange, label }: { value: string; onChange: (key: string) => void; label: string }) {
  return (
    <div className="stk-field">
      <span className="stk-field__label" id="stk-font-label">{label}</span>
      <div className="stk-chips" role="radiogroup" aria-labelledby="stk-font-label">
        {STICKER_FONTS.map((f) => (
          <button
            key={f.key}
            type="button"
            role="radio"
            aria-checked={value === f.key}
            className="stk-chip"
            style={{ fontFamily: `"${f.family}", sans-serif`, fontWeight: f.weight }}
            onClick={() => onChange(f.key)}
          >
            {f.nameAr}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A small picture of a shape: the server's own artwork, or a plain shape drawn in code at thumbnail size. */
function ShapeThumb({ choice }: { choice: Choice }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const plain = choice.plain
  useEffect(() => {
    const ctx = plain ? canvas.current?.getContext('2d') : null
    if (!plain || !ctx) return
    ctx.clearRect(0, 0, THUMB, THUMB)
    ctx.save()
    ctx.scale(THUMB / STICKER_SIZE, THUMB / STICKER_SIZE)
    plain.draw(ctx)
    ctx.restore()
  }, [plain])
  if (plain) return <canvas ref={canvas} className="stk-shape__pic" width={THUMB} height={THUMB} aria-hidden="true" />
  return <img className="stk-shape__pic" src={choice.server!.url} alt="" width={THUMB} height={THUMB} loading="lazy" decoding="async" />
}
const THUMB = 96

function Preview({ canvas }: { canvas: React.RefObject<HTMLCanvasElement> }) {
  return <canvas ref={canvas} className="stk-preview" width={STICKER_SIZE} height={STICKER_SIZE} aria-hidden="true" />
}

function WordsMaker({ shapes, onBack, onMade }: { shapes: StickerShape[]; onBack: () => void; onMade: (m: MadeSticker) => void }) {
  const { locale } = useI18n()
  const copy = stickerCopyFor(locale)
  const [text, setText] = useState('')
  const { font, fontKey, setFontKey } = useMakerFont()
  const choices: Choice[] = useMemo(
    () => (shapes.length > 0 ? shapes.map((s) => ({ id: s.id, nameAr: s.nameAr ?? s.key, server: s })) : PLAIN_SHAPES.map((p) => ({ id: p.id, nameAr: p.nameAr, plain: p }))),
    [shapes],
  )
  const [shapeId, setShapeId] = useState(choices[0]!.id)
  const choice = choices.find((c) => c.id === shapeId) ?? choices[0]!
  const [art, setArt] = useState<ShapeArt>(() => plainArt(choice.plain))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  // The chosen shape's picture; a plain shape is drawn in code, and a picture that will not load falls back to one.
  useEffect(() => {
    let live = true
    if (choice.plain || !choice.server) {
      setArt(plainArt(choice.plain))
      return
    }
    loadShapeImage(choice.server.url).then(
      (image) => live && setArt({ kind: 'image', shape: choice.server!, image }),
      () => live && setArt(plainArt()),
    )
    return () => {
      live = false
    }
  }, [choice])

  // Live preview: wait for the font, then draw.
  useEffect(() => {
    let live = true
    void ensureFont(font, text).then(() => {
      const ctx = canvas.current?.getContext('2d')
      if (live && ctx) drawWordsSticker(ctx, { text, art, font })
    })
    return () => {
      live = false
    }
  }, [text, art, font])

  async function send() {
    setBusy(true)
    setError(null)
    try {
      await ensureFont(font, text)
      const make = (a: ShapeArt) => exportSticker((ctx, scale) => drawWordsSticker(ctx, { text, art: a, font, scale }))
      let made: ExportResult
      try {
        made = await make(art)
      } catch {
        // A server shape the browser would not let us export (cross-origin picture): the plain shape still works.
        made = await make(plainArt())
      }
      if (made.ok) onMade({ file: made.file, body: text.trim() })
      else setError(failureText(copy, made.reason))
    } catch {
      setError(copy.cannotDraw)
    } finally {
      setBusy(false)
    }
  }

  const tooLong = text.trim().length > STICKER_MAX_CHARACTERS
  return (
    <>
      <div className="stk-scroll">
      <label className="stk-field">
        <span className="stk-field__label">{copy.typeWords}</span>
        <textarea
          className="stk-text"
          rows={2}
          value={text}
          dir="auto"
          autoFocus
          onChange={(e) => setText(e.target.value)}
          aria-label={copy.typeWords}
        />
      </label>
      <Preview canvas={canvas} />
      <div className="stk-field">
        <span className="stk-field__label" id="stk-shape-label">{copy.shape}</span>
        <div className="stk-shapes" role="radiogroup" aria-labelledby="stk-shape-label">
          {choices.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={shapeId === c.id} className="stk-shape" onClick={() => setShapeId(c.id)}>
              <ShapeThumb choice={c} />
              <span className="stk-shape__name">{c.nameAr}</span>
            </button>
          ))}
        </div>
      </div>
      <FontPicker value={fontKey} onChange={setFontKey} label={copy.font} />
      {tooLong && <p role="alert" className="stk-note">{copy.tooLong(STICKER_MAX_CHARACTERS)}</p>}
      {error && <p role="alert" className="stk-note">{error}</p>}
      </div>
      <div className="stk-actions">
        <button type="button" className="btn btn--ghost" onClick={onBack}>{copy.back}</button>
        <button type="button" className="btn btn--primary stk-send" disabled={busy || tooLong || text.trim() === ''} onClick={() => void send()}>
          {busy ? copy.sending : copy.send}
        </button>
      </div>
    </>
  )
}

interface Loaded {
  image: CanvasImageSource
  width: number
  height: number
  close?: () => void
}

async function decode(file: File): Promise<Loaded> {
  // The first frame of an animated picture; the browser decodes it, nothing is read from anywhere else.
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(file)
    return { image: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((ok, bad) => {
      img.onload = () => ok()
      img.onerror = () => bad(new Error('decode'))
      img.src = url
    })
    return { image: img, width: img.naturalWidth, height: img.naturalHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}

function PhotoMaker({ onBack, onMade }: { onBack: () => void; onMade: (m: MadeSticker) => void }) {
  const { locale } = useI18n()
  const copy = stickerCopyFor(locale)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [crop, setCrop] = useState<Crop>({ zoom: 1, cx: 0.5, cy: 0.5 })
  const [text, setText] = useState('')
  const { font, fontKey, setFontKey } = useMakerFont()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => () => loaded?.close?.(), [loaded])

  useEffect(() => {
    if (!loaded) return
    let live = true
    void ensureFont(font, text).then(() => {
      const ctx = canvas.current?.getContext('2d')
      if (live && ctx) drawPhotoSticker(ctx, { image: loaded.image, width: loaded.width, height: loaded.height, crop, text, font })
    })
    return () => {
      live = false
    }
  }, [loaded, crop, text, font])

  async function pick(file: File | undefined) {
    if (!file) return
    setError(null)
    if (!file.type.startsWith('image/')) {
      setError(copy.notImage)
      return
    }
    try {
      setLoaded(await decode(file))
      setCrop({ zoom: 1, cx: 0.5, cy: 0.5 })
    } catch {
      setError(copy.cannotRead)
    }
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drag.current || !loaded) return
    const shown = e.currentTarget.getBoundingClientRect().width || 240
    const side = Math.min(loaded.width, loaded.height) / crop.zoom
    const perPx = side / shown
    const dx = e.clientX - drag.current.x
    const dy = e.clientY - drag.current.y
    drag.current = { x: e.clientX, y: e.clientY }
    // Dragging the picture right shows more of its left: the crop's centre moves the other way.
    setCrop((c) => ({
      ...c,
      cx: Math.min(Math.max(c.cx - (dx * perPx) / loaded.width, 0), 1),
      cy: Math.min(Math.max(c.cy - (dy * perPx) / loaded.height, 0), 1),
    }))
  }

  async function send() {
    if (!loaded) return
    setBusy(true)
    setError(null)
    try {
      await ensureFont(font, text)
      const made = await exportSticker((ctx, scale) =>
        drawPhotoSticker(ctx, { image: loaded.image, width: loaded.width, height: loaded.height, crop, text, font, scale }),
      )
      if (made.ok) onMade({ file: made.file, body: text.trim() })
      else setError(failureText(copy, made.reason))
    } catch {
      setError(copy.cannotDraw)
    } finally {
      setBusy(false)
    }
  }

  const tooLong = text.trim().length > STICKER_MAX_CHARACTERS
  return (
    <>
      <div className="stk-scroll">
      <input ref={input} type="file" accept={ACCEPTED} hidden data-testid="sticker-photo-input" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      {!loaded ? (
        <button type="button" className="stk-choice stk-choice--wide" onClick={() => input.current?.click()}>
          <Icon name="image" size={32} />
          <span>{copy.choosePhoto}</span>
        </button>
      ) : (
        <>
          <canvas
            ref={canvas}
            className="stk-preview stk-preview--drag"
            width={STICKER_SIZE}
            height={STICKER_SIZE}
            aria-label={copy.cropHelp}
            onPointerDown={(e) => {
              drag.current = { x: e.clientX, y: e.clientY }
              e.currentTarget.setPointerCapture?.(e.pointerId)
            }}
            onPointerMove={move}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
          />
          <p className="stk-note">{copy.cropHelp}</p>
          <label className="stk-field">
            <span className="stk-field__label">{copy.zoom}</span>
            <input type="range" min={1} max={4} step={0.05} value={crop.zoom} onChange={(e) => setCrop((c) => ({ ...c, zoom: Number(e.target.value) }))} />
          </label>
          <label className="stk-field">
            <span className="stk-field__label">{copy.optionalText}</span>
            <textarea className="stk-text" rows={2} value={text} dir="auto" onChange={(e) => setText(e.target.value)} aria-label={copy.optionalText} />
          </label>
          {text.trim() !== '' && <FontPicker value={fontKey} onChange={setFontKey} label={copy.font} />}
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => input.current?.click()}>{copy.changePhoto}</button>
        </>
      )}
      {tooLong && <p role="alert" className="stk-note">{copy.tooLong(STICKER_MAX_CHARACTERS)}</p>}
      {error && <p role="alert" className="stk-note">{error}</p>}
      </div>
      <div className="stk-actions">
        <button type="button" className="btn btn--ghost" onClick={onBack}>{copy.back}</button>
        <button type="button" className="btn btn--primary stk-send" disabled={!loaded || busy || tooLong} onClick={() => void send()}>
          {busy ? copy.sending : copy.send}
        </button>
      </div>
    </>
  )
}
