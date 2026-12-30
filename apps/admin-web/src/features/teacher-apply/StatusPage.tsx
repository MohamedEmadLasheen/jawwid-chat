import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { COPY } from './copy'
import { dateLocale, getApplyLang, useApplyLang } from './lang'
import { ApplyError, fetchStatus, type StatusView } from './api'
import { Hero } from './ApplyPage'
import { TaskSection } from './TaskSection'

const REFRESH_MS = 60_000

/** The interview's own clock, with its zone's name: "الخميس 7 يناير 2027 في 6:30 م (توقيت القاهرة)". */
export function formatInterview(at: string, timeZone: string): { day: string; time: string; zone: string } {
  const d = new Date(at)
  const safe = (tz: string) => {
    try {
      new Intl.DateTimeFormat(dateLocale(), { timeZone: tz })
      return tz
    } catch {
      return 'UTC'
    }
  }
  const tz = safe(timeZone)
  return {
    day: new Intl.DateTimeFormat(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: tz }).format(d),
    time: new Intl.DateTimeFormat(dateLocale(), { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(d),
    zone: tz === 'Africa/Cairo' || tz === 'Egypt' ? (getApplyLang() === 'en' ? 'Cairo time' : 'بتوقيت القاهرة') : (new Intl.DateTimeFormat(dateLocale(), { timeZone: tz, timeZoneName: 'long' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? tz),
  }
}

const dateOnly = (iso: string) => new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso))

function safeLink(url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null
  } catch {
    return null
  }
}

export function StatusPage() {
  const { token = '' } = useParams()
  const [view, setView] = useState<StatusView | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading')
  const lang = useApplyLang()

  const load = useCallback(async () => {
    try {
      const v = await fetchStatus(token)
      setView(v)
      setState('ok')
    } catch (e) {
      if (e instanceof ApplyError && e.status === 404) setState('missing')
      // A refresh that fails keeps what is on screen; only the first load shows an error.
      else setState((s) => (s === 'ok' ? s : 'error'))
    }
  }, [token, lang])

  useEffect(() => {
    void load()
  }, [load])

  // Updates with the stage: every minute while the tab is visible, and when it comes back.
  useEffect(() => {
    if (state === 'missing') return
    const tick = () => {
      if (document.visibilityState === 'visible') void load()
    }
    const timer = setInterval(tick, REFRESH_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [load, state])

  if (state === 'loading' || state === 'error' || state === 'missing' || !view) {
    return (
      <div className="ap-page">
        <Hero compact />
        <main className="ap-main">
          <section className="ap-card ap-center" aria-live="polite">
            {state === 'missing' ? (
              <>
                <h1 className="ap-h">{COPY.status.notFound}</h1>
                <p className="ap-lead">{COPY.status.notFoundBody}</p>
                <Link className="ap-btn ap-btn--primary" to="/apply">{COPY.status.toApply}</Link>
              </>
            ) : state === 'error' ? (
              <>
                <p className="ap-lead">{COPY.status.failed}</p>
                <button type="button" className="ap-btn ap-btn--primary" onClick={() => void load()}>{COPY.retry}</button>
              </>
            ) : (
              <p className="ap-lead">{COPY.status.loading}</p>
            )}
          </section>
        </main>
        <footer className="ap-footer">{COPY.footer}</footer>
      </div>
    )
  }

  const first = view.name.trim().split(/\s+/)[0] ?? view.name
  const meeting = safeLink(view.interview?.meetingLink ?? null)
  const when = view.interview ? formatInterview(view.interview.at, view.interview.timeZone) : null
  return (
    <div className="ap-page">
      <Hero compact />
      <main className="ap-main ap-main--wide">
        <section className="ap-card ap-status-head">
          <h1 className="ap-h">{view.kind === 'hiring' ? COPY.status.welcomeJob(first) : COPY.status.welcome(first)}</h1>
          <p className="ap-lead">{COPY.status.sub}</p>
          <dl className="ap-meta">
            {view.kind === 'hiring' ? (
              <div><dt>{COPY.status.job}</dt><dd>{view.jobTitle}</dd></div>
            ) : (
              <div><dt>{COPY.status.subject}</dt><dd data-testid="status-subject">{view.subjectName ?? COPY.subjects[view.subject ?? ''] ?? view.subject}</dd></div>
            )}
            <div><dt>{COPY.status.submittedAt}</dt><dd>{dateOnly(view.submittedAt)}</dd></div>
          </dl>
        </section>

        {view.rejected ? (
          <section className="ap-card ap-rejected" aria-live="polite">
            <p className="ap-rejected__state">{COPY.status.rejectedTitle}: {COPY.status.rejectedState}</p>
            {view.message && <p className="ap-message">{view.message.body}</p>}
          </section>
        ) : (
          <>
            <section className="ap-card" aria-labelledby="ap-stages">
              <h2 className="ap-h ap-h--sm" id="ap-stages">{COPY.status.stagesTitle}</h2>
              <ol className="ap-timeline">
                {view.stages.map((s, i) => (
                  <li key={s.key} className={`ap-stage ap-stage--${s.state}`} aria-current={s.state === 'current' ? 'step' : undefined}>
                    <span className="ap-stage__dot" aria-hidden="true">{s.state === 'done' ? '✓' : i + 1}</span>
                    <span className="ap-stage__text">
                      <strong>{s.label}</strong>
                      <small>{s.state === 'current' ? COPY.status.current : s.state === 'done' ? COPY.status.done : COPY.status.upcoming}</small>
                    </span>
                  </li>
                ))}
              </ol>
            </section>
            {view.message && (
              <section className="ap-card ap-card--message" aria-live="polite">
                <h2 className="ap-h ap-h--sm">{COPY.status.messageTitle}</h2>
                <p className="ap-message">{view.message.body}</p>
              </section>
            )}
          </>
        )}

        {!view.rejected && when && view.interview && (
          <section className="ap-card ap-card--interview">
            <h2 className="ap-h ap-h--sm">{COPY.status.interviewTitle}</h2>
            <p className="ap-when">
              <strong>{when.day}</strong>
              <span>{COPY.status.atTime(when.time)}</span>
              <small>{when.zone}</small>
            </p>
            {meeting && (
              <a className="ap-btn ap-btn--primary" href={meeting} target="_blank" rel="noopener noreferrer">{COPY.status.meetingLink}</a>
            )}
          </section>
        )}

        {!view.rejected && <TaskSection view={view} token={token} onUpdated={(v) => setView(v)} />}

        {!view.rejected && view.trialInstructions && (
          <section className="ap-card ap-card--trial">
            <h2 className="ap-h ap-h--sm">{COPY.status.trialTitle}</h2>
            <p className="ap-message">{view.trialInstructions}</p>
          </section>
        )}
        <p className="ap-saved">{COPY.status.refreshed}</p>
      </main>
      <footer className="ap-footer">{COPY.footer}</footer>
    </div>
  )
}
