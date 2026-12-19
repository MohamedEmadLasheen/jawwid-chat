import { useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ApiError } from '@/core/api/errors'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { moneyParts } from '@/features/instalments/copy'
import type { AccountSummary, PurgePreview } from './api'
import { describeError, useCopy } from './copy'
import { usePurge, usePurgePreview } from './hooks'
import { KEPT_LABEL, P, TABLE_LABEL } from './purgeCopy'

/** The same comparison the server makes: ignoring case and repeated spaces. */
export function sameName(typed: string, name: string): boolean {
  const norm = (x: string) => x.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
  return name.length > 0 && norm(typed) === norm(name)
}

/**
 * PD-73 "Delete account completely". It shows what the database would delete (the preview is the
 * real deletion, rolled back), what stops it, and asks for the person's name and a reason. Nothing
 * here decides anything: the server decides who may, and refuses what must not go.
 */
export function PurgeDialog({ account, onClose }: { account: AccountSummary; onClose: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const preview = usePurgePreview(account.accountId)
  const purge = usePurge()
  const [typed, setTyped] = useState('')
  const [reason, setReason] = useState('')
  const data = preview.data
  const blocked = (data?.blockers.length ?? 0) > 0
  const ready = data !== undefined && !blocked && sameName(typed, data.name) && reason.trim().length > 0

  const money = (minor: number, currency: string) => {
    const m = moneyParts(minor, currency, locale)
    return `${m.number} ${m.unit}`.trim()
  }

  return (
    <Dialog
      title={tx(P.title, { name: account.name })}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button
            type="button"
            className="btn btn--danger"
            disabled={!ready || purge.isPending}
            onClick={() =>
              purge.mutate({ id: account.accountId, reason: reason.trim(), confirmName: typed }, { onSuccess: onClose })
            }
          >
            {purge.isPending ? tx({ en: '…', ar: '…' }) : tx(P.confirm)}
          </button>
        </>
      }
    >
      <p role="alert">
        <strong>{tx(P.warn)}</strong>
      </p>
      {preview.isLoading && <p role="status">{tx(P.loading)}</p>}
      {preview.error != null && (
        <p className="field__error" role="alert">
          {tx(P.previewFailed)} {describeError(preview.error, locale)}
        </p>
      )}
      {data && (
        <>
          {blocked && (
            <section aria-label={tx(P.blockedHead)}>
              <h3>{tx(P.blockedHead)}</h3>
              <ul>
                {data.blockers.map((b, i) => (
                  <li key={i}>{blockerText(b, tx, money)}</li>
                ))}
              </ul>
            </section>
          )}
          <section aria-label={tx(P.willDelete)}>
            <h3>{tx(P.willDelete)}</h3>
            <ul>{summaryLines(data, tx, locale, money).map((l) => <li key={l.key}>{l.text}</li>)}</ul>
          </section>
          {data.keptTotal > 0 && (
            <section aria-label={tx(P.keptHead)}>
              <h3>{tx(P.keptHead)}</h3>
              <p>{tx(P.keptTotal, { n: data.keptTotal })}</p>
              <ul>
                {Object.entries(data.kept).map(([table, n]) => (
                  <li key={table}>{`${KEPT_LABEL[table] ? tx(KEPT_LABEL[table]) : table}: ${n}`}</li>
                ))}
              </ul>
              <p>{tx(P.keptNote)}</p>
            </section>
          )}
          {data.warnings.length > 0 && (
            <section aria-label={tx(P.warningsHead)}>
              <h3>{tx(P.warningsHead)}</h3>
              <ul>
                {data.warnings.map((w) => (
                  <li key={w.code}>{tx((P as Record<string, { en: string; ar: string }>)[w.code] ?? { en: w.code, ar: w.code }, { n: w.count ?? 0 })}</li>
                ))}
              </ul>
            </section>
          )}
          <label className="field">
            <span className="field__label">{tx(P.typeName, { name: data.name })}</span>
            <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" disabled={blocked} />
          </label>
          <label className="field">
            <span className="field__label">{tx(P.reason)}</span>
            <textarea className="textarea" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} disabled={blocked} />
          </label>
        </>
      )}
      {purge.error != null && (
        <div className="field__error" role="alert">
          {purgeError(purge.error, tx, locale, money)}
        </div>
      )}
    </Dialog>
  )
}

type Tx = ReturnType<typeof useCopy>

function summaryLines(data: PurgePreview, tx: Tx, locale: 'ar' | 'en', money: (m: number, c: string) => string) {
  const lines: Array<{ key: string; text: string }> = []
  let other = 0
  for (const [table, n] of Object.entries(data.tables)) {
    const label = TABLE_LABEL[table]
    if (label) lines.push({ key: table, text: `${tx(label)}: ${n}` })
    else other += n
  }
  if (other > 0) lines.push({ key: '_other', text: `${tx(P.other)}: ${other}` })
  for (const i of data.invoices) lines.push({ key: `inv-${i.currency}`, text: `${tx(P.invoices)}: ${i.count} — ${money(i.totalMinor, i.currency)}` })
  for (const i of data.instalments) {
    lines.push({
      key: `ins-${i.currency}`,
      text: `${tx(P.instalments)}: ${i.count} — ${money(i.totalMinor, i.currency)} (${tx(P.paidOf, { paid: i.paid })})`,
    })
  }
  for (const p of data.payments) lines.push({ key: `pay-${p.currency}-${p.method}`, text: `${tx(P.payments)} (${p.method}): ${p.count} — ${money(p.totalMinor, p.currency)}` })
  void locale
  return lines
}

function blockerText(b: { code: string; [k: string]: unknown }, tx: Tx, money: (m: number, c: string) => string): string {
  const pair = (P as Record<string, { en: string; ar: string }>)[b.code]
  if (!pair) return b.code
  if (b.code === 'live_card_payment') {
    return tx(pair, {
      amount: money(Number(b.amountMinor), String(b.currency)),
      date: String(b.paidOn ?? ''),
      last4: String(b.cardLast4 ?? '••••'),
    })
  }
  return tx(pair, { table: String(b.table ?? ''), detail: String(b.detail ?? '') })
}

function purgeError(error: unknown, tx: Tx, locale: 'ar' | 'en', money: (m: number, c: string) => string): string {
  if (error instanceof ApiError && error.code === 'COMM.ACCOUNT_ADMIN_STATE') {
    const blockers = (error.detail as { blockers?: Array<{ code: string }> } | undefined)?.blockers
    if (blockers?.length) return blockers.map((b) => blockerText(b, tx, money)).join(' ')
    return tx(P.busy)
  }
  return describeError(error, locale)
}
