import { useId, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { preparePhoto } from '@/features/profile/photo'
import { chatApi, chatKeys, type ChatConversation } from './chatApi'
import type { ChatCopy } from './copy'

/**
 * PD-71: set, change or remove a group's own photo. Built only when the server said this viewer may
 * (`viewerMayChangePhoto`); the API decides again on every write. Remove is offered only when the group has
 * a photo of its own -- without one the picture shown is its child's, which is not the group's to remove.
 * The photo is cropped square in the browser, put on the signed URL, then committed (the server reads the
 * stored bytes back before the group points at them).
 */
export function GroupPhotoControl({ c, copy }: { c: ChatConversation; copy: ChatCopy }) {
  const qc = useQueryClient()
  const inputId = useId()
  const fileRef = useRef<HTMLInputElement>(null)
  const [failed, setFailed] = useState(false)

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: chatKeys.list })
    void qc.invalidateQueries({ queryKey: chatKeys.conversation(c.id) })
  }
  const save = useMutation({
    mutationFn: async (file: File) => {
      const { blob } = await preparePhoto(file)
      const grant = await chatApi.authorizeGroupPhoto(c.id, blob.type, blob.size)
      const put = await fetch(grant.uploadUrl, {
        method: grant.method,
        headers: Object.fromEntries(Object.entries(grant.headers).filter(([k]) => k.toLowerCase() !== 'content-length')),
        body: blob,
        credentials: 'omit',
      })
      if (!put.ok) throw new Error(`upload ${put.status}`)
      return chatApi.commitGroupPhoto(c.id, grant.objectKey)
    },
    onSuccess: () => {
      setFailed(false)
      refresh()
    },
    onError: () => setFailed(true),
  })
  const remove = useMutation({
    mutationFn: () => chatApi.removeGroupPhoto(c.id),
    onSuccess: () => {
      setFailed(false)
      refresh()
    },
    onError: () => setFailed(true),
  })
  const busy = save.isPending || remove.isPending

  return (
    <section className="dp-section cw-group-photo">
      <input
        id={inputId}
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (fileRef.current) fileRef.current.value = ''
          if (file) save.mutate(file)
        }}
      />
      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => fileRef.current?.click()}>
        {save.isPending ? copy.groupPhotoSaving : c.hasOwnPhoto ? copy.groupPhotoReplace : copy.groupPhotoAdd}
      </button>
      {c.hasOwnPhoto && (
        <button type="button" className="btn btn--sm btn--ghost" disabled={busy} onClick={() => remove.mutate()}>
          {copy.groupPhotoRemove}
        </button>
      )}
      {failed && (
        <p className="field-error" role="alert">
          {copy.groupPhotoFailed}
        </p>
      )}
    </section>
  )
}
