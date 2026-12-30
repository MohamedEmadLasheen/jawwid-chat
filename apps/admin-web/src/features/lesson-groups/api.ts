import { api } from '@/core/api/client'

/**
 * PD-94: groups (جروب) and courses (كورس), mirrored from the contract in docs/product/group-lessons.md
 * (apps/api/src/lesson-groups). Money is in minor units. The server decides who may do what on every call:
 * Operations, Sales and the super admin manage a group; only the Teachers department manager and the super admin
 * read or set the teacher's hourly rate (`/teacher-rate`, a 403 for everyone else).
 */

export type GroupKind = 'monthly' | 'course'
export type PriceKind = 'normal' | 'grant' | 'offer'
export type TrialMode = 'none' | 'private' | 'group'

/** A weekly time: ISO weekday (1 = Monday ... 7 = Sunday), the start as minutes of the day, and the length. */
export interface GroupSlot {
  weekday: number
  startMinute: number
  durationMinutes: number
}

export interface PersonRef {
  id: string
  name: string
}

export interface GroupSummary {
  id: string
  kind: GroupKind
  name: string
  subject: string
  teacher: PersonRef
  supervisor: PersonRef
  studentCount: number
  maxStudents: number | null
  priceMinor: number
  currency: string
  closed?: boolean
}

export interface GroupMember {
  learnerId: string
  name: string
  priceMinor: number
  priceKind: PriceKind
  /** Monthly: this student's own renewal day. */
  renewalOn: string | null
  lessonsLeft: number
  joinedOn?: string
  /** The family's name, to tell two children apart. */
  familyName?: string | null
}

export interface GroupAlert {
  /** `single_student`: one student left, the supervisor decides (nothing is moved automatically). */
  kind: 'single_student' | 'over_capacity' | string
  learnerId?: string
}

/** One subject of a course: the first is the group's own; the others each have their own teacher and weekly times. */
export interface GroupSubject {
  /** null for the first subject (the group's own). */
  id: string | null
  subject: string
  teacher: PersonRef
  /** The subject's fixed substitute teacher (optional). Offered first when the teacher cannot give a lesson; never put on a lesson by itself. */
  substitute?: PersonRef | null
  primary: boolean
  slots: GroupSlot[]
}

/** One supervisor of a group, with the written note of what they are responsible for (a note, not a permission). */
export interface GroupSupervisor {
  staffId: string
  name: string
  responsibility: string | null
  primary: boolean
}

export interface GroupDetail extends GroupSummary {
  subjects?: GroupSubject[]
  supervisors?: GroupSupervisor[]
  startsOn: string | null
  endsOn: string | null
  lessonsTotal: number | null
  trialMode: TrialMode
  slots: GroupSlot[]
  members: GroupMember[]
  alerts: GroupAlert[]
}

export interface CreateGroup {
  kind: GroupKind
  name: string
  subject: string
  teacherId: string
  supervisorId: string
  /** Several supervisors: the first is the group's own. Replaces `supervisorId` when sent. */
  supervisors?: Array<{ staffId: string; responsibility: string | null }>
  /** Extra subjects of the course (each its own teacher and weekly times). */
  subjects?: Array<{ subject: string; teacherId: string; substituteTeacherId?: string | null; slots: GroupSlot[] }>
  /** The fixed substitute of the first subject (optional). */
  substituteTeacherId?: string | null
  maxStudents?: number | null
  priceMinor: number
  currency?: string
  startsOn?: string
  endsOn?: string
  lessonsTotal?: number
  trialMode: TrialMode
  slots: GroupSlot[]
}

export type UpdateGroup = Partial<Pick<CreateGroup, 'name' | 'subject' | 'maxStudents' | 'priceMinor' | 'supervisorId' | 'supervisors' | 'trialMode' | 'teacherId' | 'substituteTeacherId'>> & { closed?: boolean }

export interface AddMember {
  learnerId: string
  priceKind: PriceKind
  priceMinor?: number
  joinOn?: string
}

/** What a student who joins late pays: only the lessons left. */
export interface JoinPreview {
  lessonsLeft: number
  /** Lessons in one whole cycle (a month), the natural size of a renewal. */
  lessonsInFull?: number
  pricePerLessonMinor: number
  amountDueMinor: number
  currency?: string
}

export type MoveEnd = { type: 'private'; /** What one private lesson costs after the move (minor units); the server needs it to value the lessons. */ pricePerLessonMinor?: number } | { type: 'group'; groupId: string }
export interface MoveBody {
  learnerId: string
  from: MoveEnd
  to: MoveEnd
}

/** The calculation shown BEFORE a move is confirmed: remaining value, the lessons it buys, and what is left to pay. */
export interface MovePreview {
  remainingLessons: number
  remainingValueMinor: number
  /** What the server really answers (POST /lesson-groups/moves/preview). */
  totalLessons: number
  carriedLessons?: number
  leftoverValueMinor?: number
  extraToPayMinor: number
  canConfirm?: boolean
  currency?: string
}

export interface TeacherRate {
  hourlyRate: number
  currency: string
  effectiveFrom: string
  /** A rate for ONE teacher of the group (a subject's teacher); none = the group's own rate. */
  teacherId?: string
}

/** What the rate screen shows: the group's own rate, and one entry per extra-subject teacher with their own rate. */
export interface RateView {
  current: TeacherRate | null
  teachers: Array<{ teacherId: string; name: string; subject: string; first: boolean; current: TeacherRate | null }>
}

/** The students of ONE group lesson (staff view). `priceKind` arrives only for who may see prices. */
export interface GroupLessonStudents {
  group: { id: string; name: string; kind?: GroupKind }
  students: Array<{ learnerId: string; name: string; present: boolean | null; priceKind?: PriceKind | null }>
  /** Whether THIS viewer may postpone the group's lesson or put a substitute in. */
  canManage?: boolean
  /** The subject's fixed substitute, to preselect in the substitute step (the choice stays free). */
  suggestedSubstitute?: PersonRef | null
  outcome?: string | null
}

const enc = encodeURIComponent

export interface LearnerOptions {
  students: Array<{ id: string; name: string; family: { displayName: string } }>
  filters: { supervisors: PersonRef[] }
}

export const groupsApi = {
  list: (q: { status?: string; teacherId?: string } = {}) => api.get<{ groups: GroupSummary[] }>('/lesson-groups', q),
  get: (id: string) => api.get<GroupDetail>(`/lesson-groups/${enc(id)}`),
  create: (body: CreateGroup) => api.post<GroupDetail>('/lesson-groups', body),
  update: (id: string, body: UpdateGroup) => api.patch<GroupDetail>(`/lesson-groups/${enc(id)}`, body),
  setSlots: (id: string, slots: GroupSlot[]) => api.put<GroupDetail>(`/lesson-groups/${enc(id)}/slots`, { slots }),
  addMember: (id: string, body: AddMember) => api.post<GroupDetail>(`/lesson-groups/${enc(id)}/members`, body),
  joinPreview: (id: string, learnerId: string, joinOn?: string) => api.get<JoinPreview>(`/lesson-groups/${enc(id)}/join-preview`, { learnerId, joinOn }),
  removeMember: (id: string, learnerId: string) => api.delete<GroupDetail>(`/lesson-groups/${enc(id)}/members/${enc(learnerId)}`),
  paymentRequest: (id: string, body: { learnerId: string; lessons?: number }) => api.post<{ id?: string }>(`/lesson-groups/${enc(id)}/payment-requests`, body),
  movePreview: (body: MoveBody) => api.post<MovePreview>('/lesson-groups/moves/preview', body),
  move: (body: MoveBody & { extraLessons?: number }) => api.post<{ ok?: boolean }>('/lesson-groups/moves', { ...body, confirm: true }),
  /** The finance gate only: a 403 for everyone else, so the panel is simply not drawn. */
  rate: async (id: string): Promise<RateView> => {
    type Dto = { hourlyRate: string | number; currency: string; effectiveFrom: string }
    const r = await api.get<Record<string, unknown> | null>(`/lesson-groups/${enc(id)}/teacher-rate`)
    const num = (d: Dto | null | undefined): TeacherRate | null => (d ? { hourlyRate: Number(d.hourlyRate), currency: d.currency, effectiveFrom: d.effectiveFrom } : null)
    if (!r) return { current: null, teachers: [] }
    // The answer is { current, history, byTeacher, teachers }; an older answer is the rate itself.
    if (!('current' in r)) return { current: num(r as unknown as Dto), teachers: [] }
    const by = (r.byTeacher as Array<{ teacherId: string; current: Dto | null }> | undefined) ?? []
    const list = (r.teachers as Array<{ teacherId: string; name: string; subject: string; first: boolean }> | undefined) ?? []
    return {
      current: num(r.current as Dto | null),
      teachers: list.map((t) => ({ ...t, current: t.first ? null : num(by.find((b) => b.teacherId === t.teacherId)?.current) })),
    }
  },
  setRate: (id: string, body: TeacherRate) => api.put<unknown>(`/lesson-groups/${enc(id)}/teacher-rate`, body),
  addSubject: (id: string, body: { subject: string; teacherId: string; substituteTeacherId?: string | null; slots: GroupSlot[] }) => api.post<GroupDetail>(`/lesson-groups/${enc(id)}/subjects`, body),
  updateSubject: (id: string, subjectId: string, body: { subject?: string; teacherId?: string; substituteTeacherId?: string | null; slots?: GroupSlot[] }) => api.patch<GroupDetail>(`/lesson-groups/${enc(id)}/subjects/${enc(subjectId)}`, body),
  removeSubject: (id: string, subjectId: string) => api.delete<GroupDetail>(`/lesson-groups/${enc(id)}/subjects/${enc(subjectId)}`),
  lessonStudents: (lessonId: string) => api.get<GroupLessonStudents>(`/lessons/${enc(lessonId)}/group`),
  postpone: (lessonId: string) => api.post<{ ok?: boolean }>(`/lessons/${enc(lessonId)}/postpone`, {}),
  substitute: (lessonId: string, body: { teacherId: string; reason?: string }) => api.post<{ ok?: boolean }>(`/lessons/${enc(lessonId)}/substitute`, body),
  /** Existing endpoints, reused for the pickers (students.view / lessons.view). */
  /** The server caps a page at 100 students, so a bigger academy is read page by page (at most 30 pages). */
  learners: async (): Promise<LearnerOptions> => {
    const page = (n: number) => api.get<LearnerOptions & { total?: number }>('/learners', { limit: 100, page: n })
    const first = await page(1)
    const students = [...first.students]
    for (let n = 2; n <= 30 && students.length < (first.total ?? 0); n++) {
      const more = await page(n)
      if (more.students.length === 0) break
      students.push(...more.students)
    }
    return { students, filters: first.filters }
  },
  teachers: () => api.get<{ teachers: Array<{ id: string; name: string; isActive: boolean }> }>('/teachers/candidates'),
}

export const groupKeys = {
  all: ['lesson-groups'] as const,
  list: (q: object) => ['lesson-groups', 'list', q] as const,
  detail: (id: string) => ['lesson-groups', 'detail', id] as const,
  rate: (id: string) => ['lesson-groups', 'rate', id] as const,
  lesson: (id: string) => ['lesson-groups', 'lesson', id] as const,
  learners: ['lesson-groups', 'learners'] as const,
  teachers: ['lesson-groups', 'teachers'] as const,
  joinPreview: (id: string, learnerId: string, joinOn: string) => ['lesson-groups', 'join-preview', id, learnerId, joinOn] as const,
}
