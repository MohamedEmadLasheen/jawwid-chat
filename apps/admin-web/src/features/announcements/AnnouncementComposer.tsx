import { ApiError } from '@/core/api/errors'
import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { newIdempotencyKey } from '@/core/api/client'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { fill, usePlural, useText } from '@/features/admin/copy'
import { AudienceBuilder, EMPTY_AUDIENCE, toClauses, type AudienceDraft } from '@/features/stories/AudienceBuilder'
import { BODY_MAX, LINK_KINDS, TITLE_MAX, type AnnouncementMessage, type Audience, type Bilingual, type Campaign, type LinkKind, type PayType, type SavedSegment, type SavedTemplate, type SendScope } from './api'
import { A, COUNT_FAMILIES, COUNT_PEOPLE, COUNT_TEACHERS, LINK_LABEL } from './copy'
import { AnnouncementPreview } from './AnnouncementPreview'
import { ScheduleSection } from './ScheduleSection'
import { buildSchedule, draftFromSchedule, NOW_SCHEDULE, quietShiftedFrom, scheduleErrorKind, useWhenText, type ScheduleDraft } from './schedule'
import { CountPanel } from './CountPanel'
import {
  useAnnouncementEstimate, useAnnouncementFacts, useDeleteSegment, useDeleteTemplate, useRenameSegment, useRenameTemplate,
  useSavedSegments, useSavedTemplates, useSaveSegment, useSaveTemplate, useSchedulePreview, useSendAnnouncement, useSendTest, useUpdateAnnouncement,
} from './hooks'
import { NameDialog, PayTypeControl, RecipientsDialog, SavedPicker, savedErrorKey } from './SavedLists'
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

/** A template into the form: a language it leaves out stays empty, so the one-language-or-both rules hold unchanged. */
function draftFromTemplate(t: SavedTemplate): Draft {
  const m = t.message
  const kind = t.linkKind ?? m.link?.kind ?? 'none'
  return {
    titleAr: m.title.ar ?? '', titleEn: m.title.en ?? '', bodyAr: m.body.ar ?? '', bodyEn: m.body.en ?? '',
    link: LINK_KINDS.includes(kind) ? kind : 'none',
  }
}

function draftFromCampaign(c: Campaign): Draft {
  return draftFromTemplate({ message: c.message, linkKind: c.linkKind } as SavedTemplate)
}
function audienceDraftOf(f: Audience, fixedWho: 'families' | 'teachers' | null): AudienceDraft {
  return { who: fixedWho ?? f.who, planMonths: f.planMonths ?? [], children: f.children ?? [], countries: f.countries ?? [] }
}

/**
 * Audience, message, then send. Nothing leaves the console until the dialog
 * has shown the exact count; the send carries one idempotency key per attempt
 * (kept across a retry of the same content, so a lost response never sends twice).
 */
export function AnnouncementComposer({
  onSent, scope = 'org', editing, onStopEditing,
}: {
  onSent: (kind: 'sent' | 'scheduled' | 'updated') => void
  scope?: SendScope
  /** A scheduled campaign being edited: the form opens pre-filled and saves with PATCH. */
  editing?: Campaign
  onStopEditing?: () => void
}) {
  const supervisor = scope === 'supervisor'
  // Every non-org sender has a fixed audience (the server clamps it too): a supervisor and the Operations
  // manager send to families, the Teachers manager to teachers. Only the super admin picks who and a pay type.
  const clamped = scope !== 'org'
  const fixedWho = scope === 'teachers_manager' ? 'teachers' : clamped ? 'families' : null
  const fixedAudience: AudienceDraft = fixedWho ? { ...EMPTY_AUDIENCE, who: fixedWho } : EMPTY_AUDIENCE
  const lockedNote =
    scope === 'supervisor' ? { label: A.lockedAudience, hint: A.lockedAudienceHint }
    : scope === 'operations_manager' ? { label: A.lockedAllFamilies, hint: A.lockedAllFamiliesHint }
    : scope === 'teachers_manager' ? { label: A.lockedAllTeachers, hint: A.lockedAllTeachersHint }
    : null
  const tx = useText()
  const plural = usePlural()
  const { number } = useI18n()
  const summarize = useAudienceSummary()

  const [audienceDraft, setAudienceDraft] = useState<AudienceDraft>(() => (editing ? audienceDraftOf(editing.audience, fixedWho) : fixedAudience))
  const [draft, setDraft] = useState<Draft>(() => (editing ? draftFromCampaign(editing) : EMPTY))
  const [sched, setSched] = useState<ScheduleDraft>(() => (editing ? draftFromSchedule(editing.schedule) : NOW_SCHEDULE))
  const [serverShift, setServerShift] = useState<number | null>(null)
  const [attempted, setAttempted] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [payType, setPayType] = useState<PayType | undefined>(() => (editing && !clamped && editing.audience.who === 'teachers' ? editing.audience.payType : undefined))
  const [saving, setSaving] = useState<'segment' | 'template' | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [viewing, setViewing] = useState(false)

  const facts = useAnnouncementFacts()
  const teacherFilter = !clamped && audienceDraft.who === 'teachers'
  const audience: Audience | null = useMemo(() => {
    const f = toClauses(audienceDraft)?.[0]?.filter ?? null
    return f && teacherFilter && payType ? { ...f, payType } : f
  }, [audienceDraft, teacherFilter, payType])
  const segments = useSavedSegments()
  const templates = useSavedTemplates()
  const saveSegment = useSaveSegment()
  const renameSegment = useRenameSegment()
  const deleteSegment = useDeleteSegment()
  const saveTemplate = useSaveTemplate()
  const renameTemplate = useRenameTemplate()
  const deleteTemplate = useDeleteTemplate()
  const estimate = useAnnouncementEstimate(audience)
  const send = useSendAnnouncement()
  const update = useUpdateAnnouncement()
  const whenText = useWhenText()
  const built = buildSchedule(sched)
  const scheduled = sched.mode !== 'now'
  const previewInput = scheduled && built.complete && !built.quiet && built.timing === 'ok' ? built.input ?? null : null
  const preview = useSchedulePreview(audience, previewInput)
  const previewErrKind = scheduleErrorKind(preview.error)
  const shiftNeeded = preview.fresh && Boolean(preview.data?.schedule?.quietShiftNeedsAccept)
  const needAccept = sched.mode === 'at' && built.complete && built.timing === 'ok' && (shiftNeeded || serverShift !== null)
  const pending = send.isPending || update.isPending
  const setSchedule = (next: ScheduleDraft) => {
    setSched(next)
    setServerShift(null)
    setNotice(null)
  }
  const test = useSendTest()

  const attempt = useRef<{ fingerprint: string; key: string } | null>(null)
  const inFlight = useRef(false)

  const messageOk = !noLanguage(draft) && (['titleAr', 'titleEn', 'bodyAr', 'bodyEn'] as const).every((k) => problem(draft, k) === null)
  const matched = estimate.data?.matched
  const set = (patch: Partial<Draft>) => {
    setDraft({ ...draft, ...patch })
    setNotice(null)
  }

  const loadSegment = (s: SavedSegment) => {
    const f = s.audience
    setAudienceDraft(audienceDraftOf(f, fixedWho))
    setPayType(!clamped && f.who === 'teachers' ? f.payType : undefined)
    setNotice({ tone: 'ok', text: tx(A.savedAudienceLoaded) })
  }
  const loadTemplate = (t: SavedTemplate) => {
    setDraft(draftFromTemplate(t))
    setAttempted(false)
    setNotice({ tone: 'ok', text: tx(A.templateLoaded) })
  }
  const openSave = (kind: 'segment' | 'template') => {
    setNotice(null)
    setSaveError(null)
    if (kind === 'segment' && !audience) return setNotice({ tone: 'error', text: tx(A.needAudienceToSave) })
    if (kind === 'template') {
      setAttempted(true)
      if (!messageOk) return setNotice({ tone: 'error', text: tx(A.needMessageToSave) })
    }
    setSaving(kind)
  }
  const submitSave = (name: string) => {
    const done = { onSuccess: () => { setSaving(null); setNotice({ tone: 'ok', text: tx(A.savedOk) }) }, onError: (e: unknown) => setSaveError(tx(A[savedErrorKey(e)])) }
    if (saving === 'segment' && audience) saveSegment.mutate({ name, audience }, done)
    if (saving === 'template') saveTemplate.mutate({ name, message: toMessage(draft) }, done)
  }

  const requestSend = () => {
    setAttempted(true)
    setNotice(null)
    if (!audience || !messageOk) return
    if (scheduled && (!built.complete || built.quiet || built.timing !== 'ok')) return
    if (scheduled && (previewErrKind === 'invalid' || previewErrKind === 'quiet')) return
    if (needAccept && !sched.accept) return setNotice({ tone: 'error', text: tx(A.needAcceptShift) })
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

  const finish = (kind: 'sent' | 'scheduled' | 'updated') => {
    attempt.current = null
    setConfirming(false)
    setDraft(EMPTY)
    setAudienceDraft(fixedAudience)
    setSched(NOW_SCHEDULE)
    setAttempted(false)
    onSent(kind)
  }
  const fail = (e: unknown) => {
    setConfirming(false)
    if (scheduleErrorKind(e) === 'shift') setServerShift(quietShiftedFrom(e))
    setNotice({ tone: 'error', text: sendErrorText(e) })
  }

  const confirmSend = () => {
    if (inFlight.current || !audience) return
    const message = toMessage(draft)
    const schedule = buildSchedule(sched, true).input
    inFlight.current = true
    const settled = { onSettled: () => { inFlight.current = false } }
    if (editing) {
      update.mutate(
        { id: editing.id, message, audience, schedule: schedule ?? { mode: 'now' } },
        { onSuccess: () => finish(schedule ? 'updated' : 'sent'), onError: fail, ...settled },
      )
      return
    }
    const fingerprint = JSON.stringify({ audience, message, schedule })
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: newIdempotencyKey() }
    send.mutate(
      { audience, message, idempotencyKey: attempt.current.key, ...(schedule ? { schedule } : {}) },
      { onSuccess: () => finish(schedule ? 'scheduled' : 'sent'), onError: fail, ...settled },
    )
  }

  /** The server's refusals, in words. A rate-limit or scope refusal sent nothing; any other failure may be retried safely (same key). */
  const sendErrorText = (e: unknown): string => {
    if (e instanceof ApiError) {
      const kind = scheduleErrorKind(e)
      if (kind === 'shift') return tx(A.quietShiftNotAccepted)
      if (kind === 'quiet') return tx(A.quietHoursError)
      if (kind === 'invalid') return tx(A.errScheduleInvalid)
      if (kind === 'notScheduled') return tx(A.alreadyWent)
      if (kind === 'notFound' && editing) return tx(A.editNotYours)
      if (e.status === 429 || e.code.endsWith('ANNOUNCEMENT_RATE_LIMITED')) return tx(A.rateLimited)
      if (e.code.endsWith('ANNOUNCEMENT_SCOPE_FORBIDDEN')) {
        return tx(scope === 'operations_manager' ? A.scopeForbiddenOps : scope === 'teachers_manager' ? A.scopeForbiddenTeachers : A.scopeForbidden)
      }
    }
    return tx(A.sendFailed)
  }

  const primaryLabel = editing ? (scheduled ? A.saveChanges : A.whenNow) : scheduled ? A.schedule : A.send
  const showErr = (k: FieldKey) => {
    const p = attempted ? problem(draft, k) : null
    return p === 'required' ? tx(A.required) : p === 'long' ? fill(tx(A.tooLong), { max: number(LIMIT[k]) }) : null
  }

  return (
    <div className="ann-compose">
      <div className="ann-compose__form">
        {editing && (
          <div className="ann-editing" role="note">
            <strong>{tx(A.editingTitle)}</strong>
            <p className="field__hint">{tx(A.editingHint)}</p>
            <button type="button" className="btn btn--sm" onClick={onStopEditing}>{tx(A.stopEditing)}</button>
          </div>
        )}
        <Step n={1} title={tx(A.stepAudience)}>
          <AudienceBuilder
            value={audienceDraft}
            onChange={(next) => {
              setAudienceDraft(fixedWho ? { ...next, who: fixedWho } : next)
              if (next.who !== 'teachers') setPayType(undefined)
            }}
            facts={facts.data}
            dataPath={null}
            locked={lockedNote ? { label: tx(lockedNote.label), hint: tx(lockedNote.hint) } : undefined}
          />
          {teacherFilter && (
            <PayTypeControl value={payType} onChange={setPayType} facts={facts.data?.payTypes} onView={() => setViewing(true)} />
          )}
          {attempted && !audience && <p className="field__error">{tx(A.needAudience)}</p>}
          <div className="ann-saverow">
            <button type="button" className="btn" onClick={() => openSave('segment')}>
              <Icon name="bookmark" size={14} /> {tx(A.saveAudience)}
            </button>
          </div>
          <SavedPicker
            label={tx(A.savedAudiences)}
            emptyText={tx(A.savedAudiencesEmpty)}
            query={segments}
            onLoad={loadSegment}
            onRename={(it, name) => renameSegment.mutateAsync({ id: it.id, name })}
            onDelete={(it) => deleteSegment.mutateAsync(it.id)}
          />
        </Step>

        <Step n={2} title={tx(A.stepMessage)}>
          <div className="ann-saverow">
            <button type="button" className="btn" onClick={() => openSave('template')}>
              <Icon name="bookmark" size={14} /> {tx(A.saveTemplate)}
            </button>
          </div>
          <SavedPicker
            label={tx(A.templates)}
            emptyText={tx(A.templatesEmpty)}
            query={templates}
            onLoad={loadTemplate}
            onRename={(it, name) => renameTemplate.mutateAsync({ id: it.id, name })}
            onDelete={(it) => deleteTemplate.mutateAsync(it.id)}
          />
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

        <Step n={4} title={tx(A.stepWhen)}>
          <ScheduleSection
            value={sched}
            onChange={setSchedule}
            timing={built.timing}
            preview={preview.data?.schedule}
            previewing={preview.isFetching}
            previewError={preview.isError}
            previewErrorText={previewErrKind === 'invalid' ? tx(A.errScheduleInvalid) : previewErrKind === 'quiet' ? tx(A.quietHoursError) : null}
            serverShift={serverShift}
            showIncomplete={attempted}
            shiftNeeded={shiftNeeded}
          />
        </Step>
      </div>

      <aside className="ann-compose__aside">
        <CountPanel
          hasAudience={audience !== null}
          estimate={estimate.data}
          loading={estimate.isFetching && !estimate.data}
          error={estimate.error}
          supervisor={supervisor}
          lockedLine={
            scope === 'operations_manager' && estimate.data ? `${tx(A.lockedAllFamilies)}: ${plural(COUNT_FAMILIES, estimate.data.families)}`
            : scope === 'teachers_manager' && estimate.data ? `${tx(A.lockedAllTeachers)}: ${plural(COUNT_TEACHERS, estimate.data.matched)}`
            : undefined
          }
          payTypeChosen={teacherFilter && payType !== undefined}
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
        <button
          type="button"
          className="btn btn--primary"
          onClick={requestSend}
          disabled={pending || (scheduled && built.quiet) || (needAccept && !sched.accept)}
        >
          <Icon name="send" size={16} />
          {tx(primaryLabel)}
        </button>
      </div>

      {saving && (
        <NameDialog
          title={tx(saving === 'segment' ? A.saveAudienceTitle : A.saveTemplateTitle)}
          pending={saveSegment.isPending || saveTemplate.isPending}
          error={saveError}
          onClose={() => setSaving(null)}
          onSubmit={submitSave}
        />
      )}
      {viewing && audience && <RecipientsDialog audience={audience} onClose={() => setViewing(false)} />}

      {confirming && estimate.data && audience && (
        <Dialog
          title={tx(scheduled ? (editing ? A.confirmSaveTitle : A.confirmScheduleTitle) : editing ? A.confirmSendNowTitle : A.confirmTitle)}
          onClose={() => !pending && setConfirming(false)}
          footer={
            <>
              <DialogCancelButton onClick={() => setConfirming(false)} disabled={pending} />
              <button type="button" className="btn btn--primary" onClick={confirmSend} disabled={pending}>
                {pending ? tx(scheduled ? A.scheduling : A.sending) : tx(scheduled ? (editing ? A.confirmSave : A.confirmSchedule) : A.confirmSend)}
              </button>
            </>
          }
        >
          {scheduled && built.input ? (
            <p>
              {fill(tx(A.confirmScheduleBody), {
                when: whenText({ ...built.input, at: built.input.at ?? null }),
                people: plural(COUNT_PEOPLE, estimate.data.matched),
                push: plural(COUNT_PEOPLE, estimate.data.willReceive),
              })}
            </p>
          ) : (
            <p>
              {fill(tx(written(draft, 'ar') && written(draft, 'en') ? A.confirmBody : written(draft, 'ar') ? A.confirmBodyAr : A.confirmBodyEn), {
                people: plural(COUNT_PEOPLE, estimate.data.matched),
                push: plural(COUNT_PEOPLE, estimate.data.willReceive),
              })}
            </p>
          )}
          {supervisor && <p><strong>{fill(tx(A.confirmSupervisor), { families: plural(COUNT_FAMILIES, estimate.data.families) })}</strong></p>}
          {scope === 'operations_manager' && <p><strong>{fill(tx(A.confirmAllFamilies), { families: plural(COUNT_FAMILIES, estimate.data.families) })}</strong></p>}
          {scope === 'teachers_manager' && <p><strong>{fill(tx(A.confirmAllTeachers), { teachers: plural(COUNT_TEACHERS, estimate.data.matched) })}</strong></p>}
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
