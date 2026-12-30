import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { FilterChips } from '@/shared/components/FilterChips'
import { Icon } from '@/shared/components/Icon'
import { PageHeader } from '@/shared/components/PageHeader'
import { SearchField } from '@/shared/components/SearchField'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { TeachersTabs } from '@/features/supervision/TeachersTabs'
import { ApplicantSettings } from './ApplicantSettings'
import { STAGES, type ApplicantRow, type Stage, type TeachingAudience } from './api'
import { AUDIENCE_LABEL, STAGE_LABEL, STAGE_TONE, SUBJECT_LABEL, T, subjectPair, useCopy } from './copy'
import { useApplicantAccess, useApplicants } from './hooks'
import { formatInterviewShort } from './time'
import './teacher-applicants.css'

/** `basePath` is `/teachers/applicants` (the Teachers area) or `/admin/teachers/applicants` (the super admin's home). */
export function ApplicantsPage({ basePath }: { basePath: string }) {
  const tx = useCopy()
  const { number, date } = useI18n()
  const [params, setParams] = useSearchParams()
  const stageParam = params.get('stage') ?? ''
  const stage = (STAGES as readonly string[]).includes(stageParam) ? (stageParam as Stage) : ''
  const subject = params.get('subject') ?? ''
  const audienceParam = params.get('audience') ?? ''
  const audience = audienceParam === 'arabs' || audienceParam === 'non_arabs' ? audienceParam : ''
  const settings = params.get('view') === 'settings'
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const id = setTimeout(() => setQ(query.trim()), 250)
    return () => clearTimeout(id)
  }, [query])
  const access = useApplicantAccess()
  const list = useApplicants({ stage, subject, audience, q })

  const set = (key: string, value: string) =>
    setParams((p) => {
      const n = new URLSearchParams(p)
      if (value) n.set(key, value)
      else n.delete(key)
      return n
    }, { replace: true })

  if (access.data && !access.data.canView) {
    return (
      <div className="page">
        <div className="page__inner">
          <PageHeader title={tx(T.title)} tabs={<TeachersTabs basePath={basePath.replace(/\/applicants$/, '')} />} />
          <EmptyState title={tx(T.refusedTitle)} hint={tx(T.refusedBody)} icon="lock" />
        </div>
      </div>
    )
  }

  const counts = list.data?.counts ?? {}
  return (
    <div className="page tap-page">
      <div className="page__inner">
        <PageHeader
          title={tx(T.title)}
          subtitle={tx(T.subtitle)}
          actions={
            <button type="button" className="btn" onClick={() => set('view', settings ? '' : 'settings')} aria-pressed={settings}>
              <Icon name="settings" size={16} />
              {settings ? tx(T.backToList) : tx(T.settings)}
            </button>
          }
          tabs={<TeachersTabs basePath={basePath.replace(/\/applicants$/, '')} />}
        />
        {settings ? (
          <ApplicantSettings />
        ) : (
          <QueryBoundary isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
            <section className="sheet" aria-label={tx(T.title)}>
              <div className="sheet-bar tap-bar">
                <SearchField value={query} onChange={setQuery} label={tx(T.search)} clearLabel={tx(T.close)} />
                <div className="tap-subject">
                  <SearchableSelect
                    aria-label={tx(T.subjectFilter)}
                    value={subject}
                    onValueChange={(v) => set('subject', v)}
                    options={[
                      { value: '', label: tx(T.allSubjects) },
                      ...(list.data?.subjects ?? Object.keys(SUBJECT_LABEL).map((k) => ({ key: k, nameAr: SUBJECT_LABEL[k]!.ar, nameEn: SUBJECT_LABEL[k]!.en })))
                        .map((s) => ({ value: s.key, label: tx({ ar: s.nameAr, en: s.nameEn }) })),
                    ]}
                  />
                </div>
                <div className="tap-subject" data-testid="audience-filter">
                  <SearchableSelect
                    aria-label={tx(T.audienceFilter)}
                    value={audience}
                    onValueChange={(v) => set('audience', v)}
                    options={[
                      { value: '', label: tx(T.allAudiences) },
                      { value: 'arabs', label: tx(T.audienceArabsOpt) },
                      { value: 'non_arabs', label: tx(T.audienceNonArabsOpt) },
                    ]}
                  />
                </div>
              </div>
              <div className="tap-chips">
                <FilterChips<string>
                  label={tx(T.stageFilter)}
                  value={stage}
                  onChange={(v) => set('stage', v)}
                  formatCount={number}
                  options={[
                    { value: '', label: tx(T.all), count: list.data?.total ?? 0 },
                    ...STAGES.map((s) => ({ value: s, label: tx(STAGE_LABEL[s]), count: counts[s] ?? 0 })),
                  ]}
                />
              </div>
              {(list.data?.items.length ?? 0) === 0 ? (
                <EmptyState title={tx(T.empty)} hint={tx(T.emptyHint)} icon="people" />
              ) : (
                <ul className="tap-list">
                  {list.data!.items.map((r) => (
                    <ApplicantItem key={r.id} row={r} to={`${basePath}/${encodeURIComponent(r.id)}`} date={date} number={number} />
                  ))}
                </ul>
              )}
            </section>
          </QueryBoundary>
        )}
      </div>
    </div>
  )
}

function ApplicantItem({ row, to, date, number }: { row: ApplicantRow; to: string; date: (iso: string) => string; number: (n: number) => string }) {
  const tx = useCopy()
  const subjectNames = subjectPair(row.subject, row.subjectName)
  const showDays = row.daysInProbation !== null
  return (
    <li className="tap-item">
      <div className="tap-item__who">
        <Link className="rw-name tap-item__name" to={to}>
          <bdi>{row.name}</bdi>
        </Link>
        <span className="rw-sub">{tx(T.applied, { when: date(row.createdAt) })}</span>
      </div>
      <dl className="tap-facts">
        <div>
          <dt>{tx(T.subject)}</dt>
          <dd>{tx(subjectNames)}</dd>
        </div>
        {row.teachingAudience && (
          <div data-testid="row-audience">
            <dt>{tx(T.audienceLabel)}</dt>
            <dd>{tx(AUDIENCE_LABEL[row.teachingAudience as TeachingAudience])}</dd>
          </div>
        )}
        <div>
          <dt>{tx(T.expLabel)}</dt>
          <dd>{row.experienceYears === null ? tx(T.noExperience) : tx(T.experience, { n: number(row.experienceYears) })}</dd>
        </div>
        <div>
          <dt className="sr-only">{tx(T.video)}</dt>
          <dd>
            <span className={row.hasVideo ? 'tap-video tap-video--yes' : 'tap-video'} title={row.hasVideo ? tx(T.hasVideo) : tx(T.noVideo)}>
              <Icon name={row.hasVideo ? 'check' : 'close'} size={14} />
              {row.hasVideo ? tx(T.hasVideo) : tx(T.noVideo)}
            </span>
          </dd>
        </div>
      </dl>
      <div className="tap-item__state">
        <Badge tone={STAGE_TONE[row.stage]} dot>
          {tx(STAGE_LABEL[row.stage])}
        </Badge>
        {row.interviewAt && row.interviewTimeZone && (row.stage === 'first_interview' || row.stage === 'second_interview') && (
          <span className="tap-when" dir="auto">
            {tx(T.interview)}: <bdi>{formatInterviewShort(row.interviewAt, row.interviewTimeZone)}</bdi>
          </span>
        )}
        {showDays && (row.inProbation || row.stage === 'contract' || row.stage === 'rejected') && (
          <span className="tap-when">{tx(T.daysProbation, { n: number(row.daysInProbation ?? 0) })}</span>
        )}
        {row.hasAccount && <span className="tap-when">{tx(T.hasAccount)}</span>}
      </div>
      <Link className="btn btn--sm tap-item__open" to={to}>
        {tx(T.open)}
      </Link>
    </li>
  )
}
