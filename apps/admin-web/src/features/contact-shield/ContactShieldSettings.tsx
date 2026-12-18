import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Field } from '@/shared/components/Field'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryBoundary } from '@/shared/components/States'
import { useDocumentTitle } from '@/features/admin/common'
import { useText } from '@/features/admin/copy'
import { contactShieldApi, contactShieldKey, SHIELD_MODES, type ContactShieldSettings as Settings, type ShieldMode } from './api'
import { CS, MODE } from './copy'
import './contact-shield.css'

// Light client-side checks only; the server validates for real.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const isEmail = (v: string) => EMAIL.test(v.trim())
const isPhone = (v: string) => /^\+?[\d\s()-]{7,20}$/.test(v.trim()) && v.replace(/\D/g, '').length >= 7
const isLink = (v: string) => {
  try {
    const u = new URL(v.trim())
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.')
  } catch {
    return false
  }
}

/** PD-80: the super admin's page for the contact shield. */
export function ContactShieldSettingsPage() {
  const tx = useText()
  useDocumentTitle(tx(CS.title))
  const q = useQuery({ queryKey: contactShieldKey, queryFn: contactShieldApi.get })
  return (
    <div className="page">
      <div className="page__inner">
        <PageHeader title={tx(CS.title)} />
        <QueryBoundary
          isLoading={q.isLoading}
          error={q.error}
          isEmpty={!q.data}
          emptyTitle={tx(CS.loadFailed)}
          onRetry={() => void q.refetch()}
        >
          {q.data && <ContactShieldCard data={q.data} />}
        </QueryBoundary>
      </div>
    </div>
  )
}

export function ContactShieldCard({ data }: { data: Settings }) {
  const tx = useText()
  const client = useQueryClient()
  const [mode, setMode] = useState<ShieldMode>(data.mode)
  const [emails, setEmails] = useState(data.allowlist.emails)
  const [phones, setPhones] = useState(data.allowlist.phones)
  const [link, setLink] = useState(data.lessonLink ?? '')
  const [linkTouched, setLinkTouched] = useState(false)
  useEffect(() => {
    setMode(data.mode)
    setEmails(data.allowlist.emails)
    setPhones(data.allowlist.phones)
    setLink(data.lessonLink ?? '')
  }, [data])

  const save = useMutation({
    mutationFn: (v: Settings) => contactShieldApi.put(v),
    onSuccess: (saved) => client.setQueryData(contactShieldKey, saved),
  })
  const linkBad = link.trim() !== '' && !isLink(link)

  return (
    <section className="sheet cs-card" aria-label={tx(CS.title)}>
      <h2>{tx(CS.title)}</h2>
      <p className="cs-help">{tx(CS.help)}</p>

      <fieldset className="cs-modes">
        <legend className="field__label">{tx(CS.mode)}</legend>
        {SHIELD_MODES.map((m) => (
          <label key={m} className="cs-mode">
            <input type="radio" name="contact-shield-mode" value={m} checked={mode === m} onChange={() => setMode(m)} />
            <span className="cs-mode__text">
              <span className="cs-mode__label">{tx(MODE[m].label)}</span>
              <span className="cs-help">{tx(MODE[m].hint)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="cs-card" style={{ padding: 0 }}>
        <h3>{tx(CS.allowlistTitle)}</h3>
        <p className="cs-help">{tx(CS.allowlistHelp)}</p>
        <ValueList title={tx(CS.emails)} addLabel={tx(CS.addEmail)} bad={tx(CS.badEmail)} valid={isEmail} type="email" items={emails} onChange={setEmails} />
        <ValueList title={tx(CS.phones)} addLabel={tx(CS.addPhone)} bad={tx(CS.badPhone)} valid={isPhone} type="tel" items={phones} onChange={setPhones} />
      </div>

      <div>
        <Field label={tx(CS.lessonLink)} value={link} onChange={(v) => { setLink(v); setLinkTouched(true) }} error={linkTouched && linkBad ? tx(CS.badLink) : null} />
        <p className="cs-help">{tx(CS.lessonLinkHelp)}</p>
      </div>

      <div>
        <button
          type="button"
          className="btn btn--primary"
          disabled={save.isPending || linkBad}
          onClick={() => save.mutate({ mode, allowlist: { emails, phones }, lessonLink: link.trim() === '' ? null : link.trim() })}
        >
          {save.isPending ? tx(CS.saving) : tx(CS.save)}
        </button>
      </div>
      {save.isError && <p className="cs-error" role="alert">{tx(CS.failed)}</p>}
      {save.isSuccess && <p className="cs-ok" role="status">{tx(CS.saved)}</p>}
    </section>
  )
}

function ValueList({
  title, addLabel, bad, valid, type, items, onChange,
}: {
  title: string
  addLabel: string
  bad: string
  valid: (v: string) => boolean
  type: 'email' | 'tel'
  items: string[]
  onChange: (v: string[]) => void
}) {
  const tx = useText()
  const [draft, setDraft] = useState('')
  const [touched, setTouched] = useState(false)
  const value = draft.trim()
  const add = () => {
    if (!valid(value)) {
      setTouched(true)
      return
    }
    if (!items.includes(value)) onChange([...items, value])
    setDraft('')
    setTouched(false)
  }
  return (
    <div className="cs-card" style={{ padding: 0 }}>
      <h3 className="field__label">{title}</h3>
      {items.length === 0 ? (
        <p className="cs-help">{tx(CS.none)}</p>
      ) : (
        <ul className="cs-list">
          {items.map((v) => (
            <li key={v}>
              <bdi dir="ltr">{v}</bdi>
              <button type="button" className="btn btn--sm" aria-label={`${tx(CS.remove)}: ${v}`} onClick={() => onChange(items.filter((x) => x !== v))}>
                {tx(CS.remove)}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="cs-add">
        <Field
          label={addLabel}
          type={type}
          value={draft}
          onChange={(v) => { setDraft(v); setTouched(false) }}
          error={touched && !valid(value) ? bad : null}
        />
        <button type="button" className="btn" style={{ marginBlockStart: 24 }} onClick={add}>{tx(CS.add)}</button>
      </div>
    </div>
  )
}
