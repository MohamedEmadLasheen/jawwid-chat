import { useId, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { isoToAcademyWallClock } from '@/core/time/academyTime'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import type { StudentProfile } from './api'
import { P, describeError, useCopy } from './copy'
import { useSetStudentDates } from './hooks'

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Staff: set or clear the day a student joined Jawwid and their date of birth. Only changed fields are sent. */
export function StudentDatesDialog({ s, onClose }: { s: StudentProfile; onClose: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const save = useSetStudentDates(s.id)
  const ids = useId()
  const today = isoToAcademyWallClock(new Date().toISOString()).date
  const startJoined = s.joinedOn ?? ''
  const startBirth = s.birthDate ?? ''
  const [joined, setJoined] = useState(startJoined)
  const [birth, setBirth] = useState(startBirth)
  const [errors, setErrors] = useState<{ joined?: string; birth?: string }>({})

  const submit = () => {
    const errs: { joined?: string; birth?: string } = {}
    if (joined !== '' && (!DAY.test(joined) || joined > today)) errs.joined = tx(P.joinedFuture)
    if (birth !== '' && (!DAY.test(birth) || birth > today)) errs.birth = tx(P.birthFuture)
    setErrors(errs)
    if (errs.joined || errs.birth) return
    const body: { birthDate?: string | null; joinedOn?: string | null } = {}
    if (joined !== startJoined) body.joinedOn = joined === '' ? null : joined
    if (birth !== startBirth) body.birthDate = birth === '' ? null : birth
    if (Object.keys(body).length === 0) return onClose()
    save.mutate(body, { onSuccess: onClose })
  }

  const row = (key: 'joined' | 'birth', label: string, value: string, set: (v: string) => void) => {
    const id = `${ids}-${key}`
    const err = errors[key]
    return (
      <div className="field">
        <label className="field__label" htmlFor={id}>
          {label}
        </label>
        <div className="sd-row">
          <input
            id={id}
            className="input"
            type="date"
            dir="ltr"
            value={value}
            max={today}
            aria-invalid={err ? true : undefined}
            aria-describedby={err ? `${id}-err` : undefined}
            onChange={(e) => set(e.target.value)}
          />
          <button type="button" className="btn" disabled={value === ''} aria-label={`${tx(P.clearDate)}: ${label}`} onClick={() => set('')}>
            {tx(P.clearDate)}
          </button>
        </div>
        {err && (
          <p id={`${id}-err`} className="field__error" role="alert">
            {err}
          </p>
        )}
      </div>
    )
  }

  return (
    <Dialog
      title={tx(P.editDatesTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={save.isPending} onClick={submit}>
            {save.isPending ? tx(P.saving) : tx(P.save)}
          </button>
        </>
      }
    >
      {save.error && (
        <div className="banner banner--danger" role="alert">
          {describeError(save.error, locale)}
        </div>
      )}
      {row('joined', tx(P.joinedOn), joined, setJoined)}
      {row('birth', tx(P.birthDate), birth, setBirth)}
    </Dialog>
  )
}
