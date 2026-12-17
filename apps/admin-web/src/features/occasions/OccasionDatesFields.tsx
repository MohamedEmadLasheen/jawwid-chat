import { useText } from '@/features/admin/copy'
import { Field } from '@/shared/components/Field'
import { D } from './copy'

export interface OccasionDatesValue {
  birthDate: string
  joinedOn: string
}

export const NO_DATES: OccasionDatesValue = { birthDate: '', joinedOn: '' }

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The day on the academy's calendar today is what a date may not pass; the browser's own day is close enough for a hint. */
const todayIso = () => new Date().toISOString().slice(0, 10)

/** Per-field errors for the two optional dates ('' = not entered = fine). */
export function datesErrors(v: OccasionDatesValue, tx: ReturnType<typeof useText>): { birthDate?: string; joinedOn?: string } {
  const out: { birthDate?: string; joinedOn?: string } = {}
  for (const k of ['birthDate', 'joinedOn'] as const) {
    if (v[k] === '') continue
    if (!DAY.test(v[k]) || v[k] < '1900-01-01') out[k] = tx(D.invalidError)
    else if (v[k] > todayIso()) out[k] = tx(D.futureError)
  }
  return out
}

/** What to send with a new person: only the dates that were entered. */
export function datesBody(v: OccasionDatesValue): { birthDate?: string; joinedOn?: string } {
  return { ...(v.birthDate ? { birthDate: v.birthDate } : {}), ...(v.joinedOn ? { joinedOn: v.joinedOn } : {}) }
}

/**
 * "تاريخ الميلاد" and "تاريخ الانضمام": the two optional dates on the add-person and edit forms of every kind of person
 * (staff, teacher, parent, student). Controlled; the parent form validates with `datesErrors`.
 */
export function OccasionDatesFields({
  value,
  onChange,
  errors,
  idPrefix,
}: {
  value: OccasionDatesValue
  onChange: (v: OccasionDatesValue) => void
  errors?: { birthDate?: string; joinedOn?: string }
  idPrefix?: string
}) {
  const tx = useText()
  return (
    <div className="occ-dates" data-testid={idPrefix ? `${idPrefix}-dates` : undefined}>
      <Field label={tx(D.birthDate)} type="date" value={value.birthDate} onChange={(v) => onChange({ ...value, birthDate: v })} error={errors?.birthDate} />
      <Field label={tx(D.joinedOn)} type="date" value={value.joinedOn} onChange={(v) => onChange({ ...value, joinedOn: v })} error={errors?.joinedOn} />
      <p className="field__hint">{tx(D.hint)}</p>
    </div>
  )
}
