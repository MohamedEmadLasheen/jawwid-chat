import { useId, useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { Field } from '@/shared/components/Field'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { useText } from '@/features/admin/copy'
import { REASON_MAX, type OccasionPerson, type PersonPatch } from './api'
import { useUpdateFamily, useUpdatePerson } from './hooks'
import { KIND_ONE, MONTHS, O } from './copy'

const asInt = (s: string): number | null => (/^\d{1,4}$/.test(s.trim()) ? Number(s.trim()) : null)

/**
 * Edits one person: birthday, joining day and the greeting switches. Only what
 * changed is sent. A student whose birth date lives in the student's details
 * (source 'enrolment', or a 409 COMM.OCCASION_BIRTH_IN_ENROLMENT) shows it read
 * only. The family switch is its own call (PATCH /occasions/families/:id).
 */
export function OccasionEditor({ person, onClose }: { person: OccasionPerson; onClose: () => void }) {
  const tx = useText()
  const { locale } = useI18n()
  const update = useUpdatePerson()
  const updateFamily = useUpdateFamily()
  const ids = useId()

  const [birthLocked, setBirthLocked] = useState(person.birth?.source === 'enrolment')
  const [month, setMonth] = useState(person.birth ? String(person.birth.month) : '')
  const [day, setDay] = useState(person.birth ? String(person.birth.day) : '')
  const [year, setYear] = useState(person.birth?.year ? String(person.birth.year) : '')
  const [joined, setJoined] = useState(person.joinedOn)
  const [optedOut, setOptedOut] = useState(person.optedOut)
  const [familyOut, setFamilyOut] = useState(person.familyOptedOut)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const hasFamily = (person.kind === 'contact' || person.kind === 'learner') && person.familyId !== null
  // The year is a staff detail: it is shown and edited for staff only.
  const showYear = person.kind === 'staff'

  const initial = {
    month: person.birth ? String(person.birth.month) : '',
    day: person.birth ? String(person.birth.day) : '',
    year: person.birth?.year ? String(person.birth.year) : '',
  }
  const birthChanged = !birthLocked && (month !== initial.month || day !== initial.day)
  const yearChanged = !birthLocked && showYear && year !== initial.year
  const joinedChanged = joined !== person.joinedOn
  const personChanged = optedOut !== person.optedOut
  const familyChanged = hasFamily && familyOut !== person.familyOptedOut
  const dirty = birthChanged || yearChanged || joinedChanged || personChanged || familyChanged
  const switchChanged = personChanged || familyChanged

  const describe = (e: unknown): string => {
    if (e instanceof ApiError) {
      if (e.code === 'COMM.OCCASION_NOT_FOUND') return tx(O.notFound)
      return e.localized(locale)
    }
    return tx(O.failed)
  }

  const save = async () => {
    const errs: Record<string, string> = {}
    const m = month === '' ? null : asInt(month)
    const d = day.trim() === '' ? null : asInt(day)
    if (!birthLocked) {
      if ((month === '') !== (day.trim() === '')) errs.birth = tx(O.pairError)
      else if (d !== null && (d < 1 || d > 31)) errs.day = tx(O.dayError)
      if (showYear && year.trim() !== '') {
        const y = asInt(year)
        if (y === null || y < 1900 || y > 2100) errs.year = tx(O.yearError)
        else if (month === '' || day.trim() === '') errs.year = tx(O.yearNeedsDate)
      }
    }
    if (joinedChanged && !/^\d{4}-\d{2}-\d{2}$/.test(joined)) errs.joined = tx(O.joinedError)
    setFieldErrors(errs)
    if (Object.keys(errs).length > 0) return
    setError(null)

    const patch: PersonPatch = {}
    if (birthChanged) {
      patch.birthMonth = m
      patch.birthDay = d
      // Clearing the date clears the year with it.
      if (m === null) patch.birthYear = null
    }
    if (yearChanged && m !== null) patch.birthYear = year.trim() === '' ? null : asInt(year)
    if (joinedChanged) patch.joinedOn = joined
    if (personChanged) patch.optedOut = optedOut
    const why = reason.trim()
    if (why && personChanged) patch.reason = why

    setSaving(true)
    try {
      if (Object.keys(patch).length > 0) await update.mutateAsync({ kind: person.kind, id: person.id, patch })
      if (familyChanged && person.familyId) {
        await updateFamily.mutateAsync({ familyId: person.familyId, optedOut: familyOut, ...(why ? { reason: why } : {}) })
      }
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'COMM.OCCASION_BIRTH_IN_ENROLMENT') {
        setBirthLocked(true)
        setMonth(initial.month)
        setDay(initial.day)
        setYear(initial.year)
      }
      setError(describe(e))
    } finally {
      setSaving(false)
    }
  }

  const sourceNote =
    person.joinedSource === 'default' ? O.joinedDefault : person.joinedSource === 'backfill' ? O.joinedBackfill : O.joinedAdmin

  return (
    <Dialog
      title={tx(O.editTitle).replace('{name}', person.name)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={saving} />
          <button type="button" className="btn btn--primary" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? tx(O.saving) : tx(O.save)}
          </button>
        </>
      }
    >
      <div className="occ-form">
        <p className="occ-kind">{tx(KIND_ONE[person.kind])}</p>

        <fieldset className="occ-group">
          <legend className="occ-group__title">{tx(O.birthTitle)}</legend>
          {birthLocked ? (
            <p className="occ-note" role="note">
              {person.birth ? <strong>{tx(MONTHS[person.birth.month - 1]!)} {person.birth.day}</strong> : null}{' '}
              {tx(O.birthInEnrolment)}
            </p>
          ) : (
            <>
              <div className="occ-row">
                <div className="field">
                  <span className="field__label" id={`${ids}-m`}>{tx(O.month)}</span>
                  <SearchableSelect className="select" value={month} onValueChange={setMonth} aria-labelledby={`${ids}-m`}>
                    <option value="">{tx(O.noMonth)}</option>
                    {MONTHS.map((mo, i) => (
                      <option key={mo.en} value={String(i + 1)}>{tx(mo)}</option>
                    ))}
                  </SearchableSelect>
                </div>
                <Field label={tx(O.day)} type="number" value={day} onChange={setDay} error={fieldErrors.day} />
              </div>
              {showYear && <Field label={tx(O.year)} type="number" value={year} onChange={setYear} error={fieldErrors.year} />}
              {fieldErrors.birth && <p className="field__error" role="alert">{fieldErrors.birth}</p>}
              {person.birth && <p className="field__hint">{tx(O.birthFromProfile)}</p>}
            </>
          )}
        </fieldset>

        <fieldset className="occ-group">
          <Field label={tx(O.joinedOn)} type="date" value={joined} onChange={setJoined} error={fieldErrors.joined} />
          <p className="field__hint">{tx(sourceNote)}</p>
        </fieldset>

        <fieldset className="occ-group">
          <legend className="occ-group__title">{tx(O.greetings)}</legend>
          <label className="cw-switch occ-switch">
            <input type="checkbox" role="switch" checked={optedOut} onChange={(e) => setOptedOut(e.target.checked)} />
            <span>{tx(O.skipPerson)}</span>
          </label>
          {hasFamily && (
            <>
              <label className="cw-switch occ-switch">
                <input type="checkbox" role="switch" checked={familyOut} onChange={(e) => setFamilyOut(e.target.checked)} />
                <span>{tx(O.skipFamily)}</span>
              </label>
              <p className="field__hint">{tx(O.skipFamilyHint)}</p>
            </>
          )}
          {switchChanged && (
            <label className="field">
              <span className="field__label">{tx(O.reason)}</span>
              <input
                className="input"
                dir="auto"
                maxLength={REASON_MAX}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
        </fieldset>

        {error && <p className="field__error" role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
