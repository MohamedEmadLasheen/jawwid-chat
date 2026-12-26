import { api } from '@/core/api/client'

/** The "new version available" notice, per store. Super admin only; the server answers 403 COMM.APP_UPDATE_FORBIDDEN otherwise. */
export type UpdatePlatform = 'ios' | 'android'
export type UpdateType = 'normal' | 'required'
export interface UpdateSetting {
  /** The latest version live in the store ("1.0.3"); empty = no notice. */
  version: string
  type: UpdateType
}
export type UpdateSettings = Record<UpdatePlatform, UpdateSetting>

/** 2 to 4 dot-separated numbers, as the server checks it. */
export const VERSION_PATTERN = /^\d{1,6}(\.\d{1,6}){1,3}$/
export const isValidVersion = (v: string) => VERSION_PATTERN.test(v)

export const appUpdateApi = {
  get: () => api.get<UpdateSettings>('/app-update/settings'),
  save: (platform: UpdatePlatform, body: UpdateSetting) => api.put<UpdateSetting>(`/app-update/settings/${platform}`, body),
}
