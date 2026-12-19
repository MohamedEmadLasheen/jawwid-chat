import { useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { PageHeader } from '@/shared/components/PageHeader'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { LoadingState, QueryBoundary } from '@/shared/components/States'
import { Money } from '@/features/payments/Money'
import { ErrorLine } from '@/features/money-out/Forms'
import type { DepartmentFigures, MonthResult, TotalFigures } from './api'
import { R, useCopy } from './copy'
import { centsToText, currentMonth, inCurrency, parseSalary } from './format'
import { useCloseMonth, useMonthResult, useMonthResultAccess, useSaveSalary } from './hooks'
import './month-result.css'

type Cur = 'USD' | 'EGP'

/** A signed amount: a loss carries a minus sign and the word, never only a colour. */
function Signed({ cents, cur, rate }: { cents: number; cur: Cur; rate: number | null }) {
  const tx = useCopy()
  const neg = cents < 0
  return (
    <span className={neg ? 'mr-neg' : undefined}>
      <Money amountMinor={inCurrency(cents, cur, rate)} currency={cur} />
      {neg && <span className="mr-tag">{tx(R.loss)}</span>}
    </span>
  )
}

function Amount({ cents, cur, rate }: { cents: number; cur: Cur; rate: number | null }) {
  return <Money amountMinor={inCurrency(cents, cur, rate)} currency={cur} />
}

function SalaryDialog({ month, dept, name, onClose }: { month: string; dept: DepartmentFigures; name: string; onClose: () => void }) {
  const tx = useCopy()
  const save = useSaveSalary()
  const [value, setValue] = useState(centsToText(dept.salariesUsd))
  const parsed = parseSalary(value)
  return (
    <Dialog
      title={tx(R.editFor, { name })}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={!parsed || save.isPending} onClick={() => parsed && save.mutate({ month, department: dept.key, amount: parsed }, { onSuccess: onClose })}>
            {save.isPending ? tx(R.saving) : tx(R.save)}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor="mr-salary">
          {tx(R.salaryAmount)}
        </label>
        <input id="mr-salary" className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
        <span className="field__hint">{parsed ? tx(R.salaryHint) : tx(R.salaryBad)}</span>
      </div>
      <ErrorLine error={save.error} />
    </Dialog>
  )
}

function CloseDialog({ month, onClose }: { month: string; onClose: () => void }) {
  const tx = useCopy()
  const close = useCloseMonth()
  const [step, setStep] = useState<1 | 2>(1)
  const m = <bdi dir="ltr">{month}</bdi>
  const text = (pair: { en: string; ar: string }) => {
    const [a, b] = tx(pair, { month: '\u0000' }).split('\u0000')
    return (
      <>
        {a}
        {m}
        {b}
      </>
    )
  }
  return (
    <Dialog
      title={tx(step === 1 ? R.close1Title : R.close2Title)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={close.isPending} />
          {step === 1 ? (
            <button type="button" className="btn btn--primary" onClick={() => setStep(2)}>
              {tx(R.next)}
            </button>
          ) : (
            <button type="button" className="btn btn--danger" disabled={close.isPending} onClick={() => close.mutate(month, { onSuccess: onClose })}>
              {close.isPending ? tx(R.closing) : tx(R.closeFinal)}
            </button>
          )}
        </>
      }
    >
      <p className="mr-warn" role="alert">
        {text(step === 1 ? R.close1Body : R.close2Body)}
      </p>
      <ErrorLine error={close.error} />
    </Dialog>
  )
}

function Lines({ f, cur, rate, onEdit, editLabel }: { f: TotalFigures; cur: Cur; rate: number | null; onEdit?: () => void; editLabel?: string }) {
  const tx = useCopy()
  const rows: Array<[string, React.ReactNode]> = [
    [tx(R.moneyIn), <Amount key="in" cents={f.moneyInUsd} cur={cur} rate={rate} />],
    [tx(R.ads), <Amount key="ads" cents={f.adsUsd} cur={cur} rate={rate} />],
    [tx(R.tools), <Amount key="tools" cents={f.toolsUsd} cur={cur} rate={rate} />],
    [tx(R.other), <Amount key="other" cents={f.otherUsd} cur={cur} rate={rate} />],
    [
      tx(f.salariesFromApproved ? R.salariesApproved : R.salaries),
      <span key="sal" className="mr-salary">
        <Amount cents={f.salariesUsd} cur={cur} rate={rate} />
        {onEdit && !f.salariesFromApproved && (
          <button type="button" className="btn" aria-label={editLabel} onClick={onEdit}>
            {tx(R.edit)}
          </button>
        )}
      </span>,
    ],
    [tx(R.moneyOut), <Amount key="out" cents={f.outUsd} cur={cur} rate={rate} />],
    [tx(R.result), <Signed key="res" cents={f.resultUsd} cur={cur} rate={rate} />],
  ]
  return (
    <dl className="mr-lines">
      {rows.map(([k, v], i) => (
        <div key={i} className={i === rows.length - 1 ? 'mr-line mr-line--result' : 'mr-line'}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function Ready({ data, cur, canManage, onClose }: { data: MonthResult; cur: Cur; canManage: boolean; onClose: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const rate = data.egpPerUsd
  const [editing, setEditing] = useState<DepartmentFigures | null>(null)
  const total = data.total
  const split = data.moneyInSplit
  const cost = data.costPerStudent
  const canEdit = canManage && !data.locked
  const nameOf = (d: DepartmentFigures) => (locale === 'ar' ? d.nameAr : d.nameEn)
  return (
    <>
      {data.locked && (
        <p className="mr-locked" role="status" data-testid="locked-badge">
          <Badge tone="ok">{tx(R.locked)}</Badge>{' '}
          {tx(R.lockedOn, { date: '\u0000' }).split('\u0000')[0]}
          <bdi dir="ltr">{(data.lockedAt ?? '').slice(0, 10)}</bdi>
          {tx(R.lockedOn, { date: '\u0000' }).split('\u0000')[1]}
        </p>
      )}
      {total && (
        <section className="mr-cards" aria-label={tx(R.total)}>
          <div className="mr-card" data-testid="card-in">
            <h2 className="mr-card__t">{tx(R.moneyIn)}</h2>
            <strong className="mr-card__n"><Amount cents={total.moneyInUsd} cur={cur} rate={rate} /></strong>
            {split && (
              <dl className="mr-split">
                <div><dt>{tx(R.sales)}</dt><dd><Amount cents={split.salesUsd} cur={cur} rate={rate} /></dd></div>
                <div><dt>{tx(R.operations)}</dt><dd><Amount cents={split.operationsUsd} cur={cur} rate={rate} /></dd></div>
              </dl>
            )}
          </div>
          <div className="mr-card" data-testid="card-out">
            <h2 className="mr-card__t">{tx(R.moneyOut)}</h2>
            <strong className="mr-card__n"><Amount cents={total.outUsd} cur={cur} rate={rate} /></strong>
          </div>
          <div className="mr-card" data-testid="card-result">
            <h2 className="mr-card__t">{tx(R.result)}</h2>
            <strong className="mr-card__n"><Signed cents={total.resultUsd} cur={cur} rate={rate} /></strong>
          </div>
        </section>
      )}

      <h2 className="mr-h">{tx(R.departments)}</h2>
      <div className="mr-depts">
        {data.departments.map((d) => (
          <section key={d.key} className="mr-card" aria-label={nameOf(d)} data-testid={`dept-${d.key}`}>
            <h3 className="mr-card__t">{nameOf(d)}</h3>
            <Lines f={d} cur={cur} rate={rate} onEdit={canEdit ? () => setEditing(d) : undefined} editLabel={tx(R.editFor, { name: nameOf(d) })} />
          </section>
        ))}
        {total && (
          <section className="mr-card mr-card--total" aria-label={tx(R.total)} data-testid="dept-total">
            <h3 className="mr-card__t">{tx(R.total)}</h3>
            <Lines f={total} cur={cur} rate={rate} />
          </section>
        )}
      </div>
      {canManage && data.locked && <p className="mr-hint">{tx(R.lockedNoEdit)}</p>}

      {cost && (
        <section className="mr-card" aria-label={tx(R.costTitle)} data-testid="cost-card">
          <h2 className="mr-card__t">{tx(R.costTitle)}</h2>
          {cost.perStudentUsd === null ? (
            <>
              <strong className="mr-card__n">—</strong>
              <p className="mr-hint">{tx(R.costNone)}</p>
            </>
          ) : (
            <strong className="mr-card__n" data-testid="cost-per-student">
              <Amount cents={cost.perStudentUsd} cur={cur} rate={rate} />
            </strong>
          )}
          <dl className="mr-split">
            <div><dt>{tx(R.costSalesOut)}</dt><dd><Amount cents={cost.salesOutUsd} cur={cur} rate={rate} /></dd></div>
            <div><dt>{tx(R.newStudents)}</dt><dd><bdi dir="ltr" data-testid="new-students">{cost.students}</bdi></dd></div>
            <div><dt>{tx(R.families)}</dt><dd><bdi dir="ltr">{cost.families}</bdi></dd></div>
          </dl>
        </section>
      )}

      {canManage && !data.locked && (
        <div className="mr-bar">
          <button type="button" className="btn btn--danger" onClick={onClose}>
            {tx(R.closeMonth)}
          </button>
        </div>
      )}
      {editing && <SalaryDialog month={data.month} dept={editing} name={nameOf(editing)} onClose={() => setEditing(null)} />}
    </>
  )
}

/**
 * Phase 5: the month result -- money in, money out and the result, per
 * department and in total. Offered only when GET /month-result/access says
 * enabled; the server decides every request again. A locked month, or books
 * that have not started, offer nothing to change.
 */
export function MonthResultPage({ embedded = false }: { embedded?: boolean }) {
  const tx = useCopy()
  const access = useMonthResultAccess()
  const enabled = access.data?.enabled === true
  const canManage = access.data?.canManage === true
  const [month, setMonth] = useState(currentMonth())
  const [cur, setCur] = useState<Cur>('USD')
  const [closing, setClosing] = useState(false)
  const q = useMonthResult(month, enabled)
  const data = q.data
  const rate = data?.egpPerUsd ?? null
  const shown: Cur = cur === 'EGP' && rate !== null ? 'EGP' : 'USD'

  const body = (
    <>
        {!embedded && <PageHeader title={tx(R.title)} />}
        {access.isLoading ? (
          <LoadingState />
        ) : !enabled ? (
          <p className="mr-note" role="status">
            {tx(R.unavailable)}
          </p>
        ) : (
          <>
            <form className="mr-filters" onSubmit={(e) => e.preventDefault()} aria-label={tx(R.title)}>
              <label className="field">
                <span className="field__label">{tx(R.month)}</span>
                <input className="input" type="month" dir="ltr" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
              </label>
              {data?.state === 'ready' && (
                <div className="field">
                  <span className="field__label" id="mr-cur">{tx(R.showIn)}</span>
                  <span className="mr-toggle" role="group" aria-labelledby="mr-cur">
                    {(['USD', 'EGP'] as const).map((c) => (
                      <button key={c} type="button" className={shown === c ? 'btn btn--primary' : 'btn'} aria-pressed={shown === c} disabled={c === 'EGP' && rate === null} onClick={() => setCur(c)}>
                        {c}
                      </button>
                    ))}
                  </span>
                  {rate === null ? <span className="field__hint">{tx(R.noRate)}</span> : shown === 'EGP' && <span className="field__hint"><bdi dir="ltr">{tx(R.rate, { rate })}</bdi></span>}
                </div>
              )}
            </form>
            <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
              {data && data.state === 'books_not_started' && (
                <p className="mr-empty" role="status" data-testid="books-not-started">
                  {tx(R.notStarted)}
                </p>
              )}
              {data && data.state === 'before_books_start' && (
                <p className="mr-empty" role="status" data-testid="before-books-start">
                  {tx(R.beforeStart)}
                </p>
              )}
              {data && data.state === 'ready' && <Ready data={data} cur={shown} canManage={canManage} onClose={() => setClosing(true)} />}
            </QueryBoundary>
            {closing && data && <CloseDialog month={data.month} onClose={() => setClosing(false)} />}
          </>
        )}
    </>
  )
  // Embedded (inside الحسابات): no page frame or title of its own; the hub supplies both.
  if (embedded) return <div className="mr-page">{body}</div>
  return (
    <div className="page mr-page">
      <div className="page__inner">{body}</div>
    </div>
  )
}
