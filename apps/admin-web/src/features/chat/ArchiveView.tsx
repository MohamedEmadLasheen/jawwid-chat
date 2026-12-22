import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { ApiError } from '@/core/api/errors'
import { listTime } from '@/features/admin/copy'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { EmptyState, ErrorState, LoadingState } from '@/shared/components/States'
import { chatApi, chatKeys, type ArchivedConversation } from './chatApi'
import { chatCopyFor } from './copy'
import { ConversationAvatar, conversationName, previewParts } from './chatView'

/**
 * The server's archive, in two labelled sections: chats nobody can answer any more (`dead`) and chats still
 * between two live members that were idle for 30 days (`idle`, a new message brings them back). A chat opens
 * read-only as always (the server decides writing). "Delete permanently" appears here only, and only when the
 * server says this viewer may (`viewerMayDeleteArchived`); it needs an explicit confirmation.
 */
export function ArchiveView({
  search,
  selectedId,
  onSelect,
  onDeleted,
}: {
  search: string
  selectedId: string | null
  onSelect: (id: string) => void
  onDeleted?: (id: string) => void
}) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const { staff } = useSession()
  const [deleting, setDeleting] = useState<ArchivedConversation | null>(null)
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
  if ((archive.data ?? []).length === 0) return <EmptyState compact icon="conversations" title={copy.archiveEmpty} />

  return (
    <>
      {sections
        .filter((s) => s.rows.length > 0)
        .map((s) => (
          <section key={s.kind} className="cw-sec" data-testid={`archive-${s.kind}`} aria-label={s.title}>
            <h2 className="cw-sec__title">{s.title}</h2>
            <ul className="conv-list" aria-label={s.title}>
              {s.rows.map((c) => (
                <ArchiveRow
                  key={c.id}
                  c={c}
                  selected={c.id === selectedId}
                  onSelect={() => onSelect(c.id)}
                  onDelete={() => setDeleting(c)}
                />
              ))}
            </ul>
          </section>
        ))}
      {deleting && (
        <DeletePermanentlyDialog
          c={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            const id = deleting.id
            setDeleting(null)
            onDeleted?.(id)
          }}
        />
      )}
    </>
  )
}

function ArchiveRow({
  c,
  selected,
  onSelect,
  onDelete,
}: {
  c: ArchivedConversation
  selected: boolean
  onSelect: () => void
  onDelete: () => void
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
      {c.viewerMayDeleteArchived && (
        <button type="button" className="btn btn--ghost btn--sm" data-testid="archive-delete" aria-label={`${copy.deletePermanently}: ${name}`} onClick={onDelete}>
          {copy.deletePermanently}
        </button>
      )}
    </li>
  )
}

function DeletePermanentlyDialog({
  c,
  onClose,
  onDeleted,
}: {
  c: ArchivedConversation
  onClose: () => void
  onDeleted: () => void
}) {
  const { locale, t } = useI18n()
  const copy = chatCopyFor(locale)
  const { staff } = useSession()
  const client = useQueryClient()
  const name = conversationName(c, staff?.id, copy)
  const remove = useMutation({
    mutationFn: () => chatApi.deletePermanently(c.id),
    onSuccess: () => {
      client.setQueryData<ArchivedConversation[]>(chatKeys.archive, (old) => (old ?? []).filter((x) => x.id !== c.id))
      void client.invalidateQueries({ queryKey: chatKeys.list })
      onDeleted()
    },
  })
  const error = remove.error
  return (
    <Dialog
      title={copy.deletePermanentlyTitle(name)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={remove.isPending} />
          <button type="button" className="btn btn--danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? t('common.loading') : copy.deletePermanentlyConfirm}
          </button>
        </>
      }
    >
      <p>{copy.deletePermanentlyBody}</p>
      {error != null && (
        <div className="field__error" role="alert">
          {error instanceof ApiError ? error.localized(locale) : t('common.offline')}
        </div>
      )}
    </Dialog>
  )
}
