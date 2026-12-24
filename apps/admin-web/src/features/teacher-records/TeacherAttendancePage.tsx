import { useSearchParams } from 'react-router-dom'
import { useSession } from '@/core/auth/SessionProvider'
import { holdsAny } from '@/core/permissions/capabilities'
import { ReportsPage, MODERATION_VIEW_KEYS } from '@/features/moderation/ReportsPage'
import { FilterChips } from '@/shared/components/FilterChips'
import { PageHeader } from '@/shared/components/PageHeader'
import { LoadingState } from '@/shared/components/States'
import { ExcusesSection, LatenessSection, LeaveSection } from '@/features/teacher-supervision/AttendanceSections'
import { ParentFeedbackSection } from '@/features/teacher-supervision/ParentFeedback'
import { ComplaintsSection, RewardsSection } from '@/features/teacher-supervision/RewardsAndComplaints'
import { TestimonialsSection } from './Testimonials'
import { R, useCopy } from './copy'
import { useFollowupAccess } from '@/features/teacher-followup/api'
import { F } from '@/features/teacher-followup/copy'
import { MonthSummaryPanel } from '@/features/teacher-followup/MonthSummaryPanel'
import { useTeacherRecordsAccess } from './hooks'
import { Denied, TeacherPicker, useTeacherFacts } from './TeacherStrip'
import './teacher-records.css'

export type AttendanceSection = 'summary' | 'leave' | 'lateness' | 'excuses' | 'complaints' | 'grants' | 'testimonials' | 'reports'
export const ATTENDANCE_SECTIONS: readonly AttendanceSection[] = ['leave', 'lateness', 'excuses', 'complaints']
// Owner 2026-12-17: Sales also excuses and records absences, for any teacher (no leave: that is the Teachers department's).
const SALES_SECTIONS: readonly AttendanceSection[] = ['lateness', 'excuses', 'complaints']
type ComplaintsView = 'complaints' | 'suggestions'

/**
 * PD-52 page A, Attendance & Complaints (docs/product/pd052-teacher-records-pages-plan.md
 * §5.1, §5.2): leave, lateness, excuses and absences, and complaints -- every
 * source, the parent's app included -- with the parents' suggestions behind a
 * filter (owner, §11 f). The sections are PD-26's, moved; what they offer is
 * GET /teacher-records/access's answer. `basePath` is where the Teacher File
 * links point (the Teachers area, or the super admin's Admin > Teachers).
 *
 * The URL holds the section (`?section=`), the complaints view (`&view=`) and
 * the teacher whose strip shows (`&teacher=`),
 * so the old Teacher Supervision links and a Dashboard tile land on theirs.
 */
export function TeacherAttendancePage({ basePath, eyebrow }: { basePath: string; eyebrow?: string }) {
  const tx = useCopy()
  const access = useTeacherRecordsAccess()
  const [params, setParams] = useSearchParams()
  const sales = access.data?.basis === 'sales'
  // PD-52 PR-5: Sales has no leave (a teacher-level record); since 2026-12-17 it records lateness and absences for every teacher.
  const base = access.data?.attendance.view ? (sales ? SALES_SECTIONS : ATTENDANCE_SECTIONS) : []
  // Grants and testimonials (they were a page of their own) follow the attendance tabs, on the grants key.
  const grantTabs: readonly AttendanceSection[] = access.data?.grants.view ? ['grants', 'testimonials'] : []
  // Reports (البلاغات, once their own page): the last tab, only for whoever holds moderation.view (the server still decides each request).
  const { staff } = useSession()
  const reportTab: readonly AttendanceSection[] = holdsAny(staff, MODERATION_VIEW_KEYS) ? ['reports'] : []
  // The Month summary is the first tab, only while the follow-up flag is on (the server narrows an Operations supervisor to their own teachers).
  const followup = useFollowupAccess()
  const sections: readonly AttendanceSection[] = [...(followup.enabled && !sales && base.length > 0 ? (['summary'] as const) : []), ...base, ...grantTabs, ...reportTab]
  const asked = params.get('section') as AttendanceSection | null
  const section: AttendanceSection = asked && sections.includes(asked) ? asked : sections[0]!
  const view: ComplaintsView = params.get('view') === 'suggestions' ? 'suggestions' : 'complaints'
  // PD-52 §5.5: `&teacher=` shows one teacher's strip; it stays as the sections change.
  const teacher = params.get('teacher') ?? ''
  const set = (next: Record<string, string>) => setParams(teacher && !('teacher' in next) ? { ...next, teacher } : next, { replace: true })
  const setTeacher = (id: string) => {
    const p = new URLSearchParams(params)
    if (id) p.set('teacher', id)
    else p.delete('teacher')
    setParams(p, { replace: true })
  }
  const label: Record<AttendanceSection, string> = {
    summary: tx(F.tabSummary),
    leave: tx(R.leave),
    lateness: tx(R.lateness),
    excuses: tx(R.excuses),
    complaints: tx(R.complaints),
    grants: tx(R.grants),
    testimonials: tx(R.testimonials),
    reports: tx(R.reports),
  }

  const facts = useTeacherFacts(teacher || null, basePath)
  const a = access.data
  if (access.isLoading || (followup.isLoading && !params.get('section'))) return <LoadingState />
  if (!a || (!a.attendance.view && !a.grants.view && reportTab.length === 0)) {
    return (
      <div className="page">
        <div className="page__inner">
          <PageHeader eyebrow={eyebrow} title={tx(R.attendanceTitle)} />
          <Denied text={tx(R.denied)} />
        </div>
      </div>
    )
  }
  const rights = { canRecord: a.attendance.record, canDecide: a.attendance.decide, canExcuse: a.attendance.excuse === true }

  return (
    <div className="page">
      <div className="page__inner">
        <PageHeader
          title={tx(R.attendanceTitle)}
          status={facts.status}
          figures={facts.figures}
          actions={
            <>
              {/* Whose records these are: the control every sheet below answers to. */}
              <TeacherPicker value={teacher} onChange={setTeacher} />
              {facts.action}
            </>
          }
          tabs={
        <FilterChips<AttendanceSection>
          variant="tabs"
          label={tx(R.sections)}
          value={section}
          onChange={(next) => set({ section: next })}
          options={sections.map((s) => ({ value: s, label: label[s] }))}
        />
          }
        />
        {/* The parents' suggestions are answered by those who decide; not Sales'. */}
        {section === 'complaints' && !sales && (
        <div className="tr-toolbar">
            <FilterChips<ComplaintsView>
              label={tx(R.showing)}
              value={view}
              onChange={(next) => set(next === 'complaints' ? { section } : { section, view: next })}
              options={[
                { value: 'complaints', label: tx(R.complaintsList) },
                { value: 'suggestions', label: tx(R.suggestions) },
              ]}
            />
        </div>
        )}
        <div className="th-body">
          {/* PD-52 PR-5: Sales names the student or trial of every grant and testimonial. */}
          {section === 'reports' && <ReportsPage embedded />}
          {section === 'grants' && <RewardsSection basePath={basePath} canRecord={a.grants.record} requireAbout={sales} />}
          {section === 'testimonials' && <TestimonialsSection canRecord={a.grants.record} teacher={teacher || undefined} requireAbout={sales} />}
          {section === 'summary' && <MonthSummaryPanel basePath={basePath} opensFile={a.opensFile} teacherId={teacher || undefined} onAllTeachers={() => setTeacher('')} />}
          {section === 'leave' && <LeaveSection basePath={basePath} teacherId={teacher || undefined} />}
          {section === 'lateness' && <LatenessSection {...rights} />}
          {section === 'excuses' && <ExcusesSection {...rights} />}
          {section === 'complaints' && (
            <>
              {view === 'complaints' || sales ? (
                <ComplaintsSection canDecide={a.attendance.decide} requireAbout={sales} />
              ) : (
                <ParentFeedbackSection basePath={basePath} only="suggestion" />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
