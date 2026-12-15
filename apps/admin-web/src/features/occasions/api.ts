import { api } from '@/core/api/client'

/**
 * The Occasions API: every person with a birthday and a joining day, and the
 * switches that stop greetings. Private (birth dates): the server answers
 * COMM.OCCASION_FORBIDDEN to anyone but the super admin and managers.
 */

export type OccasionKind = 'staff' | 'teacher' | 'contact' | 'learner'
export const OCCASION_KINDS: readonly OccasionKind[] = ['staff', 'teacher', 'contact', 'learner']

export const PAGE_SIZE = 50
export const REASON_MAX = 200

export interface Birth {
  month: number
  day: number
  year: number | null
  source: 'profile' | 'enrolment'
}

export interface OccasionPerson {
  kind: OccasionKind
  id: string
  name: string
  familyId: string | null
  isActive: boolean
  /** Only a day someone entered; null when nobody has. */
  joinedOn: string | null
  joinedSource: 'admin' | null
  birth: Birth | null
  optedOut: boolean
  familyOptedOut: boolean
}

export interface PeoplePage {
  people: OccasionPerson[]
  nextOffset: number | null
}

export interface PeopleQuery {
  kind: OccasionKind | ''
  q: string
  optedOut: boolean
}

export interface PersonPatch {
  birthMonth?: number | null
  birthDay?: number | null
  birthYear?: number | null
  joinedOn?: string | null
  optedOut?: boolean
  reason?: string
}

export const occasionsApi = {
  people: (query: PeopleQuery, offset: number) =>
    api.get<PeoplePage>('/occasions/people', {
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.q ? { q: query.q } : {}),
      ...(query.optedOut ? { optedOut: 'true' } : {}),
      limit: String(PAGE_SIZE),
      offset: String(offset),
    }),
  person: (kind: OccasionKind, id: string) => api.get<OccasionPerson>(`/occasions/people/${kind}/${encodeURIComponent(id)}`),
  update: (kind: OccasionKind, id: string, patch: PersonPatch) =>
    api.patch<OccasionPerson>(`/occasions/people/${kind}/${encodeURIComponent(id)}`, patch),
  family: (familyId: string, body: { optedOut: boolean; reason?: string }) =>
    api.patch<{ familyId: string; optedOut: boolean }>(`/occasions/families/${encodeURIComponent(familyId)}`, body),
}

export type TemplateKey = 'occasion_birthday' | 'occasion_anniversary'
export const TEMPLATE_KEYS: readonly TemplateKey[] = ['occasion_birthday', 'occasion_anniversary']
export type TemplateLocale = 'ar' | 'en'
export const TEMPLATE_LOCALES: readonly TemplateLocale[] = ['ar', 'en']

export interface OccasionTemplate {
  key: TemplateKey
  locale: TemplateLocale
  title: string
  body: string
  version: number
  placeholders: string[]
}

export interface OccasionSettings {
  enabled: boolean
  canEdit: boolean
  templates: OccasionTemplate[]
}

export const settingsApi = {
  get: () => api.get<OccasionSettings>('/occasions/settings'),
  setEnabled: (enabled: boolean) => api.patch<{ enabled: boolean }>('/occasions/settings', { enabled }),
  saveTemplate: (key: TemplateKey, locale: TemplateLocale, body: { title: string; body: string }) =>
    api.put<OccasionTemplate>(`/occasions/templates/${key}/${locale}`, body),
}
