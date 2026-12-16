/**
 * The wire contract of GET /search, mirrored from apps/api/src/search/search-contract.ts
 * (the web app never imports across apps: keep the two in step).
 */
export const SEARCH_TYPES = ['family', 'student', 'teacher', 'staff'] as const
export type SearchType = (typeof SEARCH_TYPES)[number]

export const SEARCH_STATUSES = ['trial', 'active', 'paused', 'ended'] as const
export type SearchStatus = (typeof SEARCH_STATUSES)[number]

export type SearchField =
  | 'name' | 'phone' | 'email' | 'id' | 'parent' | 'child' | 'teacher' | 'supervisor' | 'sales' | 'stripe' | 'department'

export interface SearchMatch { field: SearchField; value: string }
export interface SearchLink { id: string; name: string; path: string }

export interface SearchHit {
  type: SearchType
  id: string
  title: string
  subtitle: string | null
  status: SearchStatus | null
  matched: SearchMatch | null
  path: string
  family?: SearchLink
  children?: SearchLink[]
}

export interface SearchResponse {
  query: string
  truncated: boolean
  groups: Record<SearchType, SearchHit[]>
  filters: {
    departments: Array<{ id: string; name: string }>
    supervisors: Array<{ id: string; name: string }>
  }
}

/** The server needs at least this many characters. */
export const SEARCH_MIN_CHARS = 2
