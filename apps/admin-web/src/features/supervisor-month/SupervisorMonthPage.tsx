import { Fragment, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '@/shared/components/PageHeader'
import { LoadingState, QueryBoundary } from '@/shared/components/States'
import { Money as Amount } from '@/features/payments/Money'
import { currentMonth } from '@/features/money-in/format'
import { LENGTHS, TYPES, type Dept, type ListRow, type Money, type PackageType, type StudentLine, type SupervisorDetail, type UndecidedItem } from './api'
import { LENGTH_LABEL, S, useCopy } from './copy'
import { useSupervisorDetail, useSupervisorMonth, useSupervisorMonthAccess } from './hooks'
import './supervisor-month.css'

const FIRST_MONTH = '2027-01'
const clamp = (m: string) => (m < FIRST_MONTH ? FIRST_MONTH : m)
const TYPE_LABEL = { new: S.new, renewal: S.renewal, returning: S.returning, added: S.added } as const
const isSales = (d: Dept | null) => d?.kind === 'sales'

/** Each currency as paid ("18,000 AED + 500 USD"). */
function Paid({ by }: { by: Record<string, number> }) {
  const entries = Object.entries(by).filter(([, v]) => v !== 0)
  if (entries.length === 0) return <span className="svm-muted">—</span>
  return (
    <span className="svm-paid">
      {entries.map(([cur, v], i) => (
        <Fragment key={cur}>
          {i > 0 && <span className="svm-plus"> + </span>}
          <Amount amountMinor={v} currency={cur} />
        </Fragment>
      ))}
    </span>
  )
}
/** The EGP total, or the reason there is none. */
function Egp({ money, size }: { money: Money; size?: 'sm' | 'md' | 'lg' }) {
  const tx = useCopy()
  return money.egpMinor === null ? <span className="svm-muted" title={tx(S.noRate)}>—</span> : <Amount amountMinor={money.egpMinor} currency="EGP" size={size} />
}

function Section({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section className="svm-sheet" aria-label={title} data-testid={testId}>
      <h2 className="svm-h">{title}</h2>
      {children}
    </section>
  )
}

export function SupervisorMonthPage({ eyebrow }: { eyebrow?: string }) {
  const tx = useCopy()
  const [params, setParams] = useSearchParams()
  const access = useSupervisorMonthAccess()
  const month = clamp(params.get('month') ?? currentMonth())
  const staffId = params.get('staff')
  const setParam = (key: string, value: string | null) => {
    const p = new URLSearchParams(params)
    if (value === null) p.delete(key)
    else p.set(key, value)
    setParams(p, { replace: false })
  }
  const monthPicker = (
    <label className="field svm-month">
      <span className="field__label">{tx(S.month)}</span>
      <input className="input" type="month" dir="ltr" min={FIRST_MONTH} value={month} onChange={(e) => e.target.value && setParam('month', clamp(e.target.value))} />
    </label>
  )
  return (
    <div className="svm-page">
      <PageHeader eyebrow={eyebrow} title={tx(S.title)} />
      {access.isLoading ? (
        <LoadingState />
      ) : access.data?.enabled !== true ? (
        <p className="svm-note" role="status">{tx(S.unavailable)}</p>
      ) : (
        <>
          <p className="svm-intro">{tx(S.intro)}</p>
          {monthPicker}
          {staffId ? <Detail staffId={staffId} month={month} onBack={() => setParam('staff', null)} /> : <ListView month={month} onOpen={(id) => setParam('staff', id)} />}
        </>
      )}
    </div>
  )
}

function ListView({ month, onOpen }: { month: string; onOpen: (id: string) => void }) {
  const tx = useCopy()
  const q = useSupervisorMonth(month)
  const d = q.data
  return (
    <QueryBoundary isLoading={q.isLoading} error={q.error} isEmpty={d !== undefined && d.rows.length === 0 && d.undecided.items.length === 0} emptyTitle={tx(S.empty)} emptyIcon="payments" onRetry={() => void q.refetch()}>
      {d && (
        <>
          <section className="svm-total" aria-label={tx(S.totalAll)} data-testid="svm-total">
            <div>
              <span className="svm-label">{tx(S.totalAll)}</span>
              <strong className="svm-big"><Egp money={d.total.money} size="lg" /></strong>
            </div>
            <div>
              <span className="svm-label">{tx(S.paidAs)}</span>
              <Paid by={d.total.money.byCurrency} />
            </div>
            <div>
              <span className="svm-label">{tx(S.rate)}</span>
              {d.rate ? <span dir="ltr">1 USD = {d.rate.egpPerUsd} EGP</span> : <span className="svm-muted">—</span>}
              <span className="svm-sub">{tx(S.rateNote)}</span>
            </div>
          </section>
          {d.rate === null && <p className="svm-notice" role="status">{tx(S.noRate)}</p>}
          <section className="svm-sheet" aria-label={tx(S.title)}>
            <table className="svm-table">
              <thead>
                <tr>
                  <th scope="col">{tx(S.supervisor)}</th>
                  <th scope="col">{tx(S.department)}</th>
                  <th scope="col">{tx(S.total)}</th>
                  <th scope="col">{tx(S.new)}</th>
                  <th scope="col">{tx(S.renewal)}</th>
                  <th scope="col">{tx(S.returning)}</th>
                  <th scope="col">{tx(S.added)}</th>
                  <th scope="col"><span className="svm-sr">{tx(S.open)}</span></th>
                </tr>
              </thead>
              <tbody>
                {d.rows.map((r) => <Row key={r.staffId} row={r} onOpen={() => onOpen(r.staffId)} />)}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{tx(S.totalAll)}</th>
                  <td />
                  <td data-label={tx(S.total)}><Egp money={d.total.money} /></td>
                  <td data-label={tx(S.new)}>{d.total.new}</td>
                  <td data-label={tx(S.renewal)}>{d.total.renewal}</td>
                  <td data-label={tx(S.returning)}>{d.total.returning}</td>
                  <td data-label={tx(S.added)}>{d.total.added}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </section>
          {d.undecided.items.length > 0 && <Undecided money={d.undecided.money} items={d.undecided.items} />}
        </>
      )}
    </QueryBoundary>
  )
}

function Row({ row, onOpen }: { row: ListRow; onOpen: () => void }) {
  const tx = useCopy()
  const sales = isSales(row.department)
  const cell = (n: number, show: boolean) => (show ? n : <span className="svm-muted">—</span>)
  return (
    <tr className="svm-row" data-testid={`svm-row-${row.staffId}`}>
      <th scope="row" className="svm-who">{row.name}</th>
      <td data-label={tx(S.department)}>{row.department?.name ?? '—'}</td>
      <td data-label={tx(S.total)}>
        <Egp money={row.total} />
        <span className="svm-sub"><Paid by={row.total.byCurrency} /></span>
      </td>
      <td data-label={tx(S.new)}>{row.new}</td>
      <td data-label={tx(S.renewal)}>{cell(row.renewal, !sales || row.renewal > 0)}</td>
      <td data-label={tx(S.returning)}>{cell(row.returning, !sales || row.returning > 0)}</td>
      <td data-label={tx(S.added)}>{cell(row.added, !sales || row.added > 0)}</td>
      <td className="svm-act">
        <button type="button" className="btn btn--secondary" onClick={onOpen}>{tx(S.open)}<span className="svm-sr"> {row.name}</span></button>
      </td>
    </tr>
  )
}

function Undecided({ money, items }: { money: Money; items: UndecidedItem[] }) {
  const tx = useCopy()
  const why = (r: UndecidedItem['reason']) => tx(r === 'no_supervisor' ? S.reasonNoSupervisor : r === 'new_or_moved' ? S.reasonNewOrMoved : S.reasonStripe)
  return (
    <section className="svm-sheet svm-undecided" aria-label={tx(S.undecided)} data-testid="svm-undecided">
      <h2 className="svm-h">{tx(S.undecided)} <span className="svm-sub"><Paid by={money.byCurrency} /></span></h2>
      <p className="svm-sub">{tx(S.undecidedNote)}</p>
      <table className="svm-table">
        <thead>
          <tr>
            <th scope="col">{tx(S.studentsLabel)}</th>
            <th scope="col">{tx(S.date)}</th>
            <th scope="col">{tx(S.amount)}</th>
            <th scope="col">{tx(S.reason)}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={`${i.source}:${i.paymentId}`} className="svm-row">
              <th scope="row" className="svm-who">
                {i.name ?? i.familyName ?? '—'}
                {i.supervisorName && <span className="svm-sub">{tx(S.supervisorKnown)}: {i.supervisorName}</span>}
              </th>
              <td data-label={tx(S.date)}><time dir="ltr" dateTime={i.paidOn}>{i.paidOn}</time></td>
              <td data-label={tx(S.amount)}><Amount amountMinor={i.amountMinor} currency={i.currency} /></td>
              <td data-label={tx(S.reason)}>{why(i.reason)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Detail({ staffId, month, onBack }: { staffId: string; month: string; onBack: () => void }) {
  const tx = useCopy()
  const q = useSupervisorDetail(staffId, month)
  return (
    <>
      <button type="button" className="btn btn--secondary svm-back" onClick={onBack}>{tx(S.back)}</button>
      <QueryBoundary isLoading={q.isLoading} error={q.error} isEmpty={false} emptyTitle="" emptyIcon="payments" onRetry={() => void q.refetch()}>
        {q.data && <DetailBody d={q.data.detail} />}
      </QueryBoundary>
    </>
  )
}

const lengthText = (l: StudentLine, tx: ReturnType<typeof useCopy>) =>
  l.planMonths !== null ? tx(LENGTH_LABEL[l.length] ?? LENGTH_LABEL.other!) + (l.length === 'other' ? ` (${l.planMonths})` : '') : l.lessonsIncluded !== null ? `${l.lessonsIncluded} ${tx(S.lessons)}` : '—'

function DetailBody({ d }: { d: SupervisorDetail }) {
  const tx = useCopy()
  const sales = isSales(d.department)
  // A Sales supervisor has new students only: no empty renewal, returning or added-subject sections.
  const types = TYPES.filter((t) => !sales || t === 'new' || d.byType[t].students > 0 || Object.keys(d.byType[t].money.byCurrency).length > 0)
  const showInstalments = !sales || Object.keys(d.instalments.collected.byCurrency).length > 0 || d.instalments.overdue.students.length > 0
  const typeName = (t: PackageType | 'unknown') => (t === 'unknown' ? '—' : tx(TYPE_LABEL[t]))
  const commissionText = (c: StudentLine['commission']) => (c === 'commission' ? tx(S.commission) : c === 'no_commission' ? tx(S.noCommission) : c === 'unknown' ? tx(S.commissionUnknown) : '')
  const lengthsShown = LENGTHS.filter((l) => d.bySubject.some((s) => s.lengths[l] > 0))
  return (
    <>
      <section className="svm-total" aria-label={d.name} data-testid="svm-head">
        <div>
          <span className="svm-label">{d.name}{d.department ? ` · ${d.department.name}` : ''}</span>
          <strong className="svm-big"><Egp money={d.total} size="lg" /></strong>
        </div>
        <div>
          <span className="svm-label">{tx(S.paidAs)}</span>
          <Paid by={d.total.byCurrency} />
        </div>
        <div data-testid="svm-counts">
          <span className="svm-label">{tx(S.studentsCol)}</span>
          <strong>{d.families} {tx(S.families)}، {d.students} {tx(S.students)}</strong>
        </div>
      </section>

      <Section title={tx(S.byType)} testId="svm-by-type">
        <table className="svm-table">
          <thead><tr><th scope="col">{tx(S.type)}</th><th scope="col">{tx(S.studentsCol)}</th><th scope="col">{tx(S.moneyCol)}</th></tr></thead>
          <tbody>
            {types.map((t) => (
              <tr key={t} className="svm-row">
                <th scope="row" className="svm-who">{tx(TYPE_LABEL[t])}</th>
                <td data-label={tx(S.studentsCol)}>{d.byType[t].students}</td>
                <td data-label={tx(S.moneyCol)}><Paid by={d.byType[t].money.byCurrency} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      {d.bySubject.length > 0 && (
        <Section title={tx(S.bySubject)} testId="svm-by-subject">
          <table className="svm-table">
            <thead>
              <tr>
                <th scope="col">{tx(S.subject)}</th>
                {lengthsShown.map((l) => <th key={l} scope="col">{tx(LENGTH_LABEL[l]!)}</th>)}
              </tr>
            </thead>
            <tbody>
              {d.bySubject.map((s) => (
                <tr key={s.subject} className="svm-row">
                  <th scope="row" className="svm-who">{s.subject || tx(S.unknownSubject)}</th>
                  {lengthsShown.map((l) => <td key={l} data-label={tx(LENGTH_LABEL[l]!)}>{s.lengths[l]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {showInstalments && (
        <Section title={tx(S.instalments)} testId="svm-instalments">
          <dl className="svm-facts">
            <div><dt>{tx(S.collected)}</dt><dd><Paid by={d.instalments.collected.byCurrency} /></dd></div>
            <div><dt>{tx(S.overdue)}</dt><dd><Paid by={d.instalments.overdue.money.byCurrency} /></dd></div>
          </dl>
          {d.instalments.overdue.students.length === 0 ? (
            <p className="svm-sub">{tx(S.nothingOverdue)}</p>
          ) : (
            <table className="svm-table">
              <thead><tr><th scope="col">{tx(S.studentsLabel)}</th><th scope="col">{tx(S.dueOn)}</th><th scope="col">{tx(S.amount)}</th></tr></thead>
              <tbody>
                {d.instalments.overdue.students.map((o, i) => (
                  <tr key={`${o.learnerId}-${i}`} className="svm-row">
                    <th scope="row" className="svm-who">{o.name}</th>
                    <td data-label={tx(S.dueOn)}><time dir="ltr" dateTime={o.dueOn}>{o.dueOn}</time></td>
                    <td data-label={tx(S.amount)}><Amount amountMinor={o.amountMinor} currency={o.currency} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      )}

      {d.added.length > 0 && (
        <Section title={tx(S.addedSection)} testId="svm-added">
          <table className="svm-table">
            <thead><tr><th scope="col">{tx(S.studentsLabel)}</th><th scope="col">{tx(S.subject)}</th><th scope="col">{tx(S.length)}</th><th scope="col">{tx(S.amount)}</th></tr></thead>
            <tbody>
              {d.added.map((l, i) => (
                <tr key={`${l.learnerId}-${l.subject}-${i}`} className="svm-row">
                  <th scope="row" className="svm-who">{l.name}</th>
                  <td data-label={tx(S.subject)}>{l.subject || tx(S.unknownSubject)}</td>
                  <td data-label={tx(S.length)}>
                    {lengthText(l, tx)}
                    {commissionText(l.commission) && <span className={l.commission === 'commission' ? 'svm-tag svm-tag--yes' : 'svm-tag'}>{commissionText(l.commission)}</span>}
                  </td>
                  <td data-label={tx(S.amount)}><Amount amountMinor={l.amountMinor} currency={l.currency} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <Section title={tx(S.everyStudent)} testId="svm-students">
        <table className="svm-table">
          <thead>
            <tr>
              <th scope="col">{tx(S.studentsLabel)}</th><th scope="col">{tx(S.type)}</th><th scope="col">{tx(S.subject)}</th>
              <th scope="col">{tx(S.length)}</th><th scope="col">{tx(S.amount)}</th><th scope="col">{tx(S.date)}</th>
            </tr>
          </thead>
          <tbody>
            {d.studentLines.map((l, i) => (
              <tr key={`${l.learnerId}-${l.subject}-${i}`} className="svm-row">
                <th scope="row" className="svm-who">
                  {l.name}
                  {!l.counted && <span className="svm-sub">{tx(S.fromEarlier)}</span>}
                </th>
                <td data-label={tx(S.type)}>{typeName(l.type)}</td>
                <td data-label={tx(S.subject)}>{l.subject || tx(S.unknownSubject)}</td>
                <td data-label={tx(S.length)}>{lengthText(l, tx)}</td>
                <td data-label={tx(S.amount)}><Amount amountMinor={l.amountMinor} currency={l.currency} /></td>
                <td data-label={tx(S.date)}><time dir="ltr" dateTime={l.paidOn}>{l.paidOn}</time></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </>
  )
}
