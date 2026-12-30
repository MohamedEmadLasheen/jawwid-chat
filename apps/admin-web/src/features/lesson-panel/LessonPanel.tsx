import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Badge, type Tone } from '@/shared/components/Badge'
import { Skeleton } from '@/shared/components/Skeleton'
import { ApiError } from '@/core/api/errors'
import { ACADEMY_ZONE } from '@/core/time/academyTime'
import { countLabel, LESSONS } from '@/core/i18n/counts'
import { lessonPanelApi, lessonPanelKeys, type CountingAction, type PanelChild, type PanelLesson, type PanelState } from './api'
import { P, usePanelCopy } from './copy'
import { reasonWords } from './reasons'
import { LessonActionDialog } from './LessonActionDialog'
import { PauseDialog } from './PauseDialog'
import { LengthDialog, UndoLengthDialog } from './LengthDialog'
import { useQueryClient } from '@tanstack/react-query'
import { SubjectTag } from '@/features/subjects/SubjectTag'
import './panel.css'

const TONE: Record<PanelState, Tone> = {
  counted: 'ok', returned: 'info', made_up: 'ok', not_counted: 'neutral', makeup_owed: 'warn',
  waiting_report: 'waiting', upcoming: 'outline', paused: 'outline', moved: 'outline', cancelled: 'outline', voided: 'outline',
}

/**
 * PD-63 stage 4: the supervisor's lesson panel in a conversation's side panel -- each child's package, this month's apologies,
 * and every lesson with its state, basis and reason, with the three actions. Everything is the server's answer. A parent or a
 * teacher is refused by the server and sees nothing; a reader without the permission sees the lessons and no action.
 *
 * PD-68: `readOnly` is the Admin Portal's oversight list, which cannot act on a conversation: the same answer, no pause and no
 * count / not count / write again, whatever the server says this reader may do (the server still decides again on any request).
 */
export function LessonPanel({ conversationId, readOnly = false }: { conversationId: string; readOnly?: boolean }) {
  const { tx } = usePanelCopy()
  const q = useQuery({
    queryKey: lessonPanelKeys.panel(conversationId),
    queryFn: () => lessonPanelApi.panel(conversationId),
    // A refusal is an answer, not a failure to retry.
    retry: (n, e) => !(e instanceof ApiError && (e.isForbidden || e.isNotFound)) && n < 1,
  })
  const [acting, setActing] = useState<{ child: PanelChild; lesson: PanelLesson; action: CountingAction } | null>(null)
  const [pausing, setPausing] = useState<PanelChild | null>(null)
  const [lengthing, setLengthing] = useState<{ child: PanelChild; lesson: PanelLesson; undo: boolean } | null>(null)

  // Not for this reader: nothing on screen, not even a heading.
  if (q.error instanceof ApiError && (q.error.isForbidden || q.error.isNotFound)) return null
  if (q.data && q.data.children.length === 0) return null

  return (
    <section className="dp-section lp" aria-labelledby={`lp-${conversationId}`} data-testid="lesson-panel">
      <h3 id={`lp-${conversationId}`} className="dp-section__title">{tx(P.title)}</h3>
      {q.isLoading ? (
        <div role="status" aria-label={tx(P.loading)} className="lp-skeleton" data-testid="lesson-panel-loading">
          <Skeleton height={18} width="55%" />
          <Skeleton height={40} />
          <Skeleton height={40} />
          <Skeleton height={40} />
        </div>
      ) : q.error ? (
        <div className="banner banner--danger" role="alert">
          <span>{tx(P.loadFailed)}</span>{' '}
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => void q.refetch()}>{tx(P.retry)}</button>
        </div>
      ) : (
        <>
          {q.data && (readOnly || !q.data.canAct) && <p className="ts-muted">{tx(P.readOnly)}</p>}
          {(q.data?.children ?? []).map((child) => (
            <ChildPanel
              key={child.learner.id}
              child={child}
              conversationId={conversationId}
              canAct={!readOnly && q.data?.canAct === true}
              onPause={() => setPausing(child)}
              onAct={(lesson, action) => setActing({ child, lesson, action })}
              onLength={(lesson, undo) => setLengthing({ child, lesson, undo })}
            />
          ))}
        </>
      )}
      {pausing && (
        <PauseDialog
          conversationId={conversationId}
          learnerId={pausing.learner.id}
          learnerName={pausing.learner.name}
          onClose={() => setPausing(null)}
        />
      )}
      {lengthing && (lengthing.undo ? (
        <UndoLengthDialog conversationId={conversationId} learnerName={lengthing.child.learner.name} lesson={lengthing.lesson} onClose={() => setLengthing(null)} />
      ) : (
        <LengthDialog conversationId={conversationId} learnerName={lengthing.child.learner.name} lesson={lengthing.lesson} onClose={() => setLengthing(null)} />
      ))}
      {acting && (
        <LessonActionDialog
          conversationId={conversationId}
          learnerName={acting.child.learner.name}
          lesson={acting.lesson}
          action={acting.action}
          onClose={() => setActing(null)}
        />
      )}
    </section>
  )
}

function whenOf(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: ACADEMY_ZONE,
  }).format(new Date(iso))
}
function dayOf(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
}

function ChildPanel({
  child, conversationId, canAct, onPause, onAct, onLength,
}: {
  child: PanelChild
  conversationId: string
  canAct: boolean
  onPause: () => void
  onAct: (lesson: PanelLesson, action: CountingAction) => void
  onLength: (lesson: PanelLesson, undo: boolean) => void
}) {
  const { tx, locale, number } = usePanelCopy()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const settle = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await qc.invalidateQueries({ queryKey: lessonPanelKeys.panel(conversationId) })
    } finally {
      setBusy(false)
    }
  }
  const pk = child.package
  const left = pk?.lessonsLeft ?? null
  return (
    <div className="lp-child" data-testid={`lesson-panel-child-${child.learner.id}`}>
      <div className="lp-child__head">
        <strong dir="auto">{child.learner.name}</strong>
        <SubjectTag subject={child.subject ?? pk?.subject} />
        {/* The apology position of the month, in the panel's header. */}
        <span className="lp-apologies" data-testid="apology-header">
          {tx(P.apologiesHeader, { n: number(child.apologies.used), max: number(child.apologies.allowance) })}
        </span>
      </div>
      {pk?.finished && (
        <div className="banner banner--info" role="status" data-testid="package-finished">
          <strong>{tx(P.finished)}</strong>
          {pk.groupClosed && <span> {tx(P.finishedClosed)}</span>}
        </div>
      )}
      {child.pause ? (
        <div className="banner banner--info" role="status" data-testid="package-pause">
          <strong>
            {tx(child.pause.state === 'upcoming' ? P.pauseUpcoming : P.pauseActive, {
              from: dayOf(child.pause.startsOn, locale), to: child.pause.returnOn ? dayOf(child.pause.returnOn, locale) : '',
            })}
          </strong>
          {canAct && (
            <span className="lp-pause-actions">
              {' '}
              <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void settle(() => lessonPanelApi.endPause(child.pause!.id))}>
                {tx(P.pauseEnd)}
              </button>
            </span>
          )}
        </div>
      ) : (
        canAct && pk && (
          <button type="button" className="btn btn--ghost btn--sm" data-testid="pause-package" onClick={onPause}>
            {tx(P.pauseButton)}
          </button>
        )
      )}
      {pk ? (
        <dl className="jr-facts jr-facts--compact lp-package" data-testid="lesson-package">
          <dt>{tx(P.total)}</dt>
          <dd>{pk.lessonsIncluded === null ? '—' : number(pk.lessonsIncluded)}</dd>
          <dt>{tx(P.used)}</dt>
          <dd>{pk.lessonsUsed === null ? '—' : number(pk.lessonsUsed)}</dd>
          {pk.subject && <><dt>{tx(P.subjectLabel)}</dt><dd data-testid="package-subject" dir="auto">{pk.subject.name}</dd></>}
          <dt>{tx(P.remaining)}</dt>
          <dd>{left === null ? '—' : countLabel(left, number(left), LESSONS, locale === 'ar' ? 'ar' : 'en')}</dd>
          {pk.pausedDays ? <><dt>{tx(P.pausedDays)}</dt><dd data-testid="paused-days">{number(pk.pausedDays)}</dd></> : null}
          <dt>{tx(P.window)}</dt>
          <dd>
            {pk.endsOnWithPauses ?? pk.endsOn
              ? tx(P.windowRange, { from: dayOf(pk.startsOn, locale), to: dayOf((pk.endsOnWithPauses ?? pk.endsOn) as string, locale) })
              : tx(P.windowOpen, { from: dayOf(pk.startsOn, locale) })}
          </dd>
        </dl>
      ) : (
        <div className="lp-empty" data-testid="lesson-package-empty">
          <strong>{tx(P.noPackage)}</strong>
          <span className="ts-muted">{tx(P.noPackageHint)}</span>
        </div>
      )}
      {child.lessons.length === 0 ? (
        <p className="ts-muted">{tx(P.noLessons)}</p>
      ) : (
        <ul className="lp-lessons" aria-label={tx(P.lessons)}>
          {child.lessons.map((l) => (
            <LessonRow key={l.id} lesson={l} onAct={canAct ? onAct : undefined} onLength={canAct ? onLength : undefined} />
          ))}
        </ul>
      )}
    </div>
  )
}

function LessonRow({
  lesson: l, onAct, onLength,
}: { lesson: PanelLesson; onAct?: (lesson: PanelLesson, action: CountingAction) => void; onLength?: (lesson: PanelLesson, undo: boolean) => void }) {
  const { tx, locale, number } = usePanelCopy()
  const reason = reasonWords(l.reason, locale)
  const decided = l.decision
  // No handler (the read-only oversight list, or a reader who may not act): no button, whatever `acts` says.
  const actions: Array<[CountingAction, boolean]> = onAct
    ? [['count', l.acts.count], ['not_count', l.acts.notCount], ['rewrite', l.acts.rewrite]]
    : []
  return (
    <li className="lp-lesson" data-testid={`lesson-row-${l.id}`}>
      <div className="lp-lesson__top">
        <span className="lp-when">
          <bdi>{whenOf(l.startsAt, locale)}</bdi>
          {l.kind === 'makeup' && <span className="ts-muted"> · {tx(P.makeupKind)}</span>}
          <SubjectTag subject={l.subject} />
        </span>
        <Badge tone={TONE[l.state]} dot>{tx(P.state[l.state])}</Badge>
      </div>
      {l.lengthMarker && (
        <div className="lp-length-marker" data-testid="length-marker">
          <Badge tone="info">{locale === 'ar' ? l.lengthMarker.labelAr : l.lengthMarker.labelEn}</Badge>
          {l.lengthChange?.mergedLesson && (
            <span className="ts-muted"> · {tx(P.lengthMergedAway, { when: whenOf(l.lengthChange.mergedLesson.startsAt, locale) })}</span>
          )}
        </div>
      )}
      {l.movedFromStartsAt && (
        <div className="lp-moved" data-testid="moved-from">{tx(P.movedFrom, { when: whenOf(l.movedFromStartsAt, locale) })}</div>
      )}
      {l.absenceBasis && <div className="lp-basis">{tx(P.basis[l.absenceBasis])}</div>}
      {reason && (
        <div className="lp-reason">
          <span className="ts-muted">{tx(P.reason)}: </span>
          <span dir="auto">{reason}</span>
        </div>
      )}
      {l.apologyPosition && l.apologyPosition.allowance !== null && (
        <div className="lp-position" data-testid="apology-position">
          {tx(P.apologyRow, { n: number(l.apologyPosition.ordinal), max: number(l.apologyPosition.allowance) })}
        </div>
      )}
      {decided && (
        <div className="lp-decision">
          <span className="ts-muted">{tx(P.decision)}: </span>
          {tx(decided.decision === 'counted' ? P.state.counted : P.state.not_counted)}
          {decided.reason && <> · <span dir="auto">{reasonWords(decided.reason, locale)}</span></>}
        </div>
      )}
      {(actions.some(([, on]) => on) || (onLength && (l.acts.changeLength || l.acts.undoLength))) && (
        <div className="lp-actions">
          {onLength && l.acts.changeLength && (
            <button type="button" className="btn btn--sm" data-testid="length-open" onClick={() => onLength(l, false)}>{tx(P.lengthButton)}</button>
          )}
          {onLength && l.acts.undoLength && (
            <button type="button" className="btn btn--sm" data-testid="length-undo" onClick={() => onLength(l, true)}>{tx(P.lengthUndo)}</button>
          )}
          {actions.filter(([, on]) => on).map(([action]) => (
            <button key={action} type="button" className="btn btn--sm" onClick={() => onAct?.(l, action)}>
              {tx(action === 'count' ? P.count : action === 'not_count' ? P.notCount : P.rewrite)}
            </button>
          ))}
        </div>
      )}
    </li>
  )
}

