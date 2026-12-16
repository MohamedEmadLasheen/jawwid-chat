import { useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ApiError } from '@/core/api/errors'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { Money } from '@/features/payments/Money'
import type { UnmatchedCharge } from './api'
import { M, useCopy } from './copy'
import { useFamilySearch, useIgnore, useMatch, useUnmatched } from './hooks'

/** Super admin only; hidden when nothing waits. */
export function NeedsMatching() {
  const tx = useCopy()
  const q = useUnmatched(true)
  const [ignoring, setIgnoring] = useState<UnmatchedCharge | null>(null)
  const ignore = useIgnore()
  const rows = q.data?.rows ?? []
  if (rows.length === 0) return null
  return (
    <section className="mi-match" aria-label={tx(M.needsMatching)}>
      <h2 className="mi-match__title">{tx(M.needsMatching)}</h2>
      <p className="field__hint">{tx(M.needsMatchingHint)}</p>
      <ul className="mi-match__list">
        {rows.map((c) => (
          <UnmatchedItem key={c.id} charge={c} onIgnore={() => setIgnoring(c)} />
        ))}
      </ul>
      {ignoring && (
        <ReasonDialog
          title={tx(M.ignoreTitle)}
          label={tx(M.reason)}
          confirmLabel={tx(M.ignoreConfirm)}
          isPending={ignore.isPending}
          error={ignore.error}
          onClose={() => setIgnoring(null)}
          onConfirm={(reason) => ignore.mutate({ id: ignoring.id, reason }, { onSuccess: () => setIgnoring(null) })}
        />
      )}
    </section>
  )
}

function UnmatchedItem({ charge, onIgnore }: { charge: UnmatchedCharge; onIgnore: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const [text, setText] = useState('')
  const search = useFamilySearch(text)
  const match = useMatch()
  const found = text.trim().length >= 2 ? (search.data?.rows ?? []) : []
  return (
    <li className="mi-match__item">
      <div className="mi-match__what">
        <Money amountMinor={charge.amountMinor} currency={charge.currency} />
        <time dir="ltr" dateTime={charge.paidOn}>
          {charge.paidOn}
        </time>
        {charge.payerEmail && (
          <span className="mi-sub" dir="ltr">
            {tx(M.payer)}: {charge.payerEmail}
          </span>
        )}
        {charge.customerId && (
          <span className="mi-sub" dir="ltr">
            {tx(M.customer)}: {charge.customerId}
          </span>
        )}
      </div>
      <div className="mi-match__how">
        <input
          className="input"
          type="search" dir="auto"
          value={text}
          placeholder={tx(M.searchFamily)}
          aria-label={tx(M.searchFamilyFor, { amount: `${(charge.amountMinor / 100).toFixed(2)} ${charge.currency}` })}
          onChange={(e) => setText(e.target.value)}
        />
        {text.trim().length >= 2 && !search.isLoading && found.length === 0 && <p className="field__hint">{tx(M.noFamilies)}</p>}
        {found.length > 0 && (
          <ul className="mi-match__found">
            {found.map((f) => (
              <li key={f.id}>
                <span>{f.name}</span>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={match.isPending}
                  aria-label={tx(M.matchTo, { name: f.name })}
                  onClick={() => match.mutate({ id: charge.id, familyId: f.id })}
                >
                  {tx(M.match)}
                </button>
              </li>
            ))}
          </ul>
        )}
        {match.error != null && (
          <div className="field__error" role="alert">
            {match.error instanceof ApiError ? match.error.localized(locale) : tx({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' })}
          </div>
        )}
        <button type="button" className="btn" onClick={onIgnore}>
          {tx(M.ignore)}
        </button>
      </div>
    </li>
  )
}
