import { useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { useText } from '@/features/admin/copy'
import { birthToDate, type OccasionKind, type OccasionPerson } from './api'
import { D } from './copy'
import { useOccasionPerson, useUpdateOccasionPerson } from './hooks'
import { OccasionDatesFields, datesErrors, type OccasionDatesValue } from './OccasionDatesFields'

/** Only the super admin and managers may read or change these dates (PD-74); the server decides again. */
export function useCanEditOccasionDates(): boolean {
  const { staff } = useSession()
  return staff?.role === 'super_admin' || staff?.role === 'manager'
}

/**
 * The edit form for a person who already exists (staff, teacher, parent): fill in or change the birth and joining dates.
 * Only changed fields are sent; a field emptied is sent as null and clears the date. A student's dates are on the Student
 * Profile (the same two fields, StudentDatesDialog).
 */
export function OccasionDatesDialog({ kind, id, name, onClose }: { kind: Exclude<OccasionKind, 'learner'>; id: string; name: string; onClose: () => void }) {
  const tx = useText()
  const person = useOccasionPerson(kind, id)
  if (!person.data) {
    return (
      <Dialog title={tx(D.editTitle).replace('{name}', name)} onClose={onClose}>
        {person.isError ? <ErrorLine error={person.error} /> : <p>{tx(D.loading)}</p>}
      </Dialog>
    )
  }
  return <Form kind={kind} id={id} name={name} person={person.data} onClose={onClose} />
}

function ErrorLine({ error }: { error: unknown }) {
  const tx = useText()
  const { locale } = useI18n()
  return <p className="field__error" role="alert">{error instanceof ApiError ? error.localized(locale) : tx(D.failed)}</p>
}

function Form({ kind, id, name, person, onClose }: { kind: OccasionKind; id: string; name: string; person: OccasionPerson; onClose: () => void }) {
  const tx = useText()
  const update = useUpdateOccasionPerson(kind, id)
  const start: OccasionDatesValue = { birthDate: birthToDate(person.birth), joinedOn: person.joinedOn ?? '' }
  const [value, setValue] = useState(start)
  const [errors, setErrors] = useState<{ birthDate?: string; joinedOn?: string }>({})

  const save = () => {
    const errs = datesErrors(value, tx)
    setErrors(errs)
    if (errs.birthDate || errs.joinedOn) return
    const patch: { birthDate?: string | null; joinedOn?: string | null } = {}
    if (value.birthDate !== start.birthDate) patch.birthDate = value.birthDate === '' ? null : value.birthDate
    if (value.joinedOn !== start.joinedOn) patch.joinedOn = value.joinedOn === '' ? null : value.joinedOn
    if (Object.keys(patch).length === 0) return onClose()
    update.mutate(patch, { onSuccess: onClose })
  }

  return (
    <Dialog
      title={tx(D.editTitle).replace('{name}', name)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={update.isPending} />
          <button type="button" className="btn btn--primary" disabled={update.isPending} onClick={save}>
            {update.isPending ? tx(D.saving) : tx(D.save)}
          </button>
        </>
      }
    >
      {person.birth && person.birth.year === null && <p className="field__hint">{tx(D.birthYearMissing)}</p>}
      <OccasionDatesFields value={value} onChange={setValue} errors={errors} idPrefix="edit" />
      {update.error && <ErrorLine error={update.error} />}
    </Dialog>
  )
}
