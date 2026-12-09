import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/core/api/client'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { chatCopyFor } from './copy'

/**
 * Shift handover (owner, 2026-12-08). A primary supervisor's chats -- every group she runs and her private chats with
 * parents -- are held by a substitute until the primary takes them back or her manager ends it. No dates. Who may create
 * or end one is decided by the API (apps/api/src/org/shift-handover.service.ts): the super admin, the operations manager
 * over the primary, or the primary for her own chats.
 */
export interface ShiftHandover {
  id: string
  primaryStaffId: string
  primaryName: string
  substituteStaffId: string
  substituteName: string
  createdByName: string
  createdAt: string
}
interface Candidates {
  primaries: Array<{ id: string; name: string }>
  substitutes: Array<{ id: string; name: string }>
}

export const handoverKeys = {
  list: ['org', 'shift-handovers'] as const,
  candidates: ['org', 'shift-handovers', 'candidates'] as const,
}

const handoverApi = {
  list: () => api.get<ShiftHandover[]>('/org/shift-handovers'),
  candidates: () => api.get<Candidates>('/org/shift-handovers/candidates'),
  start: (primaryStaffId: string, substituteStaffId: string) => api.post<ShiftHandover>('/org/shift-handovers', { primaryStaffId, substituteStaffId }),
  end: (id: string) => api.post<{ ok: true }>(`/org/shift-handovers/${encodeURIComponent(id)}/end`, {}),
}

/** Who is offered the screen: supervisors and backups (their own chats), the operations manager and the super admin. */
export const takesPartInHandovers = (role: string | undefined) => role === 'admin' || role === 'coverage' || role === 'manager' || role === 'super_admin'

export function useShiftHandovers(enabled: boolean) {
  return useQuery({ queryKey: handoverKeys.list, queryFn: handoverApi.list, enabled, staleTime: 15_000 })
}

/** The banners above the chat list: who holds MY chats (with the one-click way back), and whose chats I hold. */
export function ShiftHandoverBanners() {
  const { staff } = useSession()
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const qc = useQueryClient()
  const enabled = !!staff && (staff.role === 'admin' || staff.role === 'coverage')
  const list = useShiftHandovers(enabled)
  const end = useMutation({ mutationFn: handoverApi.end, onSuccess: () => void qc.invalidateQueries({ queryKey: handoverKeys.list }) })
  if (!enabled || !staff) return null
  const rows = Array.isArray(list.data) ? list.data : []
  return (
    <>
      {rows
        .filter((h) => h.primaryStaffId === staff.id)
        .map((h) => (
          <div key={h.id} className="banner banner--info cover-banner" role="status" data-testid="handover-mine">
            <span dir="auto">{copy.handoverMine(h.substituteName)}</span>
            <button type="button" className="btn btn--sm" disabled={end.isPending} onClick={() => end.mutate(h.id)}>
              {copy.handoverTakeBack}
            </button>
          </div>
        ))}
      {rows
        .filter((h) => h.substituteStaffId === staff.id)
        .map((h) => (
          <div key={h.id} className="banner banner--info cover-banner" role="status" data-testid="handover-holding">
            <span dir="auto">{copy.handoverHolding(h.primaryName)}</span>
          </div>
        ))}
    </>
  )
}

/** The handover screen: pick the supervisor and the substitute, one button; below it, who holds whose chats, with the way back. */
export function ShiftHandoverDialog({ onClose }: { onClose: () => void }) {
  const { staff } = useSession()
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const qc = useQueryClient()
  const id = useId()
  const people = useQuery({ queryKey: handoverKeys.candidates, queryFn: handoverApi.candidates })
  const list = useShiftHandovers(true)
  const [primary, setPrimary] = useState('')
  const [substitute, setSubstitute] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: handoverKeys.list })
  const start = useMutation({
    mutationFn: () => handoverApi.start(primaryId, substitute),
    onSuccess: () => {
      void refresh()
      setSubstitute('')
    },
  })
  const end = useMutation({ mutationFn: handoverApi.end, onSuccess: () => void refresh() })

  const primaries = people.data?.primaries ?? []
  // A supervisor hands over her own chats: the only choice is herself, already chosen.
  const primaryId = primary || (primaries.length === 1 ? primaries[0]!.id : '')
  const substitutes = (people.data?.substitutes ?? []).filter((p) => p.id !== primaryId)
  const ready = !!primaryId && !!substitute && substitute !== primaryId
  const rows = (Array.isArray(list.data) ? list.data : []).filter((h) => primaries.some((p) => p.id === h.primaryStaffId))
  const error = start.error ?? end.error
  return (
    <Dialog title={copy.handoverTitle} onClose={onClose} footer={<DialogCancelButton onClick={onClose} />}>
      <p className="field__hint">{copy.handoverHint}</p>
      {primaries.length === 0 && !people.isLoading ? (
        <p className="muted">{copy.handoverNothing}</p>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            if (ready) start.mutate()
          }}
        >
          <div className="field">
            <label className="field__label" htmlFor={`${id}-p`}>{copy.handoverPrimary}</label>
            <select id={`${id}-p`} className="select" value={primaryId} onChange={(e) => setPrimary(e.target.value)} disabled={primaries.length === 1}>
              <option value="">{copy.handoverChoose}</option>
              {primaries.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field__label" htmlFor={`${id}-s`}>{copy.handoverSubstitute}</label>
            <select id={`${id}-s`} className="select" value={substitute} onChange={(e) => setSubstitute(e.target.value)}>
              <option value="">{copy.handoverChoose}</option>
              {substitutes.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn--primary" disabled={!ready || start.isPending}>
            {copy.handoverGo}
          </button>
        </form>
      )}
      {error !== null && (
        <p role="alert" className="field__error">
          {error instanceof ApiError ? error.localized(locale) : copy.actionFailed}
        </p>
      )}
      <h3 className="dp-section__title">{copy.handoverNow}</h3>
      {rows.length === 0 ? (
        <p className="muted">{copy.handoverNone}</p>
      ) : (
        <ul className="cw-members" data-testid="handover-list">
          {rows.map((h) => (
            <li key={h.id} className="cw-member">
              <span className="cw-member__name" dir="auto">{copy.handoverLine(h.substituteName, h.primaryName)}</span>
              <button type="button" className="btn btn--sm" disabled={end.isPending} onClick={() => end.mutate(h.id)}>
                {h.primaryStaffId === staff?.id ? copy.handoverTakeBack : copy.handoverEnd}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
