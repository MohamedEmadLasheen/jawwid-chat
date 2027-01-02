import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Icon } from '@/shared/components/Icon'
import { S, useScheduleText } from './copy'
import { clearFilters, type ViewState } from './viewState'
import { savedViewsApi, savedViewsKey, type SavedViewsList } from './api'
import { fromServer, mergeShown, planImport, readLocal, remainingAfter, writeLocal, type SavedView } from './savedViewsSync'

export type { SavedView } from './savedViewsSync'

/**
 * Saved views: a few the role starts with, and the person's own, kept on the SERVER so the Admin Web and the app show the same
 * list. A view is the filters and the view kind (day, week, month), never a date: a saved view always opens on today.
 *
 * What an older version kept in this browser moves up once, on the first load after the server list arrives, and leaves the
 * browser only after the server confirmed it holds it. Until then (offline, a failed move) the browser's views are still shown
 * and usable; a save that cannot reach the server is kept on the browser and moves up on a later visit.
 */
export function useSavedViews(staffId: string | undefined): [SavedView[], (v: SavedView) => void, (id: string) => void] {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: savedViewsKey, queryFn: savedViewsApi.list, enabled: !!staffId, staleTime: 30_000 })
  const [local, setLocal] = useState<SavedView[]>([])
  const moved = useRef<string | null>(null)

  useEffect(() => { setLocal(staffId ? readLocal(staffId) : []) }, [staffId])
  const keepLocal = useCallback((next: SavedView[]) => {
    setLocal(next)
    if (staffId) writeLocal(staffId, next)
  }, [staffId])

  // The one-time move up: once the server list is in, send what the browser still holds.
  useEffect(() => {
    if (!staffId || !list.isSuccess || moved.current === staffId) return
    const mine = readLocal(staffId)
    moved.current = staffId
    if (mine.length === 0) return
    const { items, unstorable } = planImport(mine)
    const drop = (rest: SavedView[]) => keepLocal(rest.filter((v) => !unstorable.includes(v.id)))
    if (items.length === 0) { drop([]); return }
    savedViewsApi.importViews(items).then(
      (result) => {
        qc.setQueryData<SavedViewsList>(savedViewsKey, (old) => (old ? { ...old, views: result.views } : old))
        drop(remainingAfter(mine, result))
      },
      () => { moved.current = null /* kept on the browser; tried again on the next load */ },
    )
  }, [staffId, list.isSuccess, qc, keepLocal])

  const serverViews = useMemo(() => (list.data?.views ?? []).map(fromServer), [list.data])
  const keys = useMemo(() => new Set((list.data?.views ?? []).flatMap((v) => (v.clientKey ? [v.clientKey] : []))), [list.data])
  const shown = useMemo(() => mergeShown(serverViews, keys, local), [serverViews, keys, local])

  const save = useCallback((v: SavedView) => {
    const clientKey = v.id
    savedViewsApi.create({ name: v.name, view: v.view, lists: v.lists, scalars: v.scalars, clientKey }).then(
      () => qc.invalidateQueries({ queryKey: savedViewsKey }),
      () => keepLocal([...local.filter((x) => x.id !== v.id), v]),
    )
  }, [qc, keepLocal, local])

  const remove = useCallback((id: string) => {
    if (local.some((x) => x.id === id)) { keepLocal(local.filter((x) => x.id !== id)); return }
    qc.setQueryData<SavedViewsList>(savedViewsKey, (old) => (old ? { ...old, views: old.views.filter((x) => x.id !== id) } : old))
    savedViewsApi.remove(id).then(() => qc.invalidateQueries({ queryKey: savedViewsKey }), () => qc.invalidateQueries({ queryKey: savedViewsKey }))
  }, [qc, keepLocal, local])

  return [shown, save, remove]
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
