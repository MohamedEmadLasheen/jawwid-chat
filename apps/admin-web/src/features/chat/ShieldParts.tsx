import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import { chatApi, chatKeys, type ChatMessage, type LessonLink, type ShieldInfo } from './chatApi'
import { isLessonUrl, shieldCopyFor } from './shieldCopy'

/** PD-80: the message text with the detected ranges marked (underline + marker, not colour alone). */
export function ShieldText({ body, spans }: { body: string; spans: NonNullable<ShieldInfo['spans']> }) {
  const copy = shieldCopyFor(useI18n().locale)
  const ranges = spans
    .map((s) => ({ start: Math.max(0, Math.min(body.length, s.start)), end: Math.max(0, Math.min(body.length, s.end)) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start)
  const parts: Array<{ text: string; hit: boolean }> = []
  let at = 0
  for (const r of ranges) {
    if (r.start < at) continue // overlapping range: the earlier one already covers it
    if (r.start > at) parts.push({ text: body.slice(at, r.start), hit: false })
    parts.push({ text: body.slice(r.start, r.end), hit: true })
    at = r.end
  }
  if (at < body.length) parts.push({ text: body.slice(at), hit: false })
  return (
    <span dir="auto" className="cw-shield__text">
      {parts.map((p, i) =>
        p.hit ? (
          <mark key={i} className="cw-shield__mark" data-testid="shield-span" title={copy.heldSpan}>
            <span aria-hidden="true">⚑</span>
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </span>
  )
}

type Outcome = 'released' | 'rejected' | 'rejected_warned'

/** PD-80: the held-for-review label with the three decisions, or the decided state in one line. */
export function ShieldPanel({ message }: { message: ChatMessage }) {
  const { locale } = useI18n()
  const copy = shieldCopyFor(locale)
  const queryClient = useQueryClient()
  const shield = message.shield!
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const refetch = () => {
    if (message.conversationId) void queryClient.invalidateQueries({ queryKey: chatKeys.messages(message.conversationId) })
    void queryClient.invalidateQueries({ queryKey: chatKeys.list })
  }

  async function decide(decision: 'release' | 'reject' | 'reject_warn') {
    if (busy || !message.conversationId) return
    setBusy(true)
    setNote(null)
    try {
      const res = await chatApi.shieldDecision(message.conversationId, message.id, decision)
      setOutcome(res.status)
      refetch()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // Someone decided first: show the real state, from the server.
        setNote(copy.alreadyDecided)
        refetch()
      } else {
        setNote(copy.failed)
      }
    } finally {
      setBusy(false)
    }
  }

  const state: 'held' | Outcome = outcome ?? (shield.state === 'held' ? 'held' : shield.state)
  const status =
    state === 'released' ? copy.released : state === 'rejected' ? copy.rejected : state === 'rejected_warned' ? copy.rejectedWarned : null

  return (
    <div className="cw-shield" data-state={state} data-testid="shield-panel">
      {state === 'held' ? (
        <>
          <p className="cw-shield__label">
            <Icon name="info" size={14} />
            <span>{copy.heldLabel}</span>
          </p>
          <div className="cw-shield__actions" role="group" aria-label={copy.decisionsLabel}>
            <button type="button" className="btn btn--sm btn--primary" disabled={busy} onClick={() => void decide('release')}>
              {copy.send}
            </button>
            <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void decide('reject')}>
              {copy.reject}
            </button>
            <button type="button" className="btn btn--sm btn--danger" disabled={busy} onClick={() => void decide('reject_warn')}>
              {copy.rejectWarn}
            </button>
          </div>
        </>
      ) : (
        <p className="cw-shield__status" role="status">
          {status}
        </p>
      )}
      {note && (
        <p className="cw-shield__note" role="status">
          {note}
        </p>
      )}
    </div>
  )
}

/** PD-80: the lesson link pinned over the thread; the link opens, the button copies. */
export function LessonLinkBar({ link }: { link: LessonLink }) {
  const copy = shieldCopyFor(useI18n().locale)
  const [copied, setCopied] = useState(false)
  return (
    <div className="cw-lessonlink" data-testid="lesson-link-bar">
      <span className="cw-lessonlink__label">{link.overridden ? copy.lessonLinkOwn : copy.lessonLink}</span>
      <a className="cw-lessonlink__url" href={link.url} target="_blank" rel="noopener noreferrer" dir="ltr" title={copy.openLink}>
        {link.url}
      </a>
      <button
        type="button"
        className="btn btn--ghost btn--icon"
        aria-label={copy.copyLink}
        title={copy.copyLink}
        onClick={() => {
          void navigator.clipboard?.writeText(link.url)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        <Icon name="copy" size={16} />
      </button>
      {copied && (
        <span className="cw-lessonlink__ok" role="status">
          {copy.linkCopied}
        </span>
      )}
    </div>
  )
}

/** PD-80: set this chat's own lesson link (the server decides who may). */
export function LessonLinkDialog({
  conversationId,
  current,
  onClose,
}: {
  conversationId: string
  current: LessonLink | null | undefined
  onClose: () => void
}) {
  const copy = shieldCopyFor(useI18n().locale)
  const queryClient = useQueryClient()
  const [url, setUrl] = useState(current?.overridden ? current.url : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const valid = isLessonUrl(url)

  async function save() {
    if (!valid || busy) return
    setBusy(true)
    setError(null)
    try {
      await chatApi.setLessonLink(conversationId, url.trim())
      await queryClient.invalidateQueries({ queryKey: chatKeys.conversation(conversationId) })
      void queryClient.invalidateQueries({ queryKey: chatKeys.list })
      onClose()
    } catch {
      setError(copy.linkFailed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={copy.linkDialogTitle}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {copy.cancel}
          </button>
          <button type="button" className="btn btn--primary" disabled={!valid || busy} onClick={() => void save()}>
            {busy ? copy.saving : copy.save}
          </button>
        </>
      }
    >
      <div className="cw-lessonlink-dialog">
        <p className="cw-lessonlink-dialog__current">
          {copy.linkCurrent}:{' '}
          {current ? (
            <bdi dir="ltr" className="cw-lessonlink-dialog__url">
              {current.url}
            </bdi>
          ) : (
            copy.linkNone
          )}
        </p>
        <div className="field">
          <label className="field__label" htmlFor="cw-lessonlink-input">
            {copy.linkInput}
          </label>
          <input
            id="cw-lessonlink-input"
            className="input"
            type="url"
            dir="ltr"
            value={url}
            placeholder="https://example.test/lesson"
            onChange={(e) => setUrl(e.target.value)}
            aria-invalid={url !== '' && !valid}
          />
          {url !== '' && !valid && <span className="field__error">{copy.linkInvalid}</span>}
        </div>
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/** PD-80: back to the academy's link (no dialog: one tap). */
export async function resetLessonLink(conversationId: string, queryClient: ReturnType<typeof useQueryClient>) {
  await chatApi.setLessonLink(conversationId, null)
  await queryClient.invalidateQueries({ queryKey: chatKeys.conversation(conversationId) })
  void queryClient.invalidateQueries({ queryKey: chatKeys.list })
}
