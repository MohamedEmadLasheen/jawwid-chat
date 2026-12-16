import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api } from '@/core/api/client'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { fill, useText } from '@/features/admin/copy'
import { useDestinations, useEntryLabel } from '@/app/useDestinations'
import { entriesOf } from '@/app/navigation'
import { chatApi, chatKeys } from '@/features/chat/chatApi'
import { chatCopyFor } from '@/features/chat/copy'
import { conversationName } from '@/features/chat/chatView'
import { Badge, type Tone } from '@/shared/components/Badge'
import { Icon, type IconName } from '@/shared/components/Icon'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { S } from './copy'
import { findMatch, normalize, type Match } from './normalize'
import { SEARCH_MIN_CHARS, SEARCH_STATUSES, SEARCH_TYPES, type SearchHit, type SearchLink, type SearchResponse, type SearchStatus, type SearchType } from './types'
import './search.css'

/**
 * Global search: one field for people, conversations, pages and a few
 * actions. Opens with Ctrl/Cmd+K or "/".
 *
 * People (families, students, teachers, staff) come from GET /search, which
 * decides what the account may see and what matches (phone, e-mail, id, a
 * parent's or child's name...). Conversations, pages and actions are matched
 * here (normalize.ts), over what the account can already read.
 */

type LocalGroup = 'conversations' | 'pages' | 'actions'
type GroupKey = SearchType | LocalGroup

interface Hit {
  id: string
  group: GroupKey
  icon: IconName
  text: string
  sub?: string
  match: Match | null
  to: string
  /** Set on a person from the server search. */
  person?: SearchHit
}

const PER_GROUP = 5
const RECENT_KEY = 'jawwid.search.recent'
const GROUP_ORDER: GroupKey[] = ['family', 'student', 'teacher', 'staff', 'conversations', 'pages', 'actions']
const TYPE_ICON: Record<SearchType, IconName> = { family: 'parents', student: 'students', teacher: 'teachers', staff: 'staff' }
const BADGE = { family: S.badgeFamily, student: S.badgeStudent, teacher: S.badgeTeacher, staff: S.badgeStaff } as const
const STATUS_TONE: Record<SearchStatus, Tone> = { trial: 'info', active: 'ok', paused: 'warn', ended: 'neutral' }
const FIELD = {
  name: S.fName, phone: S.fPhone, email: S.fEmail, id: S.fId, parent: S.fParent, child: S.fChild, teacher: S.fTeacher,
  supervisor: S.fSupervisor, sales: S.fSales, stripe: S.fStripe, department: S.fDepartment,
} as const

function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(0, 5) : []
  } catch {
    return []
  }
}

function remember(q: string): void {
  const term = q.trim()
  if (term.length < 2) return
  try {
    const next = [term, ...readRecent().filter((r) => r !== term)].slice(0, 5)
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    /* private mode: nothing to remember */
  }
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(id)
  }, [value, ms])
  return v
}

function Highlight({ text, match }: { text: string; match: Match | null }): ReactNode {
  if (!match) return text
  return (
    <>
      {text.slice(0, match.start)}
      <mark className="palette__mark">{text.slice(match.start, match.end)}</mark>
      {text.slice(match.end)}
    </>
  )
}

export function SearchPalette({ onClose }: { onClose: () => void }) {
  const { locale } = useI18n()
  const tx = useText()
  const navigate = useNavigate()
  const { staff } = useSession()
  const destinations = useDestinations()
  const entryLabel = useEntryLabel()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [recent] = useState(readRecent)
  // Filters live only while the palette is open.
  const [types, setTypes] = useState<SearchType[]>([])
  const [status, setStatus] = useState<SearchStatus | ''>('')
  const [department, setDepartment] = useState('')
  const [supervisor, setSupervisor] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const restore = useRef<Element | null>(null)
  const listId = useId()
  const q = query.trim()
  const slowQ = useDebounced(q, 250)

  const entries = useMemo(() => destinations.flatMap(entriesOf), [destinations])
  const has = useCallback((path: string) => entries.some((e) => e.path === path), [entries])
  const canChat = has('/chat')

  const chats = useQuery({ queryKey: chatKeys.list, queryFn: chatApi.list, enabled: canChat, staleTime: 30_000 })

  const searchParams = {
    q: slowQ,
    types: types.length > 0 && types.length < SEARCH_TYPES.length ? SEARCH_TYPES.filter((t) => types.includes(t)).join(',') : undefined,
    status: status || undefined,
    department: department || undefined,
    supervisor: supervisor || undefined,
  }
  const normalizedSlow = normalize(slowQ)
  const people = useQuery({
    queryKey: ['search', searchParams] as const,
    // TanStack aborts the request through `signal` when the key changes or the palette closes.
    queryFn: ({ signal }) => api.get<SearchResponse>('/search', searchParams, signal),
    enabled: normalizedSlow.length >= SEARCH_MIN_CHARS,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    retry: false,
  })
  const peopleData = normalizedSlow.length >= SEARCH_MIN_CHARS ? people.data : undefined
  const forbidden = people.error instanceof ApiError && people.error.isForbidden
  const failed = people.isError && !forbidden

  // The filter choices come with the answer; keep the last ones so the selects do not blink away between searches.
  const [choices, setChoices] = useState<SearchResponse['filters']>({ departments: [], supervisors: [] })
  useEffect(() => {
    if (people.data) setChoices(people.data.filters)
  }, [people.data])

  const hits = useMemo<Hit[]>(() => {
    if (!q) return []
    const out: Hit[] = []
    const take = (group: GroupKey, rows: Array<Omit<Hit, 'group' | 'match'> & { alt?: string }>) => {
      let n = 0
      for (const r of rows) {
        if (n >= PER_GROUP) break
        const match = findMatch(r.text, q)
        const altMatch = match ? null : r.sub ? findMatch(r.sub, q) : null
        const hidden = match || altMatch ? null : r.alt ? findMatch(r.alt, q) : null
        if (!match && !altMatch && !hidden) continue
        out.push({ id: r.id, group, icon: r.icon, text: r.text, sub: r.sub, match, to: r.to })
        n++
      }
    }

    // People: the server already matched them, so every row is kept, in the server's order.
    if (peopleData) {
      for (const type of SEARCH_TYPES) {
        for (const p of peopleData.groups[type] ?? []) {
          out.push({
            id: `${type}:${p.id}`, group: type, icon: TYPE_ICON[type], text: p.title, sub: p.subtitle ?? undefined,
            match: findMatch(p.title, q), to: p.path, person: p,
          })
        }
      }
    }

    const copy = chatCopyFor(locale)
    take('conversations', (chats.data ?? []).map((c) => ({
      id: `c:${c.id}`,
      icon: 'conversations' as const,
      text: conversationName(c, staff?.id, copy),
      sub: copy.kind[c.type] ?? undefined,
      alt: (c.members ?? []).map((m) => m.displayName).join(' '),
      to: `/chat/${encodeURIComponent(c.id)}`,
    })))

    const pages = [
      { id: 'page:today', icon: 'home' as const, text: tx(S.today), to: '/today' },
      { id: 'page:requests', icon: 'requests' as const, text: tx(S.requests), to: '/requests' },
      ...entries.filter((e) => !e.inDevelopment).map((e) => ({ id: `page:${e.path}`, icon: e.icon, text: entryLabel(e), to: e.path })),
      { id: 'page:notifications', icon: 'notifications' as const, text: tx(S.notifications), to: '/notifications' },
      { id: 'page:profile', icon: 'staff' as const, text: tx(S.profile), to: '/profile' },
    ]
    take('pages', pages)

    const actions = [
      has('/payments') && { id: 'act:pay', icon: 'payments' as const, text: tx(S.recordPayment), to: '/payments?tab=transactions' },
      has('/instalments') && { id: 'act:late', icon: 'instalments' as const, text: tx(S.lateInstalments), to: '/instalments' },
      canChat && { id: 'act:chat', icon: 'conversations' as const, text: tx(S.newChat), to: '/chat' },
      has('/trials') && { id: 'act:trial', icon: 'trials' as const, text: tx(S.bookTrial), to: '/trials' },
      has('/tasks') && { id: 'act:tasks', icon: 'tasks' as const, text: tx(S.newTask), to: '/tasks' },
    ].filter((a): a is Exclude<typeof a, false> => a !== false)
    take('actions', actions)
    return out
  }, [q, peopleData, chats.data, entries, entryLabel, has, canChat, locale, staff?.id, tx])

  // Grouped for display, flat for the keyboard.
  const groups = GROUP_ORDER.map((g) => ({ key: g, items: hits.filter((h) => h.group === g) })).filter((g) => g.items.length > 0)
  const flat = groups.flatMap((g) => g.items)

  useEffect(() => setActive(0), [q, types, status, department, supervisor])

  useEffect(() => {
    restore.current = document.activeElement
    inputRef.current?.focus()
    return () => {
      if (restore.current instanceof HTMLElement) restore.current.focus()
    }
  }, [])

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  const go = (path: string) => {
    remember(q)
    onClose()
    navigate(path)
  }
  const open = (hit: Hit) => go(hit.to)

  const onKeyDown = (e: KeyboardEvent) => {
    const onInput = e.target === inputRef.current
    if (e.key === 'Escape') {
      // An open picker takes its own Escape (it stops it before it gets here).
      if (e.defaultPrevented) return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    } else if (e.key === 'ArrowDown' && onInput) {
      e.preventDefault()
      setActive((a) => (flat.length ? (a + 1) % flat.length : 0))
    } else if (e.key === 'ArrowUp' && onInput) {
      e.preventDefault()
      setActive((a) => (flat.length ? (a - 1 + flat.length) % flat.length : 0))
    } else if (e.key === 'Enter' && onInput) {
      const hit = flat[active]
      if (hit) {
        e.preventDefault()
        open(hit)
      }
    } else if (e.key === 'Tab') {
      // Tab stays inside the palette: it walks the filters and wraps round.
      const nodes = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('input, button:not([tabindex="-1"])') ?? []).filter((n) => !(n as HTMLInputElement).disabled)
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (!first || !last) {
        e.preventDefault()
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }

  const toggleType = (t: SearchType) => setTypes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]))
  const filtered = types.length > 0 || status !== '' || department !== '' || supervisor !== ''
  const clearFilters = () => {
    setTypes([])
    setStatus('')
    setDepartment('')
    setSupervisor('')
  }

  const searchable = normalizedSlow.length >= SEARCH_MIN_CHARS
  const loading = q.length >= 2 && (people.isFetching || (q !== slowQ && normalize(q).length >= SEARCH_MIN_CHARS))

  const matchedLine = (p: SearchHit): ReactNode => {
    if (!p.matched || p.matched.field === 'name') return null
    // A phone tail, an e-mail or an id reads left to right even inside Arabic text.
    const ltr = ['phone', 'email', 'id', 'stripe'].includes(p.matched.field)
    return (
      <>
        {tx(FIELD[p.matched.field] ?? S.fName)}: {ltr ? <bdi dir="ltr">{p.matched.value}</bdi> : p.matched.value}
      </>
    )
  }
  const link = (l: SearchLink) => (
    <button
      type="button"
      key={l.id}
      className="palette__link"
      tabIndex={-1}
      onClick={(e) => {
        e.stopPropagation()
        go(l.path)
      }}
    >
      {l.name}
    </button>
  )

  return (
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={tx(S.open)} onKeyDown={onKeyDown} ref={dialogRef}>
        <div className="palette__field">
          <Icon name="search" size={20} />
          <input
            ref={inputRef}
            className="palette__input"
            type="text"
            dir="auto"
            role="combobox"
            aria-expanded={flat.length > 0}
            aria-controls={listId}
            aria-activedescendant={flat[active] ? `${listId}-${active}` : undefined}
            aria-autocomplete="list"
            aria-label={tx(S.placeholder)}
            placeholder={tx(S.input)}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          {loading && <span className="spinner palette__spinner" role="status" aria-label={tx(S.searching)} />}
          <button type="button" className="palette__close" onClick={onClose} aria-label={tx(S.close)}>
            <span className="kbd palette__esc" aria-hidden="true">
              Esc
            </span>
            <span className="palette__x">
              <Icon name="close" size={20} />
            </span>
          </button>
        </div>

        <div className="palette__filters" role="group" aria-label={tx(S.filters)}>
          <div className="palette__chips" role="group" aria-label={tx(S.typeFilter)}>
            <button type="button" className="chip palette__chip" aria-pressed={types.length === 0} onClick={() => setTypes([])}>
              {tx(S.allTypes)}
            </button>
            {SEARCH_TYPES.map((t) => (
              <button key={t} type="button" className="chip palette__chip" aria-pressed={types.includes(t)} onClick={() => toggleType(t)}>
                {tx(S[t])}
              </button>
            ))}
          </div>
          <div className="palette__chips" role="group" aria-label={tx(S.statusFilter)}>
            <button type="button" className="chip palette__chip" aria-pressed={status === ''} onClick={() => setStatus('')}>
              {tx(S.anyStatus)}
            </button>
            {SEARCH_STATUSES.map((s) => (
              <button key={s} type="button" className="chip palette__chip" aria-pressed={status === s} onClick={() => setStatus(status === s ? '' : s)}>
                {tx(S[s])}
              </button>
            ))}
          </div>
          {(choices.departments.length > 0 || choices.supervisors.length > 0) && (
            <div className="palette__selects">
              {choices.departments.length > 0 && (
                <SearchableSelect
                  className="select--inline"
                  aria-label={tx(S.department)}
                  value={department}
                  onValueChange={setDepartment}
                  options={[{ value: '', label: tx(S.anyDepartment) }, ...choices.departments.map((d) => ({ value: d.id, label: d.name }))]}
                />
              )}
              {choices.supervisors.length > 0 && (
                <SearchableSelect
                  className="select--inline"
                  aria-label={tx(S.supervisor)}
                  value={supervisor}
                  onValueChange={setSupervisor}
                  options={[{ value: '', label: tx(S.anySupervisor) }, ...choices.supervisors.map((d) => ({ value: d.id, label: d.name }))]}
                />
              )}
            </div>
          )}
          {filtered && (
            <button type="button" className="palette__clear" onClick={clearFilters}>
              {tx(S.clearFilters)}
            </button>
          )}
        </div>

        <div className="palette__body" id={listId} role="listbox" aria-label={tx(S.results)} ref={listRef}>
          {!q && recent.length > 0 && (
            <div className="palette__group">
              <p className="palette__heading">{tx(S.recent)}</p>
              {recent.map((r) => (
                <button type="button" key={r} className="palette__row palette__row--recent" onClick={() => setQuery(r)} tabIndex={-1}>
                  <Icon name="clock" size={17} />
                  <span className="palette__text">{r}</span>
                </button>
              ))}
            </div>
          )}
          {!q && recent.length === 0 && <p className="palette__hint">{tx(S.start)}</p>}
          {failed && searchable && (
            <p className="palette__hint palette__hint--error" role="alert">
              {tx(S.failed)}{' '}
              <button type="button" className="palette__link" tabIndex={-1} onClick={() => void people.refetch()}>
                {tx(S.retry)}
              </button>
            </p>
          )}
          {q && flat.length === 0 && !loading && !failed && <p className="palette__hint">{fill(tx(S.none), { q })}</p>}
          {groups.map((g) => (
            <div className="palette__group" key={g.key} role="group" aria-label={tx(S[g.key])}>
              <p className="palette__heading" aria-hidden="true">
                {tx(S[g.key])}
              </p>
              {g.items.map((hit) => {
                const i = flat.indexOf(hit)
                const p = hit.person
                const line = p ? matchedLine(p) : null
                return (
                  <div
                    key={hit.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    className={p ? 'palette__row palette__row--person' : 'palette__row'}
                    onMouseMove={() => setActive(i)}
                    onClick={() => open(hit)}
                  >
                    <Icon name={hit.icon} size={18} />
                    {p ? (
                      <span className="palette__person">
                        <span className="palette__line">
                          <Badge tone="outline">{tx(BADGE[p.type])}</Badge>
                          <span className="palette__text">
                            <Highlight text={hit.text} match={hit.match} />
                          </span>
                          {p.status && <Badge tone={STATUS_TONE[p.status]} dot>{tx(S[p.status])}</Badge>}
                        </span>
                        {(hit.sub || line) && (
                          <span className="palette__meta">
                            {hit.sub && <span className="palette__sub">{hit.sub}</span>}
                            {line && <bdi className="palette__matched">{line}</bdi>}
                          </span>
                        )}
                        {p.children && p.children.length > 0 && (
                          <span className="palette__links">
                            <span className="palette__linklabel">{tx(S.childrenOf)}</span>
                            {p.children.map(link)}
                          </span>
                        )}
                        {p.family && (
                          <span className="palette__links">
                            <span className="palette__linklabel">{tx(S.familyOf)}</span>
                            {link(p.family)}
                          </span>
                        )}
                      </span>
                    ) : (
                      <>
                        <span className="palette__text">
                          <Highlight text={hit.text} match={hit.match} />
                        </span>
                        {hit.sub && <span className="palette__sub">{hit.sub}</span>}
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
          {peopleData?.truncated && <p className="palette__hint">{tx(S.truncated)}</p>}
        </div>

        <div className="palette__foot" aria-hidden="true">
          <span>
            <span className="kbd">↑</span> <span className="kbd">↓</span> {tx(S.move)}
          </span>
          <span>
            <span className="kbd">↵</span> {tx(S.go)}
          </span>
          <span>
            <span className="kbd">Esc</span> {tx(S.close)}
          </span>
        </div>
      </div>
    </div>
  )
}

/** Ctrl/Cmd+K anywhere, or "/" when not typing, opens the palette. */
export function useSearchShortcut(open: () => void): void {
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        open()
        return
      }
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target as HTMLElement | null
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
      if (typing) return
      e.preventDefault()
      open()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])
}

export { normalize }
