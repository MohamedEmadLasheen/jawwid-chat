import { useId, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import type { MenuItem } from '@/shared/components/Menu'
import { describeError } from '@/features/organization/copy'
import { chatKeys } from '@/features/chat/chatApi'
import { journeyApi, journeyKeys, type LessonTicket } from './api'
import { J, formatLessonWhen, useJourneyCopy } from './copy'
import { reasonWords, useAbsenceReasons } from '@/features/lesson-panel/reasons'
import { academyWallClockToIso, isoToAcademyWallClock } from '@/core/time/academyTime'
import { SearchableSelect } from '@/shared/components/SearchableSelect'

export type CardKind = 'student_excuse' | 'teacher_excuse' | 'makeup'

/** Which tickets each card works from (the server's LessonAct names). */
const ACTS: Record<CardKind, readonly string[]> = {
  // Owner, 2026-12-17: only the excuse before the lesson exists.
  student_excuse: ['apology'],
  teacher_excuse: ['teacher_apology'],
  makeup: ['book_makeup'],
}

/**
 * PD-15: the supervisor's lesson cards in a group's "+". The server says which
 * lessons each one applies to right now (GET /conversations/:id/lesson-tickets,
 * advisory), so a card is offered only where it can be recorded; every
 * submission is decided again by the server and the database.
 */
export function useLessonCards(conversationId: string, enabled: boolean) {
  const { tx } = useJourneyCopy()
  const [open, setOpen] = useState<CardKind | null>(null)
  const tickets = useQuery({
    queryKey: journeyKeys.tickets(conversationId),
    queryFn: () => journeyApi.tickets(conversationId),
    enabled,
    staleTime: 15_000,
  })
  const list = tickets.data?.tickets ?? []
  const has = (kind: CardKind) => list.some((t) => ACTS[kind].includes(t.ticket))
  const items: MenuItem[] = enabled
    ? [
        ...(has('student_excuse') ? [{ key: 'student-excuse', label: tx(J.menuStudentExcuse), icon: 'calendar' as const, onSelect: () => setOpen('student_excuse') }] : []),
        ...(has('teacher_excuse') ? [{ key: 'teacher-excuse', label: tx(J.menuTeacherExcuse), icon: 'academy' as const, onSelect: () => setOpen('teacher_excuse') }] : []),
        ...(has('makeup') ? [{ key: 'makeup', label: tx(J.menuMakeup), icon: 'calendarPlus' as const, onSelect: () => setOpen('makeup') }] : []),
      ]
    : []
  const dialog = open ? (
    <LessonCardDialog conversationId={conversationId} kind={open} tickets={list} onClose={() => setOpen(null)} />
  ) : null
  return { items, dialog }
}

/** One lesson choice per lesson, labelled "child — day time". */
function lessonChoices(tickets: LessonTicket[], acts: readonly string[]) {
  const seen = new Map<string, LessonTicket[]>()
  for (const t of tickets) {
    if (!t.lessonId || !acts.includes(t.ticket)) continue
    seen.set(t.lessonId, [...(seen.get(t.lessonId) ?? []), t])
  }
  return [...seen.entries()].map(([lessonId, ts]) => ({ lessonId, tickets: ts, first: ts[0]! }))
}

export function LessonCardDialog({
  conversationId,
  kind,
  tickets,
  onClose,
}: {
  conversationId: string
  kind: CardKind
  tickets: LessonTicket[]
  onClose: () => void
}) {
  const { tx, locale } = useJourneyCopy()
  const qc = useQueryClient()
  const base = useId()
  const choices = useMemo(() => lessonChoices(tickets, ACTS[kind]), [tickets, kind])
  const [lessonId, setLessonId] = useState(choices.length === 1 ? choices[0]!.lessonId : '')
  const chosen = choices.find((c) => c.lessonId === lessonId) ?? null
  const [reason, setReason] = useState('')
  const [category, setCategory] = useState('')
  // PD-63: the reasons are the server's list for the side filing them, in the reader's language.
  const reasonList = useAbsenceReasons(kind === 'teacher_excuse' ? 'teacher' : 'student', kind !== 'makeup')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [touched, setTouched] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // Owner, 2026-12-17: the make-up is saved even when the teacher has a lesson then; this is only the note about it.
  const [busyNote, setBusyNote] = useState<string | null>(null)

  const slots = useQuery({
    queryKey: ['journey', 'makeup-slots', lessonId],
    queryFn: () => journeyApi.makeupSlots(lessonId),
    enabled: kind === 'makeup' && !!lessonId,
  })

  const title = tx(kind === 'student_excuse' ? J.menuStudentExcuse : kind === 'teacher_excuse' ? J.menuTeacherExcuse : J.menuMakeup)
  const needsReason = kind === 'teacher_excuse'
  // Before the start a reason is optional: kept with staff like the others, never in the group.
  const showReason = needsReason || kind === 'student_excuse'
  // PD-50: every excuse names its category, which the family reads on the card.
  const needsCategory = showReason
  // PD-22: what is typed is the academy's (Cairo) clock, whatever the browser's zone.
  const typed = date && time ? academyWallClockToIso(date, time) : null
  const startsAt = typed ? new Date(typed) : date && time ? new Date(Number.NaN) : null

  // Warn BEFORE saving when the teacher has another lesson then; the person may still confirm (nothing is blocked).
  const [confirmClash, setConfirmClash] = useState(false)
  const clashAt = kind === 'makeup' && lessonId && startsAt && !Number.isNaN(startsAt.getTime()) ? startsAt.toISOString() : null
  const clash = useQuery({
    queryKey: ['journey', 'makeup-clash', lessonId, clashAt],
    queryFn: () => journeyApi.makeupClash(lessonId, clashAt as string),
    enabled: clashAt !== null,
    // Advisory only: if the check cannot be made the make-up can still be saved, as before.
    retry: false,
  })
  const clashes = clash.data?.busy ? clash.data.clashes : []
  const invalid =
    !lessonId ||
    (needsReason && !reason.trim()) ||
    (needsCategory && !category) ||
    (kind === 'makeup' && (!startsAt || Number.isNaN(startsAt.getTime())))

  const submit = async () => {
    setTouched(true)
    if (invalid || pending) return
    setPending(true)
    setError(null)
    try {
      let note: string | null = null
      if (kind === 'student_excuse') {
        await journeyApi.excuseBefore(lessonId, reason.trim() || null, category || null)
      } else if (kind === 'teacher_excuse') {
        await journeyApi.teacherExcuse(lessonId, reason.trim(), category || null)
      } else {
        note = (await journeyApi.bookMakeup(lessonId, (startsAt as Date).toISOString())).teacherBusyNote ?? null
      }
      void qc.invalidateQueries({ queryKey: chatKeys.messages(conversationId) })
      void qc.invalidateQueries({ queryKey: journeyKeys.tickets(conversationId) })
      if (note) {
        // Saved. The dialog stays one moment to show the note, then closes with its button.
        setBusyNote(note)
        setPending(false)
        return
      }
      onClose()
    } catch (e) {
      setError(e)
      setPending(false)
    }
  }

  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          {busyNote ? null : <DialogCancelButton onClick={onClose} />}
          {busyNote ? (
            <button type="button" className="btn btn--primary" onClick={onClose}>{tx(J.done)}</button>
          ) : (
            <button type="button" className="btn btn--primary" disabled={pending || choices.length === 0 || (clashes.length > 0 && !confirmClash)} onClick={() => void submit()}>
              {pending ? tx(J.sending) : tx(J.send)}
            </button>
          )}
        </>
      }
    >
      {choices.length === 0 ? (
        <p className="ts-muted">{tx(J.nothingToRecord)}</p>
      ) : (
        <>
          <div className="field">
            <label className="field__label" htmlFor={`${base}-lesson`}>{tx(J.lesson)}</label>
            <SearchableSelect
              id={`${base}-lesson`}
              className="select"
              value={lessonId}
              aria-invalid={touched && !lessonId}
              onValueChange={(v) => setLessonId(v)}
            >
              <option value="">{tx(J.choose)}</option>
              {choices.map((c) => (
                <option key={c.lessonId} value={c.lessonId}>
                  {c.first.learner.name} — {c.first.startsAt ? formatLessonWhen(c.first.startsAt, locale) : ''}
                </option>
              ))}
            </SearchableSelect>
            {touched && !lessonId && <span className="field__error">{tx(J.required)}</span>}
          </div>

          {kind === 'student_excuse' && chosen && <p className="ts-muted">{tx(J.excuseBeforeHint)}</p>}

          {kind === 'student_excuse' && (() => {
            // PD-68/PD-70: what recording this apology now would be -- and, when it is the one that counts, the warning first.
            const o = chosen?.tickets.find((t) => t.ticket === 'apology')?.apologyOutlook
            if (!o) return null
            return (
              <p
                className={o.willCount ? 'jr-warn' : 'ts-muted'}
                role={o.willCount ? 'alert' : undefined}
                data-testid={o.willCount ? 'apology-outlook-warning' : 'apology-outlook'}
              >
                {tx(o.willCount ? J.outlookWillCount : J.outlookPosition)
                  .replace('{n}', String(o.used + 1))
                  .replace('{max}', String(o.allowance))}
              </p>
            )
          })()}

          {kind === 'teacher_excuse' && <p className="ts-muted">{tx(J.teacherExcuseHint)}</p>}

          {needsCategory && (
            <div className="field">
              {/* PD-50: a student excuse's category is the family's to read; a teacher's is not. */}
              <span className="field__label" id={`${base}-category`}>{tx(kind === 'teacher_excuse' ? J.reasonStaffTeacher : J.reasonCategory)}</span>
              <div className="jr-chips" role="radiogroup" aria-labelledby={`${base}-category`}>
                {(reasonList.data?.reasons ?? []).map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    role="radio"
                    className="jr-chip"
                    aria-checked={category === c.code}
                    onClick={() => setCategory(c.code)}
                  >
                    {reasonWords(c, locale)}
                  </button>
                ))}
              </div>
              {touched && !category && <span className="field__error">{tx(J.required)}</span>}
            </div>
          )}

          {showReason && (
            <div className="field">
              <label className="field__label" htmlFor={`${base}-reason`}>{tx(needsReason ? J.noteStaffTeacher : J.noteStaffTeacherOptional)}</label>
              <textarea
                id={`${base}-reason`}
                className="input"
                dir="auto"
                rows={3}
                maxLength={1000}
                value={reason}
                aria-invalid={needsReason && touched && !reason.trim()}
                onChange={(e) => setReason(e.target.value)}
              />
              {needsReason && touched && !reason.trim() && <span className="field__error">{tx(J.required)}</span>}
            </div>
          )}

          {kind === 'makeup' && lessonId && (
            <>
              <p className="ts-muted">{tx(J.makeupHint)}</p>
              <div className="jr-row">
                <div className="field">
                  <label className="field__label" htmlFor={`${base}-date`}>{tx(J.makeupDate)}</label>
                  <input id={`${base}-date`} className="input" type="date" value={date} onChange={(e) => { setDate(e.target.value); setConfirmClash(false) }} aria-invalid={touched && !date} />
                </div>
                <div className="field">
                  <label className="field__label" htmlFor={`${base}-time`}>{tx(J.makeupTime)}</label>
                  <input id={`${base}-time`} className="input" type="time" step={300} value={time} onChange={(e) => { setTime(e.target.value); setConfirmClash(false) }} aria-invalid={touched && !time} />
                </div>
              </div>
              {(slots.data?.slots.length ?? 0) > 0 && (
                <div className="field">
                  <span className="field__label">{tx(J.suggested)}</span>
                  <div className="jr-chips">
                    {slots.data!.slots.slice(0, 8).map((s) => {
                      const local = isoToAcademyWallClock(s)
                      return (
                        <button
                          key={s}
                          type="button"
                          className="jr-chip"
                          aria-pressed={date === local.date && time === local.time}
                          onClick={() => {
                            setDate(local.date)
                            setTime(local.time)
                            setConfirmClash(false)
                          }}
                        >
                          {formatLessonWhen(s, locale)}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
              {clashes.length > 0 && (
                <div className="banner banner--warn" role="alert" data-testid="teacher-clash-warning">
                  <p className="jr-warn">{tx(J.clashWarning)}</p>
                  <ul>
                    {clashes.map((c) => (
                      <li key={`${c.startsAt}-${c.endsAt}`}>
                        {tx(J.clashWith).replace('{name}', c.learnerName ?? tx(J.clashUnnamed)).replace('{when}', formatLessonWhen(c.startsAt, locale))}
                      </li>
                    ))}
                  </ul>
                  <label className="jr-confirm">
                    <input type="checkbox" checked={confirmClash} onChange={(e) => setConfirmClash(e.target.checked)} /> {tx(J.clashConfirm)}
                  </label>
                </div>
              )}
            </>
          )}
        </>
      )}
      {busyNote ? (
        <div className="banner" role="status" data-testid="teacher-busy-note">
          {busyNote}
        </div>
      ) : null}
      {error ? (
        <div className="banner banner--danger" role="alert">
          {describeError(error, locale)}
        </div>
      ) : null}
    </Dialog>
  )
}
