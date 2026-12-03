import { useId, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { LoadingState } from '@/shared/components/States'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { useStaffAccounts } from '@/features/staff-accounts/hooks'
import type { Department, DepartmentKind } from './api'
import { DEPARTMENT_LABEL, T, describeError, useCopy } from './copy'
import { useSetDepartmentManager } from './hooks'

/** The tiers' account states that can hold the seat: a not-yet-set-up account is fine, the database checks the staff row is live. */
const ELIGIBLE_STATUS = new Set(['active', 'provisioned'])

/**
 * The super admin names or changes a department's manager. Offered the staff
 * accounts of the Manager tier; one who already runs ANOTHER department is shown
 * but cannot be chosen (a manager runs one department, a database rule). The
 * server and the database decide again: super admin only, a reason, an audit
 * entry. Once the account is the department's manager it holds the legacy
 * manager bundle for that department, which includes creating staff accounts.
 *
 * With `department` null the dialog CREATES the department of that `kind` (it has
 * no record yet) and names its manager in the same request: the API's upsert
 * creates the row when the kind is new. The name is editable, Arabic by default.
 * The request always carries a manager, so it can never clear one.
 */
export function AssignManagerDialog({
  kind,
  department,
  departments,
  onClose,
  onDone,
}: {
  kind: DepartmentKind
  /** The department to change, or null to create the one of this kind. */
  department: Department | null
  departments: Department[]
  onClose: () => void
  onDone: (managerName: string, departmentName?: string) => void
}) {
  const tx = useCopy()
  const { locale } = useI18n()
  const id = useId()
  const accounts = useStaffAccounts()
  const assign = useSetDepartmentManager()
  const creating = department === null
  const [displayName, setDisplayName] = useState(kind === 'general' ? '' : DEPARTMENT_LABEL[kind].ar)
  const [managerId, setManagerId] = useState('')
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)

  const runsElsewhere = new Set(
    departments.filter((d) => d.id !== department?.id && d.manager).map((d) => d.manager!.id),
  )
  const candidates = (accounts.data?.accounts ?? []).filter(
    (a) => a.tier === 'manager' && ELIGIBLE_STATUS.has(a.status) && a.staffId !== department?.manager?.id,
  )
  const name = kind === 'general' ? (department?.displayName ?? tx(T.newDepartment)) : tx(DEPARTMENT_LABEL[kind])

  const save = () => {
    setTouched(true)
    if (!managerId || !reason.trim() || (creating && !displayName.trim()) || assign.isPending) return
    assign.mutate(
      {
        kind,
        displayName: creating ? displayName.trim() : department.displayName,
        managerId,
        reason: reason.trim(),
        ...(kind === 'general' && department ? { departmentId: department.id } : {}),
      },
      { onSuccess: () => onDone(candidates.find((c) => c.staffId === managerId)?.name ?? '', creating ? displayName.trim() : department.displayName) },
    )
  }

  return (
    <Dialog
      title={tx(creating ? T.createDepartmentTitle : T.assignManagerTitle, { name })}
      onClose={() => {
        if (!assign.isPending) onClose()
      }}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={assign.isPending} />
          <button type="button" className="btn btn--primary" disabled={assign.isPending} onClick={save}>
            {assign.isPending ? tx(T.saving) : tx(T.save)}
          </button>
        </>
      }
    >
      <p className="ts-muted">{tx(T.assignManagerHint)}</p>
      {creating && (
        <div className="field">
          <label className="field__label" htmlFor={`${id}-name`}>{tx(T.departmentName)}</label>
          <input
            id={`${id}-name`}
            className="input"
            dir="auto"
            maxLength={120}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            aria-invalid={touched && !displayName.trim()}
          />
          {touched && !displayName.trim() && <span className="field__error">{tx(T.required)}</span>}
        </div>
      )}
      {department?.manager && (
        <p>
          {tx(T.manager)}: <strong dir="auto">{department.manager.name}</strong>
        </p>
      )}
      {accounts.isLoading ? (
        <LoadingState compact />
      ) : accounts.error ? (
        <div className="banner banner--danger" role="alert">{describeError(accounts.error, locale)}</div>
      ) : candidates.length === 0 ? (
        <p className="rec-empty">{tx(T.noEligibleManagers)}</p>
      ) : (
        <div className="field">
          <label className="field__label" htmlFor={`${id}-mgr`}>{tx(T.newManager)}</label>
          <SearchableSelect
            id={`${id}-mgr`}
            className="select"
            value={managerId}
            onValueChange={(v) => setManagerId(v)}
            aria-invalid={touched && !managerId}
          >
            <option value="">{tx(T.choose)}</option>
            {candidates.map((c) => {
              const busy = runsElsewhere.has(c.staffId)
              const tag = busy ? tx(T.managesAnother) : c.setupPending ? tx(T.setupPendingTag) : ''
              return (
                <option key={c.staffId} value={c.staffId} disabled={busy}>
                  {tag ? `${c.name} (${tag})` : c.name}
                </option>
              )
            })}
          </SearchableSelect>
          {touched && !managerId && <span className="field__error">{tx(T.required)}</span>}
        </div>
      )}
      <div className="field">
        <label className="field__label" htmlFor={`${id}-reason`}>{tx(T.reason)}</label>
        <input
          id={`${id}-reason`}
          className="input"
          dir="auto"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={touched && !reason.trim()}
        />
        {touched && !reason.trim() && <span className="field__error">{tx(T.required)}</span>}
      </div>
      {assign.error ? <div className="banner banner--danger" role="alert">{describeError(assign.error, locale)}</div> : null}
    </Dialog>
  )
}
