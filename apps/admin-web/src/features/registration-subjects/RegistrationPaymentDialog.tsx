import { useEffect, useId, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { formatMoney } from '@/features/instalments/copy'
import { minorDigits, toMinor } from '@/features/profiles/copy'
import { describeOpsError } from '@/features/teachers/opsCopy'
import { trialKeys, trialsApi, type NewStudentDto, type RegistrationPaymentLine } from '@/features/trials/api'
import { RS, useRs } from './copy'
import './subjects-editor.css'

const fold = (n: string) => n.trim().replace(/\s+/g, ' ').toLowerCase()
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

interface Row {
  key: string
  subjectId: string | null
  label: string
  lessons: number | null
  priceMinor: number
  paidMinor: number
}

/**
 * PD-97 (registration): the money of a student registered in several subjects. One payment for all (split across the packages so
 * each package shows what was paid for it, a partial payment included) or each subject on its own. The server records one payment
 * per package and has the last word on every amount.
 */
export function RegistrationPaymentDialog({ s, childIndex, learnerId, onClose }: { s: NewStudentDto; childIndex: number; learnerId: string; onClose: () => void }) {
  const { locale } = useI18n()
  const t = useRs()
  const uid = useId()
  const qc = useQueryClient()
  const currency = s.payment.currency
  const digits = minorDigits(currency)
  const money = (minor: number) => formatMoney(minor, currency, locale)
  const child = s.children[childIndex]!
  const subjects = useQuery({ queryKey: ['reg-subjects', learnerId], queryFn: () => trialsApi.learnerSubjects(learnerId) })
  const standing = useQuery({ queryKey: ['reg-payment', learnerId], queryFn: () => trialsApi.registrationPayment(learnerId) })

  const rows: Row[] = useMemo(() => {
    const live = standing.data?.lines ?? []
    const formLines = [
      { name: child.course, lessons: null as number | null, price: child.packagePrice, primary: true },
      ...(child.subjects ?? []).map((x) => ({ name: x.course, lessons: x.lessons, price: x.packagePrice, primary: false })),
    ]
    return formLines.map((f, i) => {
      const subjectId = f.primary ? null : (subjects.data ?? []).find((x) => !x.isPrimary && x.course && fold(x.course.name) === fold(f.name))?.id ?? null
      const existing = live.find((l) => l.subjectId === subjectId)
      return {
        key: String(i),
        subjectId,
        label: f.primary ? `${t(RS.firstPackage)} · ${f.name}` : f.name,
        lessons: f.lessons,
        priceMinor: existing?.priceMinor ?? Math.round(f.price * 10 ** digits),
        paidMinor: existing?.paidMinor ?? 0,
      }
    })
  }, [child, standing.data, subjects.data, digits, t])

  const [mode, setMode] = useState<'together' | 'separate'>('together')
  const [total, setTotal] = useState('')
  const [parts, setParts] = useState<Record<string, string>>({})
  const [paidOn, setPaidOn] = useState(cairoToday)
  const [reference, setReference] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [done, setDone] = useState<RegistrationPaymentLine[] | null>(null)

  const owed = (r: Row) => Math.max(0, r.priceMinor - r.paidMinor)
  const totalMinor = toMinor(total, currency)
  // "Fill in order": the money goes to the first package until it is covered, then the next.
  useEffect(() => {
    if (mode !== 'together' || totalMinor === null) return
    let left = totalMinor
    const next: Record<string, string> = {}
    for (const r of rows) {
      const a = Math.min(left, owed(r))
      left -= a
      next[r.key] = a > 0 ? (a / 10 ** digits).toFixed(digits) : ''
    }
    setParts(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the typed total or the rows change
  }, [total, mode, rows.length, standing.data])
  const partMinor = (r: Row) => toMinor(parts[r.key] ?? '', currency) ?? 0
  const sum = rows.reduce((n, r) => n + partMinor(r), 0)
  const priced = rows.every((r) => r.priceMinor > 0)

  const post = async (use: Row[], amount: number, alloc: Array<{ subjectId: string | null; amountMinor: number }>, key: string) => {
    setPending(key)
    setError(null)
    try {
      const r = await trialsApi.recordRegistrationPayment(learnerId, {
        method: 'bank_transfer',
        paidOn,
        ...(reference.trim() ? { reference: reference.trim() } : {}),
        currency,
        totalMinor: amount,
        lines: use.map((u) => ({ subjectId: u.subjectId, priceMinor: u.priceMinor, ...(u.lessons ? { lessons: u.lessons } : {}) })),
        allocations: alloc,
      })
      setDone(r.lines)
      // What was typed is now recorded: start the next payment from the new standing (the table shows what is still owed).
      setTotal('')
      setParts({})
      setReference('')
      void qc.invalidateQueries({ queryKey: ['reg-payment', learnerId] })
      void qc.invalidateQueries({ queryKey: trialKeys.newStudents })
      setPending(null)
    } catch (err) {
      setError(err)
      setPending(null)
    }
  }

  const saveTogether = () => {
    const use = rows.filter((r) => owed(r) > 0)
    if (totalMinor === null || sum !== totalMinor || use.length === 0) return
    void post(use, totalMinor, use.map((r) => ({ subjectId: r.subjectId, amountMinor: partMinor(r) })), 'all')
  }
  const saveOne = (r: Row) => {
    const a = partMinor(r)
    if (a < 1) return
    void post([r], a, [{ subjectId: r.subjectId, amountMinor: a }], r.key)
  }
  const ready = rows.length > 0 && !standing.isLoading && !subjects.isLoading
  const state = (r: Row) => (r.paidMinor >= r.priceMinor && r.priceMinor > 0 ? t(RS.paidFull) : r.paidMinor > 0 ? t(RS.partial) : t(RS.unpaid))

  return (
    <Dialog
      title={`${t(RS.payTitle)} — ${child.name}`}
      onClose={onClose}
      variant="sheet"
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          {mode === 'together' && (
            <button type="button" className="btn btn--primary" disabled={!!pending || totalMinor === null || sum !== totalMinor || !priced} onClick={saveTogether}>
              {pending ? t(RS.saving) : t(RS.save)}
            </button>
          )}
        </>
      }
    >
      <p className="field__hint">{t(RS.payHint)}</p>
      <div className="rs-modes" role="radiogroup" aria-label={t(RS.payTitle)}>
        {(['together', 'separate'] as const).map((m) => (
          <label className="checkbox" key={m}>
            <input type="radio" name={`${uid}-mode`} checked={mode === m} onChange={() => setMode(m)} />
            <span>{t(m === 'together' ? RS.together : RS.separate)}</span>
          </label>
        ))}
      </div>
      <div className="rs__row">
        <div className="field">
          <label className="field__label" htmlFor={`${uid}-on`}>{t(RS.paidOn)}</label>
          <input id={`${uid}-on`} className="input" type="date" dir="ltr" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor={`${uid}-ref`}>{t(RS.reference)}</label>
          <input id={`${uid}-ref`} className="input" dir="auto" value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
        {mode === 'together' && (
          <div className="field">
            <label className="field__label" htmlFor={`${uid}-total`}>{t(RS.totalReceived)} ({currency})</label>
            <input id={`${uid}-total`} className="input" inputMode="decimal" dir="ltr" value={total} onChange={(e) => setTotal(e.target.value)} />
          </div>
        )}
      </div>
      <div className="rs-table-wrap">
      <table className="rs-table" aria-label={t(RS.split)}>
        <thead>
          <tr>
            <th scope="col">{t(RS.subject)}</th>
            <th scope="col">{t(RS.price)}</th>
            <th scope="col">{t(RS.paidSoFar)}</th>
            <th scope="col">{t(RS.owed)}</th>
            <th scope="col">{t(RS.thisPayment)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} data-testid={`pay-row-${r.key}`}>
              <th scope="row" dir="auto">{r.label}<br /><span className="field__hint">{state(r)}</span></th>
              <td dir="ltr" data-label={t(RS.price)}>{money(r.priceMinor)}</td>
              <td dir="ltr" data-label={t(RS.paidSoFar)}>{money(r.paidMinor)}</td>
              <td dir="ltr" data-label={t(RS.owed)}>{money(owed(r))}</td>
              <td data-label={t(RS.thisPayment)}>
                {owed(r) === 0 ? (
                  <span className="field__hint">{t(RS.nothingOwed)}</span>
                ) : (
                  <div className="rs__slot">
                    <input
                      className="input"
                      inputMode="decimal"
                      dir="ltr"
                      aria-label={`${t(RS.thisPayment)}: ${r.label}`}
                      value={parts[r.key] ?? ''}
                      onChange={(e) => setParts((p) => ({ ...p, [r.key]: e.target.value }))}
                    />
                    {mode === 'separate' && (
                      <button type="button" className="btn btn--sm btn--primary" disabled={!!pending || partMinor(r) < 1 || !r.priceMinor} onClick={() => saveOne(r)}>
                        {pending === r.key ? t(RS.saving) : t(RS.save)}
                      </button>
                    )}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{t(RS.total)}</th>
            <td dir="ltr">{money(rows.reduce((n, r) => n + r.priceMinor, 0))}</td>
            <td dir="ltr">{money(rows.reduce((n, r) => n + r.paidMinor, 0))}</td>
            <td dir="ltr">{money(rows.reduce((n, r) => n + owed(r), 0))}</td>
            <td dir="ltr">{mode === 'together' ? money(sum) : ''}</td>
          </tr>
        </tfoot>
      </table>
      </div>
      {mode === 'together' && totalMinor !== null && sum !== totalMinor && <p className="field__error" role="alert">{t(RS.splitOff)}</p>}
      {!ready && <p className="field__hint">…</p>}
      {done && <p className="banner banner--ok" role="status">{t(RS.saved)}</p>}
      {error ? <p className="banner banner--danger" role="alert">{describeOpsError(error, locale)}</p> : null}
    </Dialog>
  )
}
