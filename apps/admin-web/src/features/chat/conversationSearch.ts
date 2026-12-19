import { useQuery } from '@tanstack/react-query'
import { matchesQuery } from '@/shared/text/matchText'
import { profileKeys, profilesApi } from '@/features/profiles/api'
import { searchable, useDebounced } from './search'

/**
 * What one search box in the chat screens finds a conversation by. Names and the child come from the conversation
 * itself; a phone number, an e-mail or a child's name that is not on the row comes from the Parents list
 * (`GET /parent-profiles?q=`), which the API answers only to staff allowed `parents.view`, only for families in their
 * scope, and never returns a phone or e-mail. The browser therefore never holds a number it may not see.
 */
export interface ParentHits {
  contactIds: ReadonlySet<string>
  familyIds: ReadonlySet<string>
}

const NONE: ParentHits = { contactIds: new Set(), familyIds: new Set() }

/** The parents (and their families) the typed text finds, for staff who may open the Parents list; empty otherwise. */
export function useParentHits(text: string, enabled = true): ParentHits {
  const term = useDebounced(text.trim())
  const on = enabled && searchable(term, 2)
  const found = useQuery({
    queryKey: profileKeys.parents(term),
    queryFn: () => profilesApi.parents(term),
    enabled: on,
    staleTime: 30_000,
    retry: false,
  })
  const items = on && !found.isError ? found.data?.items : undefined
  if (!items) return NONE
  return { contactIds: new Set(items.map((p) => p.id)), familyIds: new Set(items.map((p) => p.family.id)) }
}

export interface SearchableConversation {
  familyId?: string | null
  title?: string | null
  familyName?: string | null
  learner?: { name: string } | null
  members?: ReadonlyArray<{ actorId: string; displayName?: string | null }>
}

/** Does the conversation match the typed text: its name, a member, its child, or a parent the Parents list found. */
export function conversationMatches(
  c: SearchableConversation,
  query: string,
  name: string,
  hits: ParentHits = NONE,
): boolean {
  const q = query.trim()
  if (!q) return true
  if (matchesQuery(q, name, c.title, c.familyName, c.learner?.name, ...(c.members ?? []).map((m) => m.displayName))) return true
  if (c.familyId && hits.familyIds.has(c.familyId)) return true
  return (c.members ?? []).some((m) => hits.contactIds.has(m.actorId))
}
