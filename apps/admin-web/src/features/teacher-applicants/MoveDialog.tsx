import { useMemo, useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { FirstLoginCodeDialog } from '@/features/teacher-files/AddTeacherDialog'
import type { ApplicantDetail, ApplicantMove, MoveBody, MoveResult } from './api'
import { COMMON_ZONES, STAGE_LABEL, T, useCopy } from './copy'
import { useMoveApplicant, useSavedTexts } from './hooks'
import { renderOutgoingPreview, renderStagePreview } from './preview'
import { zonedLocalToIso } from './time'

function allZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] }
  try {
    return intl.supportedValuesOf?.('timeZone') ?? []
  } catch {
    return []
  }
}

/**
 * One move between stages. What it asks for follows the server's `move` entry (interview, account, rejection, disabling),
 * and the message shown is the one the applicant will get. The management-only reason is never an input of the preview.
 */
export function MoveDialog({
  detail,
  move,
  onClose,
  onMoved,
}: {
  detail: ApplicantDetail
  move: ApplicantMove
  onClose: () => void
  onMoved: (r: { stageLabel: string; emailed: boolean | null }) => void
}) {
  const tx = useCopy()
  const { locale } = useI18n()
  const mutation = useMoveApplicant(detail.id)
  const texts = useSavedTexts()

  const [localTime, setLocalTime] = useState('')
  const [zone, setZone] = useState(detail.interview?.timeZone ?? 'Africa/Cairo')
  const [link, setLink] = useState(detail.interview?.meetingLink ?? '')
  const [visibleReason, setVisibleReason] = useState('')
  const [internalReason, setInternalReason] = useState('')
  const [disable, setDisable] = useState<'' | 'yes' | 'no'>('')
  const [forceChoice, setForceChoice] = useState(false)
  const [sendEmail, setSendEmail] = useState(detail.mailAvailable)
  const [edited, setEdited] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [created, setCreated] = useState<MoveResult | null>(null)

  const interviewIso = move.needsInterview && localTime ? zonedLocalToIso(localTime, zone) : null
  const textMap = useMemo(() => Object.fromEntries((texts.data?.texts ?? []).map((t) => [t.key, t.body])), [texts.data])
  const generated = renderStagePreview({
    stage: move.to,
    name: detail.name,
    texts: textMap,
    interviewAtIso: interviewIso,
    timeZone: move.needsInterview ? zone : null,
    visibleReason: move.isRejection ? visibleReason : null,
  })
  const message = edited ?? generated
  const full = renderOutgoingPreview({ message, stage: move.to, subject: detail.subject, texts: textMap, meetingLink: move.needsInterview ? link.trim() || null : null })

  const zoneOptions = useMemo(() => {
    const common = COMMON_ZONES.map((z) => ({ value: z.value, label: `${tx(z.label)} (${z.value})` }))
    const known = new Set(common.map((c) => c.value))
    const rest = allZones().filter((z) => !known.has(z)).map((z) => ({ value: z, label: z }))
    return [...common, ...rest]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale])

  const askDisable = move.needsDisableChoice || forceChoice

  const submit = () => {
    setProblem(null)
    if (move.needsInterview) {
      if (!interviewIso) return setProblem(tx(T.needDate))
      if (!zone) return setProblem(tx(T.needZone))
    }
    if (move.isRejection && askDisable && disable === '') return setProblem(tx(T.needDisableChoice))
    const body: MoveBody = { to: move.to, sendEmail }
    if (move.needsInterview && interviewIso) {
      body.interviewAt = interviewIso
      body.timeZone = zone
      if (link.trim()) body.meetingLink = link.trim()
    }
    if (move.isRejection) {
      if (visibleReason.trim()) body.visibleReason = visibleReason.trim()
      if (internalReason.trim()) body.internalReason = internalReason.trim()
      if (askDisable) body.disableAccount = disable === 'yes'
    }
    if (edited !== null && edited.trim() && edited !== generated) body.messageOverride = edited
    mutation.mutate(body, {
      onSuccess: (r) => {
        onMoved({ stageLabel: r.stageLabel, emailed: r.emailed })
        if (r.account?.firstLogin) setCreated(r)
        else onClose()
      },
      onError: (e) => {
        if (e instanceof ApiError && e.status === 409 && (e.detail as { needsDisableConfirmation?: boolean } | undefined)?.needsDisableConfirmation) {
          setForceChoice(true)
          setProblem(e.localized(locale))
        } else setProblem(e instanceof ApiError ? e.localized(locale) : tx(T.loadFailed))
      },
    })
  }

  // The new teacher's first-login code: shown once, here, and dropped when closed.
  if (created?.account?.firstLogin) {
    return <FirstLoginCodeDialog signIn={created.account.signIn} firstLogin={created.account.firstLogin} onClose={onClose} />
  }

  return (
    <Dialog
      title={tx(move.isRejection ? T.rejectTitle : T.moveTo, { stage: tx(STAGE_LABEL[move.to]) })}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={mutation.isPending} />
          <button type="button" className={move.isRejection ? 'btn btn--danger' : 'btn btn--primary'} disabled={mutation.isPending} onClick={submit}>
            {mutation.isPending ? tx(T.pendingMove) : move.isRejection ? tx(T.confirmReject) : tx(T.confirmMove)}
          </button>
        </>
      }
    >
      <div className="tap-dialog">
        {move.createsAccount && <p className="tap-note tap-note--info">{tx(T.willCreate)}</p>}
        {!move.createsAccount && (move.to === 'training' || move.to === 'probation') && detail.hasAccount && <p className="tap-note">{tx(T.accountExists)}</p>}
        {move.to === 'contract' && <p className="tap-note tap-note--info">{tx(T.contractNote)}</p>}

        {move.needsInterview && (
          <fieldset className="tap-fieldset">
            <label className="field">
              <span className="field__label">{tx(T.interviewDate)}</span>
              <input className="input" type="datetime-local" dir="ltr" value={localTime} onChange={(e) => setLocalTime(e.target.value)} />
            </label>
            <div className="field">
              <span className="field__label" id="tap-zone-label">
                {tx(T.timeZone)}
              </span>
              <SearchableSelect aria-labelledby="tap-zone-label" value={zone} onValueChange={setZone} options={zoneOptions} clearable={false} />
            </div>
            <label className="field">
              <span className="field__label">{tx(T.meetingLinkOpt)}</span>
              <input className="input" type="url" dir="ltr" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
            </label>
          </fieldset>
        )}

        {move.isRejection && (
          <fieldset className="tap-fieldset">
            <div className="field">
              <label className="field__label" htmlFor="tap-visible-reason">
                {tx(T.visibleReason)}
              </label>
              <textarea id="tap-visible-reason" className="textarea" rows={2} dir="auto" maxLength={500} value={visibleReason} onChange={(e) => setVisibleReason(e.target.value)} />
              <span className="field__hint">{tx(T.visibleReasonHint)}</span>
            </div>
            <div className="field tap-field--internal">
              <label className="field__label" htmlFor="tap-internal-reason">
                <span className="tap-lock" aria-hidden="true">🔒</span> {tx(T.internalReason)}
              </label>
              <textarea id="tap-internal-reason" className="textarea" rows={2} dir="auto" maxLength={1000} value={internalReason} onChange={(e) => setInternalReason(e.target.value)} />
              <span className="field__hint">{tx(T.internalReasonHint)}</span>
            </div>
            {askDisable && (
              <div className="field" role="radiogroup" aria-label={tx(T.disableChoice)}>
                <span className="field__label">{tx(T.disableTitle)}. {tx(T.disableChoice)}</span>
                <label className="tap-radio">
                  <input type="radio" name="tap-disable" checked={disable === 'yes'} onChange={() => setDisable('yes')} />
                  {tx(T.disableYes)}
                </label>
                <label className="tap-radio">
                  <input type="radio" name="tap-disable" checked={disable === 'no'} onChange={() => setDisable('no')} />
                  <span>
                    {tx(T.disableNo)}
                    <span className="field__hint"> {tx(T.disableNoHint)}</span>
                  </span>
                </label>
              </div>
            )}
          </fieldset>
        )}

        <div className="field">
          <label className="field__label" htmlFor="tap-move-message">
            {tx(T.messageToSend)}
          </label>
          <textarea id="tap-move-message" className="textarea" rows={5} dir="auto" value={message} onChange={(e) => setEdited(e.target.value)} />
          {edited !== null && edited !== generated ? (
            <span className="field__hint">
              {tx(T.messageEdited)}{' '}
              <button type="button" className="tap-linkbtn" onClick={() => setEdited(null)}>
                {tx(T.resetMessage)}
              </button>
            </span>
          ) : null}
          {full !== message && (
            <pre className="tap-preview" dir="auto" aria-label={tx(T.fullText)}>
              {full}
            </pre>
          )}
        </div>

        <label className="tap-check">
          <input type="checkbox" checked={sendEmail} disabled={!detail.mailAvailable} onChange={(e) => setSendEmail(e.target.checked)} />
          {tx(T.sendByEmail)}
        </label>
        {!detail.mailAvailable && <p className="field__hint">{tx(T.mailOff)}</p>}

        {problem && (
          <div className="field__error" role="alert">
            {problem}
          </div>
        )}
      </div>
    </Dialog>
  )
}
