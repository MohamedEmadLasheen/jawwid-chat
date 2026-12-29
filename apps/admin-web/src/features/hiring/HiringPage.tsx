import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Badge } from '@/shared/components/Badge'
import { FilterChips } from '@/shared/components/FilterChips'
import { PageHeader } from '@/shared/components/PageHeader'
import { SearchField } from '@/shared/components/SearchField'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { TeachersTabs } from '@/features/supervision/TeachersTabs'
import { formatInterviewShort } from '@/features/teacher-applicants/time'
import { H_STAGES, H_STAGE_LABEL, type HStage, type HiringRow } from './api'
import { useHiringAccess, useHiringList, useJobs } from './hooks'
import { HiringSettings } from './HiringSettings'
import './hiring.css'

const TONE: Record<HStage, 'info' | 'waiting' | 'ok' | 'danger' | 'gold' | 'warn'> = {
  received: 'waiting', first_interview: 'info', second_interview: 'info', training: 'warn', management_meeting: 'gold', probation: 'gold', contract: 'ok', rejected: 'danger',
}

/** `basePath` is `/teachers/hiring` (the Teachers area) or `/admin/teachers/hiring` (the super admin's home). */
export function HiringPage({ basePath }: { basePath: string }) {
  const [params, setParams] = useSearchParams()
  const stageParam = params.get('stage') ?? ''
  const stage = (H_STAGES as readonly string[]).includes(stageParam) ? stageParam : ''
  const job = params.get('job') ?? ''
  const view = params.get('view') === 'settings' ? 'settings' : 'list'
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const id = setTimeout(() => setQ(query.trim()), 250)
    return () => clearTimeout(id)
  }, [query])
  const access = useHiringAccess()
  const list = useHiringList({ stage, job, q })
  const jobs = useJobs()
  const set = (key: string, value: string) =>
    setParams((p) => {
      const n = new URLSearchParams(p)
      if (value) n.set(key, value)
      else n.delete(key)
      return n
    }, { replace: true })
  const tabsBase = basePath.replace(/\/hiring$/, '')

  if (access.data && !access.data.canView) {
    return (
      <div className="page">
        <div className="page__inner">
          <PageHeader title="وظائف جَوِّد" tabs={<TeachersTabs basePath={tabsBase} />} />
          <EmptyState title="هذه الصفحة للمالك ولمديري الأقسام" hint="لا تملك صلاحية فتح طلبات التوظيف." icon="lock" />
        </div>
      </div>
    )
  }
  const counts = list.data?.counts ?? {}
  return (
    <div className="page hr-page">
      <div className="page__inner">
        <PageHeader
          title="وظائف جَوِّد"
          subtitle="طلبات التوظيف: كل متقدم ومرحلته"
          actions={
            access.data?.canManage || view === 'settings' ? (
              <button type="button" className="btn" aria-pressed={view === 'settings'} onClick={() => set('view', view === 'settings' ? '' : 'settings')}>
                {view === 'settings' ? 'رجوع للمتقدمين' : 'الوظائف والإعدادات'}
              </button>
            ) : undefined
          }
          tabs={<TeachersTabs basePath={tabsBase} />}
        />
        {view === 'settings' ? (
          <HiringSettings canManage={access.data?.canManage === true} />
        ) : (
          <QueryBoundary isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
            <section className="sheet" aria-label="المتقدمون">
              <div className="sheet-bar hr-bar">
                <SearchField value={query} onChange={setQuery} label="ابحث بالاسم" clearLabel="مسح" />
                <select className="hr-select" aria-label="الوظيفة" value={job} onChange={(e) => set('job', e.target.value)}>
                  <option value="">كل الوظائف</option>
                  {(jobs.data?.items ?? []).map((j) => <option key={j.id} value={j.slug}>{j.title}</option>)}
                </select>
              </div>
              <div className="hr-chips">
                <FilterChips<string>
                  label="المرحلة"
                  value={stage}
                  onChange={(v) => set('stage', v)}
                  options={[{ value: '', label: 'الكل', count: list.data?.total ?? 0 }, ...H_STAGES.map((s) => ({ value: s, label: H_STAGE_LABEL[s], count: counts[s] ?? 0 }))]}
                />
              </div>
              {(list.data?.items.length ?? 0) === 0 ? (
                <EmptyState title="لا يوجد متقدمون" hint="عند وصول طلب جديد سيظهر هنا." icon="people" />
              ) : (
                <ul className="hr-list">
                  {list.data!.items.map((r) => <Row key={r.id} row={r} to={`${basePath}/${encodeURIComponent(r.id)}`} />)}
                </ul>
              )}
            </section>
          </QueryBoundary>
        )}
      </div>
    </div>
  )
}

function Row({ row, to }: { row: HiringRow; to: string }) {
  return (
    <li className="hr-item">
      <div className="hr-item__who">
        <Link className="rw-name" to={to}><bdi>{row.name}</bdi></Link>
        <span className="rw-sub">{row.jobTitle}{row.level === 'manager' ? ' (مدير)' : ''} · {new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'short' }).format(new Date(row.createdAt))}</span>
      </div>
      <div className="hr-item__state">
        <Badge tone={TONE[row.stage]} dot>{H_STAGE_LABEL[row.stage]}</Badge>
        {row.interviewAt && row.interviewTimeZone && (row.stage === 'first_interview' || row.stage === 'second_interview') && (
          <span className="hr-when" dir="auto">{formatInterviewShort(row.interviewAt, row.interviewTimeZone)}</span>
        )}
        {row.submissions > 0 && <span className="hr-when">سلّم المهمة</span>}
      </div>
      <Link className="btn btn--sm" to={to}>فتح</Link>
    </li>
  )
}
