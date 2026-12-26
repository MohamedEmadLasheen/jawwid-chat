import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { CS } from '@/features/contact-shield/copy'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { Field } from '@/shared/components/Field'
import { PageHeader } from '@/shared/components/PageHeader'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { QueryBoundary } from '@/shared/components/States'
import { useDocumentTitle } from '@/features/admin/common'
import { useText, type Bilingual } from '@/features/admin/copy'
import { AppUpdateCard } from '@/features/app-update/AppUpdateCard'
import { MONEY_LINE_KINDS, type Department, type FinanceOverview, type MoneyLine, type MoneyLineKind } from './api'
import { useAddMoneyLine, useFinanceOverview, useLockMonth, useSetBooksStart, useSetEgpRate, useUpdateMoneyLine } from './hooks'
import { ERROR_BY_CODE, F, KIND_LABEL, SOURCE_LABEL } from './copy'
import './finance-settings.css'

/** A friendly bilingual message for the finance error codes; anything else shows what the server said. */
function useErrorText() {
  const tx = useText()
  const { locale, t } = useI18n()
  return (err: unknown, override?: Bilingual): string | null => {
    if (err == null) return null
    if (!(err instanceof ApiError)) return t('common.offline')
    if (override && err.status === 409) return tx(override)
    const known = ERROR_BY_CODE[err.code]
    return known ? tx(known) : err.localized(locale)
  }
}

const fill = (s: string, vars: Record<string, string>) => Object.entries(vars).reduce((a, [k, v]) => a.replace(`{${k}}`, v), s)

/**
 * Accounts settings: the academy's internal accounting set-up, for the super
 * admin only (the route is wrapped in SuperAdminOnly; the server answers 403
 * COMM.FINANCE_FORBIDDEN regardless). Six stacked cards, one overview read.
 */
export function FinanceSettingsPage() {
  const tx = useText()
  useDocumentTitle(tx(F.title))
  const overview = useFinanceOverview()
  const errText = useErrorText()
  const data = overview.data
  return (
    <div className="page fin-page">
      <div className="page__inner">
        <PageHeader title={tx(F.title)} />
        <p className="fin-subtitle">{tx(F.subtitle)}</p>
        <p className="fin-subtitle"><Link to="/settings/contact-shield">{tx(CS.title)}</Link></p>
        <QueryBoundary
          isLoading={overview.isLoading}
          error={overview.error}
          isEmpty={!data}
          emptyTitle={errText(overview.error) ?? ''}
          onRetry={() => void overview.refetch()}
        >
          {data && (
            <div className="fin">
              <BooksStart data={data} />
              <MonthLock data={data} />
              <Rates data={data} />
              <MoneyLines data={data} />
              <Departments departments={data.departments} />
              <ApprovalLimit value={data.approvalLimit} />
            </div>
          )}
        </QueryBoundary>
        {/* The app-update notice: its own read, so it shows even when the accounts overview is unavailable. */}
        <div className="fin fin--after"><AppUpdateCard /></div>
      </div>
    </div>
  )
}

function ErrorLine({ error, override }: { error: unknown; override?: Bilingual }) {
  const errText = useErrorText()
  const msg = errText(error, override)
  return msg ? <p className="fin-error" role="alert">{msg}</p> : null
}

function BooksStart({ data }: { data: FinanceOverview }) {
  const tx = useText()
  const [date, setDate] = useState(data.booksStartDate ?? '')
  const save = useSetBooksStart()
  return (
    <section className="sheet fin-card" aria-label={tx(F.booksTitle)}>
      <h2 className="fin-card__title">{tx(F.booksTitle)}</h2>
      <p className="fin-help">{tx(F.booksHelp)}</p>
      {!data.booksStartDate && <p className="fin-muted">{tx(F.booksNotSet)}</p>}
      <form className="fin-form" onSubmit={(e) => { e.preventDefault(); if (date) save.mutate(date) }}>
        <Field label={tx(F.booksDate)} type="date" value={date} onChange={setDate} />
        <div className="fin-actions">
          <button type="submit" className="btn btn--primary" disabled={!date || save.isPending}>
            {save.isPending ? tx(F.saving) : tx(F.save)}
          </button>
        </div>
        <ErrorLine error={save.error} override={F.errBooksLocked} />
        {save.isSuccess && <p className="fin-ok" role="status">{tx(F.saved)}</p>}
      </form>
    </section>
  )
}

function MonthLock({ data }: { data: FinanceOverview }) {
  const tx = useText()
  const [month, setMonth] = useState('')
  const [confirming, setConfirming] = useState(false)
  const lock = useLockMonth()
  const already = data.lockedMonths.some((m) => m.month === month)
  return (
    <section className="sheet fin-card" aria-label={tx(F.lockTitle)}>
      <h2 className="fin-card__title">{tx(F.lockTitle)}</h2>
      <p className="fin-help">{tx(F.lockHelp)}</p>
      <h3 className="fin-muted">{tx(F.lockedList)}</h3>
      {data.lockedMonths.length === 0 ? (
        <p className="fin-muted">{tx(F.lockedNone)}</p>
      ) : (
        <ul className="fin-chips">
          {data.lockedMonths.map((m) => (
            <li key={m.month}><Badge tone="internal"><bdi>{m.month}</bdi></Badge></li>
          ))}
        </ul>
      )}
      <form className="fin-form" onSubmit={(e) => { e.preventDefault(); if (month && !already) setConfirming(true) }}>
        <Field label={tx(F.lockMonthLabel)} type="month" value={month} onChange={setMonth} error={already ? tx(F.alreadyLocked) : null} />
        <div className="fin-actions">
          <button type="submit" className="btn" disabled={!month || already}>{tx(F.lockButton)}</button>
        </div>
        {!confirming && <ErrorLine error={lock.error} />}
      </form>
      {confirming && (
        <Dialog
          title={fill(tx(F.lockConfirmTitle), { month })}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <DialogCancelButton onClick={() => setConfirming(false)} />
              <button
                type="button"
                className="btn btn--primary"
                disabled={lock.isPending}
                onClick={() => lock.mutate(month, { onSuccess: () => { setConfirming(false); setMonth('') } })}
              >
                {lock.isPending ? tx(F.saving) : tx(F.lockConfirm)}
              </button>
            </>
          }
        >
          <p>{fill(tx(F.lockConfirmBody), { month })}</p>
          <ErrorLine error={lock.error} />
        </Dialog>
      )}
    </section>
  )
}

function Rates({ data }: { data: FinanceOverview }) {
  const tx = useText()
  const { rates } = data
  const [date, setDate] = useState(rates.today)
  const [rate, setRate] = useState('')
  const [note, setNote] = useState('')
  const save = useSetEgpRate()
  const valid = /^\d+(\.\d+)?$/.test(rate.trim()) && Number(rate) > 0 && date !== ''
  const history = rates.egpHistory.slice(0, 10)
  return (
    <section className="sheet fin-card" aria-label={tx(F.ratesTitle)}>
      <h2 className="fin-card__title">{tx(F.ratesTitle)}</h2>
      <p className="fin-help">{tx(F.money)}</p>
      <p><strong>{tx(F.ratesReporting)}:</strong> <bdi>{data.reportingCurrency}</bdi></p>
      <h3 className="fin-muted">{tx(F.ratesFixed)}</h3>
      <ul className="fin-chips">
        {rates.fixed.filter((r) => r.currency !== 'USD').map((r) => (
          <li key={r.currency}><Badge tone="outline"><bdi>{r.currency}: {fill(tx(F.perUsd), { n: r.perUsd })}</bdi></Badge></li>
        ))}
      </ul>
      <h3 className="fin-muted">{tx(F.egpToday)}</h3>
      {rates.egp ? (
        <p>
          <bdi>EGP: {fill(tx(F.perUsd), { n: rates.egp.perUsd })}</bdi>{' '}
          <span className="fin-muted">({rates.egp.date}; {fill(tx(F.egpSource), { source: rates.egp.source })})</span>
        </p>
      ) : (
        <p className="fin-muted">{tx(F.egpNone)}</p>
      )}
      <form
        className="fin-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) save.mutate({ date, rate: rate.trim(), ...(note.trim() ? { note: note.trim() } : {}) }, { onSuccess: () => { setRate(''); setNote('') } })
        }}
      >
        <h3 className="fin-muted">{tx(F.overrideTitle)}</h3>
        <Field label={tx(F.overrideDate)} type="date" value={date} onChange={setDate} />
        <Field label={tx(F.overrideRate)} type="number" value={rate} onChange={setRate} />
        <Field label={tx(F.overrideNote)} value={note} onChange={setNote} />
        <div className="fin-actions">
          <button type="submit" className="btn btn--primary" disabled={!valid || save.isPending}>
            {save.isPending ? tx(F.saving) : tx(F.overrideSave)}
          </button>
        </div>
        <ErrorLine error={save.error} />
        {save.isSuccess && <p className="fin-ok" role="status">{tx(F.saved)}</p>}
      </form>
      <h3 className="fin-muted">{tx(F.historyTitle)}</h3>
      {history.length === 0 ? (
        <p className="fin-muted">{tx(F.historyNone)}</p>
      ) : (
        <div className="fin-scroll">
          <table className="fin-table">
            <thead>
              <tr>
                <th scope="col">{tx(F.colDay)}</th>
                <th scope="col">{tx(F.colRate)}</th>
                <th scope="col">{tx(F.colSource)}</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={`${h.date}:${h.at}`}>
                  <td><bdi>{h.date}</bdi></td>
                  <td><bdi>{h.perUsd}</bdi></td>
                  <td>
                    {h.source === 'manual' ? <Badge tone="gold">{tx(F.manual)}</Badge> : tx(SOURCE_LABEL[h.source])}
                    {h.note && <span className="fin-muted"> <bdi>{h.note}</bdi></span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function MoneyLines({ data }: { data: FinanceOverview }) {
  const tx = useText()
  const { locale } = useI18n()
  const update = useUpdateMoneyLine()
  const [editing, setEditing] = useState<MoneyLine | null>(null)
  const [adding, setAdding] = useState(false)
  const deptName = (key: string) => {
    const d = data.departments.find((x) => x.key === key)
    return d ? (locale === 'ar' ? d.nameAr : d.nameEn) : key
  }
  return (
    <section className="sheet fin-card" aria-label={tx(F.linesTitle)}>
      <h2 className="fin-card__title">{tx(F.linesTitle)}</h2>
      <p className="fin-help">{tx(F.linesHelp)}</p>
      <div className="fin-actions">
        <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>{tx(F.lineAdd)}</button>
      </div>
      <ErrorLine error={update.error} />
      {data.moneyLines.length === 0 ? (
        <p className="fin-muted">{tx(F.linesNone)}</p>
      ) : (
        <ul className="fin-list">
          {data.moneyLines.map((l) => {
            const name = locale === 'ar' ? l.nameAr : l.nameEn
            return (
              <li key={l.key}>
                <div className="fin-line__names">
                  <span className="fin-line__name" dir="rtl" lang="ar">{l.nameAr}</span>
                  <span className="fin-line__name" dir="ltr" lang="en">{l.nameEn}</span>
                  <span className="fin-line__meta fin-muted">
                    <span>{tx(KIND_LABEL[l.kind])}</span>
                    <span>{deptName(l.departmentKey)}</span>
                    {l.isSystem && <Badge tone="info">{tx(F.lineBuiltIn)}</Badge>}
                  </span>
                </div>
                <div className="fin-line__ctl">
                  {!l.isSystem && (
                    <label className="fin-switch">
                      <input
                        type="checkbox"
                        role="switch"
                        checked={l.isActive}
                        disabled={update.isPending}
                        aria-label={fill(tx(F.lineActiveFor), { name })}
                        onChange={(e) => update.mutate({ key: l.key, patch: { isActive: e.target.checked } })}
                      />
                      <span aria-hidden="true">{tx(F.lineActive)}</span>
                    </label>
                  )}
                  <button type="button" className="btn" aria-label={fill(tx(F.lineEditFor), { name })} onClick={() => setEditing(l)}>
                    {tx(F.lineEdit)}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {editing && <EditLineDialog key={editing.key} line={editing} onClose={() => setEditing(null)} />}
      {adding && <AddLineDialog departments={data.departments} onClose={() => setAdding(false)} />}
    </section>
  )
}

function EditLineDialog({ line, onClose }: { line: MoneyLine; onClose: () => void }) {
  const tx = useText()
  const [nameAr, setNameAr] = useState(line.nameAr)
  const [nameEn, setNameEn] = useState(line.nameEn)
  const update = useUpdateMoneyLine()
  const ok = nameAr.trim() !== '' && nameEn.trim() !== ''
  return (
    <Dialog
      title={fill(tx(F.lineEditFor), { name: line.nameEn })}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button
            type="button"
            className="btn btn--primary"
            disabled={!ok || update.isPending}
            onClick={() => update.mutate({ key: line.key, patch: { nameAr: nameAr.trim(), nameEn: nameEn.trim() } }, { onSuccess: onClose })}
          >
            {update.isPending ? tx(F.saving) : tx(F.save)}
          </button>
        </>
      }
    >
      <div className="fin-dialog">
        <Field label={tx(F.lineNameAr)} value={nameAr} onChange={setNameAr} />
        <Field label={tx(F.lineNameEn)} value={nameEn} onChange={setNameEn} />
        <ErrorLine error={update.error} />
      </div>
    </Dialog>
  )
}

function AddLineDialog({ departments, onClose }: { departments: Department[]; onClose: () => void }) {
  const tx = useText()
  const { locale } = useI18n()
  const ids = useId()
  const [key, setKey] = useState('')
  const [nameAr, setNameAr] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [kind, setKind] = useState<MoneyLineKind | ''>('')
  const [departmentKey, setDepartmentKey] = useState('')
  const [tried, setTried] = useState(false)
  const add = useAddMoneyLine()
  const complete = key.trim() !== '' && nameAr.trim() !== '' && nameEn.trim() !== '' && kind !== '' && departmentKey !== ''
  const submit = () => {
    if (kind === '' || !complete) return setTried(true)
    add.mutate({ key: key.trim(), nameAr: nameAr.trim(), nameEn: nameEn.trim(), kind, departmentKey }, { onSuccess: onClose })
  }
  return (
    <Dialog
      title={tx(F.lineAdd)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={add.isPending} onClick={submit}>
            {add.isPending ? tx(F.saving) : tx(F.save)}
          </button>
        </>
      }
    >
      <div className="fin-dialog">
        <Field label={tx(F.lineKey)} value={key} onChange={setKey} />
        <p className="fin-help">{tx(F.lineKeyHint)}</p>
        <Field label={tx(F.lineNameAr)} value={nameAr} onChange={setNameAr} />
        <Field label={tx(F.lineNameEn)} value={nameEn} onChange={setNameEn} />
        <div className="field">
          <span className="field__label" id={`${ids}-k`}>{tx(F.lineKind)}</span>
          <SearchableSelect className="select" value={kind} onValueChange={(v) => setKind(v as MoneyLineKind | '')} aria-labelledby={`${ids}-k`}>
            <option value="" />
            {MONEY_LINE_KINDS.map((k) => (
              <option key={k} value={k}>{tx(KIND_LABEL[k])}</option>
            ))}
          </SearchableSelect>
        </div>
        <div className="field">
          <span className="field__label" id={`${ids}-d`}>{tx(F.lineDepartment)}</span>
          <SearchableSelect className="select" value={departmentKey} onValueChange={setDepartmentKey} aria-labelledby={`${ids}-d`}>
            <option value="" />
            {departments.map((d) => (
              <option key={d.key} value={d.key}>{locale === 'ar' ? d.nameAr : d.nameEn}</option>
            ))}
          </SearchableSelect>
        </div>
        {tried && !complete && <p className="fin-error" role="alert">{tx(F.lineRequired)}</p>}
        <ErrorLine error={add.error} />
      </div>
    </Dialog>
  )
}

function Departments({ departments }: { departments: Department[] }) {
  const tx = useText()
  return (
    <section className="sheet fin-card" aria-label={tx(F.deptTitle)}>
      <h2 className="fin-card__title">{tx(F.deptTitle)}</h2>
      <p className="fin-help">{tx(F.deptHelp)}</p>
      <ul className="fin-list">
        {departments.map((d) => (
          <li key={d.key}>
            <div className="fin-line__names">
              <span className="fin-line__name" dir="rtl" lang="ar">{d.nameAr}</span>
              <span className="fin-line__name" dir="ltr" lang="en">{d.nameEn}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ApprovalLimit({ value }: { value: string | null }) {
  const tx = useText()
  const id = useId()
  return (
    <section className="sheet fin-card" aria-label={tx(F.limitTitle)}>
      <h2 className="fin-card__title">{tx(F.limitTitle)}</h2>
      <div className="field">
        <label className="field__label" htmlFor={id}>{tx(F.limitLabel)}</label>
        <input id={id} className="input" type="text" dir="ltr" disabled value={value ?? ''} readOnly />
      </div>
      <p className="fin-help">{tx(F.limitNote)}</p>
    </section>
  )
}
