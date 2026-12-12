import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ACADEMY_ZONE, whenIn, zoneLabel } from '@/core/time/academyTime'
import { journeyApi, journeyKeys } from './api'
import { J } from './copy'
import { useAnyReasonLookup } from '@/features/lesson-panel/reasons'
import { Icon, type IconName } from '@/shared/components/Icon'
import './journey.css'

/**
 * The cards about an excused lesson and its make-up, reduced to what is drawn;
 * null when one cannot be (then the plain-text body is shown).
 *
 * - An "owed" card -- the student's excuse, the teacher's, the teacher's absence,
 *   an accepted late apology -- carries the missed lesson's `startsAt`, the
 *   family's own `reason` (only when the family apologised), and, once its
 *   make-up is booked, `makeupStartsAt` (the server rewrites the card in place).
 * - `lesson_makeup_booked` carries the make-up's `startsAt` and the lesson it
 *   replaces, `missedStartsAt`.
 */
export type ExcuseCardKind =
  | 'student_before' | 'student_after' | 'teacher' | 'teacher_absent' | 'accepted' | 'late' | 'makeup'
  // PD-70: a request is not an apology; a rejected one leaves the lesson as it was.
  | 'request_student' | 'request_teacher' | 'rejected'

export interface LessonExcusePayload {
  kind: ExcuseCardKind
  lessonId: string
  learnerName: string
  teacherName: string | null
  startsAt: string
  durationMinutes: number | null
  /** The family's own reason; a staff reason is never on the card (PD-15). */
  reason: string | null
  /** PD-50: a student excuse's reason category (EXCUSE_CATEGORIES), which the family reads. Never a teacher's. */
  category: string | null
  /** An accepted late apology's decision note, which the family reads. */
  note: string | null
  makeupStartsAt: string | null
  missedStartsAt: string | null
  makeupOwed: boolean
  /** PD-63: false when the apology was past the month's allowance -- the lesson counts and is not made up. */
  counted: boolean
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim().length > 0 ? v : null)

function excuseKindOf(cardKind: string, p: Record<string, unknown>): ExcuseCardKind | null {
  switch (cardKind) {
    case 'lesson_apology': return p.timing === 'after_start' ? 'student_after' : 'student_before'
    case 'lesson_teacher_apology': return 'teacher'
    case 'lesson_cancelled': return p.outcome === 'teacher_no_show' ? 'teacher_absent' : null
    case 'lesson_ruling': return p.decision === 'excused' ? 'accepted' : null
    case 'lesson_late_apology': return 'late'
    case 'lesson_apology_requested': return p.side === 'teacher' ? 'request_teacher' : 'request_student'
    case 'lesson_apology_rejected': return 'rejected'
    case 'lesson_makeup_booked': return 'makeup'
    default: return null
  }
}

export function readLessonExcuseCard(cardKind: string, payload: Record<string, unknown> | null | undefined): LessonExcusePayload | null {
  const p = payload ?? {}
  const kind = excuseKindOf(cardKind, p)
  const lessonId = str(p.lessonId)
  const startsAt = str(p.startsAt)
  if (!kind || !lessonId || !startsAt) return null
  return {
    kind,
    lessonId,
    learnerName: str(p.learnerName) ?? '',
    teacherName: str(p.teacherName),
    startsAt,
    durationMinutes: typeof p.durationMinutes === 'number' ? p.durationMinutes : null,
    reason: str(p.reason),
    // A teacher's category is staff data (PD-50): never drawn from a card, even an odd one.
    category: kind !== 'teacher' && kind !== 'request_teacher' ? str(p.reasonCategory) : null,
    note: str(p.note),
    makeupStartsAt: str(p.makeupStartsAt),
    missedStartsAt: str(p.missedStartsAt),
    makeupOwed: kind !== 'late' && kind !== 'request_student' && kind !== 'request_teacher' && kind !== 'rejected'
      && (p.makeupOwed === true || (kind === 'accepted' && p.madeUp !== false)),
    counted: (kind === 'accepted' || kind === 'student_before' || kind === 'student_after') && p.madeUp === false,
  }
}

/** The card's kind, as a line icon beside its title (never a pictograph in the words). */
const KIND_ICON: Record<string, IconName> = {
  student_before: 'info',
  student_after: 'info',
  teacher: 'info',
  teacher_absent: 'alert',
  accepted: 'check',
  late: 'clock',
  makeup: 'calendar',
  request_student: 'clock',
  request_teacher: 'clock',
  rejected: 'info',
}

const COPY = {
  title: {
    student_before: { en: '{learner} has an excuse and will not attend the lesson', ar: 'لدى {learner} عذر ولن يتمكن من حضور الحصة' },
    student_after: { en: "{learner}'s absence from the lesson is excused", ar: 'سُجّل اعتذار {learner} عن الحصة بعد بدايتها' },
    teacher: { en: "The teacher cannot teach {learner}'s lesson", ar: 'اعتذر المعلم عن حصة {learner}' },
    teacher_absent: { en: "{learner}'s lesson did not take place: the teacher was absent", ar: 'لم تُعقد حصة {learner} لغياب المعلم' },
    accepted: { en: "The apology for {learner}'s lesson was accepted", ar: 'قُبل الاعتذار عن حصة {learner}' },
    late: { en: "Late apology for {learner}'s lesson", ar: 'اعتذار متأخر عن حصة {learner}' },
    makeup: { en: 'A make-up lesson is scheduled for {learner}', ar: 'تم تحديد موعد حصة تعويضية لـ {learner}' },
    request_student: { en: "Apology request for {learner}'s lesson", ar: 'طلب اعتذار عن حصة {learner}' },
    request_teacher: { en: "The teacher asked to be excused from {learner}'s lesson", ar: 'طلب المعلم الاعتذار عن حصة {learner}' },
    rejected: { en: "The apology request for {learner}'s lesson was not accepted", ar: 'لم يُقبل طلب الاعتذار عن حصة {learner}' },
  },
  lesson: { en: 'Lesson', ar: 'الحصة' },
  makeup: { en: 'Make-up lesson', ar: 'الحصة التعويضية' },
  insteadOf: { en: 'Instead of the lesson on', ar: 'بدلًا من حصة' },
  note: { en: 'Note', ar: 'ملاحظة' },
  minutes: { en: '{n} min', ar: '{n} دقيقة' },
  owedStudent: { en: 'A make-up lesson can be arranged with the teacher.', ar: 'يمكن ترتيب حصة تعويضية بالاتفاق مع المعلم.' },
  owedTeacher: { en: 'A make-up lesson will be arranged.', ar: 'سيتم ترتيب حصة تعويضية.' },
  underReview: { en: 'The supervision team will review it.', ar: 'ستراجعه الإدارة.' },
  counted: { en: 'This lesson counts toward the package and will not be made up.', ar: 'احتُسبت هذه الحصة من الباقة ولن تُعوَّض.' },
  status: { en: 'Status', ar: 'الحالة' },
  statusPending: { en: 'Waiting for supervision', ar: 'بانتظار موافقة الإدارة' },
  statusApproved: { en: 'Approved', ar: 'تمت الموافقة' },
  statusRejected: { en: 'Not accepted', ar: 'لم يُقبل' },
  approve: { en: 'Approve', ar: 'موافقة' },
  reject: { en: 'Reject', ar: 'رفض' },
  approveWarning: {
    en: 'Approving this makes it apology {n} of {max}: the lesson counts toward the package and will not be made up.',
    ar: 'الموافقة على هذا الطلب تجعله الاعتذار {n} من {max}: ستُحتسب الحصة من الباقة ولن تُعوَّض.',
  },
  staysScheduled: { en: 'The lesson stays as scheduled.', ar: 'تبقى الحصة في موعدها.' },
}

/**
 * What the card cannot carry, read from the lesson record (which the server
 * gives to staff and the lesson's teacher): a staff member's or the teacher's
 * reason (PD-15), a teacher apology's category (PD-50), and -- once a late
 * apology names a category -- the family's own words, kept on its ruling.
 */
function needsRecord(card: LessonExcusePayload): boolean {
  // PD-70: a request card reads where its request stands now, whatever words it carries.
  if (card.kind === 'request_student' || card.kind === 'request_teacher') return true
  if (card.reason) return false
  return card.kind === 'student_before' || card.kind === 'student_after' || card.kind === 'teacher' || card.kind === 'teacher_absent' || card.kind === 'late'
}

/**
 * An excused lesson or its make-up, drawn inside a chat thread (owner report
 * 2026-10-29): the reason, the lesson and the make-up's day, date and time on
 * the academy's clock (Admin Web reads Cairo, PD-22).
 *
 * The family's reason is on the card. A staff member's or the teacher's reason
 * is not (PD-15): Admin Web -- staff only -- reads it from the lesson record,
 * which the server gives to staff and the lesson's teacher, and labels it so.
 */
export function LessonExcuseCard({ card }: { card: LessonExcusePayload }) {
  const { locale, number } = useI18n()
  const tx = (p: { en: string; ar: string }) => (locale === 'ar' ? p.ar : p.en)
  const when = (iso: string) => `${whenIn(iso, ACADEMY_ZONE, locale)} · ${zoneLabel(ACADEMY_ZONE, locale)}`
  const categoryWords = useAnyReasonLookup()
  const record = useQuery({
    queryKey: journeyKeys.lesson(card.lessonId),
    queryFn: () => journeyApi.lesson(card.lessonId),
    enabled: needsRecord(card),
    retry: false,
    staleTime: 60_000,
    select: (r) => ({
      note: card.kind === 'late' ? null : str(r.outcomeNote),
      // A teacher apology's category, staff-only; a student excuse's is on the card.
      teacherCategory: card.kind === 'teacher' ? str(r.excuseCategory) : null,
      familyWords: card.kind === 'late' ? str(r.ruling?.reason) : null,
      requestStatus: r.apologyRequest?.status ?? null,
      request: r.apologyRequest ?? null,
    }),
  }).data
  const qc = useQueryClient()
  const decide = useMutation({
    mutationFn: (v: { id: string; decision: 'approved' | 'rejected' }) => journeyApi.decideApologyRequest(v.id, v.decision),
    onSuccess: () => void qc.invalidateQueries({ queryKey: journeyKeys.lesson(card.lessonId) }),
  })
  const staffReason = record?.note ?? null
  const teacherCategory = record?.teacherCategory && categoryWords(record.teacherCategory) ? record.teacherCategory : null
  const title = tx(COPY.title[card.kind]).replace('{learner}', card.learnerName)
  const isMakeup = card.kind === 'makeup'
  const requestKind = card.kind === 'request_student' || card.kind === 'request_teacher'
  const requestStatus = record?.requestStatus ?? null
  const footnote =
    card.kind === 'late' || (requestKind && (requestStatus === null || requestStatus === 'pending'))
      ? tx(card.kind === 'late' ? COPY.underReview : COPY.statusPending)
      : card.kind === 'rejected'
        ? tx(COPY.staysScheduled)
        : card.counted
          ? tx(COPY.counted)
          : !isMakeup && card.makeupOwed && !card.makeupStartsAt
        ? tx(card.kind === 'teacher' || card.kind === 'teacher_absent' ? COPY.owedTeacher : COPY.owedStudent)
        : null
  const rows: Array<[string, string, string]> = isMakeup
    ? [
        ['makeup', tx(COPY.makeup), when(card.startsAt)],
        ...(card.missedStartsAt ? [['missed', tx(COPY.insteadOf), when(card.missedStartsAt)] as [string, string, string]] : []),
      ]
    : [
        ['lesson', tx(COPY.lesson), when(card.startsAt)],
        ...(card.category && categoryWords(card.category) ? [['category', tx(J.reason), categoryWords(card.category)] as [string, string, string]] : []),
        ...(teacherCategory
          ? [['staff-category', tx(J.reasonStaffTeacher), categoryWords(teacherCategory)] as [string, string, string]]
          : []),
        ...(card.reason ? [['reason', tx(J.reason), card.reason] as [string, string, string]] : []),
        ...(record?.familyWords
          ? [['family-words', tx(J.familyWordsStaffTeacher), record.familyWords] as [string, string, string]]
          : []),
        // With a category the free text is a note beside it; without one it is the reason itself.
        ...(staffReason
          ? [['staff-reason', tx(card.category || teacherCategory ? J.noteStaffTeacher : J.reasonStaffTeacher), staffReason] as [string, string, string]]
          : []),
        ...(card.note ? [['note', tx(COPY.note), card.note] as [string, string, string]] : []),
        ...(requestKind && requestStatus
          ? [['status', tx(COPY.status), tx(requestStatus === 'approved' ? COPY.statusApproved : requestStatus === 'rejected' ? COPY.statusRejected : COPY.statusPending)] as [string, string, string]]
          : []),
        ...(card.makeupStartsAt ? [['makeup', tx(COPY.makeup), when(card.makeupStartsAt)] as [string, string, string]] : []),
      ]
  return (
    <div className="jr-excuse" data-card-kind={isMakeup ? 'lesson_makeup_booked' : 'lesson_excuse'} role="group" aria-label={title}>
      <strong className="jr-moved__title" dir="auto">
        <Icon name={KIND_ICON[card.kind] ?? 'info'} size={16} /> {title}
      </strong>
      <dl className="jr-excuse__rows">
        {rows.map(([key, label, value]) => (
          <div key={key} className={`jr-excuse__row jr-excuse__row--${key}`} data-row={key}>
            <dt>{label}</dt>
            <dd dir="auto">{value}</dd>
          </div>
        ))}
      </dl>
      {isMakeup && (card.teacherName || card.durationMinutes) && (
        <div className="jr-moved__sub" dir="auto">
          {[card.teacherName, card.durationMinutes ? tx(COPY.minutes).replace('{n}', number(card.durationMinutes)) : null].filter(Boolean).join(' · ')}
        </div>
      )}
      {footnote && <div className="jr-moved__sub">{footnote}</div>}
      {requestKind && record?.request?.canDecide && (
        <div className="jr-excuse__decide" data-testid="apology-request-actions">
          {record.request.warning?.willCount && (
            <div className="jr-moved__sub" role="alert" data-warning="counts">
              {tx(COPY.approveWarning)
                .replace('{n}', number(record.request.warning.used + 1))
                .replace('{max}', number(record.request.warning.allowance))}
            </div>
          )}
          <button type="button" className="btn btn--sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: record.request!.id, decision: 'approved' })}>
            {tx(COPY.approve)}
          </button>{' '}
          <button type="button" className="btn btn--sm btn--ghost" disabled={decide.isPending} onClick={() => decide.mutate({ id: record.request!.id, decision: 'rejected' })}>
            {tx(COPY.reject)}
          </button>
        </div>
      )}
    </div>
  )
}
