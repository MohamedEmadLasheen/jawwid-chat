import { Link } from 'react-router-dom'
import { LOCALE_TAG, useI18n } from '@/core/i18n/I18nProvider'
import { QueryBoundary } from '@/shared/components/States'
import { useTeacherFollowup } from './api'
import { COLUMN, F, ITEM_LABEL, ITEM_STATUS, useCopy, type Pair } from './copy'
import { useCounts } from './useHours'
import type { FollowupItem, LessonList, LessonListKey, TeacherFollowup } from './types'
import './followup.css'

type Tone = 'plain' | 'red' | 'green'

/** `YYYY-MM-DD` (or an ISO instant) as a short day in the reader's language. */
function useDay() {
  const { locale } = useI18n()
  return (d: string) => {
    const t = new Date(`${d.slice(0, 10)}T12:00:00Z`)
    return Number.isNaN(t.getTime()) ? d : new Intl.DateTimeFormat(LOCALE_TAG[locale], { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(t)
  }
}

/**
 * One teacher's month, laid out for reading rather than comparing: every subject its own section, a large figure, and
 * under it the lines behind it (date, and the student where there is one). The figures are the month summary's own.
 */
export function OneTeacherView({
  teacherId,
  month,
  fileHref,
  onAllTeachers,
}: {
  teacherId: string
  month: string
  /** The teacher's file on its follow-up tab, when the caller may open files. */
  fileHref: string | null
  onAllTeachers: () => void
}) {
  const tx = useCopy()
  const { number, hoursFigure } = useCounts()
  const q = useTeacherFollowup(teacherId, month, true)
  return (
    <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
      {q.data && (
        <div className="ot">
          <header className="ot-hero">
            <div className="ot-hero__name">
              <h3>{q.data.teacherName ?? ''}</h3>
              <button type="button" className="ot-back" onClick={onAllTeachers}>
                <span aria-hidden="true" className="ot-back__arrow">›</span> {tx(F.backToAll)}
              </button>
              {fileHref && (
                <Link className="ot-file" to={fileHref}>
                  {tx(F.openFile, { name: q.data.teacherName ?? '' })}
                </Link>
              )}
            </div>
            <Fig value={number(q.data.groups.completed.total.classes)} label={tx(F.oneCompleted)} />
            <Fig value={hoursFigure(q.data.groups.completed.total.totalMinutes)} label={tx(F.oneHours)} />
            <Fig value={number(q.data.groups.upcoming.total.classes)} label={tx(F.oneUpcoming)} tone="teal" />
          </header>
          <div className="ot-grid">
            <LessonSection data={q.data} list="noReport" column="noReport" tone="red" />
            <LessonSection data={q.data} list="studentApology" column="studentApology" extra={<MadeUpBar data={q.data} />} />
            <LessonSection data={q.data} list="madeUp" column="studentApologyMadeUp" tone="green" />
            <LessonSection data={q.data} list="teacherApology" column="teacherApology" />
            <LessonSection data={q.data} list="studentNoShow" column="studentNoShow" />
            <LessonSection data={q.data} list="teacherNoShow" column="teacherNoShow" tone="red" />
            <LessonSection data={q.data} list="subscribedTrials" column="trialsSubscribed" tone="green" extra={<TrialCount data={q.data} />} />
            <ItemSection title={tx(COLUMN.lateness)} items={q.data.lateness} />
            <ItemSection title={tx(COLUMN.leaves)} items={q.data.leaves} />
            <ItemSection title={tx(COLUMN.complaints)} items={q.data.complaints} tone="red" />
            <ItemSection title={tx(COLUMN.praise)} items={q.data.praise} />
          </div>
        </div>
      )}
    </QueryBoundary>
  )
}

function Fig({ value, label, tone }: { value: string; label: string; tone?: 'teal' }) {
  return (
    <div className="ot-fig">
      <b className={tone ? `ot-fig__v ot-fig__v--${tone}` : 'ot-fig__v'}><bdi>{value}</bdi></b>
      <small>{label}</small>
    </div>
  )
}

const Big = ({ n, tone }: { n: number; tone: Tone }) => {
  const { number } = useCounts()
  return <span className={`ot-big ${n > 0 && tone !== 'plain' ? `ot-big--${tone}` : ''} ${n === 0 ? 'ot-big--zero' : ''}`}><bdi>{number(n)}</bdi></span>
}

function MadeUpBar({ data }: { data: TeacherFollowup }) {
  const tx = useCopy()
  const { number } = useCounts()
  const n = data.lists?.studentApology.total ?? 0
  const m = data.lists?.madeUp.total ?? 0
  if (n === 0) return null
  return (
    <>
      <div className="ot-prog" role="img" aria-label={tx(F.madeUpOf, { m: number(m), n: number(n) })}>
        <i style={{ inlineSize: `${(m / n) * 100}%` }} />
      </div>
      <small className="ot-muted">{tx(F.madeUpOf, { m: number(m), n: number(n) })}</small>
    </>
  )
}

function TrialCount({ data }: { data: TeacherFollowup }) {
  const tx = useCopy()
  const { number } = useCounts()
  return (
    <p className="ot-muted ot-trials">
      {tx(COLUMN.trials)}: <b><bdi>{number(data.groups.trials.total.classes)}</bdi></b>
    </p>
  )
}

/** A section that lists lessons: the figure, then one line per lesson (date, time, student). */
function LessonSection({
  data, list, column, tone = 'plain', extra,
}: {
  data: TeacherFollowup
  list: LessonListKey
  column: keyof typeof COLUMN
  tone?: Tone
  extra?: React.ReactNode
}) {
  const tx = useCopy()
  const day = useDay()
  const { number } = useCounts()
  const l: LessonList = data.lists?.[list] ?? { total: 0, hidden: 0, items: [] }
  const title = tx(COLUMN[column])
  return (
    <section className={`ot-sec ot-sec--${l.total > 0 ? tone : 'plain'}`} aria-label={title}>
      <h4>{title}</h4>
      <Big n={l.total} tone={tone} />
      {extra}
      <Lines empty={l.total === 0}>
        {l.items.map((i) => (
          <li key={i.id}>
            <span className="ot-line__main">{i.student ?? tx(F.erasedStudent)}</span>
            <time className="ot-line__when">
              {list === 'madeUp' && i.madeUpDate ? `${day(i.date)} · ${tx(F.madeUpOn, { d: day(i.madeUpDate) })}` : `${day(i.date)} · ${i.time}`}
            </time>
          </li>
        ))}
        {l.hidden > 0 && <li className="ot-hidden">{tx(F.hiddenLines, { n: number(l.hidden) })}</li>}
      </Lines>
    </section>
  )
}

/** A section of dated records (lateness, leaves, complaints, praise): date, what it is, its status. */
function ItemSection({ title, items, tone = 'plain' }: { title: string; items: FollowupItem[]; tone?: Tone }) {
  const tx = useCopy()
  const day = useDay()
  const labelOf = (m: Record<string, Pair>, code: string) => (m[code] ? tx(m[code]) : code)
  return (
    <section className={`ot-sec ot-sec--${items.length > 0 ? tone : 'plain'}`} aria-label={title}>
      <h4>{title}</h4>
      <Big n={items.length} tone={tone} />
      <Lines empty={items.length === 0}>
        {items.map((i) => (
          <li key={i.id}>
            <span className="ot-line__main">
              {labelOf(ITEM_LABEL, i.label)}
              {i.status ? <span className="ot-tag">{labelOf(ITEM_STATUS, i.status)}</span> : null}
            </span>
            <time className="ot-line__when">{day(i.date)}</time>
          </li>
        ))}
      </Lines>
    </section>
  )
}

function Lines({ empty, children }: { empty: boolean; children: React.ReactNode }) {
  const tx = useCopy()
  if (empty) return <p className="ot-muted">{tx(F.noLines)}</p>
  return <ul className="ot-lines">{children}</ul>
}
