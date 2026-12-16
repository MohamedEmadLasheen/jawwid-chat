/** Finance > Payroll (المرتبات) > Teacher pay: where the teacher file's old Pay tab lives. */
export const TEACHER_PAY_PATH = '/payroll'
/** Payroll settings (default deduction amounts). */
export const PAYROLL_SETTINGS_PATH = '/payroll/settings'
/** The address Teacher pay had under Accounts; it redirects to Payroll, keeping ?teacher=. */
export const OLD_TEACHER_PAY_PATH = '/accounts/teacher-pay'

export function teacherPayPath(teacherId?: string): string {
  return teacherId ? `${TEACHER_PAY_PATH}?teacher=${encodeURIComponent(teacherId)}` : TEACHER_PAY_PATH
}
