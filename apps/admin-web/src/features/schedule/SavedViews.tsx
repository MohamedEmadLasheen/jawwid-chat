import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '@/shared/components/Icon'
import { S, useScheduleText } from './copy'
import { clearFilters, type ViewState } from './viewState'

/**
 * Saved views: a few the role starts with, and personal ones kept on this browser (no server, no migration).
 * A view is the filters and the view kind (day, week, month), never a date: a saved view always opens on today.
 */
export interface SavedView { id: string; name: string; view: ViewState['view']; lists: ViewState['lists']; scalars: ViewState['scalars'] }

const KEY = (staffId: string) => `jawwid.schedule.views.${staffId}`

export function useSavedViews(staffId: string | undefined): [SavedView[], (v: SavedView) => void, (id: string) => void] {
  const [views, setViews] = useState<SavedView[]>([])
  useEffect(() => {
    if (!staffId) return
    try {
      const raw = JSON.parse(localStorage.getItem(KEY(staffId)) ?? '[]')
      setViews(Array.isArray(raw) ? raw.filter((v) => v && typeof v.id === 'string' && typeof v.name === 'string') : [])
    } catch { setViews([]) }
  }, [staffId])
  const persist = useCallback((next: SavedView[]) => {
    setViews(next)
    if (staffId) try { localStorage.setItem(KEY(staffId), JSON.stringify(next)) } catch { /* private mode: kept for this visit only */ }
  }, [staffId])
  const save = useCallback((v: SavedView) => persist([...views.filter((x) => x.id !== v.id), v]), [views, persist])
  const remove = useCallback((id: string) => persist(views.filter((x) => x.id !== id)), [views, persist])
  return [views, save, remove]
}

export function SavedViewsMenu({
  state,
  today,
  viewer,
  saved,
  onSave,
  onRemove,
  onApply,
}: {
  state: ViewState
  today: string
  viewer: { staffId: string; scope: 'academy' | 'teachers' | 'supervisor' } | undefined
  saved: SavedView[]
  onSave: (v: SavedView) => void
  onRemove: (id: string) => void
  onApply: (s: ViewState) => void
}) {
  const tx = useScheduleText()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const base = clearFilters(state)
  const builtIn: Array<{ id: string; label: string; to: ViewState }> = [
    { id: 'all', label: tx(S.viewAll), to: { ...base, date: today } },
    ...(viewer?.scope === 'supervisor'
      ? [{ id: 'mine', label: tx(S.viewMine), to: { ...base, view: 'day' as const, date: today, lists: { ...base.lists, supervisorIds: [viewer.staffId] } } }]
      : []),
  ]
  const apply = (to: ViewState) => { onApply(to); setOpen(false) }

  return (
    <div className="sc-saved" ref={ref}>
      <button type="button" className="btn sc-saved__button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="bookmark" size={16} />
        <span>{tx(S.savedViews)}</span>
      </button>
      {open && (
        <div className="sc-saved__menu" role="menu">
          {builtIn.map((v) => (
            <button key={v.id} type="button" role="menuitem" className="sc-saved__item" onClick={() => apply(v.to)}>{v.label}</button>
          ))}
          {saved.map((v) => (
            <div key={v.id} className="sc-saved__row">
              <button type="button" role="menuitem" className="sc-saved__item" onClick={() => apply({ ...state, view: v.view, date: today, lists: v.lists, scalars: v.scalars })}>{v.name}</button>
              <button type="button" className="sc-saved__del" aria-label={`${tx(S.viewDelete)}: ${v.name}`} onClick={() => onRemove(v.id)}>×</button>
            </div>
          ))}
          <p className="sc-saved__hint">{tx(S.savedViewsHint)}</p>
          <form
            className="sc-saved__save"
            onSubmit={(e) => {
              e.preventDefault()
              const n = name.trim()
              if (!n) return
              onSave({ id: `v-${Date.now().toString(36)}`, name: n, view: state.view, lists: state.lists, scalars: state.scalars })
              setName('')
            }}
          >
            <input className="input" value={name} maxLength={40} placeholder={tx(S.viewNamePlaceholder)} aria-label={tx(S.viewNamePlaceholder)} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn btn--sm btn--primary" disabled={name.trim() === ''}>{tx(S.viewSave)}</button>
          </form>
        </div>
      )}
    </div>
  )
}
