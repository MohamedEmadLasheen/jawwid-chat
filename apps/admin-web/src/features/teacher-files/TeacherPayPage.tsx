import { useId, useMemo } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useFirstPayrollTabPath } from '@/features/payroll-tabs/hooks'
import { PageHeader } from '@/shared/components/PageHeader'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { PayrollTabs } from './PayrollTabs'
import { F, useCopy } from '@/features/teacher-followup/copy'
import { DeductionDefaults } from '@/features/teacher-supervision/RewardsAndComplaints'
import '@/features/teacher-supervision/teacher-supervision.css'
import { Refusal, isTeacherFileRefusal } from './Refusal'
import { FinancialSummarySection, HistorySection, usePayroll } from './Payroll'
import { useOpensTeacherFiles, useTeacherFile, useTeacherList } from './hooks'
import type { TeacherFile } from './api'
import './teacher-files.css'

/**
 * Finance > Payroll > Teacher pay: the Pay tab of the Teacher File (owner: teacher pay is finance,
 * not login accounts; "accounts" means login accounts only). Same data and same gate as before: the sections are the
 * file's own, `access.canViewFinance` and the server decide every figure and
 * every request. A teacher is chosen here; `?teacher=` carries the choice.
 */
export function TeacherPayPage({ eyebrow }: { eyebrow?: string }) {
  const tx = useCopy()
  const opens = useOpensTeacherFiles()
  const firstTab = useFirstPayrollTabPath()
  const [params, setParams] = useSearchParams()
  const teacherId = params.get('teacher') ?? ''
  const list = useTeacherList(opens)
  const pickerId = useId()
  const teachers = useMemo(() => list.data?.teachers ?? [], [list.data])
  const setTeacher = (id: string) => {
    const p = new URLSearchParams(params)
    if (id) p.set('teacher', id)
    else p.delete('teacher')
    setParams(p, { replace: true })
  }
  // A department manager without the teacher-pay right lands on their own tab, not on a refusal.
  if (!opens && firstTab) return <Navigate to={firstTab} replace />
  return (
    <div className="page">
      <div className="page__inner">
        <PageHeader eyebrow={eyebrow} title={tx(F.payrollTitle)} tabs={<PayrollTabs />} />
        {!opens ? (
          <EmptyState title={tx(F.payDenied)} />
        ) : isTeacherFileRefusal(list.error) ? (
          <Refusal error={list.error} />
        ) : (
          <div className="tf-record">
            <div className="tf-section" style={{ paddingBlockStart: 'var(--space-4)' }}>
              <label className="field__label" htmlFor={pickerId}>
                {tx(F.payTeacher)}
              </label>
              <SearchableSelect id={pickerId} className="input" value={teacherId} onValueChange={setTeacher}>
                <option value="">{tx(F.payPick)}</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </SearchableSelect>
            </div>
            {teacherId && <PayBody teacherId={teacherId} />}
          </div>
        )}
      </div>
    </div>
  )
}

function PayBody({ teacherId }: { teacherId: string }) {
  const file = useTeacherFile(teacherId)
  if (isTeacherFileRefusal(file.error)) return <Refusal error={file.error} />
  if (!file.data) {
    return (
      <QueryBoundary isLoading={file.isLoading} error={file.error} onRetry={() => void file.refetch()}>
        {null}
      </QueryBoundary>
    )
  }
  return <PaySections file={file.data} />
}

function PaySections({ file }: { file: TeacherFile }) {
  const payroll = usePayroll(file)
  return (
    <>
      {/* PD-18: the super admin and the Teachers manager (PD-43); the server re-checks every route. */}
      <FinancialSummarySection payroll={payroll} />
      <HistorySection kind="bonus" file={file} payroll={payroll} />
      <HistorySection kind="deduction" file={file} payroll={payroll} />
      {payroll.dialogs}
    </>
  )
}


/** Finance > Payroll > Settings: the default deduction amounts (the server refuses anyone but the finance tier, which hides the section). */
export function PayrollSettingsPage({ eyebrow }: { eyebrow?: string }) {
  const tx = useCopy()
  const opens = useOpensTeacherFiles()
  const firstTab = useFirstPayrollTabPath()
  if (!opens && firstTab) return <Navigate to={firstTab} replace />
  return (
    <div className="page">
      <div className="page__inner">
        <PageHeader eyebrow={eyebrow} title={tx(F.payrollTitle)} tabs={<PayrollTabs />} />
        {opens ? (
          <div className="tf-record">
            <DeductionDefaults />
          </div>
        ) : (
          <EmptyState title={tx(F.payDenied)} />
        )}
      </div>
    </div>
  )
}
