import { useId, useState, type ReactNode } from 'react'
import { PageHeader } from '@/shared/components/PageHeader'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { EmptyState, LoadingState, QueryBoundary } from '@/shared/components/States'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Money } from '@/features/payments/Money'
import { ErrorLine } from '@/features/money-out/Forms'
import { currentMonth, parseAmount, today } from '@/features/money-out/format'
import { F, useCopy as useFollowupCopy } from '@/features/teacher-followup/copy'
import { PayrollTabs } from '@/features/teacher-files/PayrollTabs'
import '@/features/staff-accounts/staff-accounts.css'
import type { OtherRow, PayTab, SalaryRow, Tab } from './api'
import { CURRENCIES, OTHER_LINES, P, TAB_LABEL, useCopy } from './copy'
import { useApproveSalary, useCreateOther, useCreateSalary, useOtherExpenses, usePayrollTabsAccess, useRemoveSalary, useSalaries, useUnapproveSalary, useUpdateSalary } from './hooks'
import './payroll-tabs.css'

function Frame({ children }: { children: ReactNode }) {
  const tx = useFollowupCopy()
  return (
    <div className="page pt-page">
      <div className="page__inner">
        <PageHeader title={tx(F.payrollTitle)} tabs={<PayrollTabs />} />
        {children}
      </div>
    </div>
  )
}

function MonthField({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const tx = useCopy()
  return (
    <form className="pt-filters" onSubmit={(e) => e.preventDefault()}>
      <label className="field">
        <span className="field__label">{tx(P.month)}</span>
        <input className="input" type="month" dir="ltr" value={month} onChange={(e) => e.target.value && onChange(e.target.value)} />
      </label>
    </form>
  )
}

function CurrencyPicker({ value, onChange, id }: { value: string; onChange: (v: string) => void; id: string }) {
  return (
    <SearchableSelect id={id} className="input" value={value} onValueChange={onChange} clearable={false}>
      {CURRENCIES.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </SearchableSelect>
  )
}

function Hint({ children }: { children: ReactNode }) {
  return <span className="field__hint">{children}</span>
}

// ---------------------------------------------------------------- salary dialogs

function SalaryDialog({
  tab, month, row, people, allowsTypedName, canApprove, onClose,
}: {
  tab: PayTab
  month: string
  row: SalaryRow | null
  people: Array<{ id: string; name: string; isManager: boolean }>
  allowsTypedName: boolean
  canApprove: boolean
  onClose: () => void
}) {
  const tx = useCopy()
  const create = useCreateSalary(tab)
  const update = useUpdateSalary()
  const ids = { person: useId(), cur: useId(), amount: useId(), note: useId(), name: useId() }
  const [staffId, setStaffId] = useState(row?.payee.staffId ?? '')
  const [typing, setTyping] = useState(false)
  const [name, setName] = useState('')
  const [currency, setCurrency] = useState(row?.currency ?? 'EGP')
  const [amount, setAmount] = useState(row ? (row.amountMinor / 100).toFixed(2) : '')
  const [note, setNote] = useState(row?.note ?? '')
  const [approve, setApprove] = useState(false)
  const parsed = parseAmount(amount)
  const hasPerson = row !== null || (typing ? name.trim().length > 0 : staffId !== '')
  const pending = create.isPending || update.isPending
  const error = create.error ?? update.error
  const save = () => {
    if (!parsed) return
    if (row) update.mutate({ id: row.id, amount: parsed, currency, note }, { onSuccess: onClose })
    else create.mutate({ month, ...(typing ? { payeeName: name.trim() } : { staffId }), amount: parsed, currency, note: note || undefined, approve: approve || undefined }, { onSuccess: onClose })
  }
  return (
    <Dialog
      title={row ? tx(P.editTitle, { name: row.payee.name }) : tx(P.addTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={pending} />
          <button type="button" className="btn btn--primary" disabled={!parsed || !hasPerson || pending} onClick={save}>
            {pending ? tx(P.saving) : tx(P.save)}
          </button>
        </>
      }
    >
      {!row && (
        <div className="field">
          {typing ? (
            <>
              <label className="field__label" htmlFor={ids.name}>{tx(P.typedNameLabel)}</label>
              <input id={ids.name} className="input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
            </>
          ) : (
            <>
              <label className="field__label" htmlFor={ids.person}>{tx(P.person)}</label>
              <SearchableSelect id={ids.person} className="input" value={staffId} onValueChange={setStaffId}>
                <option value="">{tx(P.pickPerson)}</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SearchableSelect>
            </>
          )}
          {allowsTypedName && (
            <button type="button" className="btn pt-link" onClick={() => setTyping((t) => !t)}>
              {typing ? tx(P.usePicker) : tx(P.typedName)}
            </button>
          )}
        </div>
      )}
      <div className="pt-grid">
        <div className="field">
          <label className="field__label" htmlFor={ids.amount}>{tx(P.amount)}</label>
          <input id={ids.amount} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor={ids.cur}>{tx(P.currency)}</label>
          <CurrencyPicker id={ids.cur} value={currency} onChange={setCurrency} />
        </div>
      </div>
      <Hint>{parsed || amount === '' ? tx(P.amountHint) : tx(P.amountBad)}</Hint>
      <div className="field">
        <label className="field__label" htmlFor={ids.note}>{tx(P.note)}</label>
        <input id={ids.note} className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {!row && canApprove && (
        <label className="pt-check">
          <input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} />
          <span>{tx(P.approveNow)}</span>
        </label>
      )}
      <ErrorLine error={error} />
    </Dialog>
  )
}

function Confirm({ title, body, label, pendingLabel, pending, error, onConfirm, onClose, danger }: {
  title: string; body: string; label: string; pendingLabel: string; pending: boolean; error: unknown; onConfirm: () => void; onClose: () => void; danger?: boolean
}) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={pending} />
          <button type="button" className={danger ? 'btn btn--danger' : 'btn btn--primary'} disabled={pending} onClick={onConfirm}>
            {pending ? pendingLabel : label}
          </button>
        </>
      }
    >
      <p className="pt-warn">{body}</p>
      <ErrorLine error={error} />
    </Dialog>
  )
}

// ---------------------------------------------------------------- one department tab

function SalaryCard({ row, onEdit, onRemove, onApprove, onUnapprove }: { row: SalaryRow; onEdit: () => void; onRemove: () => void; onApprove: () => void; onUnapprove: () => void }) {
  const tx = useCopy()
  const name = row.payee.name
  return (
    <li className="pt-row" data-testid={`salary-${row.id}`}>
      <div className="pt-row__who">
        <strong>{name}</strong>
        {row.enteredByName && <span className="pt-muted">{tx(P.enteredBy, { name: row.enteredByName })}</span>}
        {row.note && <span className="pt-muted">{row.note}</span>}
      </div>
      <div className="pt-row__amt">
        <Money amountMinor={row.amountMinor} currency={row.currency} />
        {row.currency !== 'USD' && (
          <span className="pt-muted">
            <Money amountMinor={row.usdMinor} currency="USD" size="sm" />
          </span>
        )}
      </div>
      <Badge tone={row.status === 'approved' ? 'ok' : 'waiting'} dot>
        {row.status === 'approved' ? tx(P.approved) : tx(P.entered)}
      </Badge>
      <div className="pt-row__act">
        {row.canApprove && (
          <button type="button" className="btn btn--primary" aria-label={tx(P.approveFor, { name })} onClick={onApprove}>
            {tx(P.approve)}
          </button>
        )}
        {row.canUnapprove && (
          <button type="button" className="btn" aria-label={tx(P.unapproveFor, { name })} onClick={onUnapprove}>
            {tx(P.unapprove)}
          </button>
        )}
        {row.canEdit && (
          <>
            <button type="button" className="btn" aria-label={tx(P.editFor, { name })} onClick={onEdit}>
              {tx(P.edit)}
            </button>
            <button type="button" className="btn btn--danger" aria-label={tx(P.removeFor, { name })} onClick={onRemove}>
              {tx(P.remove)}
            </button>
          </>
        )}
      </div>
      {row.unapprovals.length > 0 && (
        <ul className="pt-history" aria-label={tx(P.history)}>
          {row.unapprovals.map((h, i) => (
            <li key={i} className="pt-muted">
              {tx(P.historyLine, { name: h.byName ?? '', reason: h.reason })} <bdi dir="ltr">{h.at.slice(0, 10)}</bdi>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

export function UnapproveDialog({ row, onClose }: { row: SalaryRow; onClose: () => void }) {
  const tx = useCopy()
  const un = useUnapproveSalary()
  const id = useId()
  const [reason, setReason] = useState('')
  return (
    <Dialog
      title={tx(P.unapproveTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={un.isPending} />
          <button type="button" className="btn btn--danger" disabled={!reason.trim() || un.isPending} onClick={() => un.mutate({ id: row.id, reason: reason.trim() }, { onSuccess: onClose })}>
            {un.isPending ? tx(P.saving) : tx(P.confirmUnapprove)}
          </button>
        </>
      }
    >
      <p className="pt-warn">{tx(P.unapproveBody)}</p>
      <div className="field">
        <label className="field__label" htmlFor={id}>{tx(P.unapproveReason)}</label>
        <input id={id} className="input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        <span className="field__hint">{tx(P.unapproveReasonHint)}</span>
      </div>
      <ErrorLine error={un.error} />
    </Dialog>
  )
}

export function DepartmentTabPage({ tab }: { tab: PayTab }) {
  const tx = useCopy()
  const access = usePayrollTabsAccess()
  const allowed = access.data?.tabs.some((t) => t.tab === tab) === true
  const [month, setMonth] = useState(currentMonth())
  const q = useSalaries(tab, month, allowed)
  const [dialog, setDialog] = useState<'add' | SalaryRow | null>(null)
  const [removing, setRemoving] = useState<SalaryRow | null>(null)
  const [approving, setApproving] = useState<SalaryRow | null>(null)
  const [unapproving, setUnapproving] = useState<SalaryRow | null>(null)
  const remove = useRemoveSalary()
  const approve = useApproveSalary()
  const data = q.data
  return (
    <Frame>
      {access.isLoading ? (
        <LoadingState />
      ) : !allowed ? (
        <EmptyState title={tx(P.unavailable)} />
      ) : (
        <>
          <h2 className="pt-h">{tx(TAB_LABEL[tab])}</h2>
          <MonthField month={month} onChange={setMonth} />
          <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
            {data && (
              <>
                {data.locked && (
                  <p className="pt-locked" role="status" data-testid="locked-badge">
                    <Badge tone="ok">{tx(P.locked)}</Badge>
                  </p>
                )}
                <dl className="pt-totals">
                  <div><dt>{tx(P.totalApproved)}</dt><dd data-testid="total-approved"><Money amountMinor={data.totals.approvedUsdMinor} currency="USD" /></dd></div>
                  <div><dt>{tx(P.totalPending)}</dt><dd data-testid="total-pending"><Money amountMinor={data.totals.pendingUsdMinor} currency="USD" /></dd></div>
                </dl>
                {data.canRecord && !data.locked && (
                  <div className="pt-bar">
                    <button type="button" className="btn btn--primary" onClick={() => setDialog('add')}>
                      {tx(P.add)}
                    </button>
                  </div>
                )}
                {tab !== 'marketing' && data.canRecord && !data.canApprove && <p className="pt-muted">{tx(P.managerNote)}</p>}
                {data.rows.length === 0 ? (
                  <p className="pt-empty" role="status">{tx(P.empty)}</p>
                ) : (
                  <ul className="pt-list" aria-label={tx(TAB_LABEL[tab])}>
                    {data.rows.map((r) => (
                      <SalaryCard key={r.id} row={r} onEdit={() => setDialog(r)} onRemove={() => setRemoving(r)} onApprove={() => setApproving(r)} onUnapprove={() => setUnapproving(r)} />
                    ))}
                  </ul>
                )}
                {data.rows.some((r) => r.status === 'approved') && <p className="pt-muted">{tx(P.readOnly)}</p>}
                {dialog && (
                  <SalaryDialog
                    tab={tab} month={data.month} row={dialog === 'add' ? null : dialog} people={data.people}
                    allowsTypedName={data.allowsTypedName} canApprove={data.canApprove} onClose={() => setDialog(null)}
                  />
                )}
              </>
            )}
          </QueryBoundary>
          {removing && (
            <Confirm
              danger title={tx(P.removeTitle)} body={tx(P.removeBody)} label={tx(P.confirmRemove)} pendingLabel={tx(P.saving)}
              pending={remove.isPending} error={remove.error} onClose={() => setRemoving(null)}
              onConfirm={() => remove.mutate(removing.id, { onSuccess: () => setRemoving(null) })}
            />
          )}
          {unapproving && <UnapproveDialog row={unapproving} onClose={() => setUnapproving(null)} />}
          {approving && (
            <Confirm
              title={tx(P.approveTitle)} body={tx(P.approveBody)} label={tx(P.confirmApprove)} pendingLabel={tx(P.saving)}
              pending={approve.isPending} error={approve.error} onClose={() => setApproving(null)}
              onConfirm={() => approve.mutate(approving.id, { onSuccess: () => setApproving(null) })}
            />
          )}
        </>
      )}
    </Frame>
  )
}

// ---------------------------------------------------------------- other expenses

function ExpenseDialog({ onClose }: { onClose: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const create = useCreateOther()
  const ids = { date: useId(), line: useId(), cur: useId(), amount: useId(), note: useId() }
  const [date, setDate] = useState(today())
  const [account, setAccount] = useState('office_rent')
  const [currency, setCurrency] = useState('EGP')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const parsed = parseAmount(amount)
  return (
    <Dialog
      title={tx(P.addExpense)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={create.isPending} />
          <button
            type="button" className="btn btn--primary" disabled={!parsed || create.isPending}
            onClick={() => parsed && create.mutate({ date, account, currency, amount: parsed, note: note || undefined }, { onSuccess: onClose })}
          >
            {create.isPending ? tx(P.saving) : tx(P.save)}
          </button>
        </>
      }
    >
      <p className="pt-muted">{tx(P.expenseNote)}</p>
      <div className="field">
        <label className="field__label" htmlFor={ids.date}>{tx(P.date)}</label>
        <input id={ids.date} className="input" type="date" dir="ltr" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.line}>{tx(P.line)}</label>
        <SearchableSelect id={ids.line} className="input" value={account} onValueChange={setAccount} clearable={false}>
          {OTHER_LINES.map((l) => (
            <option key={l.key} value={l.key}>
              {locale === 'ar' ? l.ar : l.en}
            </option>
          ))}
        </SearchableSelect>
      </div>
      <div className="pt-grid">
        <div className="field">
          <label className="field__label" htmlFor={ids.amount}>{tx(P.amount)}</label>
          <input id={ids.amount} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor={ids.cur}>{tx(P.currency)}</label>
          <CurrencyPicker id={ids.cur} value={currency} onChange={setCurrency} />
        </div>
      </div>
      <Hint>{parsed || amount === '' ? tx(P.amountHint) : tx(P.amountBad)}</Hint>
      <div className="field">
        <label className="field__label" htmlFor={ids.note}>{tx(P.note)}</label>
        <input id={ids.note} className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <ErrorLine error={create.error} />
    </Dialog>
  )
}

function ExpenseCard({ row }: { row: OtherRow }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const state = row.reversed ? tx(P.reversed) : row.ledger === 'posted' ? tx(P.inBooks) : row.ledger === 'waiting' ? tx(P.waiting) : tx(P.notInBooks)
  return (
    <li className="pt-row" data-testid={`expense-${row.id}`}>
      <div className="pt-row__who">
        <strong>{locale === 'ar' ? row.account.nameAr : row.account.nameEn}</strong>
        <span className="pt-muted"><bdi dir="ltr">{row.date}</bdi></span>
        {row.note && <span className="pt-muted">{row.note}</span>}
      </div>
      <div className="pt-row__amt">
        <Money amountMinor={row.amountMinor} currency={row.currency} />
        {row.currency !== 'USD' && <span className="pt-muted"><Money amountMinor={row.usdMinor} currency="USD" size="sm" /></span>}
      </div>
      <Badge tone={row.reversed ? 'neutral' : row.ledger === 'posted' ? 'ok' : 'waiting'} dot>{state}</Badge>
    </li>
  )
}

export function OtherExpensesTabPage() {
  const tx = useCopy()
  const access = usePayrollTabsAccess()
  const mine = access.data?.tabs.find((t) => t.tab === 'other')
  const [month, setMonth] = useState(currentMonth())
  const q = useOtherExpenses(month, mine !== undefined)
  const [adding, setAdding] = useState(false)
  const data = q.data
  return (
    <Frame>
      {access.isLoading ? (
        <LoadingState />
      ) : !mine ? (
        <EmptyState title={tx(P.unavailable)} />
      ) : (
        <>
          <h2 className="pt-h">{tx(P.tabOther)} <span className="pt-muted">({tx(P.otherHint)})</span></h2>
          <MonthField month={month} onChange={setMonth} />
          <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
            {data && (
              <>
                {data.locked && <p className="pt-locked" role="status"><Badge tone="ok">{tx(P.locked)}</Badge></p>}
                <dl className="pt-totals">
                  <div><dt>{tx(P.expenseTotal)}</dt><dd data-testid="expense-total"><Money amountMinor={data.totalUsdMinor} currency="USD" /></dd></div>
                </dl>
                {data.canRecord && !data.locked && (
                  <div className="pt-bar">
                    <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>{tx(P.addExpense)}</button>
                  </div>
                )}
                {data.rows.length === 0 ? <p className="pt-empty" role="status">{tx(P.expenseEmpty)}</p> : (
                  <ul className="pt-list" aria-label={tx(P.tabOther)}>{data.rows.map((r) => <ExpenseCard key={r.id} row={r} />)}</ul>
                )}
                {adding && <ExpenseDialog onClose={() => setAdding(false)} />}
              </>
            )}
          </QueryBoundary>
        </>
      )}
    </Frame>
  )
}

export function tabPage(tab: Tab) {
  return tab === 'other' ? <OtherExpensesTabPage /> : <DepartmentTabPage tab={tab} />
}
