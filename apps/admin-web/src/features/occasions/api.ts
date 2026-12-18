import { api } from '@/core/api/client'

/**
 * A person's birth date and joining day (PD-74), for the add-person and edit forms. The dates are private: the server
 * answers COMM.OCCASION_FORBIDDEN to anyone but the super admin and managers when they are read or edited here. The
 * add-person forms send them with the person instead (`birthDate`, `joinedOn`).
 */

export type OccasionKind = 'staff' | 'teacher' | 'contact' | 'learner'

export interface OccasionPerson {
  kind: OccasionKind
  id: string
  name: string
  joinedOn: string | null
  birth: { month: number; day: number; year: number | null; source: 'profile' | 'enrolment' } | null
}

export interface PersonPatch {
  birthDate?: string | null
  joinedOn?: string | null
}

export const occasionsApi = {
  person: (kind: OccasionKind, id: string) => api.get<OccasionPerson>(`/occasions/people/${kind}/${encodeURIComponent(id)}`),
  update: (kind: OccasionKind, id: string, patch: PersonPatch) =>
    api.patch<OccasionPerson>(`/occasions/people/${kind}/${encodeURIComponent(id)}`, patch),
}

/** `YYYY-MM-DD` of a stored birth, or '' when no year was kept (a date field needs all three). */
export function birthToDate(b: OccasionPerson['birth']): string {
  if (!b || b.year === null) return ''
  return `${String(b.year).padStart(4, '0')}-${String(b.month).padStart(2, '0')}-${String(b.day).padStart(2, '0')}`
}
