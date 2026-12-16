import { useRef, type KeyboardEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { canOpenArea, holdsAny, isSuperAdmin } from '@/core/permissions/capabilities'
import { PageHeader } from '@/shared/components/PageHeader'
import { RefreshAction } from '@/features/admin/common'
import { useText, type Bilingual } from '@/features/admin/copy'
import { DashboardSections, useDashboardSections } from '@/features/dashboard/ManagerDashboard'
import { D } from '@/features/dashboard/copy'
import { CasesPage } from '@/features/cases/CasesPage'
import { TasksPage, useTaskTabs, type Tab as TaskTab } from '@/features/tasks/TasksPage'
import { TAB_LABEL } from '@/features/tasks/copy'
import { CASES_ACCESS_KEYS, useOpenCaseCount } from '@/features/tasks/TasksAreaTabs'
import { TodayWaiting, useTodaySubtitle } from './TodayPage'
import '../tasks/tasks.css'
import './today.css'

/**
 * اليوم: the one page for what is waiting on this person. It replaces three pages
 * (Today, the Dashboard and Tasks, with Escalations): the same lists and the same rules,
 * in one place. Nothing here decides who sees what; each tab appears only for the account
 * that could already open its list, and the strip only counts what the server returns.
 *
 *   بانتظاري   what needs me now (the old Today)
 *   مهامي      my tasks            ?tab=mine
 *   القرارات   decisions waiting   ?tab=decisions   (tasks.manage)
 *   الفريق     the team's tasks    ?tab=team        (tasks.team / tasks.manage)
 *   التصعيدات  escalation cases    ?tab=cases       (cases.manage)  ?view=mine|department
 *   الكل       every task          ?tab=all         (super admin)
 *   المغلقة    closed tasks        ?tab=closed
 */
export type HubTab = 'waiting' | 'cases' | TaskTab

const LABEL: Record<HubTab, Bilingual> = {
  waiting: { en: 'Waiting for me', ar: 'بانتظاري' },
  cases: { en: 'Escalations', ar: 'التصعيدات' },
  ...TAB_LABEL,
}

/** The tabs this account has, in the page's order. */
export function useHubTabs(): HubTab[] {
  const { staff } = useSession()
  const task = useTaskTabs().tabs
  const tasksOpen = !!staff && canOpenArea(staff.role, 'tasks')
  const casesOpen = !!staff && canOpenArea(staff.role, 'cases') && holdsAny(staff, CASES_ACCESS_KEYS)
  const has = (t: TaskTab) => tasksOpen && task.includes(t)
  return [
    'waiting',
    ...(has('mine') ? (['mine'] as const) : []),
    ...(has('decisions') ? (['decisions'] as const) : []),
    ...(has('team') ? (['team'] as const) : []),
    ...(casesOpen ? (['cases'] as const) : []),
    ...(has('all') ? (['all'] as const) : []),
    ...(has('closed') ? (['closed'] as const) : []),
  ]
}

export function TodayPage() {
  const tx = useText()
  const { dir } = useI18n()
  const { staff } = useSession()
  const subtitle = useTodaySubtitle()
  const tabs = useHubTabs()
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab') as HubTab | null
  const tab: HubTab = asked && tabs.includes(asked) ? asked : 'waiting'
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const hasCases = tabs.includes('cases')
  const caseCount = useOpenCaseCount(hasCases)

  // The counts strip: only for whoever had the Dashboard; the server still decides each figure.
  const stripAllowed = !!staff && canOpenArea(staff.role, 'dashboard')
  const dash = useDashboardSections(stripAllowed)

  const pick = (t: HubTab) => {
    // A tab brings its own filters, never the last tab's: only the tab itself is kept.
    setParams(t === 'waiting' ? {} : { tab: t })
  }
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = { ArrowRight: dir === 'rtl' ? -1 : 1, ArrowLeft: dir === 'rtl' ? 1 : -1 }[e.key as 'ArrowRight' | 'ArrowLeft']
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : step !== undefined ? (i + step + tabs.length) % tabs.length : null
    if (to === null) return
    e.preventDefault()
    pick(tabs[to]!)
    refs.current[to]?.focus()
  }

  return (
    <div className="page today today--hub">
      <div className="page__inner">
        <PageHeader
          title={tx({ en: 'Today', ar: 'اليوم' })}
          subtitle={subtitle}
          actions={
            <>
              {/* The super admin's academy overview (totals, recent conversations) keeps its own page. */}
              {staff && isSuperAdmin(staff.role) && (
                <Link to="/admin/dashboard" className="btn btn--sm">
                  {tx({ en: 'Academy overview', ar: 'نظرة عامة على الأكاديمية' })}
                </Link>
              )}
              {stripAllowed && dash.asked > 0 && <RefreshAction updatedAt={dash.updatedAt} fetching={dash.fetching} onRefresh={dash.refetch} />}
            </>
          }
          tabs={
            <div role="tablist" className="ts-tabs today-tabs" aria-label={tx({ en: 'Today', ar: 'اليوم' })}>
              {tabs.map((t, i) => (
                <button
                  key={t}
                  ref={(el) => {
                    refs.current[i] = el
                  }}
                  id={`today-tab-${t}`}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  aria-controls="today-tabpanel"
                  tabIndex={tab === t ? 0 : -1}
                  className={`ts-tab${tab === t ? ' ts-tab--active' : ''}`}
                  onClick={() => pick(t)}
                  onKeyDown={(e) => onKey(e, i)}
                >
                  {tx(LABEL[t])}
                  {t === 'cases' && caseCount !== null && caseCount > 0 && (
                    <span className="ts-tab__count" aria-label={tx({ en: `${caseCount} open`, ar: `${caseCount} مفتوحة` })}>
                      {caseCount}
                    </span>
                  )}
                </button>
              ))}
            </div>
          }
        />
        {stripAllowed && dash.asked > 0 && !(dash.settled && dash.shown.length === 0) && (
          <section className="today-strip" aria-label={tx(D.needs)}>
            <DashboardSections shown={dash.shown} />
          </section>
        )}
        <div id="today-tabpanel" role="tabpanel" aria-labelledby={`today-tab-${tab}`} className="today-panel">
          {tab === 'waiting' && <TodayWaiting embedded />}
          {tab === 'cases' && <CasesPage embedded />}
          {tab !== 'waiting' && tab !== 'cases' && <TasksPage key={tab} embeddedTab={tab} />}
        </div>
      </div>
    </div>
  )
}
