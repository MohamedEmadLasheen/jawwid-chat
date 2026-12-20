import { useId, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { ErrorLine } from '@/features/money-out/Forms'
import { currentMonth } from '@/features/money-in/format'
import { parseAmount } from '@/features/money-out/format'
import type { ItemCurrency, ItemKind, PayrollItem } from '@/features/payroll-engine/api'
import { useAddItem, useChangeItem, useItems, useRemoveItem } from '@/features/payroll-engine/hooks'
import { I, P, useCopy } from './copy'
import { useMoneyText } from './format'
import { hubPath } from './paths'
import './finance-hub.css'

const KIND_LABEL = { bonus: I.kindBonus, kpi: I.kindKpi, deduction: I.kindDeduction } as const
const CURRENCIES: readonly ItemCurrency[] = ['EGP', 'USD', 'AED']

function ItemDialog({ departmentId, item, onClose }: { departmentId: string; item?: PayrollItem; onClose: () => void }) {
  const tx = useCopy()
  const add = useAddItem()
  const change = useChangeItem()
  const ids = { name: useId(), kind: useId(), amount: useId(), cur: useId() }
  const [name, setName] = useState(item?.name ?? '')
  const [kind, setKind] = useState<ItemKind>(item?.kind ?? 'bonus')
  const [amount, setAmount] = useState(item ? (item.amountMinor / 100).toFixed(2) : '')
  const [currency, setCurrency] = useState<ItemCurrency>(item?.currency ?? 'EGP')
  const parsed = parseAmount(amount)
  const busy = add.isPending || change.isPending
  const ok = name.trim() !== '' && parsed !== null
  const save = () => {
    if (!parsed) return
    const body = { name: name.trim(), kind, amount: parsed, currency }
    if (item) change.mutate({ id: item.id, ...body }, { onSuccess: onClose })
    else add.mutate({ departmentId, ...body }, { onSuccess: onClose })
  }
  return (
    <Dialog
      title={tx(item ? I.edit : I.add)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={busy} />
          <button type="button" className="btn btn--primary" disabled={!ok || busy} onClick={save}>{busy ? tx(P.saving) : tx(P.save)}</button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor={ids.name}>{tx(I.name)}</label>
        <input id={ids.name} className="input" maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.kind}>{tx(I.kind)}</label>
        <SearchableSelect id={ids.kind} className="input" value={kind} onValueChange={(v) => setKind(v as ItemKind)} clearable={false}>
          {(['bonus', 'kpi', 'deduction'] as const).map((k) => <option key={k} value={k}>{tx(KIND_LABEL[k])}</option>)}
        </SearchableSelect>
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.amount}>{tx(I.amount)}</label>
        <input id={ids.amount} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <span className="field__hint">{parsed ? '' : tx(P.setupBad)}</span>
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.cur}>{tx(I.currency)}</label>
        <SearchableSelect id={ids.cur} className="input" value={currency} onValueChange={(v) => setCurrency(v as ItemCurrency)} clearable={false}>
          {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </SearchableSelect>
      </div>
      <ErrorLine error={add.error ?? change.error} />
    </Dialog>
  )
}

function RemoveDialog({ item, onClose }: { item: PayrollItem; onClose: () => void }) {
  const tx = useCopy()
  const remove = useRemoveItem()
  return (
    <Dialog
      title={tx(I.removeTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={remove.isPending} />
          <button type="button" className="btn btn--danger" disabled={remove.isPending} onClick={() => remove.mutate(item.id, { onSuccess: onClose })}>{tx(I.remove)}</button>
        </>
      }
    >
      <p className="fh-strong">{item.name}</p>
      <p className="fh-hint">{tx(I.removeHint)}</p>
      <ErrorLine error={remove.error} />
    </Dialog>
  )
}

/**
 * PD-87 بنود القسم: the department's own items. One card per item (name, type, the amount for one unit in its own currency); add, edit and
 * remove are 44 px buttons. The server decides who may open it (the owner, or this department's manager) and refuses a change while the
 * department is with the owner.
 */
export function ItemsPage() {
  const tx = useCopy()
  const money = useMoneyText()
  const { departmentId = '' } = useParams()
  const [params] = useSearchParams()
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month')! : currentMonth()
  const dept = params.get('dept') ?? undefined
  const q = useItems(departmentId)
  const [dialog, setDialog] = useState<null | { mode: 'add' } | { mode: 'edit'; item: PayrollItem } | { mode: 'remove'; item: PayrollItem }>(null)
  return (
    <div className="page fh-page">
      <div className="page__inner fh-slip">
        <Link to={hubPath('payroll', { ...(dept ? { dept } : {}), month })} className="fh-back">{tx(I.back)}</Link>
        <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
          {q.data && (
            <>
              <h1 className="fh-slip__name">{tx(I.title, { dept: q.data.department.name })}</h1>
              <p className="fh-hint">{tx(I.hint)}</p>
              {!q.data.canEdit && <p className="fh-note" role="status">{tx(I.locked)}</p>}
              <div className="fh-actions">
                <button type="button" className="btn btn--primary" disabled={!q.data.canEdit} onClick={() => setDialog({ mode: 'add' })}>{tx(I.add)}</button>
              </div>
              {q.data.items.length === 0 ? (
                <EmptyState title={tx(I.empty)} />
              ) : (
                <ul className="fh-list fh-items" data-testid="fh-items">
                  {q.data.items.map((i) => (
                    <li key={i.id} className="fh-item">
                      <span className="fh-item__main">
                        <span className="fh-card__name">{i.name}</span>
                        <span className="fh-card__meta">
                          <Badge tone={i.kind === 'deduction' ? 'warn' : 'ok'}>{tx(KIND_LABEL[i.kind])}</Badge>
                          <bdi>{tx(I.perUnit, { amount: money(i.amountMinor, i.currency) })}</bdi>
                        </span>
                      </span>
                      <span className="fh-item__actions">
                        <button type="button" className="btn" disabled={!q.data!.canEdit} aria-label={`${tx(I.edit)}: ${i.name}`} onClick={() => setDialog({ mode: 'edit', item: i })}>{tx(I.edit)}</button>
                        <button type="button" className="btn" disabled={!q.data!.canEdit} aria-label={`${tx(I.remove)}: ${i.name}`} onClick={() => setDialog({ mode: 'remove', item: i })}>{tx(I.remove)}</button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {dialog?.mode === 'add' && <ItemDialog departmentId={departmentId} onClose={() => setDialog(null)} />}
              {dialog?.mode === 'edit' && <ItemDialog departmentId={departmentId} item={dialog.item} onClose={() => setDialog(null)} />}
              {dialog?.mode === 'remove' && <RemoveDialog item={dialog.item} onClose={() => setDialog(null)} />}
            </>
          )}
        </QueryBoundary>
      </div>
    </div>
  )
}
