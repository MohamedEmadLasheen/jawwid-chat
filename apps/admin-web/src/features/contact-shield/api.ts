import { api } from '@/core/api/client'

/** PD-80: the organization's contact-shield settings (super admin only; the server enforces it). */
export type ShieldMode = 'off' | 'monitor' | 'enforce'
export const SHIELD_MODES: readonly ShieldMode[] = ['off', 'monitor', 'enforce']

export interface ContactShieldSettings {
  mode: ShieldMode
  allowlist: { emails: string[]; phones: string[] }
  lessonLink: string | null
}

export const contactShieldKey = ['org-settings', 'contact-shield'] as const

export const contactShieldApi = {
  get: () => api.get<ContactShieldSettings>('/org-settings/contact-shield'),
  put: (v: ContactShieldSettings) => api.put<ContactShieldSettings>('/org-settings/contact-shield', v),
}
