import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { COPY } from './copy'
import { fetchJobs, type JobSummary } from './api'
import { Hero } from './ApplyPage'
import { useApplyLang } from './lang'

/** PD-96: the public jobs page. Open jobs only; each one links to its own form at /apply/jobs/<slug>. */
export function JobsPage() {
  const [jobs, setJobs] = useState<JobSummary[] | null>(null)
  const [failed, setFailed] = useState(false)
  const lang = useApplyLang()
  const load = useCallback(async () => {
    setFailed(false)
    try {
      setJobs((await fetchJobs()).jobs)
    } catch {
      setFailed(true)
    }
  }, [lang])
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    const t = document.title
    document.title = COPY.jobs.docTitle
    return () => {
      document.title = t
    }
  }, [lang])

  // Group by department so a long list stays easy to scan on a phone.
  const groups = new Map<string, { label: string; jobs: JobSummary[] }>()
  for (const j of jobs ?? []) {
    const g = groups.get(j.department) ?? { label: j.departmentLabel, jobs: [] }
    g.jobs.push(j)
    groups.set(j.department, g)
  }
  return (
    <div className="ap-page">
      <Hero text={{ kicker: COPY.jobs.kicker, title: COPY.jobs.title, intro: COPY.jobs.intro, pills: [] }} />
      <main className="ap-main">
        <section className="ap-card" aria-live="polite">
          <h2 className="ap-h ap-h--sm">{COPY.jobs.open}</h2>
          {failed ? (
            <>
              <p className="ap-lead">{COPY.jobs.loadFailed}</p>
              <button type="button" className="ap-btn ap-btn--primary" onClick={() => void load()}>{COPY.retry}</button>
            </>
          ) : jobs === null ? (
            <p className="ap-lead">{COPY.loading}</p>
          ) : jobs.length === 0 ? (
            <p className="ap-lead">{COPY.jobs.none}</p>
          ) : (
            [...groups.entries()].map(([key, g]) => (
              <div key={key}>
                <h3 className="ap-h ap-h--sm">{g.label}</h3>
                <ul className="ap-jobs">
                  {g.jobs.map((j) => (
                    <li key={j.slug} className="ap-job">
                      <span className="ap-job__text"><strong>{j.title}</strong></span>
                      <Link className="ap-btn ap-btn--primary" to={`/apply/jobs/${j.slug}`}>{COPY.jobs.apply}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>
      </main>
      <footer className="ap-footer">{COPY.footer}</footer>
    </div>
  )
}
