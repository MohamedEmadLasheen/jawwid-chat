import { useId, useMemo, useState } from 'react'
import { Icon } from '@/shared/components/Icon'
import { S, useScheduleText } from './copy'
import type { CalendarOptions } from './api'
import type { ViewState } from './viewState'

/**
 * One search box for the calendar: type a teacher, a student or a family and pick the match. A teacher or a
 * student narrows the calendar to them; a family narrows it to all of that family's students. Pure client side
 * over the options the page already loaded, so it is instant and needs no new endpoint.
 */
type Hit = { key: string; kind: 'teacher' | 'student' | 'family'; label: string; sub?: string; apply: (s: ViewState) => ViewState }

const fold = (s: string) => s.toLocaleLowerCase().normalize('NFKD').replace(/[ً-ٰٟ]/g, '')

const add = (s: ViewState, k: 'teacherIds' | 'learnerIds', ids: string[]): ViewState => ({
  ...s,
  lists: { ...s.lists, [k]: [...new Set([...s.lists[k], ...ids])] },
})

export function SearchBox({ options, state, onChange }: { options: CalendarOptions | undefined; state: ViewState; onChange: (s: ViewState) => void }) {
  const tx = useScheduleText()
  const id = useId()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)

  const hits = useMemo<Hit[]>(() => {
    const needle = fold(q.trim())
    if (!options || needle.length < 1) return []
    const out: Hit[] = []
    for (const t of options.teachers) {
      if (fold(t.name).includes(needle)) out.push({ key: `t-${t.id}`, kind: 'teacher', label: t.name, apply: (s) => add(s, 'teacherIds', [t.id]) })
    }
    const families = new Map<string, string[]>()
    for (const l of options.learners) {
      if (l.familyName) families.set(l.familyName, [...(families.get(l.familyName) ?? []), l.id])
      if (fold(l.name).includes(needle)) {
        const teacher = options.teachers.find((t) => t.id === l.teacherId)?.name
        out.push({ key: `l-${l.id}`, kind: 'student', label: l.name, sub: teacher, apply: (s) => add(s, 'learnerIds', [l.id]) })
      }
    }
    for (const [name, ids] of families) {
      if (fold(name).includes(needle)) out.push({ key: `f-${name}`, kind: 'family', label: name, sub: String(ids.length), apply: (s) => add(s, 'learnerIds', ids) })
    }
    return out.slice(0, 12)
  }, [options, q])

  const pick = (h: Hit) => {
    onChange(h.apply(state))
    setQ('')
    setOpen(false)
  }
  const listId = `${id}-list`
  const kindLabel = { teacher: S.searchTeacher, student: S.searchStudent, family: S.searchFamily }

  return (
    <div className="sc-search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false) }}>
      <Icon name="search" size={16} />
      <input
        type="search"
        className="input sc-search__input"
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        placeholder={tx(S.searchPlaceholder)}
        aria-label={tx(S.searchPlaceholder)}
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && hits[0]) { e.preventDefault(); pick(hits[0]) }
          if (e.key === 'Escape') setOpen(false)
        }}
      />
      {open && q.trim() !== '' && (
        <ul className="sc-search__list" id={listId} role="listbox">
          {hits.length === 0 && <li className="sc-search__none">{tx(S.searchNone)}</li>}
          {hits.map((h) => (
            <li key={h.key} role="option" aria-selected={false}>
              <button type="button" className="sc-search__hit" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(h)}>
                <span className="sc-search__label">{h.label}</span>
                <span className="sc-search__kind">{tx(kindLabel[h.kind])}{h.sub ? ` · ${h.sub}` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
