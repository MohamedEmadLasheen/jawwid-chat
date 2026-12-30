import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { FilterChips } from '@/shared/components/FilterChips'
import { Icon } from '@/shared/components/Icon'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryBoundary } from '@/shared/components/States'
import { teacherFilePath } from '@/features/supervision/TeachersTabs'
import { AnswersSection, KindSection } from './Answers'
import { MessagesPanel } from './MessagesPanel'
import { TeacherMeetingCard } from './TeacherMeetingCard'
import { MoveDialog } from './MoveDialog'
import type { ApplicantDetail, ApplicantMove } from './api'
import { AUDIENCE_LABEL, STAGE_LABEL, STAGE_TONE, T, subjectPair, useCopy } from './copy'
import { useAddNote, useApplicant, useDisableAccount } from './hooks'
import { formatInterview } from './time'
import './teacher-applicants.css'

type Section = 'answers' | 'video' | 'ijazas' | 'history' | 'notes' | 'messages'
const SECTIONS: readonly Section[] = ['answers', 'video', 'ijazas', 'history', 'notes', 'messages']

export function ApplicantPage({ basePath }: { basePath: string }) {
  const { id = '' } = useParams()
  const q = useApplicant(id)
  return (
    <div className="page tap-page">
      <div className="page__inner">
        <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
          {q.data && <ApplicantBody detail={q.data} basePath={basePath} />}
        </QueryBoundary>
      </div>
    </div>
  )
}

function ApplicantBody({ detail, basePath }: { detail: ApplicantDetail; basePath: string }) {
  const tx = useCopy()
  const { locale, date, dateTime, number } = useI18n()
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab') as Section | null
  const section: Section = asked && SECTIONS.includes(asked) ? asked : 'answers'
  const [moving, setMoving] = useState<ApplicantMove | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const disable = useDisableAccount(detail.id)
  const subjectLabel = tx(subjectPair(detail.subject, detail.subjectName))
  const areaBase = basePath.replace(/\/applicants$/, '')

  const labels: Record<Section, string> = {
    answers: tx(T.tabAnswers),
    video: tx(T.tabVideo),
    ijazas: tx(T.tabIjazas),
    history: tx(T.tabHistory),
    notes: tx(T.tabNotes),
    messages: tx(T.tabMessages),
  }

  return (
    <>
      <PageHeader
        back={{ to: basePath, label: tx(T.backToList) }}
        title={detail.name}
        status={
          <>
            {' '}
            <Badge tone={STAGE_TONE[detail.stage]} dot>
              {tx(STAGE_LABEL[detail.stage])}
            </Badge>
          </>
        }
        subtitle={`${subjectLabel}${detail.teachingAudience ? ` · ${tx(T.audienceLabel)}: ${tx(AUDIENCE_LABEL[detail.teachingAudience])}` : ''} · ${tx(T.appliedOn)} ${date(detail.createdAt)}`}
        tabs={
          <FilterChips<Section>
            variant="tabs"
            label={tx(T.sections)}
            value={section}
            onChange={(v) =>
              setParams((p) => {
                const n = new URLSearchParams(p)
                if (v === 'answers') n.delete('tab')
                else n.set('tab', v)
                return n
              }, { replace: true })
            }
            options={SECTIONS.map((s) => ({ value: s, label: labels[s], count: s === 'notes' ? detail.notes.length : undefined }))}
            formatCount={number}
          />
        }
      />

      {detail.stage === 'rejected' && detail.disablePending && (
        <div className="tap-banner tap-banner--warn" role="alert">
          <span>{tx(T.disableBanner)}</span>
          {detail.can.manage && (
            <button type="button" className="btn btn--danger" disabled={disable.isPending} onClick={() => disable.mutate()}>
              {disable.isPending ? tx(T.disablePending) : tx(T.disableButton)}
            </button>
          )}
          {disable.error != null && (
            <span className="field__error">{disable.error instanceof ApiError ? disable.error.localized(locale) : tx(T.loadFailed)}</span>
          )}
        </div>
      )}
      {done && (
        <div className="tap-banner tap-banner--ok" role="status">
          {done}
        </div>
      )}

      <div className="split split--wide-aside tap-layout">
        <div className="tap-main">
          {section === 'answers' && <AnswersSection detail={detail} />}
          {section === 'video' && <KindSection detail={detail} kinds={['video']} title={tx(T.tabVideo)} />}
          {section === 'ijazas' && <KindSection detail={detail} kinds={['files']} title={tx(T.tabIjazas)} />}
          {section === 'history' && <History detail={detail} />}
          {section === 'notes' && <Notes detail={detail} />}
          {section === 'messages' && <MessagesPanel detail={detail} />}
        </div>
        <aside className="tap-side">
          <TeacherMeetingCard detail={detail} />
          <section className="sheet tap-card" aria-label={tx(T.actions)}>
            <h3 className="tap-step__title">{tx(T.actions)}</h3>
            {detail.moves.length === 0 || !detail.can.move ? (
              <p className="tap-muted">{tx(T.noActions)}</p>
            ) : (
              <div className="tap-moves">
                {detail.moves.map((m) => (
                  <button
                    key={m.to}
                    type="button"
                    className={m.isRejection ? 'btn btn--danger' : 'btn btn--primary'}
                    onClick={() => {
                      setDone(null)
                      setMoving(m)
                    }}
                  >
                    {m.label}
                    {m.managerOnly && !m.isRejection && <span className="tap-moves__tag">{tx(T.managerOnly)}</span>}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="sheet tap-card" aria-label={tx(T.contact)}>
            <h3 className="tap-step__title">{tx(T.contact)}</h3>
            <dl className="tap-facts-list">
              <div>
                <dt>{tx(T.whatsapp)}</dt>
                <dd dir="ltr">{detail.whatsapp}</dd>
              </div>
              <div>
                <dt>{tx(T.email)}</dt>
                <dd dir="ltr" className="tap-break">{detail.email}</dd>
              </div>
              {detail.country && (
                <div>
                  <dt>{tx(T.country)}</dt>
                  <dd>{detail.country}</dd>
                </div>
              )}
              <div>
                <dt>{tx(T.inStageSince)}</dt>
                <dd>{dateTime(detail.stageEnteredAt)}</dd>
              </div>
              {detail.interview && (
                <div>
                  <dt>{tx(T.interviewAt)}</dt>
                  <dd>
                    <bdi>{formatInterview(detail.interview.at, detail.interview.timeZone)}</bdi>
                    {detail.interview.meetingLink && (
                      <>
                        <br />
                        <a href={detail.interview.meetingLink} target="_blank" rel="noopener noreferrer" dir="ltr" className="tap-link">
                          {tx(T.meetingLink)}
                        </a>
                      </>
                    )}
                  </dd>
                </div>
              )}
            </dl>
            {detail.teacherId && (
              <Link className="btn btn--sm" to={teacherFilePath(areaBase, detail.teacherId)}>
                <Icon name="people" size={14} />
                {tx(T.teacherFile)}
              </Link>
            )}
          </section>

          {detail.rejection && (
            <section className="sheet tap-card" aria-label={tx(T.rejectTitle)}>
              <h3 className="tap-step__title">{tx(T.rejectTitle)}</h3>
              {detail.rejection.fromStage && (detail.rejection.fromStage in STAGE_LABEL) && (
                <p className="rw-sub">{tx(T.rejectedInfo, { stage: tx(STAGE_LABEL[detail.rejection.fromStage as keyof typeof STAGE_LABEL]) })}</p>
              )}
              <p className="tap-reason-label">{tx(T.visibleReasonShown)}</p>
              <p dir="auto">{detail.rejection.visibleReason || '—'}</p>
              <p className="tap-reason-label tap-reason-label--internal">
                <span aria-hidden="true">🔒</span> {tx(T.internalReasonShown)}
              </p>
              <p dir="auto">{detail.rejection.internalReason || '—'}</p>
            </section>
          )}
        </aside>
      </div>

      {moving && (
        <MoveDialog
          detail={detail}
          move={moving}
          onClose={() => setMoving(null)}
          onMoved={(r) =>
            setDone(`${tx(T.moved, { stage: r.stageLabel })} ${r.emailed === true ? tx(T.emailSent) : r.emailed === false ? tx(T.emailNotSent) : ''}`.trim())
          }
        />
      )}
    </>
  )
}

function History({ detail }: { detail: ApplicantDetail }) {
  const tx = useCopy()
  const { dateTime } = useI18n()
  return (
    <section className="sheet tap-card">
      <h3 className="tap-step__title">{tx(T.tabHistory)}</h3>
      {detail.history.length === 0 ? (
        <p className="tap-muted">{tx(T.noHistory)}</p>
      ) : (
        <ol className="tap-timeline">
          {detail.history.map((e) => (
            <li key={e.id}>
              <span>
                {e.kind === 'stage' && e.toStage
                  ? e.fromStage
                    ? tx(T.historyStage, { from: tx(STAGE_LABEL[e.fromStage]), to: tx(STAGE_LABEL[e.toStage]) })
                    : tx(STAGE_LABEL[e.toStage])
                  : e.body}
              </span>
              <span className="rw-sub">
                {dateTime(e.at)}
                {e.by ? ` · ${tx(T.by, { name: e.by })}` : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function Notes({ detail }: { detail: ApplicantDetail }) {
  const tx = useCopy()
  const { locale, dateTime } = useI18n()
  const add = useAddNote(detail.id)
  const [body, setBody] = useState('')
  return (
    <section className="sheet tap-card">
      <h3 className="tap-step__title">{tx(T.tabNotes)}</h3>
      {detail.can.note && (
        <div className="tap-noteform">
          <label className="field">
            <span className="field__label">{tx(T.noteLabel)}</span>
            <textarea className="textarea" rows={3} dir="auto" maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
          </label>
          {add.error != null && (
            <div className="field__error" role="alert">
              {add.error instanceof ApiError ? add.error.localized(locale) : tx(T.loadFailed)}
            </div>
          )}
          <button type="button" className="btn btn--primary" disabled={!body.trim() || add.isPending} onClick={() => add.mutate(body.trim(), { onSuccess: () => setBody('') })}>
            {tx(T.saveNote)}
          </button>
        </div>
      )}
      {detail.notes.length === 0 ? (
        <p className="tap-muted">{tx(T.noNotes)}</p>
      ) : (
        <ul className="tap-notes">
          {detail.notes.map((n) => (
            <li key={n.id}>
              <p dir="auto">{n.body}</p>
              <span className="rw-sub">
                {dateTime(n.at)}
                {n.by ? ` · ${n.by}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
