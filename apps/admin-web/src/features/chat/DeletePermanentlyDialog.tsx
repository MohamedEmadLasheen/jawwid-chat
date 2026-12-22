import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { ApiError } from '@/core/api/errors'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { chatApi, chatKeys, type ChatConversation } from './chatApi'
import { chatCopyFor } from './copy'
import { conversationName } from './chatView'

/** The confirmation for deleting an archived chat for good; opened from inside the chat (its info panel), never from a list row. */
export function DeletePermanentlyDialog({
  c,
  onClose,
  onDeleted,
}: {
  c: ChatConversation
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
      client.setQueryData<ChatConversation[]>(chatKeys.archive, (old) => (old ?? []).filter((x) => x.id !== c.id))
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
