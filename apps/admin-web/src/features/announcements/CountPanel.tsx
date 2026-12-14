import { useI18n } from '@/core/i18n/I18nProvider'
import { Icon } from '@/shared/components/Icon'
import { fill, usePlural, useText } from '@/features/admin/copy'
import type { AudienceEstimate } from './api'
import { A, COUNT_FAMILIES, COUNT_PEOPLE, COUNT_TEACHERS } from './copy'

/**
 * The live count beside the builder: matched, then how many of them a push can
 * reach, and why the rest are in-app only. Counts only, never names.
 */
export function CountPanel({
  hasAudience,
  estimate,
  loading,
  error,
  supervisor = false,
  payTypeChosen = false,
  lockedLine,
}: {
  hasAudience: boolean
  estimate: AudienceEstimate | undefined
  loading: boolean
  error: unknown
  /** Supervisor scope: only her own families are counted. */
  supervisor?: boolean
  /** Super admin, teachers by pay type: say how many teachers with no pay type are left out. */
  payTypeChosen?: boolean
  /** A department manager's fixed audience, as one line ("All families: N"). */
  lockedLine?: string
}) {
  const tx = useText()
  const plural = usePlural()
  const { number } = useI18n()

  const skipped = estimate?.skippedRateLimited ?? 0
  const skippedNote =
    skipped > 0 ? (
      <p className="ann-count__skipped" role="note">
        <Icon name="info" size={14} /> {fill(tx(A.skippedRateLimited), { families: plural(COUNT_FAMILIES, skipped) })}
      </p>
    ) : null

  const unknownPay = payTypeChosen ? (estimate?.excluded.unknownPayType ?? 0) : 0
  const payNote =
    unknownPay > 0 ? (
      <p className="ann-count__skipped" role="note" data-testid="unknown-pay-type">
        <Icon name="info" size={14} /> {fill(tx(unknownPay === 1 ? A.unknownPayTypeNoteOne : A.unknownPayTypeNote), { teachers: plural(COUNT_TEACHERS, unknownPay) })}
      </p>
    ) : null

  let body
  if (!hasAudience) {
    body = <p className="field__hint">{tx(A.countPick)}</p>
  } else if (error && !estimate) {
    body = <p className="field__error" role="alert">{tx(A.countFailed)}</p>
  } else if (!estimate || loading) {
    body = <p className="ann-count__muted">{tx(A.counting)}</p>
  } else if (estimate.matched === 0) {
    body = (
      <>
        <p className="field__error">{tx(A.countEmpty)}</p>
        {skippedNote}
        {payNote}
      </>
    )
  } else {
    const ex = estimate.excluded
    const reasons: Array<[string, number | undefined]> = [
      [tx(A.exNoDevice), ex.noDevice],
      [tx(A.exOptedOut), ex.optedOut],
      [tx(A.exUnknownCountry), ex.unknownCountry],
      [tx(A.exUnknownPlan), ex.unknownPlan],
    ]
    const shown = reasons.filter(([, n]) => (n ?? 0) > 0)
    body = (
      <>
        <p className="ann-count__big">{plural(COUNT_PEOPLE, estimate.matched)}</p>
        {lockedLine && <p className="field__hint">{lockedLine}</p>}
        {supervisor && <p className="field__hint">{tx(A.lockedAudience)}: {plural(COUNT_FAMILIES, estimate.families)}</p>}
        {skippedNote}
        {payNote}
        <dl className="ann-count__grid">
          <Stat label={tx(A.matched)} value={number(estimate.matched)} />
          <Stat label={tx(A.reachable)} value={number(estimate.reachable)} />
          <Stat label={tx(A.optedIn)} value={number(estimate.optedIn)} />
          <Stat label={tx(A.willPush)} value={number(estimate.willReceive)} key_="will" strong />
          <Stat label={tx(A.inboxOnly)} value={number(estimate.inboxOnly)} key_="inbox" />
        </dl>
        <p className="field__hint">{tx(A.inboxOnlyHint)}</p>
        {shown.length > 0 && (
          <div className="ann-count__excluded">
            <h4>{tx(A.excluded)}</h4>
            <ul>
              {shown.map(([label, n]) => (
                <li key={label}>
                  <span>{label}</span>
                  <span className="ann-count__n">{number(n ?? 0)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </>
    )
  }

  return (
    <section className="ann-count" aria-label={tx(A.countTitle)} aria-live="polite" aria-busy={loading}>
      <h3 className="ann-count__title">
        <Icon name="users" size={16} /> {tx(A.countTitle)}
      </h3>
      {body}
    </section>
  )
}

function Stat({ label, value, strong, key_ }: { label: string; value: string; strong?: boolean; key_?: string }) {
  return (
    <div className={strong ? 'ann-count__stat ann-count__stat--strong' : 'ann-count__stat'} data-stat={key_}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
