import { api } from '@/core/api/client'

/**
 * The bar at the top of the app that shows a new teacher (or employee) their hiring stage, and the celebration when the
 * contract is done. Super admin only; the server answers 403 COMM.HIRING_STAGE_FORBIDDEN otherwise.
 */
export type Audience = 'teacher' | 'employee'
export type BarStage = 'training' | 'probation'
/** `normal` = the person can close it with an X; it stays closed until their stage changes. `important` = no X. */
export type BarType = 'normal' | 'important'

export interface BarSetting {
  enabled: boolean
  type: BarType
  textAr: string
  textEn: string
}
export interface CelebrationSetting {
  enabled: boolean
  titleAr: string
  titleEn: string
}
export interface AudienceSettings {
  training: BarSetting
  probation: BarSetting
  celebration: CelebrationSetting
}
export interface StageBarSettings {
  master: boolean
  teacher: AudienceSettings
  employee: AudienceSettings
}
export interface StageBarPayload {
  settings: StageBarSettings
  /** The original wording and switches ("restore the original text" returns to exactly this). */
  defaults: StageBarSettings
}

export const TEXT_MAX = 120
export const AUDIENCES: readonly Audience[] = ['teacher', 'employee']
export const BAR_STAGES: readonly BarStage[] = ['training', 'probation']

export const hiringStageBarApi = {
  get: () => api.get<StageBarPayload>('/hiring-stage/settings'),
  save: (settings: StageBarSettings) => api.put<StageBarPayload>('/hiring-stage/settings', settings),
}
