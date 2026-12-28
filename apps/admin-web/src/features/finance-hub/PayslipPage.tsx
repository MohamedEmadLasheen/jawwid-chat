import { useEffect, useId, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { QueryBoundary } from '@/shared/components/States'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ErrorLine } from '@/features/money-out/Forms'
import { currentMonth } from '@/features/money-in/format'
import { parseAmount } from '@/features/money-out/format'
import { Money } from '@/features/payments/Money'
import { chatApi } from '@/features/chat/chatApi'
import { payrollEngineApi, payrollEngineKeys, type ItemCurrency, type ItemKind, type PayDept, type PayeeKind, type SlipItem, type SlipView } from '@/features/payroll-engine/api'
import {
  useAddLine, useApproveSlip, useCrossSell, useMarkPaid, useNameRequests, useRemoveLine, useReturnSlip, useSetCounts, useSetCrossSell, useSetKpi, useSetNameRequest, useSlip, useUnapproveSlip,
} from '@/features/payroll-engine/hooks'
import { I, P, S, monthLabel, useCopy, type Pair } from './copy'
import { useDateText, useMoneyText } from './format'
import { hubPath } from './paths'
import { PayeeDialog, StatusBadge, deptLabel } from './PayrollTab'
import { sourceLabel } from './RateBar'
import { TeacherStats } from './TeacherStats'
import { StudentCountDialog } from './StudentTiers'
import { T } from './studentTierCopy'
import { renderSlipImage } from './slipImage'
import { slipHighlights, slipRows, type SlipRow } from './slipRows'
import './finance-hub.css'

const KIND_LABEL = { bonus: I.kindBonus, kpi: I.kindKpi, deduction: I.kindDeduction } as const

/** A teacher's bonus / deduction (amount + reason, in the slip's currency, as before); for a staff member PD-87's line for this person only: name, type, amount, currency, reason. */
function LineDialog({ kind, slip, line, onClose }: { kind: PayeeKind; slip: SlipView; line: ItemKind; onClose: () => void }) {
  const tx = useCopy()
  const add = useAddLine()
  const staff = kind === 'staff'
  const ids = { n: useId(), k: useId(), a: useId(), c: useId(), r: useId() }
  const [name, setName] = useState('')
  const [type, setType] = useState<ItemKind>(line)
  const [currency, setCurrency] = useState<ItemCurrency>('EGP')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const parsed = parseAmount(amount)
  const ok = parsed !== null && (staff ? name.trim() !== '' : reason.trim() !== '')
  const save = () =>
    parsed &&
    add.mutate(
      staff
        ? { kind, id: slip.payee.id, month: slip.month, line: type, amount: parsed, name: name.trim(), currency, ...(reason.trim() ? { reason: reason.trim() } : {}) }
        : { kind, id: slip.payee.id, month: slip.month, line, amount: parsed, reason: reason.trim() },
      { onSuccess: onClose },
    )
  return (
    <Dialog
      title={staff ? tx(I.adhocTitle, { name: slip.payee.name }) : tx(line === 'bonus' ? S.addBonus : S.addDeduction)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={add.isPending} />
          <button type="button" className="btn btn--primary" disabled={!ok || add.isPending} onClick={save}>
            {add.isPending ? tx(P.saving) : tx(P.save)}
          </button>
        </>
      }
    >
      {staff && (
        <>
          <div className="field">
            <label className="field__label" htmlFor={ids.n}>{tx(I.adhocName)}</label>
            <input id={ids.n} className="input" maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label className="field__label" htmlFor={ids.k}>{tx(I.kind)}</label>
            <SearchableSelect id={ids.k} className="input" value={type} onValueChange={(v) => setType(v as ItemKind)} clearable={false}>
              {(['bonus', 'kpi', 'deduction'] as const).map((k) => <option key={k} value={k}>{tx(KIND_LABEL[k])}</option>)}
            </SearchableSelect>
          </div>
        </>
      )}
      <div className="field">
        <label className="field__label" htmlFor={ids.a}>{tx(S.amount)}{staff ? '' : ` (${slip.currency})`}</label>
        <input id={ids.a} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <span className="field__hint">{parsed ? '' : tx(P.setupBad)}</span>
      </div>
      {staff && (
        <div className="field">
          <label className="field__label" htmlFor={ids.c}>{tx(I.currency)}</label>
          <SearchableSelect id={ids.c} className="input" value={currency} onValueChange={(v) => setCurrency(v as ItemCurrency)} clearable={false}>
            {(['EGP', 'USD', 'AED'] as const).map((c) => <option key={c} value={c}>{c}</option>)}
          </SearchableSelect>
        </div>
      )}
      <div className="field">
        <label className="field__label" htmlFor={ids.r}>{tx(I.adhocReason)}</label>
        <input id={ids.r} className="input" maxLength={200} autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <ErrorLine error={add.error} />
    </Dialog>
  )
}

/** One item of the department: its count for this month, typed or stepped; the system does the arithmetic. */
function CountRow({ item, kind, slip, money }: { item: SlipItem; kind: PayeeKind; slip: SlipView; money: (n: number, c: string) => string }) {
  const tx = useCopy()
  const set = useSetCounts()
  const [draft, setDraft] = useState(String(item.count))
  useEffect(() => setDraft(String(item.count)), [item.count])
  const commit = (n: number) => {
    if (Number.isInteger(n) && n >= 0 && n !== item.count) set.mutate({ kind, id: slip.payee.id, month: slip.month, counts: [{ itemId: item.id, count: n }] })
    else setDraft(String(item.count))
  }
  const id = useId()
  return (
    <li className="fh-count">
      <span className="fh-count__text">
        <label className="fh-count__name" htmlFor={id}>{item.name}</label>
        <span className="fh-count__meta">
          <Badge tone={item.kind === 'deduction' ? 'warn' : 'ok'}>{tx(KIND_LABEL[item.kind])}</Badge>
          <bdi>{tx(I.perUnit, { amount: money(item.unitMinor, item.currency) })}</bdi>
        </span>
      </span>
      <span className="fh-stepper">
        <button type="button" className="btn" aria-label={`${tx(I.less)}: ${item.name}`} disabled={set.isPending || item.count <= 0} onClick={() => commit(item.count - 1)}>−</button>
        <input
          id={id} className="input fh-stepper__n" dir="ltr" inputMode="numeric" autoComplete="off" aria-label={`${tx(I.count)}: ${item.name}`} value={draft}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 6))} onBlur={() => commit(draft === '' ? 0 : Number(draft))}
        />
        <button type="button" className="btn" aria-label={`${tx(I.more)}: ${item.name}`} disabled={set.isPending} onClick={() => commit(item.count + 1)}>+</button>
      </span>
      {set.error ? <ErrorLine error={set.error} /> : null}
    </li>
  )
}

function NameRequestsDialog({ slip, onClose }: { slip: SlipView; onClose: () => void }) {
  const tx = useCopy()
  const list = useNameRequests(slip.payee.id, slip.month)
  const set = useSetNameRequest()
  return (
    <Dialog title={tx(S.nameRequests)} onClose={onClose} footer={<DialogCancelButton onClick={onClose} />}>
      <p className="fh-hint">{tx(S.nameRequestsHint)}</p>
      <QueryBoundary isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
        {list.data && list.data.learners.length === 0 && <p>{tx(S.nameRequestsEmpty)}</p>}
        <ul className="fh-checks">
          {list.data?.learners.map((l) => (
            <li key={l.id}>
              <label className="fh-check">
                <input
                  type="checkbox" checked={l.requested} disabled={!list.data!.canInput || set.isPending}
                  onChange={(e) => set.mutate({ teacherId: slip.payee.id, learnerId: l.id, requested: e.target.checked })}
                />
                <span>{l.name}</span>
              </label>
            </li>
          ))}
        </ul>
      </QueryBoundary>
      <ErrorLine error={set.error} />
    </Dialog>
  )
}

/** PD-84: the month's renewals of an Operations supervisor; ticking one makes it a cross-sale of another course. */
function CrossSellDialog({ slip, onClose }: { slip: SlipView; onClose: () => void }) {
  const tx = useCopy()
  const list = useCrossSell(slip.payee.id, slip.month)
  const set = useSetCrossSell()
  return (
    <Dialog title={tx(S.crossSellTitle)} onClose={onClose} footer={<DialogCancelButton onClick={onClose} />}>
      <p className="fh-hint">{tx(S.crossSellHint)}</p>
      <QueryBoundary isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
        {list.data && list.data.subscriptions.length === 0 && <p>{tx(S.crossSellEmpty)}</p>}
        <ul className="fh-checks">
          {list.data?.subscriptions.map((x) => (
            <li key={x.subscriptionId}>
              <label className="fh-check">
                <input
                  type="checkbox" checked={x.marked} disabled={!list.data!.canInput || x.awarded || set.isPending}
                  onChange={(e) => set.mutate({ subscriptionId: x.subscriptionId, marked: e.target.checked })}
                />
                <span>
                  {tx(S.crossSellRow, { name: x.learnerName, months: x.planMonths ?? '—' })}
                  {x.awarded && <span className="fh-hint fh-block">{tx(S.crossSellPaid)}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </QueryBoundary>
      <ErrorLine error={set.error} />
    </Dialog>
  )
}

function UnapproveDialog({ kind, slip, onClose }: { kind: PayeeKind; slip: SlipView; onClose: () => void }) {
  const tx = useCopy()
  const undo = useUnapproveSlip()
  const id = useId()
  const [reason, setReason] = useState('')
  return (
    <Dialog
      title={tx(S.unapproveTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={undo.isPending} />
          <button
            type="button" className="btn btn--danger" disabled={reason.trim() === '' || undo.isPending}
            onClick={() => undo.mutate({ kind, id: slip.payee.id, month: slip.month, reason: reason.trim() }, { onSuccess: onClose })}
          >
            {tx(S.unapprove)}
          </button>
        </>
      }
    >
      <p className="fh-hint">{tx(S.unapproveHint)}</p>
      <div className="field">
        <label className="field__label" htmlFor={id}>{tx(S.unapproveReason)}</label>
        <input id={id} className="input" maxLength={200} autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <ErrorLine error={undo.error} />
    </Dialog>
  )
}

/** إرسال: draw the payslip, upload it into the private chat the server opened, then post it with the owner's message. */
function useSendSlip(kind: PayeeKind, slip: SlipView, rows: SlipRow[], money: (n: number, c: string) => string) {
  const tx = useCopy()
  const { locale } = useI18n()
  const client = useQueryClient()
  const [state, setState] = useState<{ phase: 'idle' | 'sending' | 'sent' | 'failed'; error?: unknown }>({ phase: 'idle' })
  const send = async () => {
    setState({ phase: 'sending' })
    try {
      const opened = await payrollEngineApi.openSend(kind, slip.payee.id, slip.month)
      const month = monthLabel(slip.month, locale)
      const { blob, width, height } = await renderSlipImage({
        rtl: locale === 'ar',
        brand: tx(S.imageBrand),
        title: tx(S.imageTitle, { month }),
        name: slip.payee.name,
        sub: tx(S.imageDept, { dept: tx(deptLabel(slip.payee.dept)) }),
        rows: rows.map((r) => ({ label: r.label, calc: r.calc, amountText: `${r.sign === -1 ? '−' : ''}${money(r.amountMinor, slip.currency)}`, negative: r.sign === -1 })),
        totals: [
          { label: tx(S.earnings), text: money(slip.earningsMinor, slip.currency) },
          { label: tx(S.deductions), text: money(slip.deductionsMinor, slip.currency) },
          { label: tx(S.net), text: money(slip.netMinor, slip.currency), strong: true },
        ],
        highlights: slipHighlights(slip, tx).map((h) => ({ label: h.label, amountText: `+${money(h.amountMinor, slip.currency)}` })),
        notes: [],
      })
      const file = new File([blob], `payslip-${slip.month}.png`, { type: 'image/png' })
      const up = await chatApi.upload(opened.conversationId, file, 'customer')
      await payrollEngineApi.send(kind, slip.payee.id, {
        month: slip.month,
        attachment: { objectKey: up.objectKey, mimeType: 'image/png', byteSize: up.byteSize, width, height },
        clientMessageId: crypto.randomUUID(),
      })
      // The server recorded the send: the lists (sent / not sent) and this slip read it again.
      void client.invalidateQueries({ queryKey: payrollEngineKeys.all })
      setState({ phase: 'sent' })
    } catch (error) {
      setState({ phase: 'failed', error })
    }
  }
  return { state, send }
}

const num = (v: unknown) => Number(v ?? 0)
/** One "who changed what" line, in words. */
function activityText(a: NonNullable<SlipView['activity']>[number], tx: (p: Pair, v?: Record<string, string | number>) => string, money: (n: number, c: string) => string): string {
  const name = a.byName ?? '—'
  const d = a.detail
  switch (a.action) {
    case 'count_set': return tx(I.actCount, { name, item: String(d.item ?? ''), from: num(d.from), to: num(d.to) })
    case 'line_added': return tx(I.actLineAdded, { name, line: String(d.name ?? ''), amount: money(num(d.amountMinor), String(d.currency ?? 'EGP')) })
    case 'line_removed': return tx(I.actLineRemoved, { name, line: String(d.name ?? '') })
    case 'base_changed': return tx(I.actBase, { name, from: money(num(d.fromMinor), String(d.fromCurrency ?? 'EGP')), to: money(num(d.toMinor), String(d.toCurrency ?? 'EGP')) })
    case 'kpi_set': return tx(I.actKpi, { name })
    case 'submitted': return tx(I.actSubmitted, { name })
    case 'resubmitted': return tx(I.actResubmitted, { name })
    case 'withdrawn': return tx(I.actWithdrawn, { name })
    case 'returned_department': return tx(I.actReturnedDept, { name, note: String(d.note ?? '') })
    case 'returned': return tx(I.actReturned, { name, note: String(d.note ?? '') })
    case 'approved': return tx(I.actApproved, { name })
    case 'unapproved': return tx(I.actUnapproved, { name, reason: String(d.reason ?? '') })
    case 'paid': return tx(I.actPaid, { name })
    case 'item_added': case 'item_changed': case 'item_removed': return tx(I.actItem, { name })
    default: return tx(I.actOther, { name })
  }
}

/**
 * قسيمة المرتب: every line with its number, before approval; the inputs (KPI, name requests, bonuses, deductions) while it is a draft;
 * then approve → paid, إلغاء الاعتماد (owner, with a reason) and إرسال (as an image, to the person's private chat).
 */
export function PayslipPage() {
  const tx = useCopy()
  const { locale } = useI18n()
  const money = useMoneyText()
  const date = useDateText()
  const { kind: rawKind = '', id = '' } = useParams()
  const kind: PayeeKind = rawKind === 'staff' ? 'staff' : rawKind === 'former' ? 'former' : 'teacher'
  const [params] = useSearchParams()
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month')! : currentMonth()
  const dept = (params.get('dept') as PayDept | null) ?? undefined
  const q = useSlip(kind, id, month)
  const slip = q.data?.slip
  const [dialog, setDialog] = useState<null | 'bonus' | 'deduction' | 'names' | 'unapprove' | 'setup' | 'crosssell' | 'return' | 'students'>(null)
  const giveBack = useReturnSlip()
  const kpi = useSetKpi()
  const approve = useApproveSlip()
  const paid = useMarkPaid()
  const removeLine = useRemoveLine()
  const rows = slip ? slipRows(slip, tx, money) : []
  const sender = useSendSlip(kind, slip ?? ({} as SlipView), rows, money)
  const back = { to: hubPath('payroll', { ...(dept ? { dept } : {}), month }), label: tx(S.back) }
  const blockerText = (b: SlipView['blockers'][number]) => tx({ no_base: S.noBase, no_rate: S.noRate, time_kind_missing: S.timeMissing, negative_net: S.negativeNet }[b])
  const warnText = (w: SlipView['warnings'][number]) => tx(w.code === 'lessons_without_report' ? S.noReport : w.code === 'rate_not_set' ? S.rateNotSet : S.unpriced, { n: w.count })
  return (
    <div className="page fh-page">
      <div className="page__inner fh-slip">
        <Link to={back.to} className="fh-back">{back.label}</Link>
        <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
          {slip && (
            <>
              <header className="fh-slip__head">
                <h1 className="fh-slip__name">{slip.payee.name}</h1>
                <p className="fh-slip__sub">
                  {tx(deptLabel(slip.payee.dept))} · <bdi dir="ltr">{monthLabel(slip.month, locale)}</bdi>{' '}
                  <StatusBadge status={slip.status} />
                </p>
                {slip.approvedAt && <p className="fh-hint">{tx(S.approvedOn, { date: date(slip.approvedAt) })}{slip.paidAt ? ` · ${tx(S.paidOn, { date: date(slip.paidAt) })}` : ''}</p>}
              </header>

              {slip.blockers.map((b) => <p key={b} className="fh-alert" role="alert">{blockerText(b)}</p>)}
              {slip.warnings.map((w) => <p key={w.code} className="fh-note" role="status">{warnText(w)}</p>)}
              {slip.returnNote && (
                <p className="fh-note fh-returned" role="status" data-testid="slip-return-note">
                  {tx(I.returnedBanner, { note: slip.returnNote.note })} <span className="fh-block fh-hint">{tx(I.returnedHint)}</span>
                </p>
              )}
              {slip.stats && <TeacherStats stats={slip.stats} currency={slip.currency} />}

              <section aria-label={tx(S.lines)}>
                <ul className="fh-lines" data-testid="slip-lines">
                  {rows.map((r) => (
                    <li key={r.key} className="fh-line">
                      <span className="fh-line__text">
                        <span className="fh-line__label">{r.label}</span>
                        {r.calc && <span className="fh-line__calc">{r.calc}</span>}
                      </span>
                      <span className={r.sign === -1 ? 'fh-line__amt fh-neg' : 'fh-line__amt'}>
                        {r.sign === -1 && <span aria-hidden="true">−</span>}
                        <Money amountMinor={r.amountMinor} currency={slip.currency} />
                      </span>
                      {r.removableId && slip.canInput && (
                        <button type="button" className="btn fh-line__x" aria-label={`${tx(S.remove)}: ${r.label}`} disabled={removeLine.isPending} onClick={() => removeLine.mutate(r.removableId!)}>
                          ✕
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                {slipHighlights(slip, tx).map((h) => (
                  <p key={h.key} className="fh-highlight" data-testid={`slip-highlight-${h.key}`}>
                    <span>{h.label}</span>
                    <Money amountMinor={h.amountMinor} currency={slip.currency} />
                  </p>
                ))}
                <dl className="fh-totals">
                  <div><dt>{tx(S.earnings)}</dt><dd><Money amountMinor={slip.earningsMinor} currency={slip.currency} /></dd></div>
                  <div><dt>{tx(S.deductions)}</dt><dd><Money amountMinor={slip.deductionsMinor} currency={slip.currency} /></dd></div>
                  <div className="fh-totals__net" data-testid="slip-net"><dt>{tx(S.net)}</dt><dd><Money amountMinor={slip.netMinor} currency={slip.currency} size="lg" /></dd></div>
                </dl>
                {slip.usd && slip.currency !== 'USD' && <p className="fh-hint">{tx(S.usdNet, { usd: money(slip.usd.netUsdMinor, 'USD'), rate: slip.usd.rateUnitsPerUsd })}</p>}
                {slip.rate && kind === 'staff' && (
                  <p className="fh-hint" data-testid="slip-rate">
                    <bdi>
                      {slip.rate.frozen
                        ? tx(I.rateFrozen, { rate: slip.rate.egpPerUsd })
                        : tx(I.rateLine, { rate: slip.rate.egpPerUsd, date: slip.rate.date ? date(slip.rate.date) : '—', source: tx(sourceLabel(slip.rate.source)) })}
                    </bdi>
                  </p>
                )}
              </section>

              {slip.canInput && kind === 'staff' && (
                <section className="fh-inputs" aria-label={tx(I.countsTitle)}>
                  <h2 className="fh-h">{tx(I.countsTitle)}</h2>
                  {(slip.items ?? []).length === 0 ? (
                    <p className="fh-hint">{tx(I.countsEmpty)} {tx(I.countsEmptyAdd)}</p>
                  ) : (
                    <>
                      <p className="fh-hint">{tx(I.countsHint)}</p>
                      <ul className="fh-counts-list" data-testid="slip-counts">
                        {(slip.items ?? []).map((i) => <CountRow key={i.id} item={i} kind={kind} slip={slip} money={money} />)}
                      </ul>
                    </>
                  )}
                  {slip.kpiHit && (
                    <label className="fh-check fh-check--big">
                      <input type="checkbox" checked disabled={kpi.isPending} onChange={(e) => kpi.mutate({ kind, id: slip.payee.id, month: slip.month, kpiHit: e.target.checked })} />
                      <span>{tx(S.kpiHit)}</span>
                    </label>
                  )}
                  <div className="fh-actions">
                    <button type="button" className="btn" onClick={() => setDialog('bonus')}>{tx(I.adhocOpen)}</button>
                    {slip.payee.dept === 'operations' && <button type="button" className="btn" onClick={() => setDialog('crosssell')}>{tx(S.crossSellOpen)}</button>}
                    <button type="button" className="btn" onClick={() => setDialog('setup')}>{tx(I.baseEdit)}</button>
                  </div>
                  <ErrorLine error={kpi.error ?? removeLine.error} />
                </section>
              )}
              {slip.canInput && kind === 'teacher' && (
                <section className="fh-inputs" aria-label={tx(S.inputs)}>
                  <h2 className="fh-h">{tx(S.inputs)}</h2>
                  <label className="fh-check fh-check--big">
                    <input type="checkbox" checked={slip.kpiHit} disabled={kpi.isPending} onChange={(e) => kpi.mutate({ kind, id: slip.payee.id, month: slip.month, kpiHit: e.target.checked })} />
                    <span>
                      {tx(S.kpiHit)}
                      <span className="fh-hint fh-block">{tx(S.kpiHint)}</span>
                    </span>
                  </label>
                  <div className="fh-actions">
                    <button type="button" className="btn" onClick={() => setDialog('bonus')}>{tx(S.addBonus)}</button>
                    <button type="button" className="btn" onClick={() => setDialog('deduction')}>{tx(S.addDeduction)}</button>
                    <button type="button" className="btn" onClick={() => setDialog('names')}>{tx(S.nameRequests)}</button>
                    <button type="button" className="btn" onClick={() => setDialog('students')}>{tx(T.countOpen)}</button>
                    <button type="button" className="btn" onClick={() => setDialog('setup')}>{tx(P.setupTitle)}</button>
                  </div>
                  <ErrorLine error={kpi.error ?? removeLine.error} />
                </section>
              )}

              {slip.unapprovals.length > 0 && (
                <section aria-label={tx(S.history)}>
                  <h2 className="fh-h">{tx(S.history)}</h2>
                  <ul className="fh-history">
                    {slip.unapprovals.map((u, i) => <li key={i}>{tx(S.historyLine, { name: u.byName ?? '—', reason: u.reason })} <span className="fh-hint">{date(u.at)}</span></li>)}
                  </ul>
                </section>
              )}
              {(slip.activity ?? []).length > 0 && (
                <section aria-label={tx(I.activityTitle)}>
                  <h2 className="fh-h">{tx(I.activityTitle)}</h2>
                  <ul className="fh-history" data-testid="slip-activity">
                    {(slip.activity ?? []).map((a, i) => <li key={i}>{activityText(a, tx, money)} <span className="fh-hint">{date(a.at)}</span></li>)}
                  </ul>
                </section>
              )}
              {(slip.status === 'approved' || slip.status === 'paid') && <p className="fh-hint">{tx(S.frozen)}</p>}
              {slip.status === 'submitted' && <p className="fh-hint">{tx(P.submittedNote)}</p>}

              <div className="fh-bar">
                {slip.canApprove && (
                  <button type="button" className="btn btn--primary" disabled={approve.isPending} onClick={() => approve.mutate({ kind, id: slip.payee.id, month: slip.month })}>
                    {approve.isPending ? tx(S.approving) : tx(S.approve)}
                  </button>
                )}
                {slip.canMarkPaid && (
                  <button type="button" className="btn btn--primary" disabled={paid.isPending} onClick={() => paid.mutate({ kind, id: slip.payee.id, month: slip.month })}>
                    {paid.isPending ? tx(S.paying) : tx(S.markPaid)}
                  </button>
                )}
                {kind !== 'former' && (slip.status === 'approved' || slip.status === 'paid') && (
                  <button type="button" className="btn" disabled={sender.state.phase === 'sending'} onClick={() => void sender.send()}>
                    {sender.state.phase === 'sending' ? tx(S.sending) : tx(S.send)}
                  </button>
                )}
                {slip.canReturn && <button type="button" className="btn" onClick={() => setDialog('return')}>{tx(I.returnSlip)}</button>}
                {slip.canUnapprove && <button type="button" className="btn btn--danger" onClick={() => setDialog('unapprove')}>{tx(S.unapprove)}</button>}
              </div>
              <ErrorLine error={approve.error ?? paid.error} />
              {sender.state.phase === 'sent' && <p className="fh-ok" role="status">{tx(S.sent, { name: slip.payee.name })}</p>}
              {sender.state.phase === 'failed' && (
                <>
                  <p className="fh-alert" role="alert">{tx(S.sendFail)}</p>
                  <ErrorLine error={sender.state.error} />
                </>
              )}
              {kind !== 'former' && (slip.status === 'approved' || slip.status === 'paid') && sender.state.phase === 'idle' && <p className="fh-hint">{tx(S.sendHint)}</p>}

              {dialog === 'bonus' || dialog === 'deduction' ? <LineDialog kind={kind} slip={slip} line={dialog} onClose={() => setDialog(null)} /> : null}
              {dialog === 'return' && (
                <ReasonDialog
                  title={tx(I.returnSlipTitle)} label={tx(I.returnLabel)} confirmLabel={tx(I.returnConfirm)} isPending={giveBack.isPending} error={giveBack.error}
                  onClose={() => setDialog(null)}
                  onConfirm={(note) => giveBack.mutate({ kind, id: slip.payee.id, month: slip.month, note }, { onSuccess: () => setDialog(null) })}
                />
              )}
              {dialog === 'names' && <NameRequestsDialog slip={slip} onClose={() => setDialog(null)} />}
              {dialog === 'students' && <StudentCountDialog teacherId={slip.payee.id} month={slip.month} onClose={() => setDialog(null)} />}
              {dialog === 'crosssell' && <CrossSellDialog slip={slip} onClose={() => setDialog(null)} />}
              {dialog === 'unapprove' && <UnapproveDialog kind={kind} slip={slip} onClose={() => setDialog(null)} />}
              {dialog === 'setup' && (
                <PayeeDialog dept={slip.payee.dept} kind={kind === 'staff' ? 'staff' : 'teacher'} month={slip.month} person={{ id: slip.payee.id, name: slip.payee.name }} current={{ timeKind: slip.payee.timeKind }} onClose={() => setDialog(null)} />
              )}
            </>
          )}
        </QueryBoundary>
      </div>
    </div>
  )
}
