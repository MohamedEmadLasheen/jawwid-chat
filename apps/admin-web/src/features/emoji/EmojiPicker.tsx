import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Car, Clock, Flag, Hash, Lightbulb, PawPrint, Smile, Trophy, User, Utensils, type LucideIcon } from 'lucide-react'
import './emoji.css'
import { EMOJI_GROUPS, loadEmojiData, toneChoices, type EmojiRow } from './emojiData'
import { buildIndex, searchEmoji } from './emojiSearch'
import { loadRecent, loadTones, pushRecent, saveTone } from './emojiStore'

const GROUP_ICON: Record<number, LucideIcon> = { 0: Smile, 1: User, 3: PawPrint, 4: Utensils, 5: Car, 6: Trophy, 7: Lightbulb, 8: Hash, 9: Flag }
const LONG_PRESS_MS = 450

const COPY = {
  ar: {
    region: 'اختيار الإيموجي', search: 'ابحث عن إيموجي', recent: 'المستخدمة مؤخرًا', none: 'مفيش إيموجي بالاسم ده', loading: 'جارٍ التحميل…',
    failed: 'مقدرناش نحمّل الإيموجي. جرّب تاني.', tones: 'درجة البشرة', defaultTone: 'الأصفر الافتراضي',
  },
  en: {
    region: 'Emoji picker', search: 'Search emoji', recent: 'Recently used', none: 'No emoji by that name', loading: 'Loading…',
    failed: 'Could not load the emoji. Try again.', tones: 'Skin tone', defaultTone: 'Default (yellow)',
  },
}

/**
 * The emoji picker, built like WhatsApp Web's: a search box (Arabic or English), a strip of categories, recently used first,
 * and a skin tone remembered per emoji (right-click or press-and-hold an emoji that has tones). Choosing one calls `onPick`
 * and leaves the panel open; Esc or a click outside closes it (`onClose`). Lazy-loaded: nothing here is in the main bundle.
 */
export default function EmojiPicker({ locale, onPick, onClose, keepOpenOn }: { locale: string; onPick: (emoji: string) => void; onClose: () => void; keepOpenOn?: string }) {
  const copy = locale === 'ar' ? COPY.ar : COPY.en
  const lang = locale === 'ar' ? 'ar' : 'en'
  const [rows, setRows] = useState<EmojiRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [recent, setRecent] = useState<string[]>(() => loadRecent())
  const [tones, setTones] = useState<Record<string, number>>(() => loadTones())
  const [tonesFor, setTonesFor] = useState<{ row: EmojiRow; x: number; y: number } | null>(null)
  const [active, setActive] = useState<string>('')
  const body = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const press = useRef<{ timer: number; fired: boolean } | null>(null)

  useEffect(() => {
    let live = true
    loadEmojiData().then((r) => live && setRows(r), () => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])
  useEffect(() => search.current?.focus(), [])

  const index = useMemo(() => (rows ? buildIndex(rows) : null), [rows])
  const byEmoji = useMemo(() => {
    const m = new Map<string, EmojiRow>()
    for (const r of rows ?? []) {
      m.set(r.emoji, r)
      for (const s of r.skins ?? []) m.set(s.emoji, r)
    }
    return m
  }, [rows])
  const results = useMemo(() => (index && query.trim() ? searchEmoji(index, query) : null), [index, query])
  const sections = useMemo(
    () => EMOJI_GROUPS.map((g) => ({ ...g, rows: (rows ?? []).filter((r) => r.group === g.group) })).filter((g) => g.rows.length > 0),
    [rows],
  )
  const recentRows = useMemo(() => recent.filter((e) => byEmoji.has(e)), [recent, byEmoji])

  /** What this emoji is now: its own tone variant, if a tone was chosen for it. */
  const shown = useCallback(
    (row: EmojiRow) => {
      const t = tones[row.emoji]
      return (t && toneChoices(row).find((s) => s.tone === t)?.emoji) || row.emoji
    },
    [tones],
  )

  const choose = (emoji: string) => {
    setRecent(pushRecent(emoji))
    onPick(emoji)
  }

  // Esc and a click outside close the panel (the anchor, with the button, is the panel's parent: its own click toggles).
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const root = panel.current?.parentElement
      // The message box itself counts as inside: a person moves the caret in it between picks, as in WhatsApp Web.
      if (root && !root.contains(e.target as Node) && !(keepOpenOn && (e.target as Element).closest?.(keepOpenOn))) onClose()
      else if (tonesFor && !(e.target as Element).closest?.('.emo-tones')) setTonesFor(null)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      if (tonesFor) setTonesFor(null)
      else onClose()
    }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key)
    }
  }, [onClose, tonesFor, keepOpenOn])

  const openTones = (row: EmojiRow, el: HTMLElement) => {
    if (toneChoices(row).length === 0) return false
    const box = panel.current!.getBoundingClientRect()
    const at = el.getBoundingClientRect()
    const width = 6 * 38 + 12
    const x = Math.min(Math.max(at.left - box.left + at.width / 2 - width / 2, 4), Math.max(box.width - width - 4, 4))
    setTonesFor({ row, x, y: at.top - box.top - 48 })
    return true
  }
  const pressProps = (row: EmojiRow) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0 || toneChoices(row).length === 0) return
      const el = e.currentTarget
      const p = { fired: false, timer: window.setTimeout(() => { p.fired = openTones(row, el) }, LONG_PRESS_MS) }
      press.current = p
    },
    onPointerUp: () => press.current && window.clearTimeout(press.current.timer),
    onPointerLeave: () => press.current && window.clearTimeout(press.current.timer),
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => {
      if (openTones(row, e.currentTarget)) e.preventDefault()
    },
    onClick: () => {
      if (press.current?.fired) {
        press.current = null // the press-and-hold opened the tones; the release is not a pick
        return
      }
      choose(shown(row))
    },
  })

  const chooseTone = (row: EmojiRow, tone: number) => {
    setTones(saveTone(row.emoji, tone))
    setTonesFor(null)
    choose(tone === 0 ? row.emoji : toneChoices(row).find((s) => s.tone === tone)?.emoji ?? row.emoji)
  }

  const glyph = (row: EmojiRow, key: string) => (
    <button
      key={key}
      type="button"
      className="emo-btn"
      title={row.annotation}
      aria-label={row.annotation}
      data-tones={toneChoices(row).length > 0 || undefined}
      // The box keeps its caret: a click on a button must not take the focus off it.
      onMouseDown={(e) => e.preventDefault()}
      {...pressProps(row)}
    >
      {shown(row)}
    </button>
  )

  const scrollTo = (id: string) => {
    setQuery('')
    setActive(id)
    requestAnimationFrame(() => {
      const el = body.current?.querySelector<HTMLElement>(`[data-section="${id}"]`)
      if (el && body.current) body.current.scrollTop = el.offsetTop - body.current.offsetTop
    })
  }
  const onScroll = () => {
    const b = body.current
    if (!b || results) return
    let current = ''
    for (const s of b.querySelectorAll<HTMLElement>('[data-section]')) {
      if (s.offsetTop - b.offsetTop <= b.scrollTop + 24) current = s.dataset.section!
    }
    if (current && current !== active) setActive(current)
  }

  const buttons = () => Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('.emo-body .emo-btn') ?? [])
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const rtl = getComputedStyle(panel.current!).direction === 'rtl'
    const step: Record<string, number> = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 8, ArrowUp: -8 }
    const d = step[e.key]
    if (d === undefined) return
    const all = buttons()
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    if (at === -1 && e.key !== 'ArrowDown') return
    e.preventDefault()
    const next = all[at === -1 ? 0 : at + d]
    if (next) next.focus()
    else if (at !== -1 && d < 0) search.current?.focus()
  }

  const tabs = [
    ...(recentRows.length > 0 ? [{ id: 'recent', Icon: Clock, name: copy.recent }] : []),
    ...sections.map((g) => ({ id: `g${g.group}`, Icon: GROUP_ICON[g.group] ?? Smile, name: g[lang] })),
  ]
  const current = active || tabs[0]?.id

  return (
    <div className="emo-panel" ref={panel} role="dialog" aria-label={copy.region} onKeyDown={onKeyDown}>
      <div className="emo-search">
        <input
          ref={search}
          type="search"
          dir="auto"
          value={query}
          placeholder={copy.search}
          aria-label={copy.search}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="emo-tabs" role="tablist" aria-label={copy.region}>
        {tabs.map(({ id, Icon, name }) => (
          <button
            key={id}
            type="button"
            role="tab"
            className="emo-tab"
            title={name}
            aria-label={name}
            aria-selected={!results && current === id}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => scrollTo(id)}
          >
            <Icon size={18} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="emo-body" ref={body} onScroll={onScroll}>
        {failed ? (
          <p className="emo-empty" role="alert">{copy.failed}</p>
        ) : !rows ? (
          <p className="emo-empty" role="status">{copy.loading}</p>
        ) : results ? (
          results.length === 0 ? (
            <p className="emo-empty" role="status">{copy.none}</p>
          ) : (
            <div className="emo-grid" role="group" aria-label={copy.search}>{results.map((r) => glyph(r, r.emoji))}</div>
          )
        ) : (
          <>
            {recentRows.length > 0 && (
              <section className="emo-section" data-section="recent">
                <h3 className="emo-section__title">{copy.recent}</h3>
                <div className="emo-grid">
                  {recentRows.map((e) => {
                    const row = byEmoji.get(e)!
                    return (
                      <button
                        key={e}
                        type="button"
                        className="emo-btn"
                        title={row.annotation}
                        aria-label={row.annotation}
                        onMouseDown={(ev) => ev.preventDefault()}
                        onClick={() => choose(e)}
                      >
                        {e}
                      </button>
                    )
                  })}
                </div>
              </section>
            )}
            {sections.map((g) => (
              <section key={g.group} className="emo-section" data-section={`g${g.group}`}>
                <h3 className="emo-section__title">{g[lang]}</h3>
                <div className="emo-grid">{g.rows.map((r) => glyph(r, r.emoji))}</div>
              </section>
            ))}
          </>
        )}
      </div>
      {tonesFor && (
        <div className="emo-tones" role="group" aria-label={copy.tones} style={{ insetInlineStart: tonesFor.x, insetBlockStart: tonesFor.y }}>
          {[0, ...toneChoices(tonesFor.row).map((s) => s.tone as number)].map((t) => {
            const emoji = t === 0 ? tonesFor.row.emoji : toneChoices(tonesFor.row).find((s) => s.tone === t)!.emoji
            return (
              <button
                key={t}
                type="button"
                className="emo-btn"
                aria-label={t === 0 ? copy.defaultTone : `${copy.tones} ${t}`}
                aria-pressed={(tones[tonesFor.row.emoji] ?? 0) === t}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => chooseTone(tonesFor.row, t)}
              >
                {emoji}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
