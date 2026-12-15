import { useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { PageHeader } from '@/shared/components/PageHeader'
import { SearchField } from '@/shared/components/SearchField'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { useDebounced } from '@/shared/hooks/useDebounced'
import { useDocumentTitle } from '@/features/admin/common'
import { useText } from '@/features/admin/copy'
import { OCCASION_KINDS, type OccasionKind, type OccasionPerson } from './api'
import { useOccasionPeople } from './hooks'
import { GreetingsSection } from './GreetingsSection'
import { OccasionEditor } from './OccasionEditor'
import { KIND_MANY, KIND_ONE, O, formatBirthday, formatJoined } from './copy'
import './occasions.css'

/**
 * Occasions: every person with a birthday and a joining day, and who is not
 * greeted. Private (birth dates): the super admin and managers only. Listing
 * is UX; the server decides and answers 403 COMM.OCCASION_FORBIDDEN.
 */
export function OccasionsPage() {
  const tx = useText()
  const { t, locale } = useI18n()
  useDocumentTitle(tx(O.title))
  const [kind, setKind] = useState<OccasionKind | ''>('')
  const [q, setQ] = useState('')
  const [offOnly, setOffOnly] = useState(false)
  const [editing, setEditing] = useState<OccasionPerson | null>(null)
  const search = useDebounced(q.trim(), 300)

  const list = useOccasionPeople({ kind, q: search, optedOut: offOnly })
  const people = list.data?.pages.flatMap((p) => p.people) ?? []
  const forbidden = list.error instanceof ApiError && list.error.status === 403

  const status = (p: OccasionPerson) =>
    p.optedOut ? (
      <Badge tone="warn" dot>{tx(O.greetingsOnPerson)}</Badge>
    ) : p.familyOptedOut ? (
      <Badge tone="warn" dot>{tx(O.greetingsOnFamily)}</Badge>
    ) : (
      <span className="occ-on">{tx(O.greetingsOn)}</span>
    )
  const birthday = (p: OccasionPerson) =>
    p.birth ? <bdi>{formatBirthday(p.birth, locale, p.kind === 'staff')}</bdi> : <span className="occ-muted">{tx(O.noBirthday)}</span>

  return (
    <div className="page occ">
      <div className="page__inner">
        <PageHeader title={tx(O.title)} />
        <p className="occ-subtitle">{tx(O.subtitle)}</p>
        <GreetingsSection />
        <section className="sheet">
          <div className="sheet-bar occ-bar">
            <SearchableSelect
              className="select"
              value={kind}
              onValueChange={(v) => setKind(v as OccasionKind | '')}
              aria-label={tx(O.kindFilter)}
            >
              <option value="">{tx(O.allKinds)}</option>
              {OCCASION_KINDS.map((k) => (
                <option key={k} value={k}>{tx(KIND_MANY[k])}</option>
              ))}
            </SearchableSelect>
            <SearchField value={q} onChange={setQ} label={tx(O.search)} clearLabel={t('common.cancel')} />
            <label className="cw-switch occ-off">
              <input type="checkbox" role="switch" checked={offOnly} onChange={(e) => setOffOnly(e.target.checked)} />
              <span>{tx(O.offOnly)}</span>
            </label>
          </div>
          {forbidden ? (
            <EmptyState icon="lock" title={tx(O.forbidden)} />
          ) : (
            <QueryBoundary
              isLoading={list.isLoading}
              error={list.error}
              isEmpty={people.length === 0}
              emptyTitle={tx(O.none)}
              emptyHint={tx(O.noneHint)}
              onRetry={() => void list.refetch()}
            >
              <table className="occ-table">
                <thead>
                  <tr>
                    <th scope="col">{tx(O.name)}</th>
                    <th scope="col">{tx(O.kind)}</th>
                    <th scope="col">{tx(O.birthday)}</th>
                    <th scope="col">{tx(O.joined)}</th>
                    <th scope="col">{tx(O.status)}</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={`${p.kind}:${p.id}`} className="occ-row-click" onClick={() => setEditing(p)}>
                      <th scope="row" className="occ-name">
                        <button type="button" className="occ-open" aria-label={tx(O.edit).replace('{name}', p.name)}>
                          <bdi>{p.name}</bdi>
                        </button>
                        {!p.isActive && <span className="occ-muted"> {tx(O.inactive)}</span>}
                      </th>
                      <td data-label={tx(O.kind)}>{tx(KIND_ONE[p.kind])}</td>
                      <td data-label={tx(O.birthday)}>{birthday(p)}</td>
                      <td data-label={tx(O.joined)}><bdi>{p.joinedOn ? formatJoined(p.joinedOn, locale) : tx(O.notEntered)}</bdi></td>
                      <td data-label={tx(O.status)}>{status(p)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {list.hasNextPage && (
                <div className="occ-more">
                  <button type="button" className="btn" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                    {list.isFetchingNextPage ? tx(O.loading) : tx(O.loadMore)}
                  </button>
                </div>
              )}
            </QueryBoundary>
          )}
        </section>
      </div>
      {editing && <OccasionEditor key={`${editing.kind}:${editing.id}`} person={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
