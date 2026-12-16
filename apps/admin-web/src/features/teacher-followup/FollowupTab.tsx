import { useSearchParams } from 'react-router-dom'
import { LOCALE_TAG, useI18n } from '@/core/i18n/I18nProvider'
import { MonthPicker } from '@/features/teachers/MonthPicker'
import { QueryBoundary } from '@/shared/components/States'
import { cairoMonth, useTeacherFollowup } from './api'
import type { Pair } from './copy'
import { F, ITEM_LABEL, ITEM_STATUS, OUTCOME_LABEL, SECTION_LABEL, useCopy } from './copy'
import { useCounts } from './useHours'
import { ITEM_SECTIONS, OUTCOMES, type FollowupItem, type ItemSection, type OutcomeGroup, type TeacherFollowup } from './types'
import '@/features/teacher-files/teacher-files.css'
import './followup.css'

/**
 * The teacher file's Follow-up tab: lesson cards (one per outcome, grouped by
 * scheduled length, with a total line), then the record sections. The month
 * lives in the URL (`?tab=followup&month=`) so the summary can deep-link here.
 */
export function FollowupTab({ teacherId }: { teacherId: string }) {
  const tx = useCopy()
  const [params, setParams] = useSearchParams()
  const asked = params.get('month')
  const month = asked && /^\d{4}-\d{2}$/.test(asked) ? asked : cairoMonth()
  const setMonth = (m: string) => {
    const p = new URLSearchParams(params)
    p.set('month', m)
    setParams(p, { replace: true })
  }
  const q = useTeacherFollowup(teacherId, month, true)
  return (
    <>
      <section className="tf-section" aria-label={tx(F.lessonsByOutcome)}>
        <div className="tf-section__head">
          <h2 className="tf-section__title">{tx(F.lessonsByOutcome)}</h2>
          <div className="tf-actions">
            <MonthPicker value={month} onChange={setMonth} label={tx(F.month)} />
          </div>
        </div>
        <p className="tf-muted">
          {tx(F.hoursNote)} · {tx(F.timezoneNote)}
        </p>
        <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
          {q.data && (
            <div className="fu-cards">
              {OUTCOMES.map((o) => (
                <OutcomeCard key={o} outcome={o} group={q.data.groups[o]} />
              ))}
            </div>
          )}
        </QueryBoundary>
      </section>
      {q.data && ITEM_SECTIONS.map((s) => <ItemsSection key={s} section={s} data={q.data} />)}
    </>
  )
}

const labelOf = (m: Record<string, Pair>, code: string, tx: (p: Pair) => string): string => {
  const p = m[code]
  return p ? tx(p) : code
}

function OutcomeCard({ outcome, group }: { outcome: (typeof OUTCOMES)[number]; group: OutcomeGroup }) {
  const tx = useCopy()
  const { hours, classes, minutesText } = useCounts()
  const title = tx(OUTCOME_LABEL[outcome])
  return (
    <article className="fu-card" aria-label={title}>
      <h3 className="fu-card__title">{title}</h3>
      {group.byLength.length === 0 ? (
        <p className="tf-muted">{tx(F.none)}</p>
      ) : (
        <ul className="fu-card__lines">
          {group.byLength.map((l) => (
            <li key={l.minutes}>
              {tx(F.lengthLine, { minutes: minutesText(l.minutes), classes: classes(l.classes), hours: hours(l.totalMinutes) })}
            </li>
          ))}
        </ul>
      )}
      <p className="fu-card__total">{tx(F.totalLine, { classes: classes(group.total.classes), hours: hours(group.total.totalMinutes) })}</p>
    </article>
  )
}

function ItemsSection({ section, data }: { section: ItemSection; data: TeacherFollowup }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const title = tx(SECTION_LABEL[section])
  const items: FollowupItem[] = data[section] ?? []
  const missing = data.missing.includes(section)
  const when = (d: string) => {
    const t = new Date(d)
    return Number.isNaN(t.getTime())
      ? d
      : new Intl.DateTimeFormat(LOCALE_TAG[locale], { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' }).format(t)
  }
  return (
    <section className="tf-section" aria-label={title}>
      <div className="tf-section__head">
        <h2 className="tf-section__title">{title}</h2>
      </div>
      {missing ? (
        <p className="tf-muted">{tx(F.noSource)}</p>
      ) : items.length === 0 ? (
        <p className="tf-muted">{tx(F.none)}</p>
      ) : (
        <div className="table-wrap">
          <table className="table" aria-label={title}>
            <thead>
              <tr>
                <th scope="col">{tx(F.date)}</th>
                <th scope="col">{tx(F.what)}</th>
                <th scope="col">{tx(F.status)}</th>
                <th scope="col">{tx(F.author)}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>{when(i.date)}</td>
                  <td>{labelOf(ITEM_LABEL, i.label, tx)}</td>
                  <td>{i.status ? (labelOf(ITEM_STATUS, i.status, tx)) : ''}</td>
                  <td>{i.authorDeleted ? tx(F.deletedAccount) : (i.authorName ?? '')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
