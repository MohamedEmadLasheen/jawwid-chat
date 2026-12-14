import { ApiError } from '@/core/api/errors'
import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { newIdempotencyKey } from '@/core/api/client'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { fill, usePlural, useText } from '@/features/admin/copy'
import { AudienceBuilder, EMPTY_AUDIENCE, toClauses, type AudienceDraft } from '@/features/stories/AudienceBuilder'
import { BODY_MAX, LINK_KINDS, TITLE_MAX, type AnnouncementMessage, type Audience, type Bilingual, type LinkKind, type SendScope } from './api'
import { A, COUNT_FAMILIES, COUNT_PEOPLE, LINK_LABEL } from './copy'
import { AnnouncementPreview } from './AnnouncementPreview'
import { CountPanel } from './CountPanel'
import { useAnnouncementEstimate, useAnnouncementFacts, useSendAnnouncement, useSendTest } from './hooks'
import { useAudienceSummary } from '@/features/stories/StoriesStudio'

interface Draft {
  titleAr: string
  titleEn: string
  bodyAr: string
  bodyEn: string
  link: LinkKind
}
const EMPTY: Draft = { titleAr: '', titleEn: '', bodyAr: '', bodyEn: '', link: 'none' }

type FieldKey = 'titleAr' | 'titleEn' | 'bodyAr' | 'bodyEn'
const LIMIT: Record<FieldKey, number> = { titleAr: TITLE_MAX, titleEn: TITLE_MAX, bodyAr: BODY_MAX, bodyEn: BODY_MAX }

type Lang = 'ar' | 'en'
const FIELDS: Record<Lang, readonly [FieldKey, FieldKey]> = { ar: ['titleAr', 'bodyAr'], en: ['titleEn', 'bodyEn'] }

/** A language is written once either of its two fields has text; then both are needed. */
function written(d: Draft, lang: Lang): boolean {
  return FIELDS[lang].some((k) => d[k].trim().length > 0)
}

/** At least one language must be written; one alone goes to everyone, both go by app language. */
function noLanguage(d: Draft): boolean {
  return !written(d, 'ar') && !written(d, 'en')
}

function problem(d: Draft, key: FieldKey): 'required' | 'long' | null {
  const v = d[key].trim()
  const lang: Lang = key.endsWith('Ar') ? 'ar' : 'en'
  if (!v) return written(d, lang) ? 'required' : null
  return v.length > LIMIT[key] ? 'long' : null
}

function toMessage(d: Draft): AnnouncementMessage {
  const title: Partial<Bilingual> = {}
  const body: Partial<Bilingual> = {}
  if (written(d, 'ar')) { title.ar = d.titleAr.trim(); body.ar = d.bodyAr.trim() }
  if (written(d, 'en')) { title.en = d.titleEn.trim(); body.en = d.bodyEn.trim() }
  return { title, body, link: { kind: d.link } }
}

/**
 * Audience, message, then send. Nothing leaves the console until the dialog
 * has shown the exact count; the send carries one idempotency key per attempt
 * (kept across a retry of the same content, so a lost response never sends twice).
 */
export function AnnouncementComposer({ onSent, scope = 'org' }: { onSent: () => void; scope?: SendScope }) {
  const supervisor = scope === 'supervisor'
  const fixedAudience: AudienceDraft = supervisor ? { ...EMPTY_AUDIENCE, who: 'families' } : EMPTY_AUDIENCE
  const tx = useText()
  const plural = usePlural()
  const { number } = useI18n()
  const summarize = useAudienceSummary()

  const [audienceDraft, setAudienceDraft] = useState<AudienceDraft>(fixedAudience)
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [attempted, setAttempted] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const facts = useAnnouncementFacts()
  const audience: Audience | null = useMemo(() => toClauses(audienceDraft)?.[0]?.filter ?? null, [audienceDraft])
  const estimate = useAnnouncementEstimate(audience)
  const send = useSendAnnouncement()
  const test = useSendTest()

  const attempt = useRef<{ fingerprint: string; key: string } | null>(null)
  const inFlight = useRef(false)

  const messageOk = !noLanguage(draft) && (['titleAr', 'titleEn', 'bodyAr', 'bodyEn'] as const).every((k) => problem(draft, k) === null)
  const matched = estimate.data?.matched
  const set = (patch: Partial<Draft>) => {
    setDraft({ ...draft, ...patch })
    setNotice(null)
  }

  const requestSend = () => {
    setAttempted(true)
    setNotice(null)
    if (!audience || !messageOk) return
    // Never silent: nobody to send to (an empty audience, or every family already at the rate limit).
    if (matched === 0) {
      setNotice({ tone: 'error', text: (estimate.data?.skippedRateLimited ?? 0) > 0 ? tx(A.rateLimited) : tx(A.countEmpty) })
      return
    }
    setConfirming(true)
  }

  const requestTest = () => {
    setAttempted(true)
    setNotice(null)
    if (!messageOk) return
    test.mutate(toMessage(draft), {
      onSuccess: (r) =>
        setNotice({ tone: 'ok', text: r.deliveries > 0 ? fill(tx(A.testSent), { n: number(r.deliveries) }) : tx(A.testSentNoDevice) }),
      onError: (e) => setNotice({ tone: 'error', text: e instanceof ApiError && e.status === 403 ? tx(A.testForbidden) : tx(A.testFailed) }),
    })
  }

  const confirmSend = () => {
    if (inFlight.current || !audience) return
    const message = toMessage(draft)
    const fingerprint = JSON.stringify({ audience, message })
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: newIdempotencyKey() }
    inFlight.current = true
    send.mutate(
      { audience, message, idempotencyKey: attempt.current.key },
      {
        onSuccess: () => {
          attempt.current = null
          setConfirming(false)
          setDraft(EMPTY)
          setAudienceDraft(fixedAudience)
          setAttempted(false)
          onSent()
        },
        onError: (e) => {
          setConfirming(false)
          setNotice({ tone: 'error', text: sendErrorText(e) })
        },
        onSettled: () => {
          inFlight.current = false
        },
      },
    )
  }

  /** The server's refusals, in words. A rate-limit or scope refusal sent nothing; any other failure may be retried safely (same key). */
  const sendErrorText = (e: unknown): string => {
    if (e instanceof ApiError) {
      if (e.status === 429 || e.code.endsWith('ANNOUNCEMENT_RATE_LIMITED')) return tx(A.rateLimited)
      if (e.code.endsWith('ANNOUNCEMENT_SCOPE_FORBIDDEN')) return tx(A.scopeForbidden)
    }
    return tx(A.sendFailed)
  }

  const showErr = (k: FieldKey) => {
    const p = attempted ? problem(draft, k) : null
    return p === 'required' ? tx(A.required) : p === 'long' ? fill(tx(A.tooLong), { max: number(LIMIT[k]) }) : null
  }

  return (
    <div className="ann-compose">
      <div className="ann-compose__form">
        <Step n={1} title={tx(A.stepAudience)}>
          <AudienceBuilder
            value={audienceDraft}
            onChange={(next) => setAudienceDraft(supervisor ? { ...next, who: 'families' } : next)}
            facts={facts.data}
            dataPath={null}
            locked={supervisor ? { label: tx(A.lockedAudience), hint: tx(A.lockedAudienceHint) } : undefined}
          />
          {attempted && !audience && <p className="field__error">{tx(A.needAudience)}</p>}
        </Step>

        <Step n={2} title={tx(A.stepMessage)}>
          <p className="field__hint">{tx(A.languageHint)}</p>
          {attempted && noLanguage(draft) && <p className="field__error">{tx(A.needOneLanguage)}</p>}
          <div className="ann-langs">
            <LangFields
              lang="ar"
              title={draft.titleAr}
              body={draft.bodyAr}
              onTitle={(v) => set({ titleAr: v })}
              onBody={(v) => set({ bodyAr: v })}
              titleErr={showErr('titleAr')}
              bodyErr={showErr('bodyAr')}
            />
            <LangFields
              lang="en"
              title={draft.titleEn}
              body={draft.bodyEn}
              onTitle={(v) => set({ titleEn: v })}
              onBody={(v) => set({ bodyEn: v })}
              titleErr={showErr('titleEn')}
              bodyErr={showErr('bodyEn')}
            />
          </div>
        </Step>

        <Step n={3} title={tx(A.stepLink)}>
          <div className="field">
            <label className="field__label">{tx(A.linkLabel)}</label>
            <SearchableSelect
              aria-label={tx(A.linkLabel)}
              value={draft.link}
              clearable={false}
              options={LINK_KINDS.map((k) => ({ value: k, label: tx(LINK_LABEL[k]) }))}
              onValueChange={(v) => set({ link: v as LinkKind })}
            />
            <p className="field__hint">{tx(A.linkHint)}</p>
          </div>
        </Step>
      </div>

      <aside className="ann-compose__aside">
        <CountPanel
          hasAudience={audience !== null}
          estimate={estimate.data}
          loading={estimate.isFetching && !estimate.data}
          error={estimate.error}
          supervisor={supervisor}
        />
        <AnnouncementPreview
          title={{ ar: draft.titleAr, en: draft.titleEn }}
          body={{ ar: draft.bodyAr, en: draft.bodyEn }}
        />
      </aside>

      <div className="ann-compose__foot">
        {notice && (
          <p className={notice.tone === 'ok' ? 'ann-notice ann-notice--ok' : 'field__error'} role={notice.tone === 'ok' ? 'status' : 'alert'}>
            {notice.text}
          </p>
        )}
        <span className="field__hint ann-compose__hint">{tx(A.testHint)}</span>
        <button type="button" className="btn" onClick={requestTest} disabled={test.isPending}>
          {test.isPending ? tx(A.sendingTest) : tx(A.sendTest)}
        </button>
        <button type="button" className="btn btn--primary" onClick={requestSend} disabled={send.isPending}>
          <Icon name="send" size={16} />
          {tx(A.send)}
        </button>
      </div>

      {confirming && estimate.data && audience && (
        <Dialog
          title={tx(A.confirmTitle)}
          onClose={() => !send.isPending && setConfirming(false)}
          footer={
            <>
              <DialogCancelButton onClick={() => setConfirming(false)} disabled={send.isPending} />
              <button type="button" className="btn btn--primary" onClick={confirmSend} disabled={send.isPending}>
                {send.isPending ? tx(A.sending) : tx(A.confirmSend)}
              </button>
            </>
          }
        >
          <p>
            {fill(tx(written(draft, 'ar') && written(draft, 'en') ? A.confirmBody : written(draft, 'ar') ? A.confirmBodyAr : A.confirmBodyEn), {
              people: plural(COUNT_PEOPLE, estimate.data.matched),
              push: plural(COUNT_PEOPLE, estimate.data.willReceive),
            })}
          </p>
          {supervisor && <p><strong>{fill(tx(A.confirmSupervisor), { families: plural(COUNT_FAMILIES, estimate.data.families) })}</strong></p>}
          <p className="field__hint">
            {tx(A.confirmAudience)}: {summarize({ audiences: [{ kind: 'segment', refId: null, filter: audience }] })}
          </p>
        </Dialog>
      )}
    </div>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="compose-step" aria-labelledby={`ann-step-${n}`}>
      <h2 className="compose-step__title" id={`ann-step-${n}`}>
        <span className="compose-step__num" aria-hidden="true">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

function LangFields({
  lang, title, body, onTitle, onBody, titleErr, bodyErr,
}: {
  lang: 'ar' | 'en'
  title: string
  body: string
  onTitle: (v: string) => void
  onBody: (v: string) => void
  titleErr: string | null
  bodyErr: string | null
}) {
  const tx = useText()
  const label = tx(lang === 'ar' ? A.langAr : A.langEn)
  return (
    <fieldset className="ann-lang" lang={lang}>
      <legend className="ann-lang__legend">{label}</legend>
      <Counted
        label={fill(tx(A.titleField), { lang: label })}
        value={title}
        max={TITLE_MAX}
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        onChange={onTitle}
        error={titleErr}
      />
      <Counted
        label={fill(tx(A.bodyField), { lang: label })}
        value={body}
        max={BODY_MAX}
        multiline
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
        onChange={onBody}
        error={bodyErr}
      />
    </fieldset>
  )
}

function Counted({
  label, value, max, multiline, dir, onChange, error,
}: {
  label: string
  value: string
  max: number
  multiline?: boolean
  dir: 'rtl' | 'ltr'
  onChange: (v: string) => void
  error: string | null
}) {
  const id = useId()
  const tx = useText()
  const { number } = useI18n()
  const over = value.trim().length > max
  const common = {
    id,
    className: 'input',
    value,
    dir,
    'aria-invalid': Boolean(error),
    'aria-describedby': `${id}-count${error ? ` ${id}-err` : ''}`,
  }
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea {...common} rows={4} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input {...common} type="text" onChange={(e) => onChange(e.target.value)} />
      )}
      <span id={`${id}-count`} className={over ? 'ann-counter ann-counter--over' : 'ann-counter'}>
        {fill(tx(A.counter), { n: number(value.trim().length), max: number(max) })}
      </span>
      {error && <span id={`${id}-err`} className="field__error">{error}</span>}
    </div>
  )
}
