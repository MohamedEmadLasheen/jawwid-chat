/** Accounts > Teacher pay: where the teacher file's old Pay tab went. */
export const TEACHER_PAY_PATH = '/accounts/teacher-pay'

export function teacherPayPath(teacherId?: string): string {
  return teacherId ? `${TEACHER_PAY_PATH}?teacher=${encodeURIComponent(teacherId)}` : TEACHER_PAY_PATH
}
