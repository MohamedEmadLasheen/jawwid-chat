import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { describeError } from '@/features/organization/copy'
import { chatApi, chatKeys, type StaffGroupPerson } from './chatApi'
import { chatCopyFor } from './copy'
import { personKey, StaffPeoplePicker, staffGroupKeys } from './StaffGroupParts'
import './family-group.css'

/**
 * "جروب جديد": a staff member names a group and picks active staff and teachers (never parents -- the candidate list
 * the server returns holds none, and the server refuses a parent whatever is sent). The creator becomes group admin.
 * Based on NewFamilyGroupDialog.
 */
export function NewStaffGroupDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const ids = { title: useId(), people: useId() }
  const qc = useQueryClient()
  const candidates = useQuery({ queryKey: staffGroupKeys.candidates, queryFn: chatApi.staffGroupCandidates })
  const [title, setTitle] = useState('')
  const [chosen, setChosen] = useState<StaffGroupPerson[]>([])
  const [touched, setTouched] = useState(false)
  const create = useMutation({
    mutationFn: () =>
      chatApi.createStaffGroup({ title: title.trim(), members: chosen.map((p) => ({ actorId: p.actorId, actorKind: p.actorKind })) }),
    onSuccess: (conv) => {
      void qc.invalidateQueries({ queryKey: chatKeys.list })
      onCreated(conv.id)
    },
  })
  const people = candidates.data ?? []

  return (
    <Dialog
      title={copy.newStaffGroup}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button
            type="button"
            className="btn btn--primary"
            disabled={create.isPending}
            onClick={() => {
              setTouched(true)
              if (!title.trim() || chosen.length === 0) return
              create.mutate()
            }}
          >
            {create.isPending ? copy.sgCreating : copy.sgCreate}
          </button>
        </>
      }
    >
      <p className="field__hint">{copy.sgHint}</p>
      <div className="field">
        <label className="field__label" htmlFor={ids.title}>{copy.sgName}</label>
        <input id={ids.title} className="input" value={title} dir="auto" maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        {touched && !title.trim() && <span className="field__error">{copy.sgNeedName}</span>}
      </div>
      <QueryBoundary
        isLoading={candidates.isLoading}
        error={candidates.error}
        onRetry={() => void candidates.refetch()}
        isEmpty={people.length === 0}
        emptyTitle={copy.addMemberNone}
      >
        <div className="field">
          <label className="field__label" htmlFor={ids.people}>{copy.sgPeople}</label>
          <StaffPeoplePicker
            id={ids.people}
            people={people}
            taken={new Set(chosen.map(personKey))}
            chosen={chosen}
            onAdd={(p) => setChosen((l) => [...l, p])}
            onRemove={(p) => setChosen((l) => l.filter((x) => personKey(x) !== personKey(p)))}
          />
          {touched && chosen.length === 0 && <span className="field__error">{copy.sgNeedMembers}</span>}
        </div>
      </QueryBoundary>
      {create.error && (
        <div className="banner banner--danger" role="alert">
          {describeError(create.error, locale)}
        </div>
      )}
    </Dialog>
  )
}
