/**
 * Detailed search: the one wire contract of GET /search (the admin web's global search and the directory boxes).
 * Pure types and constants, no I/O, so the web app can mirror them.
 */
export const SEARCH_TYPES = ['family', 'student', 'teacher', 'staff'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

/** trial: no paid package yet. active. paused: a temporary suspension. ended: stopped for good / left. */
export const SEARCH_STATUSES = ['trial', 'active', 'paused', 'ended'] as const;
export type SearchStatus = (typeof SEARCH_STATUSES)[number];

/** Which field made the row match. `value` is display text: a phone is masked to its last four digits ("…4567"). */
export const SEARCH_FIELDS = [
  'name', 'phone', 'email', 'id', 'parent', 'child', 'teacher', 'supervisor', 'sales', 'stripe', 'department',
] as const;
export type SearchField = (typeof SEARCH_FIELDS)[number];

export interface SearchMatch { field: SearchField; value: string }
export interface SearchLink { id: string; name: string; path: string }

export interface SearchHit {
  type: SearchType;
  id: string;
  title: string;
  subtitle: string | null;
  status: SearchStatus | null;
  matched: SearchMatch | null;
  /** The admin-web route that opens this row. */
  path: string;
  /** A student's family (or a parent's own family): the row to open next. */
  family?: SearchLink;
  /** A family's children (at most 6): found by a parent's name or phone, or by a child's name. */
  children?: SearchLink[];
}

export interface SearchResponse {
  query: string;
  /** True when any group stopped at its cap: narrow the search. */
  truncated: boolean;
  groups: Record<SearchType, SearchHit[]>;
  /** The filter choices this caller may use. */
  filters: {
    departments: Array<{ id: string; name: string }>;
    supervisors: Array<{ id: string; name: string }>;
  };
}

/** GET /search?q=&types=family,student&status=active&department=<id>&supervisor=<staffId> */
export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_CHARS = 100;
export const SEARCH_PER_GROUP = 8;
