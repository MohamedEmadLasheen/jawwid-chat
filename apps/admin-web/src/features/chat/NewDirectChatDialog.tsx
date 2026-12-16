import { matchesQuery } from '@/shared/text/matchText'
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ApiError } from '@/core/api/errors'
import { adminApi, type AdminUser } from '@/core/api/endpoints'
import { useSession } from '@/core/auth/SessionProvider'
import { qk } from '@/core/api/queryKeys'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { SearchField } from '@/shared/components/SearchField'
import { QueryBoundary } from '@/shared/components/States'
import { chatApi, chatKeys } from './chatApi'
import { searchable, useDebounced } from './search'
import { chatCopyFor } from './copy'
import './family-group.css'

/**
 * PD-8: the super admin opens a 1:1 with any teacher or parent of its
 * organization.
 *
 * The people come from GET /admin/users (super_admin only). Staff are not
 * offered: staff-to-staff direct messaging is refused server-side
 * (COMM.STAFF_STAFF_DISABLED). The list is guidance, not the control --
 * POST /conversations/direct re-checks the pair, and an existing channel is
 * returned rather than duplicated.
 */
export function NewDirectChatDialog({ onClose, onOpened }: { onClose: () => void; onOpened: (id: string) => void }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')

  const { staff } = useSession()
  const superAdmin = staff?.role === 'super_admin'
  const users = useQuery({ queryKey: qk.adminUsers, queryFn: adminApi.users, enabled: superAdmin })
  // A live substitute supervisor (PD-61 part 2) is offered teachers and colleagues from her own endpoint.
  const mine = useQuery({ queryKey: ['chat', 'direct-candidates'], queryFn: chatApi.directCandidates, enabled: !superAdmin })
  // Typing a name searches every registered person this viewer may message (server-side), conversation or not.
  const term = useDebounced(search.trim())
  const searching = searchable(term, 2)
  const found = useQuery({ queryKey: chatKeys.people(term), queryFn: () => chatApi.searchPeople(term), enabled: searching, staleTime: 30_000 })
  const open = useMutation({
    mutationFn: (actorId: string) => chatApi.openDirect(actorId),
    onSuccess: (conv) => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.list })
      onOpened(conv.id)
    },
  })

  const people = useMemo(() => {
    if (searching) {
      return (found.data?.people ?? []).map(
        (p) => ({ id: p.id, displayName: p.displayName, principalKind: p.kind, isActive: true }) as unknown as AdminUser & { principalKind: 'teacher' | 'contact' | 'staff' },
      )
    }
    const needle = search.trim()
    if (!superAdmin) {
      return (mine.data?.people ?? [])
        .map((p) => ({ id: p.id, displayName: p.displayName, principalKind: p.kind === 'teacher' ? ('teacher' as const) : ('staff' as const), isActive: true }) as unknown as AdminUser & { principalKind: 'teacher' | 'contact' })
        .filter((u) => !needle || matchesQuery(needle, u.displayName))
    }
    return (users.data?.users ?? [])
      .filter((u): u is AdminUser & { principalKind: 'teacher' | 'contact' } =>
        (u.principalKind === 'teacher' || u.principalKind === 'contact') && u.isActive,
      )
      .filter((u) => !needle || matchesQuery(needle, u.displayName))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, locale))
  }, [users.data, mine.data, found.data, searching, superAdmin, search, locale])

  const error = open.error instanceof ApiError ? open.error.localized(locale) : open.error ? copy.directFailed : null

  return (
    <Dialog title={copy.newDirect} onClose={onClose} footer={<DialogCancelButton onClick={onClose} />}>
      <p className="field__hint">{copy.newDirectHint}</p>
      <SearchField value={search} onChange={setSearch} label={copy.directSearch} clearLabel={copy.directClear} />
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
      <QueryBoundary
        isLoading={searching ? found.isLoading : superAdmin ? users.isLoading : mine.isLoading}
        error={searching ? found.error : superAdmin ? users.error : mine.error}
        onRetry={() => void (searching ? found : superAdmin ? users : mine).refetch()}
        isEmpty={people.length === 0}
        emptyTitle={copy.directNone}
      >
        <ul className="dc-list">
          {people.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                className="dc-person"
                disabled={open.isPending}
                onClick={() => open.mutate(u.id)}
              >
                <span dir="auto" className="dc-person__name">{u.displayName}</span>
                <span className="dc-person__kind">{copy.role[u.principalKind]}</span>
              </button>
            </li>
          ))}
        </ul>
      </QueryBoundary>
    </Dialog>
  )
}
