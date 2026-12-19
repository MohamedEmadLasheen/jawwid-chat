import { useId, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ErrorLine } from '@/features/money-out/Forms'
import { currentMonth } from '@/features/money-in/format'
import { parseAmount } from '@/features/money-out/format'
import { Money } from '@/features/payments/Money'
import { chatApi } from '@/features/chat/chatApi'
import { payrollEngineApi, payrollEngineKeys, type PayDept, type PayeeKind, type SlipView } from '@/features/payroll-engine/api'
import {
  useAddLine, useApproveSlip, useCrossSell, useMarkPaid, useNameRequests, useRemoveLine, useSetCrossSell, useSetKpi, useSetNameRequest, useSlip, useUnapproveSlip,
} from '@/features/payroll-engine/hooks'
import { P, S, monthLabel, useCopy } from './copy'
import { useDateText, useMoneyText } from './format'
import { hubPath } from './paths'
import { PayeeDialog, StatusBadge, deptLabel } from './PayrollTab'
import { TeacherStats } from './TeacherStats'
import { renderSlipImage } from './slipImage'
import { slipHighlights, slipRows, type SlipRow } from './slipRows'
import './finance-hub.css'

function LineDialog({ kind, slip, line, onClose }: { kind: PayeeKind; slip: SlipView; line: 'bonus' | 'deduction'; onClose: () => void }) {
  const tx = useCopy()
  const add = useAddLine()
  const ids = { a: useId(), r: useId() }
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const parsed = parseAmount(amount)
  return (
    <Dialog
      title={tx(line === 'bonus' ? S.addBonus : S.addDeduction)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={add.isPending} />
          <button
            type="button" className="btn btn--primary" disabled={!parsed || reason.trim() === '' || add.isPending}
            onClick={() => parsed && add.mutate({ kind, id: slip.payee.id, month: slip.month, line, amount: parsed, reason: reason.trim() }, { onSuccess: onClose })}
          >
            {add.isPending ? tx(P.saving) : tx(P.save)}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor={ids.a}>{tx(S.amount)} ({slip.currency})</label>
        <input id={ids.a} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <span className="field__hint">{parsed ? '' : tx(P.setupBad)}</span>
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.r}>{tx(S.reason)}</label>
        <input id={ids.r} className="input" maxLength={200} autoComplete="off" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <ErrorLine error={add.error} />
    </Dialog>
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
  const kind: PayeeKind = rawKind === 'staff' ? 'staff' : 'teacher'
  const [params] = useSearchParams()
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month')! : currentMonth()
  const dept = (params.get('dept') as PayDept | null) ?? undefined
  const q = useSlip(kind, id, month)
  const slip = q.data?.slip
  const [dialog, setDialog] = useState<null | 'bonus' | 'deduction' | 'names' | 'unapprove' | 'setup' | 'crosssell'>(null)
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
              </section>

              {slip.canInput && (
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
                    {kind === 'teacher' && <button type="button" className="btn" onClick={() => setDialog('names')}>{tx(S.nameRequests)}</button>}
                    {kind === 'staff' && slip.payee.dept === 'operations' && <button type="button" className="btn" onClick={() => setDialog('crosssell')}>{tx(S.crossSellOpen)}</button>}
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
                {(slip.status === 'approved' || slip.status === 'paid') && (
                  <button type="button" className="btn" disabled={sender.state.phase === 'sending'} onClick={() => void sender.send()}>
                    {sender.state.phase === 'sending' ? tx(S.sending) : tx(S.send)}
                  </button>
                )}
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
              {(slip.status === 'approved' || slip.status === 'paid') && sender.state.phase === 'idle' && <p className="fh-hint">{tx(S.sendHint)}</p>}

              {dialog === 'bonus' || dialog === 'deduction' ? <LineDialog kind={kind} slip={slip} line={dialog} onClose={() => setDialog(null)} /> : null}
              {dialog === 'names' && <NameRequestsDialog slip={slip} onClose={() => setDialog(null)} />}
              {dialog === 'crosssell' && <CrossSellDialog slip={slip} onClose={() => setDialog(null)} />}
              {dialog === 'unapprove' && <UnapproveDialog kind={kind} slip={slip} onClose={() => setDialog(null)} />}
              {dialog === 'setup' && (
                <PayeeDialog dept={slip.payee.dept} kind={kind} person={{ id: slip.payee.id, name: slip.payee.name }} current={{ timeKind: slip.payee.timeKind }} onClose={() => setDialog(null)} />
              )}
            </>
          )}
        </QueryBoundary>
      </div>
    </div>
  )
}
