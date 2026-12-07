import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/core/api/client'
import { useI18n } from '@/core/i18n/I18nProvider'
import { chatCopyFor } from './copy'

/** Mirrors apps/api/src/org/group-substitution.service.ts (PD-61). Who may set it up is decided there. */
export interface GroupSubstitution {
  id: string
  conversationId: string
  mainStaffId: string
  mainName: string
  substituteStaffId: string
  substituteName: string
  startsAt: string
  endsAt: string
  reason: string
  state: 'scheduled' | 'active' | 'ended' | 'expired'
}
interface Candidates {
  supervisors: Array<{ id: string; name: string }>
  substitutes: Array<{ id: string; name: string }>
}

const key = (conversationId: string) => ['org', 'group-substitutions', conversationId] as const

/** `datetime-local` value (the browser's local time) to an ISO instant. */
const toIso = (local: string) => new Date(local).toISOString()

/**
 * A substitute supervisor writes in this group as the covered supervisor, between two dates. The parent sees the covered
 * supervisor's name and photo only; an admin sees who really sent each message. Offered to the super admin and managers.
 */
export function SubstituteSender({ conversationId }: { conversationId: string }) {
  const { locale, dateTime } = useI18n()
  const copy = chatCopyFor(locale)
  const qc = useQueryClient()
  const id = useId()
  const list = useQuery({
    queryKey: key(conversationId),
    queryFn: () => api.get<GroupSubstitution[]>(`/org/group-substitutions?conversationId=${encodeURIComponent(conversationId)}`),
  })
  const people = useQuery({
    queryKey: [...key(conversationId), 'candidates'],
    queryFn: () => api.get<Candidates>(`/org/group-substitutions/candidates?conversationId=${encodeURIComponent(conversationId)}`),
  })
  const [open, setOpen] = useState(false)
  const [substitute, setSubstitute] = useState('')
  const [main, setMain] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: key(conversationId) })
  const add = useMutation({
    mutationFn: () =>
      api.post('/org/group-substitutions', {
        conversationId,
        mainStaffId: main,
        substituteStaffId: substitute,
        startsAt: toIso(from),
        endsAt: toIso(to),
        reason,
      }),
    onSuccess: () => {
      void refresh()
      setOpen(false)
      setSubstitute('')
      setMain('')
      setFrom('')
      setTo('')
      setReason('')
    },
  })
  const end = useMutation({ mutationFn: (sid: string) => api.post(`/org/group-substitutions/${sid}/end`, {}), onSuccess: () => void refresh() })

  // Refused for this viewer (not a super admin or this group's manager): nothing to show.
  if (list.isError || people.isError) return null
  if (list.isLoading) return null
  const rows = (list.data ?? []).filter((r) => r.state !== 'ended')
  const ready = !!substitute && !!main && !!from && !!to && reason.trim().length > 0 && substitute !== main

  return (
    <section className="dp-section" aria-labelledby={`${id}-h`}>
      <div className="cw-info__members-head">
        <h3 className="dp-section__title" id={`${id}-h`}>{copy.substitutes}</h3>
        <button type="button" className="btn btn--sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {copy.substituteAdd}
        </button>
      </div>
      <p className="muted">{copy.substitutesHint}</p>
      {rows.length === 0 && !open && <p className="muted">{copy.substituteNone}</p>}
      <ul className="cw-members">
        {rows.map((r) => (
          <li key={r.id} className="cw-member">
            <span className="cw-member__name">
              <span dir="auto">{r.substituteName}</span>
              <span className="cw-member__note">
                {copy.substituteFor} {r.mainName}
                {copy.listSeparator}
                {dateTime(r.startsAt)} – {dateTime(r.endsAt)}
                {copy.listSeparator}
                {copy.substituteState[r.state]}
              </span>
            </span>
            <button type="button" className="btn btn--sm" onClick={() => end.mutate(r.id)} disabled={end.isPending}>
              {copy.substituteEnd}
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            if (ready) add.mutate()
          }}
        >
          <label htmlFor={`${id}-s`}>{copy.substituteWho}</label>
          <select id={`${id}-s`} value={substitute} onChange={(e) => setSubstitute(e.target.value)}>
            <option value="">{copy.substituteChoose}</option>
            {(people.data?.substitutes ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <label htmlFor={`${id}-m`}>{copy.substituteFor}</label>
          <select id={`${id}-m`} value={main} onChange={(e) => setMain(e.target.value)}>
            <option value="">{copy.substituteChoose}</option>
            {(people.data?.supervisors ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <label htmlFor={`${id}-f`}>{copy.substituteFrom}</label>
          <input id={`${id}-f`} type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} />
          <label htmlFor={`${id}-t`}>{copy.substituteTo}</label>
          <input id={`${id}-t`} type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} />
          <label htmlFor={`${id}-r`}>{copy.substituteReason}</label>
          <input id={`${id}-r`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          {add.isError && <p role="alert" className="field-error">{add.error instanceof Error ? add.error.message : ''}</p>}
          <button type="submit" className="btn btn--primary btn--sm" disabled={!ready || add.isPending}>
            {copy.substituteAdd}
          </button>
        </form>
      )}
    </section>
  )
}
