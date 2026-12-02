import { useId, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { LoadingState } from '@/shared/components/States'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { useStaffAccounts } from '@/features/staff-accounts/hooks'
import type { Department, DepartmentMember, Position } from './api'
import { DEPARTMENT_LABEL, POSITION_LABEL, T, describeError, useCopy } from './copy'
import { useRemoveDepartmentMember, useSetDepartmentMember } from './hooks'

/**
 * The super admin places an existing supervisor account in a department, as a supervisor or a substitute. Until
 * placed a supervisor holds none of a department's pages. Accounts already in ANOTHER department are shown but
 * cannot be chosen: moving one is a separate, children-first step the database enforces. (A manager who adds a
 * supervisor to their own department needs none of this: the account is placed when it is created.)
 */
export function AddTeamMemberDialog({
  department,
  onClose,
  onDone,
}: {
  department: Department
  onClose: () => void
  onDone: (personName: string) => void
}) {
  const tx = useCopy()
  const { locale } = useI18n()
  const id = useId()
  const accounts = useStaffAccounts()
  const place = useSetDepartmentMember()
  const [staffId, setStaffId] = useState('')
  const [position, setPosition] = useState<Position>('supervisor')
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const candidates = (accounts.data?.accounts ?? []).filter(
    (a) => (a.tier === 'admin' || a.tier === 'coverage') && a.lifecycle !== 'closed' && a.lifecycle !== 'suspended' && a.departmentId !== department.id,
  )
  const save = () => {
    setTouched(true)
    if (!staffId || !reason.trim() || place.isPending) return
    place.mutate(
      { departmentId: department.id, staffId, position, reason: reason.trim() },
      { onSuccess: () => onDone(candidates.find((c) => c.staffId === staffId)?.name ?? '') },
    )
  }
  return (
    <Dialog
      title={tx(T.addTeamMemberTitle, { name: tx(DEPARTMENT_LABEL[department.kind]) })}
      onClose={() => {
        if (!place.isPending) onClose()
      }}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={place.isPending} />
          <button type="button" className="btn btn--primary" disabled={place.isPending} onClick={save}>
            {place.isPending ? tx(T.saving) : tx(T.save)}
          </button>
        </>
      }
    >
      <p className="ts-muted">{tx(T.addTeamMemberHint)}</p>
      {accounts.isLoading ? (
        <LoadingState compact />
      ) : accounts.error ? (
        <div className="banner banner--danger" role="alert">{describeError(accounts.error, locale)}</div>
      ) : candidates.length === 0 ? (
        <p className="rec-empty">{tx(T.noPlaceableAccounts)}</p>
      ) : (
        <>
          <div className="field">
            <label className="field__label" htmlFor={`${id}-who`}>{tx(T.memberPerson)}</label>
            <SearchableSelect id={`${id}-who`} className="select" value={staffId} onValueChange={(v) => setStaffId(v)} aria-invalid={touched && !staffId}>
              <option value="">{tx(T.choose)}</option>
              {candidates.map((c) => {
                const elsewhere = c.departmentId !== null
                return (
                  <option key={c.staffId} value={c.staffId} disabled={elsewhere}>
                    {elsewhere ? `${c.name} (${tx(T.inAnotherDepartment)})` : c.name}
                  </option>
                )
              })}
            </SearchableSelect>
            {touched && !staffId && <span className="field__error">{tx(T.required)}</span>}
          </div>
          <div className="field">
            <label className="field__label" htmlFor={`${id}-pos`}>{tx(T.memberPosition)}</label>
            <SearchableSelect id={`${id}-pos`} className="select" value={position} onValueChange={(v) => setPosition(v as Position)}>
              <option value="supervisor">{tx(POSITION_LABEL.supervisor!)}</option>
              <option value="backup_supervisor">{tx(POSITION_LABEL.backup_supervisor!)}</option>
            </SearchableSelect>
          </div>
        </>
      )}
      <div className="field">
        <label className="field__label" htmlFor={`${id}-reason`}>{tx(T.reason)}</label>
        <input id={`${id}-reason`} className="input" dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={touched && !reason.trim()} />
        {touched && !reason.trim() && <span className="field__error">{tx(T.required)}</span>}
      </div>
      {place.error ? <div className="banner banner--danger" role="alert">{describeError(place.error, locale)}</div> : null}
    </Dialog>
  )
}

/** Takes a supervisor out of a department. The database refuses while they still hold children. */
export function RemoveTeamMemberDialog({
  department,
  member,
  onClose,
  onDone,
}: {
  department: Department
  member: DepartmentMember
  onClose: () => void
  onDone: () => void
}) {
  const tx = useCopy()
  const { locale } = useI18n()
  const id = useId()
  const remove = useRemoveDepartmentMember()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const save = () => {
    setTouched(true)
    if (!reason.trim() || remove.isPending) return
    remove.mutate({ staffId: member.id, reason: reason.trim() }, { onSuccess: onDone })
  }
  return (
    <Dialog
      title={tx(T.removeMemberTitle, { name: member.name, department: tx(DEPARTMENT_LABEL[department.kind]) })}
      onClose={() => {
        if (!remove.isPending) onClose()
      }}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={remove.isPending} />
          <button type="button" className="btn btn--primary" disabled={remove.isPending} onClick={save}>
            {remove.isPending ? tx(T.saving) : tx(T.removeMember)}
          </button>
        </>
      }
    >
      <p className="ts-muted">{tx(T.removeMemberHint)}</p>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-reason`}>{tx(T.reason)}</label>
        <input id={`${id}-reason`} className="input" dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={touched && !reason.trim()} />
        {touched && !reason.trim() && <span className="field__error">{tx(T.required)}</span>}
      </div>
      {remove.error ? <div className="banner banner--danger" role="alert">{describeError(remove.error, locale)}</div> : null}
    </Dialog>
  )
}
