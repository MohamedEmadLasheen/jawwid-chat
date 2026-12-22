import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { listTime } from '@/features/admin/copy'
import { FilterChips } from '@/shared/components/FilterChips'
import { ErrorState, LoadingState } from '@/shared/components/States'
import { chatApi, chatKeys, type ArchivedConversation } from './chatApi'
import { chatCopyFor } from './copy'
import { ConversationAvatar, conversationName, previewParts } from './chatView'

/**
 * The server's archive, in two TABS side by side (owner, 2026-12-22: never stacked, so nothing is reached by scrolling to the bottom): chats nobody can answer any more (`dead`) and chats still
 * between two live members that were idle for 30 days (`idle`, a new message brings them back). A chat opens
 * read-only as always (the server decides writing). "Delete permanently" appears here only, and only when the
 * server says this viewer may (`viewerMayDeleteArchived`); it needs an explicit confirmation.
 */
export function ArchiveView({
  search,
  selectedId,
  onSelect,
}: {
  search: string
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const { staff } = useSession()
  const [tab, setTab] = useState<'dead' | 'idle'>('dead')
  const archive = useQuery({ queryKey: chatKeys.archive, queryFn: chatApi.archive })

  const needle = search.trim().toLowerCase()
  const rows = useMemo(
    () =>
      (archive.data ?? []).filter((c) => !needle || conversationName(c, staff?.id, copy).toLowerCase().includes(needle)),
    [archive.data, needle, staff?.id, copy],
  )
  const newest = (c: ArchivedConversation) => new Date(c.lastMessage?.createdAt ?? c.lastActivityAt).getTime()
  const sections = (['dead', 'idle'] as const).map((kind) => ({
    kind,
    title: kind === 'dead' ? copy.archiveDeadTitle : copy.archiveIdleTitle,
    rows: rows.filter((c) => c.archiveKind === kind).sort((a, b) => newest(b) - newest(a) || a.id.localeCompare(b.id)),
  }))

  if (archive.isLoading) return <LoadingState />
  if (archive.error) return <ErrorState error={archive.error} onRetry={() => void archive.refetch()} />

  const options = sections.map((s) => ({ value: s.kind, label: s.kind === 'dead' ? copy.archiveDeadTab : copy.archiveIdleTab, count: s.rows.length }))
  const shown = sections.filter((s) => s.kind === tab)
  return (
    <>
      {/* Two tabs always fit side by side, even on a phone: they share the row instead of scrolling it. */}
      <div className="cw-archive-tabs" data-testid="archive-tabs">
        <FilterChips variant="tabs" options={options} value={tab} onChange={setTab} label={copy.archiveTabs} />
      </div>
      {shown.map((s) => (
          <section key={s.kind} className="cw-sec" data-testid={`archive-${s.kind}`} aria-label={s.title}>
            <h2 className="cw-sec__title">
              {s.title} <span data-testid={`archive-${s.kind}-count`}>({s.rows.length})</span>
            </h2>
            {s.rows.length === 0 && <p className="cw-sec__empty">{copy.archiveSectionEmpty}</p>}
            <ul className="conv-list" aria-label={s.title}>
              {s.rows.map((c) => (
                <ArchiveRow
                  key={c.id}
                  c={c}
                  selected={c.id === selectedId}
                  onSelect={() => onSelect(c.id)}
                />
              ))}
            </ul>
          </section>
        ))}
    </>
  )
}

function ArchiveRow({
  c,
  selected,
  onSelect,
}: {
  c: ArchivedConversation
  selected: boolean
  onSelect: () => void
}) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const { staff } = useSession()
  const name = conversationName(c, staff?.id, copy)
  const said = previewParts(c.lastMessage, staff?.id, copy, undefined)
  const preview = c.lastMessage?.held ? copy.heldPreview : said.text || (copy.kind[c.type] ?? c.type)
  return (
    <li className="cw-row">
      <button
        type="button"
        className="conv-row cw-row__main"
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
      >
        <ConversationAvatar c={c} name={name} selfId={staff?.id} />
        <span className="conv-row__body">
          <span className="conv-row__top">
            <span className="conv-row__name">
              <bdi className="cw-line">{name}</bdi>
            </span>
            <time className="conv-row__time" dateTime={c.lastActivityAt}>
              {listTime(c.lastActivityAt, locale)}
            </time>
          </span>
          <span className="conv-row__bottom">
            <span className="conv-row__sub">
              <bdi className="cw-line">{preview}</bdi>
            </span>
          </span>
        </span>
      </button>
    </li>
  )
}
