import { api } from '@/core/api/client'

/**
 * `/org/handovers*` -- a supervisor's whole book (children with their groups, family chats, billing and tasks) handed to
 * one or two colleagues, for a while or for good, and taken back. Mirrors apps/api/src/org/book-handover.service.ts.
 * Who may do what is decided there and by the database.
 */

export type HandoverKind = 'temporary' | 'permanent'

export interface HandoverTarget {
  id: string
  name: string
  position: 'supervisor' | 'backup_supervisor'
  /** How many handovers this colleague already covers. */
  coveringNow: number
}

export interface BookChild {
  id: string
  name: string
  familyId: string
  familyName: string | null
  /** Children who share a group have one unit number and always go to one colleague. */
  unit: number
}

export interface HandoverView {
  id: string
  fromStaffId: string
  fromName: string
  kind: HandoverKind
  status: 'active' | 'taken_back'
  startedBy: string
  startedAt: string
  returnOn: string | null
  endedAt: string | null
  reason: string
  children: number
  tasks: number
  to: Array<{ toStaffId: string; toName: string; children: number }>
}

export interface BookPreview {
  mode: 'admin' | 'manager' | 'self'
  supervisor: { id: string; name: string }
  targets: HandoverTarget[]
  children: BookChild[]
  counts: { children: number; families: number; openTasks: number }
  openHandovers: HandoverView[]
  maxTargets: number
}

export interface HandoverPart {
  toStaffId: string
  /** Omitted: "the rest" (one part) or an even share (two). */
  learnerIds?: string[]
}

export interface StartHandover {
  fromStaffId: string
  kind: HandoverKind
  returnOn?: string
  reason: string
  parts: HandoverPart[]
  tasksTo?: string
}

export interface MyHandovers {
  handedOver: HandoverView[]
  covering: HandoverView[]
}

export const handoverApi = {
  book: (supervisorId: string) => api.get<BookPreview>(`/org/handovers/book?supervisorId=${encodeURIComponent(supervisorId)}`),
  list: () => api.get<{ handovers: HandoverView[] }>('/org/handovers?active=true'),
  mine: () => api.get<MyHandovers>('/org/handovers/mine'),
  start: (body: StartHandover) => api.post<{ handover: HandoverView; moved: number; tasksMoved: number }>('/org/handovers', body),
  takeBack: (id: string, reason: string) =>
    api.post<{ handoverId: string; returned: number; stayedElsewhere: number; tasksReturned: number }>(
      `/org/handovers/${encodeURIComponent(id)}/take-back`,
      { reason },
    ),
}

// Under ['org', ...] so every structure change refreshes them too.
export const handoverKeys = {
  list: ['org', 'handovers'] as const,
  mine: ['org', 'handovers', 'mine'] as const,
  book: (supervisorId: string) => ['org', 'handovers', 'book', supervisorId] as const,
}
