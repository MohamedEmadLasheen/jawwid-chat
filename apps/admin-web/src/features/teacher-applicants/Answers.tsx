import { useEffect, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Icon } from '@/shared/components/Icon'
import { applicantApi, type ApplicantDetail, type StoredAnswer, type StoredFile } from './api'
import { AUDIENCE_LABEL, STEP_LABEL, T, subjectPair, useCopy } from './copy'

const isImage = (f: StoredFile) => f.mimeType.startsWith('image/')
/** PD-99: a recording (the Surat Hud recitation, the introductions in Arabic / English) plays in the page. */
const isAudio = (f: StoredFile) => f.mimeType.startsWith('audio/') || f.kind === 'audio'
const isVideo = (f: StoredFile) => f.mimeType.startsWith('video/') || f.kind === 'video'

const sizeText = (n: number, number: (n: number) => string) => (n >= 1024 * 1024 ? `${number(Math.round((n / 1024 / 1024) * 10) / 10)} MB` : `${number(Math.max(1, Math.round(n / 1024)))} KB`)

/** A file the applicant sent. Private: every view asks the server for a short-lived link first (never stored in the page). */
export function FileItem({ applicationId, file }: { applicationId: string; file: StoredFile }) {
  const tx = useCopy()
  const { number } = useI18n()
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [broken, setBroken] = useState(false)

  const fetchUrl = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const r = await applicantApi.fileUrl(applicationId, file.fileId)
      setUrl(r.url)
      return r.url
    } catch {
      setFailed(true)
      return null
    } finally {
      setBusy(false)
    }
  }

  // Pictures show as a thumbnail straight away.
  useEffect(() => {
    if (isImage(file)) void fetchUrl()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicationId, file.fileId])

  const openNewTab = async () => {
    // Opened in the click itself (a pop-up blocker allows it), pointed at the link when the server answers.
    const w = window.open('', '_blank')
    const u = await fetchUrl()
    if (w && u) {
      w.opener = null
      w.location.href = u
    } else w?.close()
  }

  const name = file.name ?? file.kind
  return (
    <li className="tap-file">
      {isImage(file) && url && !broken && (
        <button type="button" className="tap-thumb" onClick={() => void openNewTab()} aria-label={`${tx(T.openFile)}: ${name}`}>
          <img src={url} alt={name} loading="lazy" onError={() => setBroken(true)} />
        </button>
      )}
      {isAudio(file) && url && !broken && <audio className="tap-audio-player" controls preload="metadata" src={url} onError={() => setBroken(true)} data-testid="answer-audio" />}
      {isVideo(file) && url && !broken && <video className="tap-video-player" controls preload="metadata" src={url} onError={() => setBroken(true)} />}
      <div className="tap-file__row">
        <Icon name={isImage(file) ? 'image' : isVideo(file) || isAudio(file) ? 'play' : 'file'} size={16} />
        <bdi className="tap-file__name">{name}</bdi>
        <span className="rw-sub">{sizeText(file.byteSize, number)}</span>
        {(isVideo(file) || isAudio(file)) && !url && (
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void fetchUrl()}>
            {busy ? tx(T.loadingFile) : tx(T.play)}
          </button>
        )}
        {!(isImage(file) && url && !broken) && (
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void openNewTab()}>
            {busy ? tx(T.loadingFile) : tx(T.openFile)}
          </button>
        )}
      </div>
      {failed && (
        <span className="field__error" role="alert">
          {tx(T.fileFailed)}
        </span>
      )}
    </li>
  )
}

export function LinkItem({ href }: { href: string }) {
  const tx = useCopy()
  let ok = false
  try {
    const u = new URL(href)
    ok = u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    ok = false
  }
  return (
    <li className="tap-file">
      <div className="tap-file__row">
        <Icon name="link" size={16} />
        {ok ? (
          <a href={href} target="_blank" rel="noopener noreferrer" dir="ltr" className="tap-link">
            {href}
          </a>
        ) : (
          <bdi dir="ltr">{href}</bdi>
        )}
        {ok && <span className="rw-sub">{tx(T.openLink)}</span>}
      </div>
    </li>
  )
}

/** Files and links of one question. */
export function Attachments({ applicationId, answer }: { applicationId: string; answer: StoredAnswer }) {
  const tx = useCopy()
  const files = answer.files ?? []
  const links = answer.links ?? []
  if (!files.length && !links.length) return <span className="tap-muted">{tx(T.nothingHere)}</span>
  return (
    <ul className="tap-files">
      {files.map((f) => (
        <FileItem key={f.fileId} applicationId={applicationId} file={f} />
      ))}
      {links.map((l) => (
        <LinkItem key={l} href={l} />
      ))}
    </ul>
  )
}

function plain(a: StoredAnswer, tx: ReturnType<typeof useCopy>, number: (n: number) => string, detail: ApplicantDetail): string {
  const v = a.value
  if (v === null || v === undefined || v === '') return ''
  if (typeof v === 'boolean') return tx(v ? T.yes : T.no)
  if (typeof v === 'number') return number(v)
  if (Array.isArray(v)) return v.map(String).join('، ')
  if (a.key === 'subject' && typeof v === 'string') return tx(subjectPair(v, v === detail.subject ? detail.subjectName : null))
  if (a.key === 'audience_pref' && typeof v === 'string' && v in AUDIENCE_LABEL) return tx(AUDIENCE_LABEL[v as keyof typeof AUDIENCE_LABEL])
  return String(v)
}

/** PD-99: the optional note of a yes/no question, by the note's key. */
const NOTE_OF: Record<string, string> = { also_arabic_note: 'also_arabic', also_islamic_note: 'also_islamic' }

/** The answers as submitted, grouped by step, each under the wording of the question it was asked as. */
export function AnswersSection({ detail }: { detail: ApplicantDetail }) {
  const tx = useCopy()
  const { number } = useI18n()
  const steps = [...new Set(detail.answers.map((a) => a.step))].sort((a, b) => a - b)
  return (
    <div className="tap-answers">
      {steps.map((step) => (
        <section key={step} className="sheet tap-step" aria-label={tx(STEP_LABEL[step] ?? { en: `Step ${step}`, ar: `الخطوة ${step}` })}>
          <h3 className="tap-step__title">{tx(STEP_LABEL[step] ?? { en: `Step ${step}`, ar: `الخطوة ${step}` })}</h3>
          <dl className="tap-qa">
            {detail.answers
              .filter((a) => a.step === step && !(NOTE_OF[a.key] && detail.answers.some((p) => p.key === NOTE_OF[a.key])))
              .map((a) => {
                // PD-99: a note belongs to its yes/no question ("also teaches Arabic" + its note) and is shown under it
                const note = detail.answers.find((n) => NOTE_OF[n.key] === a.key)
                return (
                  <div key={a.key} className="tap-qa__row" data-testid={`answer-${a.key}`}>
                    <dt title={`${tx(T.askedAs)} ${a.label}`}>{a.label}</dt>
                    <dd>
                      {a.kind === 'files' || a.kind === 'video' || a.kind === 'audio' ? (
                        <Attachments applicationId={detail.id} answer={a} />
                      ) : plain(a, tx, number, detail) ? (
                        <span dir="auto" className="tap-answer-text">
                          {plain(a, tx, number, detail)}
                        </span>
                      ) : (
                        <span className="tap-muted">{tx(T.noAnswer)}</span>
                      )}
                      {note && plain(note, tx, number, detail) ? (
                        <p className="tap-answer-note" data-testid={`answer-${note.key}`}>
                          <span className="tap-muted">{note.label}: </span>
                          <span dir="auto" className="tap-answer-text">{plain(note, tx, number, detail)}</span>
                        </p>
                      ) : null}
                    </dd>
                  </div>
                )
              })}
          </dl>
        </section>
      ))}
    </div>
  )
}

/** A section holding only the answers of one kind (the video, the ijazas). */
export function KindSection({ detail, kinds, title }: { detail: ApplicantDetail; kinds: Array<StoredAnswer['kind']>; title: string }) {
  const tx = useCopy()
  const list = detail.answers.filter((a) => kinds.includes(a.kind))
  return (
    <section className="sheet tap-step" aria-label={title}>
      <h3 className="tap-step__title">{title}</h3>
      {list.length === 0 ? (
        <p className="tap-muted">{tx(T.nothingHere)}</p>
      ) : (
        <dl className="tap-qa">
          {list.map((a) => (
            <div key={a.key} className="tap-qa__row">
              <dt>{a.label}</dt>
              <dd>
                <Attachments applicationId={detail.id} answer={a} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
