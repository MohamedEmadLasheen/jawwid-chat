import { api } from '@/core/api/client'

/**
 * PD-21 wire contract, mirrored from apps/api/src/account-admin.
 *
 * Who may act on which account is the server's answer alone
 * (AuthorizationService.canAdministerAccount): any staff member for parents and
 * teachers, the super admin for other staff, nobody for the super admin's
 * account or their own. `allowed` is advisory -- every action is decided again.
 */

export type AccountKind = 'family' | 'teacher' | 'staff'
export type AccountStatus = 'provisioned' | 'active' | 'suspended' | 'deactivated'

export interface AccountSummary {
  accountId: string
  kind: AccountKind
  name: string
  staffRole: string | null
  familyName: string | null
  /** ADMIN-002: the family of a parent account (for a temporary-access grant). Absent on an older API. */
  familyId?: string | null
  children: string[]
  status: AccountStatus
  hasLogin: boolean
  lockedUntil: string | null
  lastLoginAt: string | null
  allowed: {
    resetPassword: boolean
    suspend: boolean
    reactivate: boolean
    impersonate: boolean
    /** PD-23: may end this account's sessions (and the account is active). Absent on an older API = no. */
    signOut?: boolean
    /** PD-73: may delete this account completely. Absent on an older API = no. */
    purge?: boolean
  }
}

export interface AccountList {
  accounts: AccountSummary[]
  truncated: boolean
  /**
   * PD-40: the kinds this caller administers -- parents for Operations (and
   * Sales), teachers for the Teachers department, all three for the super
   * admin, none for anyone else. Absent from a server older than PD-40.
   */
  administers?: Array<'family' | 'teacher' | 'staff'>
}

/**
 * The one-time code: shown to the administrator ONCE, never stored by the client.
 * PD-40 PR-3: a code a department manager issues for a staff account is
 * e-mailed to its sign-in address only -- then `code` is absent and `emailed`
 * says whether it went.
 */
export interface IssuedReset {
  code?: string
  emailed?: boolean
  expiresAt: string
  expiresInMinutes: number
  signedOutSessions: number
}

/** PD-73: what "Delete account completely" would remove, and what stops it. */
export interface PurgePreview {
  accountId: string
  kind: AccountKind
  /** The name to type to confirm. */
  name: string
  /** Rows to be deleted, per table. */
  tables: Record<string, number>
  /** PD-73: records about a teacher or a lesson that STAY, per table, and their total. */
  kept: Record<string, number>
  keptTotal: number
  invoices: Array<{ currency: string; count: number; totalMinor: number }>
  instalments: Array<{ currency: string; count: number; totalMinor: number; paid: number }>
  payments: Array<{ currency: string; method: string; count: number; totalMinor: number }>
  blockers: Array<{ code: string; [k: string]: unknown }>
  warnings: Array<{ code: string; count?: number }>
}

/** PD-73: who a task or a trial chat of the account can be handed to. */
export interface PurgeTargets {
  staff: Array<{ id: string; name: string }>
  teachers: Array<{ id: string; name: string }>
}
export type TaskResolve =
  | { taskId: string; action: 'reassign'; to: { kind: 'staff' | 'teacher'; id: string }; note?: string }
  | { taskId: string; action: 'close'; note: string }
export type TrialResolve =
  | { conversationId: string; action: 'move'; toTeacherId: string; note?: string }
  | { conversationId: string; action: 'close'; note: string }

export const accountKeys = {
  all: ['accounts'] as const,
  list: (q: string, kind: string) => ['accounts', 'list', q, kind] as const,
  one: (id: string) => ['accounts', 'one', id] as const,
  purge: (id: string) => ['accounts', 'purge', id] as const,
}

const path = (id: string) => `/admin/accounts/${encodeURIComponent(id)}`

export const accountsApi = {
  list: (q: string, kind: string) =>
    api.get<AccountList>('/admin/accounts', { ...(q ? { q } : {}), ...(kind !== 'all' ? { kind } : {}) }),
  /** PD-40: one account and what this caller may do to it (a staff account's status actions). */
  get: (id: string) => api.get<AccountSummary>(path(id)),
  issueReset: (id: string, reason: string, signOutEverywhere: boolean) =>
    api.post<IssuedReset>(`${path(id)}/password-reset`, { reason, signOutEverywhere }),
  suspend: (id: string, reason: string) => api.post<AccountSummary>(`${path(id)}/suspend`, { reason }),
  reactivate: (id: string, reason: string) => api.post<AccountSummary>(`${path(id)}/reactivate`, { reason }),
  purgePreview: (id: string) => api.get<PurgePreview>(`${path(id)}/purge-preview`),
  purgeTargets: (id: string) => api.get<PurgeTargets>(`${path(id)}/purge-targets`),
  resolveTask: (id: string, body: TaskResolve) => api.post<{ ok: true }>(`${path(id)}/purge-resolve/task`, body),
  resolveTrial: (id: string, body: TrialResolve) => api.post<{ ok: true }>(`${path(id)}/purge-resolve/trial`, body),
  purge: (id: string, body: { reason: string; confirmName: string }) =>
    api.post<{ deleted: true; kind: string; name: string }>(`${path(id)}/purge`, body),
}
