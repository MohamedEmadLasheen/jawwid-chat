import { api } from '@/core/api/client'
import type { SubjectInput } from '@/features/registration-subjects/model'

/**
 * PD-42: entering families by hand -- the intake from Jawwid Core. The server
 * decides who may enter what (FamilyIntakeService, and the database again);
 * these are the shapes it speaks.
 */
export type IntakeStanding = 'super_admin' | 'operations_manager' | 'sales_manager' | 'operations_supervisor' | 'sales_member'

export interface IntakeOptions {
  standing: IntakeStanding
  /** May enter completed lessons above a package (the super admin, the Operations Manager, the Sales Manager). */
  manager: boolean
  /** Entering opens once every existing family's parents are keyed (the contact-key backfill). */
  ready: boolean
  /** For a manager: the supervisors they may enter a family for. */
  onBehalfOf: Array<{ id: string; name: string; kind: 'operations' | 'sales' }>
  /** A manager whose department has nobody to enter a family for: Add family waits (they never own it themself). */
  noTeam?: boolean
  teachers: Array<{ id: string; name: string }>
  /** PD-97: the Operations supervisors a subject can be given (each added subject may have its own). */
  supervisors?: Array<{ id: string; name: string }>
}

export interface CarriedOverInput {
  total: number
  completed: number
  planMonths: number | null
}

export interface IntakeChildInput {
  name: string
  teacherId?: string | null
  course?: string | null
  age?: number | null
  birthDate?: string | null
  /** Owner 2026-12-17: the day the child joined Jawwid (optional). */
  joinedOn?: string | null
  /** عربي / أعجمي chosen when the student is added (the student's one Arab mark); null = not chosen yet. */
  isArab?: boolean | null
  schedule?: Array<{ weekday: number; time: string }>
  durationMinutes?: number
  carriedOver?: CarriedOverInput | null
  /** PD-97: more subjects registered with the child in the same save. */
  subjects?: SubjectInput[]
}

export interface IntakeInput {
  intakeId: string
  parent: { name: string; phone?: string | null; email?: string | null; country?: string | null; birthDate?: string; joinedOn?: string }
  children: IntakeChildInput[]
  onBehalfOf?: string | null
  confirmOver?: boolean
}

export interface AddChildrenInput {
  intakeId: string
  children: IntakeChildInput[]
  confirmDuplicate?: boolean
  confirmOver?: boolean
}

export interface IntakeResult {
  enrolmentId: string
  familyId: string
  contactId?: string
  learnerIds: string[]
  /** null on a replay: the first answer had it. */
  supervision: 'placed' | 'needs_operations_supervisor' | null
  salesOwnerId?: string | null
  schedules: Array<{ learnerId: string; set: boolean; reason: string | null }>
  /** PD-97: the extra subjects created (absent when none). */
  subjects?: Array<{ learnerId: string; subjectId: string; courseName: string; conversationId: string | null }>
  replay: boolean
}

/** PARENT_EXISTS names the family only to who may handle it. */
export interface ParentExistsDetail {
  familyId: string
  contactId: string | null
  parentName: string | null
}

/** PR-3: whether children just placed or added joined the family's live group. */
export type GroupJoin = 'joined' | 'none' | 'not_joined'

export interface StaffRef {
  id: string
  name: string | null
}

/** The parent's sign-up, as New Students shows it. */
export type ParentSignup =
  | { state: 'no_email' }
  | { state: 'not_started' }
  | { state: 'signed_up' }
  | { state: 'code_waiting'; code: string | null; issuedAt: string }

/** One family (or children) entered by hand, on New Students. No contact channel. */
export interface EnteredFamily {
  enrolmentId: string
  kind: 'new_family' | 'added_children'
  familyId: string
  contactId: string
  parentName: string | null
  children: Array<{ id: string; name: string | null; source?: 'transferred' | 'entered' }>
  /** Where the family came from, from what is recorded: transferred = a carried-over package on every child. */
  source?: 'transferred' | 'entered' | 'mixed'
  enteredBy: StaffRef
  enteredAt: string
  supervisor: StaffRef | null
  needsOperationsSupervisor: boolean
  salesOwner: StaffRef | null
  suggestion: StaffRef | null
  /** Only the family's Sales owner suggests its Operations supervisor (D1). */
  canSuggestSupervisor?: boolean
  groupConversationId: string | null
  parentSignup: ParentSignup
}

export interface EnteredList {
  viewer: IntakeStanding
  canAssignSupervisor: boolean
  families: EnteredFamily[]
}

/** The family as the Parent Profile reads it: its sign-in, its owners, what the viewer may do. */
export interface FamilyOwnership {
  familyId: string
  contactId: string
  signIn: boolean
  supervisor: StaffRef | null
  needsOperationsSupervisor: boolean
  salesOwner: StaffRef | null
  suggestion: StaffRef | null
  can: {
    setSignInEmail: boolean
    addChild: boolean
    suggestSupervisor: boolean
    assignOperationsSupervisor: boolean
    changeSalesOwner: boolean
  }
  supervisorChoices: Array<{ id: string; name: string }>
  salesOwnerChoices: Array<{ id: string; name: string }>
}

/** The Student Profile's "Current package": Core's numbers as entered, and what the viewer may do. */
export interface CarriedOverView {
  learnerId: string
  package: {
    total: number
    completed: number
    remaining: number
    planMonths: number | null
    enteredBy: StaffRef
    enteredAt: string
  } | null
  access: { state: string; balance: number } | null
  can: { carryOver: boolean; correct: boolean }
}

export const intakeKeys = {
  all: ['family-intake'] as const,
  options: ['family-intake', 'options'] as const,
  entered: ['family-intake', 'entered'] as const,
  family: (id: string) => ['family-intake', 'family', id] as const,
  carriedOver: (learnerId: string) => ['family-intake', 'carried-over', learnerId] as const,
  history: (familyId: string) => ['family-intake', 'history', familyId] as const,
}

/** S4: one line of a family's history -- who did what, when, about which family member. */
export interface FamilyHistoryEntry {
  id: string
  action: string
  at: string
  actor: StaffRef | null
  subject: { kind: 'family' | 'learner' | 'contact'; id: string; name: string | null }
  details: {
    supervisor?: StaffRef | null
    from?: StaffRef | null
    to?: StaffRef | null
    total?: number | null
    completed?: number | null
    planMonths?: number | null
    children?: number | null
  }
  /** Shown only where a person typed it (a Sales owner change, a package removed). */
  reason: string | null
}

export interface FamilyHistory {
  familyId: string
  entries: FamilyHistoryEntry[]
}

const family = (id: string) => `/family-intake/families/${encodeURIComponent(id)}`
const learner = (id: string) => `/family-intake/learners/${encodeURIComponent(id)}`

export const intakeApi = {
  options: () => api.get<IntakeOptions>('/family-intake/options'),
  enter: (body: IntakeInput) => api.post<IntakeResult>('/family-intake', body),
  addChildren: (familyId: string, body: AddChildrenInput) => api.post<IntakeResult>(`${family(familyId)}/children`, body),
  /** New Students: the families entered by hand that this viewer owns. */
  entered: () => api.get<EnteredList>('/family-intake/entered'),
  family: (familyId: string) => api.get<FamilyOwnership>(family(familyId)),
  /** S4: the family's history, oldest first. */
  history: (familyId: string) => api.get<FamilyHistory>(`${family(familyId)}/history`),
  /** The Operations manager places a family waiting for its Operations supervisor. */
  assignSupervisor: (familyId: string, supervisorId: string) =>
    api.post<{ familyId: string; supervisorId: string; learnerIds: string[]; group: GroupJoin }>(`${family(familyId)}/operations-supervisor`, { supervisorId }),
  /** A Sales owner suggests one (D1); it places nothing. */
  suggestSupervisor: (familyId: string, supervisorId: string) =>
    api.post<{ familyId: string; supervisorId: string }>(`${family(familyId)}/supervisor-suggestion`, { supervisorId }),
  /** The Sales manager sets or changes the Sales owner. */
  changeSalesOwner: (familyId: string, body: { staffId: string; reason: string }) =>
    api.post<{ familyId: string; salesOwnerId: string; previousSalesOwnerId: string | null }>(`${family(familyId)}/sales-owner`, body),
  setSignInEmail: (familyId: string, email: string) =>
    api.post<{ familyId: string; contactId: string; accountId: string }>(`${family(familyId)}/sign-in-email`, { email }),
  carriedOver: (learnerId: string) => api.get<CarriedOverView>(`${learner(learnerId)}/carried-over`),
  carryOver: (learnerId: string, body: CarriedOverInput & { confirmOver?: boolean }) =>
    api.post<{ learnerId: string } & CarriedOverInput>(`${learner(learnerId)}/carried-over`, body),
  voidCarryOver: (learnerId: string, reason: string) =>
    api.post<{ learnerId: string; voided: boolean }>(`${learner(learnerId)}/carried-over/void`, { reason }),
}
