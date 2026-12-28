import { useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { Icon } from '@/shared/components/Icon'
import type { ApplicantDetail } from './api'
import { STAGE_LABEL, T, useCopy } from './copy'
import { useEditMessage, useResendMessage } from './hooks'

/** The stage message: what the applicant sees, the full outgoing text, and the ways to send it. */
export function MessagesPanel({ detail }: { detail: ApplicantDetail }) {
  const tx = useCopy()
  const { locale, dateTime } = useI18n()
  const resend = useResendMessage(detail.id)
  const edit = useEditMessage(detail.id)
  const [copied, setCopied] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [email, setEmail] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const err = (e: unknown) => (e instanceof ApiError ? e.localized(locale) : tx(T.loadFailed))
  const current = detail.message?.body ?? ''

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(detail.outgoingText)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="tap-messages">
      <section className="sheet tap-card">
        <h3 className="tap-step__title">{tx(T.currentMessage)}</h3>
        <p className="tap-message" dir="auto">
          {current || '—'}
        </p>
        {detail.message && (
          <p className="rw-sub tap-message__meta">
            {detail.message.edited && <Badge tone="info">{tx(T.editedTag)}</Badge>}{' '}
            {detail.message.emailed ? tx(T.mailSentAt) : detail.message.emailFailed ? tx(T.mailFailed) : tx(T.mailNotSent)} · {dateTime(detail.message.at)}
            {detail.message.by ? ` · ${detail.message.by}` : ''}
          </p>
        )}
      </section>

      <section className="sheet tap-card">
        <h3 className="tap-step__title">{tx(T.fullText)}</h3>
        <pre className="tap-preview" dir="auto">
          {detail.outgoingText}
        </pre>
        <p className="field__hint">{detail.trackingUrl ? `${tx(T.trackingLink)}: ${detail.trackingUrl}` : tx(T.noTrackingLink)}</p>
        <div className="tap-buttons">
          <button type="button" className="btn" onClick={() => void copy()}>
            <Icon name="copy" size={16} />
            {copied ? tx(T.copied) : tx(T.copy)}
          </button>
          <a className="btn" href={detail.whatsappUrl} target="_blank" rel="noopener noreferrer">
            <Icon name="chatText" size={16} />
            {tx(T.openWhatsapp)}
          </a>
          <button
            type="button"
            className="btn"
            disabled={!detail.mailAvailable || resend.isPending || !detail.message}
            onClick={() => {
              setNote(null)
              resend.mutate(undefined, { onSuccess: (r) => setNote(r.emailed ? tx(T.resendDone) : tx(T.resendFailed)) })
            }}
          >
            <Icon name="mail" size={16} />
            {tx(T.resend)}
          </button>
          {detail.can.editMessage && (
            <button
              type="button"
              className="btn"
              aria-expanded={editing}
              onClick={() => {
                setDraft(current)
                setEmail(false)
                setEditing((v) => !v)
              }}
            >
              <Icon name="pencil" size={16} />
              {tx(T.editForApplicant)}
            </button>
          )}
        </div>
        {!detail.mailAvailable && <p className="field__hint">{tx(T.mailUnavailable)}</p>}
        {note && (
          <p className="field__hint" role="status">
            {note}
          </p>
        )}
        {resend.error != null && (
          <div className="field__error" role="alert">
            {err(resend.error)}
          </div>
        )}
      </section>

      {editing && (
        <section className="sheet tap-card">
          <h3 className="tap-step__title">{tx(T.editForApplicant)}</h3>
          <p className="field__hint">{tx(T.editForApplicantHint)}</p>
          <label className="field">
            <span className="field__label">{tx(T.messageToSend)}</span>
            <textarea className="textarea" rows={5} dir="auto" value={draft} maxLength={4000} onChange={(e) => setDraft(e.target.value)} />
          </label>
          <label className="tap-check">
            <input type="checkbox" checked={email} disabled={!detail.mailAvailable} onChange={(e) => setEmail(e.target.checked)} />
            {tx(T.sendByEmail)}
          </label>
          {edit.error != null && (
            <div className="field__error" role="alert">
              {err(edit.error)}
            </div>
          )}
          <div className="tap-buttons">
            <button
              type="button"
              className="btn btn--primary"
              disabled={!draft.trim() || edit.isPending}
              onClick={() => edit.mutate({ body: draft.trim(), sendEmail: email && detail.mailAvailable }, { onSuccess: () => setEditing(false) })}
            >
              {tx(T.saveMessage)}
            </button>
          </div>
        </section>
      )}

      {detail.sentMessages.length > 0 && (
        <section className="sheet tap-card">
          <h3 className="tap-step__title">{tx(T.sentMessages)}</h3>
          <ul className="tap-timeline">
            {detail.sentMessages.map((m) => (
              <li key={m.id}>
                <span>
                  {tx(STAGE_LABEL[m.stage])} {m.edited && <Badge tone="info">{tx(T.editedTag)}</Badge>}
                </span>
                <span className="rw-sub">
                  {m.emailed ? tx(T.mailSentAt) : tx(T.mailNotSent)} · {dateTime(m.at)}
                  {m.by ? ` · ${m.by}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
