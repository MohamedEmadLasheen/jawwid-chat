import type { TrialDayDto } from './TrialTimePicker'
import type { TeacherReadiness } from '@/features/teacher-files/readiness'
import { api } from '@/core/api/client'
import type { TransferResult } from '@/features/organization/api'
import type { SubjectInput } from '@/features/registration-subjects/model'

/**
 * PD-11 T4 and the trial journey -- trial lessons, each trial's one outcome,
 * the trial group's membership and the New Students page, mirrored from
 * apps/api/src/lessons/trial.service.ts. Jawwid Chat is the only source of
 * truth: nothing waits for Core. The server decides who may do what -- these
 * pages only offer the controls.
 */

export interface ProspectDto {
  id: string
  displayName: string
  level: string | null
  note: string | null
  learnerId?: string | null
  createdAt: string
}

export type TrialAttendance = 'upcoming' | 'awaiting' | 'attended' | 'no_show' | 'admin_cancelled' | string
/** A trial's ONE outcome (trial journey): what the statistics count it as. */
export type TrialOutcome = 'upcoming' | 'awaiting' | 'no_show' | 'subscribed' | 'not_subscribed' | 'cancelled'
export type RecordedResult = 'no_show' | 'subscribed' | 'not_subscribed'
export type NotSubscribedReason = 'price' | 'schedule' | 'not_ready' | 'chose_other' | 'no_response' | 'other'
export type PaymentMethod = 'bank_transfer' | 'invoice'

export interface TrialStudent {
  name: string
  level: string | null
  note: string | null
}

export interface TrialDto {
  id: string
  /** The booking's label: its students' names, joined. */
  prospect: { id: string; displayName: string; level: string | null }
  /** The students booked together (siblings or a small group); one outcome for all. */
  students: TrialStudent[]
  teacher: { id: string; name: string }
  startsAt: string
  endsAt: string
  durationMinutes: number
  attendance: TrialAttendance
  report: { covered: string; rating: number | null; note: string | null } | null
  outcome: TrialOutcome
  /** Sales and the Teachers department only; never the teacher. */
  outcomeDetail?: { reason: NotSubscribedReason | null; note: string | null; recordedAt: string; correctedAt: string | null }
}

export interface ScheduleSlot {
  /** ISO weekday: 1 = Monday ... 7 = Sunday. */
  weekday: number
  /** "HH:MM", the academy's time. */
  time: string
}

/** PD-45: where a family lives, as sent (the codes of the Admin Web's location lists). */
export interface LocationInput {
  countryCode: string
  subdivisionCode: string | null
}

/** PD-45: a location as the server names it (both languages, and the field's label for the country). */
export interface NamedLocation {
  country: { code: string; en: string; ar: string }
  subdivision: { code: string; en: string; ar: string } | null
  label: { en: string; ar: string }
}

/**
 * Sales' subscription form, as sent. `parent.location` is REQUIRED on a new
 * form (owner Q1); an edit may leave it out (the stored one is kept) or send
 * null (clears it).
 */
export interface SubscriptionFormInput {
  parent: { name: string; email: string; phone: string; location?: LocationInput | null }
  children: Array<{
    name: string
    age: number
    course: string
    teacherId: string
    packagePrice: number
    lessonPrice: number
    schedule: ScheduleSlot[]
    /** PD-97: more subjects registered with the student (each: its own teacher, package, price, times). */
    subjects?: SubjectInput[]
  }>
  payment: { currency: string; method: PaymentMethod }
}

/** One subscription on the New Students page, as Sales recorded it in Chat. */
export interface NewStudentDto {
  trialId: string
  prospectName: string
  trialTeacher: { id: string; name: string } | null
  trialAt: string | null
  recordedAt: string
  recordedBy: { id: string; name: string }
  updatedAt: string | null
  parent: {
    name: string
    email: string | null
    phone: string
    /** PD-45: null when the form has none (a form from before the location was asked). */
    location?: (LocationInput & { names: NamedLocation }) | null
  }
  children: Array<{
    name: string
    age: number
    course: string
    teacher: { id: string; name: string }
    packagePrice: number
    lessonPrice: number
    schedule: ScheduleSlot[]
    /** PD-97: absent for a student with one subject. */
    subjects?: Array<{
      course: string
      teacher: { id: string; name: string }
      supervisorId: string | null
      lessons: number | null
      packagePrice: number
      schedule: ScheduleSlot[]
    }>
  }>
  payment: { currency: string; method: PaymentMethod }
  /** PD-16: null until the Operations manager assigns the student. */
  enrolment?: NewStudentEnrolment | null
}

/** PD-16: how far a new student's setup got. */
export interface NewStudentEnrolment {
  familyId: string
  learnerIds: string[]
  supervisor: { id: string; name: string } | null
  assignedAt: string
  groupConversationId: string | null
  canCreateGroup: boolean
  /** The supervisor side (and Operations) may end the code or clear its wrong tries; Sales only reads and copies it. */
  canManageSignup?: boolean
  /**
   * PD-32: a code has no time expiry -- it is valid until used or invalidated.
   * `code` and `attempts` reach only whoever is responsible for the family.
   */
  parentSignup:
    | { state: 'not_started'; attempts?: SignupAttempts }
    | { state: 'code_waiting'; code?: string | null; issuedAt?: string; attempts?: SignupAttempts }
    | { state: 'signed_up' }
}

/** PD-32: wrong sign-up codes in the last 24 hours, against the cap that locks them out. */
export interface SignupAttempts {
  wrong: number
  cap: number
  locked: boolean
}

export interface RegistrationPaymentLine {
  subjectId: string | null
  courseName: string | null
  requestId: string
  priceMinor: number
  amountMinor: number
  paidMinor: number
  owedMinor: number
  paymentId: string | null
}

export interface RegistrationPaymentView {
  learnerId: string
  lines: Array<{ subjectId: string | null; courseName: string | null; requestId: string; lessons: number | null; currency: string; priceMinor: number; paidMinor: number; owedMinor: number }>
}

export interface RegistrationPaymentBody {
  method: 'bank_transfer'
  paidOn: string
  reference?: string
  currency: string
  totalMinor: number
  lines: Array<{ subjectId: string | null; priceMinor: number; lessons?: number }>
  allocations?: Array<{ subjectId: string | null; amountMinor: number }>
}

export interface AssignResult {
  familyId: string
  learnerIds: string[]
  schedules: Array<{ learnerId: string; set: boolean; reason: string | null }>
  /** PD-42 PR-3: added to the family the parent is already in (a trial sibling). */
  attached?: boolean
  group?: 'joined' | 'none' | 'not_joined'
  /** PD-97: the extra subjects created with the students (absent when none). */
  subjects?: Array<{ learnerId: string; subjectId: string; courseName: string; teacherId: string; conversationId: string | null; lessons: number | null; packagePrice: number }>
}

/** What the "+ -> Trial" card needs in one trial group. */
export interface TrialGroupContextDto {
  conversationId: string
  teacher: { id: string; name: string } | null
  membership: { isMember: boolean; permanent: boolean; canJoin: boolean; canLeave: boolean }
  can: { noShow: boolean; decide: boolean; correct: boolean }
  /** Awaiting an outcome first (oldest first), then recent ones that have one. */
  trials: TrialDto[]
}

export type OutcomeInput =
  | { result: 'no_show' }
  | { result: 'subscribed'; subscription: SubscriptionFormInput }
  | { result: 'not_subscribed'; reason: NotSubscribedReason; note?: string }

const id = (v: string) => encodeURIComponent(v)

export const trialsApi = {
  prospects: () => api.get<{ prospects: ProspectDto[] }>('/trials/prospects'),
  createProspect: (body: { displayName: string; level?: string; note?: string }) => api.post<ProspectDto>('/trials/prospects', body),
  /** PD-43: `readiness` is a warning beside the name (older servers omit it). */
  teachers: () => api.get<{ teachers: Array<{ id: string; name: string; readiness?: TeacherReadiness | null }> }>('/trials/teachers'),
  /** The teacher's day-by-day times for a trial: every start, free or closed (by a lesson only), and the lessons that close them. */
  slots: (teacherId: string, durationMinutes: number, from?: string, days = 14) =>
    api.get<TrialSlotsDto>('/trials/slots', { teacherId, durationMinutes: String(durationMinutes), days: String(days), ...(from ? { from } : {}) }),
  get: (trialId: string) => api.get<TrialDto>(`/trials/${id(trialId)}`),
  list: (query: { from?: string; to?: string; teacherId?: string } = {}) => api.get<{ trials: TrialDto[] }>('/trials', query),
  /** PD-45: `location` is optional at booking; it only pre-fills Sales' subscription form. */
  book: (body: { students: Array<{ name: string; level?: string; note?: string }>; teacherId: string; startsAt: string; durationMinutes: number; location?: LocationInput }) =>
    api.post<TrialDto>('/trials', body),
  /** PD-45: what Sales' form starts with -- the location given at booking (Sales only). */
  subscriptionPrefill: (trialId: string) => api.get<{ location: NamedLocation | null }>(`/trials/${id(trialId)}/subscription-prefill`),
  absence: (trialId: string, note?: string) => api.post<TrialDto>(`/trials/${id(trialId)}/attendance`, note ? { attended: false, note } : { attended: false }),
  /** Move a booked trial that has not started: another time, length or teacher. */
  reschedule: (trialId: string, body: { teacherId: string; startsAt: string; durationMinutes: number }) =>
    api.post<TrialDto>(`/trials/${id(trialId)}/reschedule`, body),
  cancel: (trialId: string, reason: string) => api.post<TrialDto>(`/trials/${id(trialId)}/cancel`, { reason }),
  /** The trial's one outcome, from the "+ -> Trial" card or the Trials page. */
  outcome: (trialId: string, body: OutcomeInput) => api.post<TrialDto>(`/trials/${id(trialId)}/outcome`, body),
  /** Sales corrects an outcome, saying why. */
  correct: (trialId: string, body: OutcomeInput & { why: string }) => api.post<TrialDto>(`/trials/${id(trialId)}/correction`, body),
  /** Sales changes a subscribed trial's form. */
  updateSubscription: (trialId: string, subscription: SubscriptionFormInput) =>
    api.post<NewStudentDto | null>(`/trials/${id(trialId)}/subscription`, { subscription }),
  /** The teacher's trial group (created if needed): Sales and the Teachers department talk to the teacher there. */
  openGroup: (teacherId: string) => api.post<{ conversationId: string }>(`/trials/teachers/${id(teacherId)}/group`),
  groupContext: (conversationId: string) => api.get<TrialGroupContextDto>(`/trials/groups/${id(conversationId)}`),
  joinGroup: (conversationId: string) => api.post<TrialGroupContextDto>(`/trials/groups/${id(conversationId)}/join`),
  leaveGroup: (conversationId: string) => api.post<TrialGroupContextDto>(`/trials/groups/${id(conversationId)}/leave`),
  newStudents: () => api.get<{ students: NewStudentDto[]; canAssign?: boolean }>('/trials/new-students'),
  /** New families and students per period, per month and per supervisor, within what the viewer may see. */
  newStudentStats: (query: NewStudentStatsQuery) => api.get<NewStudentStatsDto>('/trials/new-students/stats', { ...query }),
  /** PD-16: the Operations manager assigns the supervisor; Chat creates the family. */
  /** PD-97: the student's packages with what each costs and has paid; and one payment split across them. */
  registrationPayment: (learnerId: string) => api.get<RegistrationPaymentView>(`/learners/${id(learnerId)}/registration-payment`),
  recordRegistrationPayment: (learnerId: string, body: RegistrationPaymentBody) =>
    api.post<{ learnerId: string; totalMinor: number; lines: RegistrationPaymentLine[] }>(`/learners/${id(learnerId)}/registration-payment`, body),
  learnerSubjects: (learnerId: string) => api.get<Array<{ id: string | null; isPrimary: boolean; course: { id: string; name: string } | null }>>(`/learners/${id(learnerId)}/subjects`),
  assignNewStudent: (trialId: string, body: { supervisorId?: string; email?: string; familyId?: string; subjectSupervisors?: Array<{ child: number; subject: number; supervisorId: string }> }) =>
    api.post<AssignResult>(`/trials/new-students/${id(trialId)}/assign`, body),
  /** PD-24: the Operations manager changes the supervisor; the children, their group and records move. */
  changeNewStudentSupervisor: (trialId: string, body: { supervisorId: string; reason: string }) =>
    api.post<TransferResult>(`/trials/new-students/${id(trialId)}/supervisor`, body),
  /** PD-16: the responsible supervisor opens the family's group. */
  createNewStudentGroup: (trialId: string) => api.post<{ conversationId: string }>(`/trials/new-students/${id(trialId)}/group`),
  /** PD-32: end the parent's live sign-up code; they ask for a new one in the app. */
  invalidateSignupCode: (trialId: string) =>
    api.post<{ invalidated: boolean }>(`/trials/new-students/${id(trialId)}/signup-code/invalidate`),
  /** PD-32: clear the parent's wrong-code count (audited). */
  resetSignupAttempts: (trialId: string) =>
    api.post<{ cleared: number }>(`/trials/new-students/${id(trialId)}/signup-attempts/reset`),
}

/** Families and students, the two numbers every statistic shows side by side. */
export interface NewCount {
  families: number
  students: number
}

/** The two numbers, and the same two for each source (trial lesson / transferred / entered by hand, source not recorded). */
export interface NewCountBySource extends NewCount {
  by: Record<'trial' | 'transferred' | 'trial_unpaid' | 'entered', NewCount>
}

/** GET /trials/new-students/stats -- mirrored from apps/api/src/new-students/new-student-stats.ts. All days are the academy's. */
export interface NewStudentStatsDto {
  zone: string
  today: string
  scope: { supervisorId: string | null; source: 'trial' | 'transferred' | 'trial_unpaid' | 'entered' | null }
  thisMonth: NewCountBySource & { month: string }
  period: {
    from: string
    to: string
    current: NewCountBySource
    previous: NewCountBySource & { from: string; to: string }
    diff: NewCount
  }
  months: Array<NewCountBySource & { month: string; diff: NewCount }>
  /** Students who joined in the period; only when a supervisor is chosen. */
  people: Array<{ learnerId: string; name: string; familyId: string; familyName: string; joinedOn: string; source: 'trial' | 'transferred' | 'trial_unpaid' | 'entered' | null }>
  /** Loaded before the system had joining dates: never counted in a month. */
  noJoinDate: NewCount
  supervisors: Array<{ id: string; name: string; students: number }>
}

export interface NewStudentStatsQuery {
  from: string
  to: string
  compareFrom?: string
  compareTo?: string
  supervisorId?: string
  /** Absent = the headline (a trial lesson and paid). 'all' = every kind. */
  source?: 'all' | 'trial' | 'transferred' | 'trial_unpaid' | 'entered'
}

export interface TrialSlotsDto {
  teacherId: string
  durationMinutes: number
  stepMinutes: number
  zone: string
  from: string
  days: TrialDayDto[]
  /** Every free start, flattened. */
  slots: string[]
}

export const trialKeys = {
  all: ['trials'] as const,
  list: ['trials', 'list'] as const,
  prospects: ['trials', 'prospects'] as const,
  teachers: ['trials', 'teachers'] as const,
  slots: (teacherId: string, duration: number, from: string) => ['trials', 'slots', teacherId, duration, from] as const,
  newStudents: ['trials', 'new-students'] as const,
  newStudentStats: (q: object) => ['trials', 'new-students', 'stats', q] as const,
  prefill: (trialId: string) => ['trials', 'subscription-prefill', trialId] as const,
  group: (conversationId: string) => ['trials', 'group', conversationId] as const,
}
