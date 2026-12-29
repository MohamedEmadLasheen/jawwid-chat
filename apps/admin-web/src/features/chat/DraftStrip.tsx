import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import { chatCopyFor, type ChatCopy } from './copy'
import { chatKeys } from './chatApi'
import { draftKeys, draftPreview, draftsApi, type DraftAttachment, type MessageDraft } from './draftsApi'
import './drafts.css'

export const draftWords = (copy: ChatCopy) => ({ photo: copy.draftPhoto, voice: copy.draftVoice, video: copy.draftVideo, file: copy.draftFile })

/** My own draft's photos and recording the server holds (restored on opening, or written on another device). */
export function HeldAttachments({ held, onRemove, copy }: { held: DraftAttachment[]; onRemove: (id: string) => void; copy: ChatCopy }) {
  if (held.length === 0) return null
  return (
    <ul className="cw-files cw-held" aria-label={copy.draftKept}>
      {held.map((a) => (
        <li key={a.id} className="cw-file cw-held__item" data-kind={a.kind}>
          {a.kind === 'voice' && a.url ? (
            <audio className="cw-held__audio" controls preload="metadata" src={a.url} aria-label={copy.draftVoice} />
          ) : a.kind === 'image' && (a.thumbnailUrl || a.url) ? (
            <img className="cw-held__thumb" src={a.thumbnailUrl ?? a.url ?? undefined} alt={copy.draftPhoto} />
          ) : (
            <>
              <Icon name={a.kind === 'video' ? 'video' : 'paperclip'} size={14} />
              <span dir="auto" className="cw-file__name">{a.originalName ?? copy.draftFile}</span>
            </>
          )}
          <button type="button" className="btn btn--ghost btn--icon btn--sm" aria-label={`${copy.removeAttachment}`} onClick={() => onRemove(a.id)}>
            <Icon name="close" size={14} />
          </button>
        </li>
      ))}
    </ul>
  )
}

/**
 * Colleagues' drafts in this chat, above the message box (staff only; the server decides who is listed). One compact
 * row each: whose it is, what it holds, and send / edit / delete. It scrolls inside its own small height, so on a
 * phone it never covers the messages.
 */
export function DraftStrip({ conversationId, drafts }: { conversationId: string; drafts: readonly MessageDraft[] }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const qc = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [editing, setEditing] = useState<MessageDraft | null>(null)
  const [error, setError] = useState<{ id: string; text: string } | null>(null)
  if (drafts.length === 0) return null

  const reread = () => {
    void qc.invalidateQueries({ queryKey: draftKeys.all })
    void qc.invalidateQueries({ queryKey: chatKeys.messages(conversationId) })
    void qc.invalidateQueries({ queryKey: chatKeys.list })
  }
  const fail = (id: string, e: unknown) => {
    setError({ id, text: e instanceof ApiError ? e.localized(locale === 'ar' ? 'ar' : 'en') : copy.draftActionFailed })
    reread()
  }
  const send = async (d: MessageDraft) => {
    setBusy(d.id)
    setError(null)
    try {
      await draftsApi.send(d.id, d.rev)
      reread()
    } catch (e) {
      fail(d.id, e)
    } finally {
      setBusy(null)
    }
  }
  const remove = async (d: MessageDraft) => {
    setBusy(d.id)
    setError(null)
    try {
      await draftsApi.remove(d.id, d.rev)
      setAsking(null)
      reread()
    } catch (e) {
      setAsking(null)
      fail(d.id, e)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="cw-drafts" aria-label={copy.draftsOfOthers} data-testid="draft-strip">
      <ul className="cw-drafts__list">
        {drafts.map((d) => {
          const who = d.ownerName ?? copy.draftSomeone
          const what = draftPreview(d, draftWords(copy), 140)
          const confirming = asking === d.id
          return (
            <li key={d.id} className="cw-draft" data-testid="draft-row">
              <div className="cw-draft__main">
                <span className="cw-draft__who">
                  <Icon name="pencil" size={12} /> {copy.draftFrom(who)}
                  {d.visibility === 'internal' && <span className="cw-draft__note"> · {copy.internal}</span>}
                </span>
                <bdi className="cw-draft__text" dir="auto">{what}</bdi>
              </div>
              {confirming ? (
                <div className="cw-draft__actions" role="group" aria-label={copy.draftDeleteAsk(who)}>
                  <span className="cw-draft__ask">{copy.draftDeleteAsk(who)}</span>
                  <button type="button" className="btn btn--sm btn--danger" disabled={busy === d.id} onClick={() => void remove(d)}>
                    {copy.draftDeleteYes}
                  </button>
                  <button type="button" className="btn btn--sm btn--ghost" onClick={() => setAsking(null)}>
                    {copy.draftCancel}
                  </button>
                </div>
              ) : (
                <div className="cw-draft__actions">
                  <button type="button" className="btn btn--sm btn--primary" disabled={busy === d.id} onClick={() => void send(d)}>
                    {copy.draftSend}
                  </button>
                  <button type="button" className="btn btn--sm" disabled={busy === d.id} onClick={() => setEditing(d)}>
                    {copy.draftEdit}
                  </button>
                  <button type="button" className="btn btn--sm btn--ghost" disabled={busy === d.id} onClick={() => setAsking(d.id)}>
                    {copy.draftDelete}
                  </button>
                </div>
              )}
              {error?.id === d.id && (
                <p className="cw-draft__error" role="alert">
                  {error.text}
                </p>
              )}
            </li>
          )
        })}
      </ul>
      {editing && (
        <EditDraftDialog
          draft={drafts.find((d) => d.id === editing.id) ?? editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reread()
          }}
        />
      )}
    </section>
  )
}

/** A colleague's draft, changed here: saved into the SAME draft; if somebody changed it meanwhile the server merges. */
export function EditDraftDialog({ draft, onClose, onSaved }: { draft: MessageDraft; onClose: () => void; onSaved: () => void }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const [text, setText] = useState(draft.text ?? '')
  const [rev, setRev] = useState(draft.rev)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const who = draft.ownerName ?? copy.draftSomeone

  async function save() {
    setSaving(true)
    setError(null)
    try {
      const res = await draftsApi.saveItem(draft.id, {
        text,
        attachments: draft.attachments.map((a) => ({ id: a.id })),
        replyToMessageId: draft.replyToMessageId,
        visibility: draft.visibility,
        // The words moved, so the old "@" positions would point at the wrong letters: they are re-picked when sent.
        ...(text !== (draft.text ?? '') ? { mentions: [] } : {}),
        baseRev: rev,
      })
      if (res.merged) {
        // Somebody changed it at the same moment: both texts are kept; look at the result before saving again.
        setText(res.draft.text ?? '')
        setRev(res.draft.rev)
        setNote(copy.draftMerged)
        return
      }
      onSaved()
    } catch (e) {
      setError(e instanceof ApiError ? e.localized(locale === 'ar' ? 'ar' : 'en') : copy.draftActionFailed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      title={copy.draftEditTitle(who)}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>{copy.draftCancel}</button>
          <button type="button" className="btn btn--primary" disabled={saving || (text.trim() === '' && draft.attachments.length === 0)} onClick={() => void save()}>
            {copy.draftSave}
          </button>
        </>
      }
    >
      <textarea
        className="cw-draft-edit"
        rows={5}
        dir="auto"
        value={text}
        aria-label={copy.draftEditTitle(who)}
        onChange={(e) => setText(e.target.value)}
        autoFocus
      />
      {draft.attachments.length > 0 && <p className="cw-draft__note">{draftPreview({ text: '', attachments: draft.attachments }, draftWords(copy))}</p>}
      {note && <p className="banner banner--info" role="status">{note}</p>}
      {error && <p className="cw-draft__error" role="alert">{error}</p>}
    </Dialog>
  )
}
