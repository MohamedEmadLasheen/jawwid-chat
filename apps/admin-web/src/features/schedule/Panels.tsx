import { useEffect, useRef, useState } from 'react'
import { withSubject } from '@/features/subjects/copy'
import { Link } from 'react-router-dom'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ACADEMY_ZONE, DISPLAY_ZONES, clock12In, isoToAcademyWallClock } from '@/core/time/academyTime'
import { Dialog } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import { studentPath } from '@/features/profiles/api'
import type { CalendarLesson, CalendarStats, Supervisor } from './api'
import { useCalendarStats } from './hooks'
import { VIEWS, apiQuery, type View, type ViewState } from './viewState'
import { CATEGORY_LABEL, KIND_LABEL, VIEW_LABEL, OUTCOME_LABEL, S, STATUS_LABEL, dayLabel, hoursOf, joinList, percentOf, useScheduleText } from './copy'
import { isGroupLesson, lessonTime } from './Timeline'
import { MoveOneLessonDialog } from '@/features/teachers/LessonDialogs'
import { PauseStudentDialog, ReturnNowDialog } from './PauseActions'
import { CancelTrialDialog, MoveTrialDialog } from './TrialActions'
import { WeeklyChangeDialog } from '@/features/teachers/WeeklyChangeDialog'
import { PALETTE, isPaletteKey, swatchClass } from './palette'
import { GroupLessonPanel } from '@/features/lesson-groups/GroupLessonPanel'

/**
 * PD-38: the view's figures, the by-teacher table, the legend (a "?" in the
 * header) and one lesson's details. The figures come from GET /calendar/stats
 * with the calendar's own filters, so they and the grid read the same rows.
 */

/**
 * Four figures for exactly what is shown, set small beside the filters: how much
 * of the shift time is used (the key one), shift time nobody holds (where a
 * trial can go), booked hours, and leave.
 */
export function Figures({ stats, loading }: { stats: CalendarStats | undefined; loading: boolean }) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  // The figures appear with their numbers, never as an empty frame.
  if (!stats) return null
  const c = stats.capacity
  const base = c.shiftMinutes - c.inShiftLeaveMinutes
  const unit = tx(S.hours, { h: '' }).trim()
  const hours = (m: number) => (
    <>
      <span className="sc-fig__n">{hoursOf(m, locale)}</span> <span className="sc-fig__unit">{unit}</span>
    </>
  )
  return (
    <section className="sc-figs" aria-label={tx(S.statsLabel)} aria-busy={loading}>
      <dl>
        <div className="sc-fig sc-fig--key" title={base > 0 ? tx(S.utilizationHint, { booked: hoursOf(c.inShiftBookedMinutes, locale), base: hoursOf(base, locale) }) : undefined}>
          <dt>{tx(S.utilization)}</dt>
          <dd><span className="sc-fig__n">{percentOf(c.utilization, locale)}</span></dd>
        </div>
        <div className="sc-fig">
          <dt>{tx(S.emptyHours)}</dt>
          <dd>{hours(c.emptyMinutes)}</dd>
        </div>
        <div className="sc-fig" title={tx(S.heldSoFar, { h: hoursOf(stats.teaching.heldMinutes, locale) })}>
          <dt>{tx(S.teachingHours)}</dt>
          <dd>{hours(stats.teaching.bookedMinutes)}</dd>
        </div>
        {c.inShiftLeaveMinutes > 0 && (
          <div className="sc-fig">
            <dt>{tx(S.leaveHours)}</dt>
            <dd>{hours(c.inShiftLeaveMinutes)}</dd>
          </div>
        )}
      </dl>
    </section>
  )
}

/** Each teacher's own figures for the view: a true table, compared down the page. */
/**
 * Teacher hours for a day, a week or a month (the viewed date's), booked and empty, from the same
 * `chat.calendar_capacity` as the grid: one stats read per period, with the calendar's own filters.
 * Opens on the period the page is showing.
 */
export function TeacherHours({ state, weekStart }: { state: ViewState; weekStart: number }) {
  const tx = useScheduleText()
  const [period, setPeriod] = useState<View>(state.view)
  const q = apiQuery({ ...state, view: period }, weekStart)
  const stats = useCalendarStats(q)
  return (
    <div>
      <div className="switch sc-views sc-hours__periods" role="group" aria-label={tx(S.hoursPeriod)}>
        {VIEWS.map((v) => (
          <button key={v} type="button" className="sc-view" aria-pressed={period === v} onClick={() => setPeriod(v)}>
            {tx(VIEW_LABEL[v])}
          </button>
        ))}
      </div>
      {stats.data && <ByTeacherTable stats={stats.data} />}
    </div>
  )
}

export function ByTeacherTable({ stats }: { stats: CalendarStats }) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const h = (m: number) => tx(S.hours, { h: hoursOf(m, locale) })
  return (
    <div className="sc-byteacher">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">{tx(S.teacher)}</th>
            <th scope="col" className="num">{tx(S.colShift)}</th>
            <th scope="col" className="num">{tx(S.colBooked)}</th>
            <th scope="col" className="num sc-col--opt">{tx(S.colUsed)}</th>
            <th scope="col" className="num">{tx(S.colRemaining)}</th>
            <th scope="col" className="num sc-col--opt">{tx(S.colOutside)}</th>
          </tr>
        </thead>
        <tbody>
          {stats.teachers.map((t) => (
            <tr key={t.id}>
              <th scope="row">
                <span className="sc-byteacher__name" dir="auto">{t.name}</span>
                <span className="sc-byteacher__cat">
                  {joinList([tx(CATEGORY_LABEL[t.category]), ...(t.totals.inShiftLeaveMinutes > 0 ? [`${tx(S.colLeave)} ${h(t.totals.inShiftLeaveMinutes)}`] : [])], locale)}
                </span>
              </th>
              <td className="num">{t.totals.shiftMinutes > 0 ? h(t.totals.shiftMinutes) : t.totals.workMinutes > 0 ? h(t.totals.workMinutes) : '—'}</td>
              <td className="num">{h(t.totals.bookedMinutes)}</td>
              <td className="num sc-col--opt">{percentOf(t.utilization, locale)}</td>
              <td className="num">{t.totals.shiftMinutes > 0 ? h(t.totals.emptyMinutes) : h(t.totals.freeMinutes)}</td>
              <td className={t.totals.outsideMinutes > 0 ? 'num sc-num--outside sc-col--opt' : 'num sc-col--opt'}>{h(t.totals.outsideMinutes)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{tx(S.colTotal)}</th>
            <td className="num">{h(stats.teachers.reduce((n, t) => n + (t.totals.shiftMinutes > 0 ? t.totals.shiftMinutes : t.totals.workMinutes), 0))}</td>
            <td className="num">{h(stats.teachers.reduce((n, t) => n + t.totals.bookedMinutes, 0))}</td>
            <td className="num sc-col--opt" />
            <td className="num">{h(stats.teachers.reduce((n, t) => n + (t.totals.shiftMinutes > 0 ? t.totals.emptyMinutes : t.totals.freeMinutes), 0))}</td>
            <td className="num sc-col--opt">{h(stats.teachers.reduce((n, t) => n + t.totals.outsideMinutes, 0))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

/** A small sample of a lesson's shape, for the legend. */
function Sample({ cls }: { cls: string }) {
  return <span className={`sc-sample ${cls}`} aria-hidden="true" />
}

/**
 * The legend, behind a "?" beside the views: what each lesson shape and lane
 * band means, and the supervisors' colours (choosing one shows only their
 * students). Every state is a shape as well as a colour.
 */
export function LegendHelp({
  supervisors,
  selected,
  onToggle,
}: {
  supervisors: Supervisor[]
  selected: string[]
  onToggle: (id: string) => void
}) {
  const tx = useScheduleText()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])
  return (
    <div className="sc-help" ref={box}>
      <button
        ref={button}
        type="button"
        className="btn btn--icon btn--ghost"
        aria-expanded={open}
        aria-label={tx(S.legendButton)}
        title={tx(S.legendButton)}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="question" size={18} />
      </button>
      {open && (
        <section className="sc-help__panel" aria-label={tx(S.legend)}>
          <h3 className="sc-help__title">{tx(S.legendLane)}</h3>
          <ul className="sc-help__list">
            <li><Sample cls="sc-sample--free" />{tx(S.legendFree)}</li>
            <li><Sample cls="sc-sample--band" />{tx(S.workBand)}</li>
            <li><Sample cls="sc-sample--off" />{tx(S.offHours)}</li>
            <li><Sample cls="sc-sample--leave" />{tx(S.leaveBand)}</li>
            <li><Sample cls="sc-sample--now" />{tx(S.nowLine)}</li>
          </ul>
          <h3 className="sc-help__title">{tx(S.legendLessons)}</h3>
          <ul className="sc-help__list">
            <li><Sample cls="sc-c-sky" />{tx(S.legendSupervisorFill)}</li>
            <li><Sample cls="sc-sample--plain" />{tx(S.noColorLesson)}</li>
            <li><span className="sc-sample sc-c-group sc-sample--group sc-sample--icon" aria-hidden="true"><Icon name="users" size={12} /></span>{tx(S.legendGroup)}</li>
            <li><Sample cls="sc-c-sky sc-sample--trial" />{tx(S.legendTrial)}</li>
            <li><span className="sc-sample sc-c-sky sc-sample--icon" aria-hidden="true"><Icon name="history" size={13} /></span>{tx(S.legendMakeup)}</li>
            <li><span className="sc-sample sc-sample--paused sc-sample--icon" aria-hidden="true"><Icon name="pause" size={13} /></span>{tx(S.legendPaused)}</li>
            <li><span className="sc-sample sc-c-sky sc-sample--icon" aria-hidden="true"><span className="sc-return"><Icon name="userCheck" size={11} /></span></span>{tx(S.legendReturning)}</li>
            <li><Sample cls="sc-sample--struck" />{tx(S.notHappening)}</li>
            <li><span className="sc-sample sc-c-sky sc-sample--held sc-sample--icon" aria-hidden="true"><Icon name="lock" size={12} /></span>{tx(S.paymentHold)}</li>
            <li><Sample cls="sc-c-sky sc-sample--past" />{tx(S.pastLesson)}</li>
            <li><Sample cls="sc-c-sky sc-sample--outside" />{tx(S.outsideShift)}</li>
            <li><span className="sc-sample sc-sample--pair" aria-hidden="true"><span className="sc-c-sky" /><span className="sc-c-green" /></span>{tx(S.legendClash)}</li>
            <li><Sample cls="sc-sample--ghost" />{tx(S.legendSubstitute)}</li>
          </ul>
          {supervisors.length > 0 && (
            <>
              <h3 className="sc-help__title">{tx(S.supervisorsFilter)}</h3>
              <p className="sc-help__hint">{tx(S.supervisorsHint)}</p>
              <div className="sc-help__people" role="group" aria-label={tx(S.supervisorsLegend)}>
                {supervisors.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="sc-legend__sup"
                    aria-pressed={selected.includes(s.id)}
                    onClick={() => onToggle(s.id)}
                    title={isPaletteKey(s.colorKey) ? tx(PALETTE[s.colorKey].name) : tx(S.noColor)}
                  >
                    <span className={`sc-dot ${swatchClass(s.colorKey)}`} aria-hidden="true" />
                    <span dir="auto">{s.name}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  )
}

export function LessonDetails({
  lesson,
  supervisors,
  teacherName,
  clash,
  uncovered,
  deskAccess,
  zone = ACADEMY_ZONE,
  onClose,
}: {
  lesson: CalendarLesson
  supervisors: Supervisor[]
  teacherName: string | null
  clash: boolean
  uncovered: boolean
  deskAccess: boolean
  /** The day board's display zone: shown beside the academy's clock when it is another. */
  zone?: string
  onClose: () => void
}) {
  // PD-94: a group lesson has its own details (the students, postpone, substitute) and none of a student's actions.
  if (isGroupLesson(lesson)) return <GroupLessonPanel lesson={lesson} teacherName={teacherName} clash={clash} uncovered={uncovered} onClose={onClose} />
  return <PrivateLessonDetails lesson={lesson} supervisors={supervisors} teacherName={teacherName} clash={clash} uncovered={uncovered} deskAccess={deskAccess} zone={zone} onClose={onClose} />
}

function PrivateLessonDetails({
  lesson,
  supervisors,
  teacherName,
  clash,
  uncovered,
  deskAccess,
  zone = ACADEMY_ZONE,
  onClose,
}: Parameters<typeof LessonDetails>[0]) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const supervisor = supervisors.find((s) => s.colorKey !== null && s.colorKey === lesson.colorKey)
  const rows: Array<[string, string]> = [
    [tx(S.when), joinList([dayLabel(isoToAcademyWallClock(lesson.startsAt).date, locale, { weekday: 'long', day: 'numeric', month: 'long' }), lessonTime(lesson, locale), tx(S.atCairo)], locale)],
  ]
  if (zone !== ACADEMY_ZONE) {
    const zoneName = DISPLAY_ZONES.find((z) => z.zone === zone)
    const when = joinList([
      dayLabel(isoToAcademyWallClock(lesson.startsAt, zone).date, locale, { weekday: 'long', day: 'numeric', month: 'long' }),
      `${clock12In(lesson.startsAt, zone, locale)} – ${clock12In(lesson.endsAt, zone, locale)}`,
    ], locale)
    rows.push([tx(S.inZone, { zone: zoneName ? (locale === 'ar' ? zoneName.ar : zoneName.en) : zone }), when])
  }
  if (teacherName) rows.push([tx(S.teacher), teacherName])
  // The status says something only when it is not the ordinary booked lesson.
  if (lesson.status !== 'active') rows.push([tx(S.status), tx(STATUS_LABEL[lesson.status])])
  rows.push([tx(S.fKind), tx(KIND_LABEL[lesson.kind])])
  if (!lesson.anonymous && lesson.outcome) rows.push([tx(S.outcome), tx(OUTCOME_LABEL[lesson.outcome] ?? { en: lesson.outcome, ar: lesson.outcome })])
  if (supervisor) rows.push([tx(S.fSupervisor), supervisor.name])
  if (!lesson.anonymous && lesson.pause) {
    const until = lesson.pause.returnOn ? dayLabel(lesson.pause.returnOn, locale, { day: 'numeric', month: 'long' }) : null
    rows.push([tx(S.pauseLabel), until ? tx(S.pausedUntil).replace('{date}', until) : tx(S.pausedNoReturn)])
    if (lesson.pause.note) rows.push([tx(S.pauseNote), lesson.pause.note])
  }
  // What needs a person about this lesson, as sentences.
  const notes: Array<{ text: string; urgent: boolean }> = []
  if (uncovered) notes.push({ text: tx(S.needsSubstitute), urgent: true })
  if (clash) notes.push({ text: tx(S.clash), urgent: true })
  if (!lesson.anonymous && lesson.suspendedFor === 'payment') notes.push({ text: tx(S.paymentHold), urgent: true })
  if (lesson.outsideShift) notes.push({ text: tx(S.outsideShift), urgent: false })
  if (!lesson.anonymous && lesson.returning) notes.push({ text: tx(S.returningNote), urgent: false })
  if (!lesson.anonymous && lesson.movedFrom) notes.push({ text: tx(S.movedHere), urgent: false })
  const title = lesson.anonymous ? tx(S.anonymousLesson) : withSubject(lesson.learner?.name ?? lesson.prospect?.name ?? tx(S.lessonTitle), lesson.subject)
  const student = !lesson.anonymous && lesson.learner
  const [editing, setEditing] = useState<'move' | 'weekly' | 'pause' | 'return' | 'moveTrial' | 'cancelTrial' | null>(null)
  // Edits are offered for a named child's lesson. The server decides who may and what is refused (the Teachers
  // department for its teachers' children, a supervisor for their own), and audits every change.
  const open = !lesson.anonymous && !lesson.outcome && lesson.status !== 'moved' && new Date(lesson.endsAt).getTime() > Date.now()
  // Owner, 2026-12-15: everyone opens the lesson; only who may change it (the server says: `canEdit`) is offered the buttons.
  const mayEdit = !lesson.anonymous && lesson.canEdit !== false
  const trial = !lesson.anonymous && lesson.kind === 'trial'
  const canTrial = trial && mayEdit && open
  const canMove = mayEdit && !!student && open && lesson.kind !== 'trial'
  const canWeekly = mayEdit && !!student && lesson.kind === 'regular' && lesson.status !== 'moved'
  // Pause the student on an open, unpaused lesson; end a running pause from one of its paused lessons. Same rules and audit as the desk's.
  const canPause = mayEdit && !!student && !lesson.anonymous && !lesson.pause && lesson.status !== 'paused' && lesson.status !== 'moved' && new Date(lesson.endsAt).getTime() > Date.now()
  const pauseId = mayEdit && !lesson.anonymous && lesson.pause?.active ? lesson.pause.id : null
  if (editing === 'pause' && student) return <PauseStudentDialog learner={{ id: student.id, name: student.name ?? '' }} onClose={() => { setEditing(null); onClose() }} />
  if (editing === 'return' && student && pauseId) return <ReturnNowDialog pauseId={pauseId} name={student.name ?? ''} onClose={() => { setEditing(null); onClose() }} />
  if (editing === 'move' && student) return <MoveOneLessonDialog lessonId={lesson.id} name={student.name ?? ''} onClose={() => { setEditing(null); onClose() }} />
  if (editing === 'moveTrial') return <MoveTrialDialog lessonId={lesson.id} onClose={() => { setEditing(null); onClose() }} />
  if (editing === 'cancelTrial') return <CancelTrialDialog lessonId={lesson.id} name={title} onClose={() => { setEditing(null); onClose() }} />
  if (editing === 'weekly' && student) return <WeeklyChangeDialog learner={{ id: student.id, name: student.name ?? '' }} onClose={() => { setEditing(null); onClose() }} />
  return (
    <Dialog
      title={title}
      variant="sheet"
      onClose={onClose}
      footer={
        <>
          {canMove && <button type="button" className="btn btn--sm" onClick={() => setEditing('move')}>{tx(S.moveThisLesson)}</button>}
          {canTrial && <button type="button" className="btn btn--sm" onClick={() => setEditing('moveTrial')}>{tx(S.moveTrial)}</button>}
          {canTrial && <button type="button" className="btn btn--sm" onClick={() => setEditing('cancelTrial')}>{tx(S.cancelTrial)}</button>}
          {canWeekly && <button type="button" className="btn btn--sm" onClick={() => setEditing('weekly')}>{tx(S.changeWeekly)}</button>}
          {canPause && <button type="button" className="btn btn--sm" onClick={() => setEditing('pause')}>{tx(S.pauseStudent)}</button>}
          {student && pauseId && <button type="button" className="btn btn--sm" onClick={() => setEditing('return')}>{tx(S.returnNow)}</button>}
          {/* One primary: the desk where a substitute is arranged when the lesson needs one, else the student. */}
          {student && (
            <Link className={`btn btn--sm${uncovered && deskAccess ? '' : ' btn--primary'}`} to={studentPath(student.id)}>{tx(S.openStudent)}</Link>
          )}
          {uncovered && deskAccess && (
            <Link className="btn btn--sm btn--primary" to={`/schedule?students=1&teacher=${encodeURIComponent(lesson.teacherId)}`}>{tx(S.openDesk)}</Link>
          )}
        </>
      }
    >
      {notes.length > 0 && (
        <ul className="sc-details__notes">
          {notes.map((n) => (
            <li key={n.text} className={n.urgent ? 'sc-note sc-note--urgent' : 'sc-note'}>{n.text}</li>
          ))}
        </ul>
      )}
      <dl className="sc-details">
        {rows.map(([k, v]) => (
          <div key={k + v} className="kv">
            <dt className="kv__k">{k}</dt>
            <dd className="kv__v" dir="auto">{v}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  )
}

/** The month's key, under its grid: how full a day is, and its two marks. */
export function HeatKey({ note, onOpenWeek }: { note: string; onOpenWeek: () => void }) {
  const tx = useScheduleText()
  return (
    <div className="sc-heatkey">
      <span className="sc-heatkey__note">
        {note}
        <button type="button" className="sc-attn__action" onClick={onOpenWeek}>{tx(S.openWeek)}</button>
      </span>
      <span className="sc-heatkey__scale" aria-hidden="true">
      <span>{tx(S.heatLess)}</span>
      {[0, 1, 2, 3, 4].map((n) => (
        <span key={n} className={`sc-heatkey__step sc-heat--${n}`} />
      ))}
      <span>{tx(S.heatMore)}</span>
      <span className="sc-heatkey__mark"><span className="sc-heatkey__dot" />{tx(S.outsideShift)}</span>
      <span className="sc-heatkey__mark"><span className="sc-heatkey__step sc-heat--leave" />{tx(S.leaveBand)}</span>
      </span>
    </div>
  )
}
