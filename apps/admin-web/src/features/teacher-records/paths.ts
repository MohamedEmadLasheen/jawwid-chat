/**
 * PD-52: where the two teacher-records pages live. Operators reach them as
 * top-level pages; the super admin from the Admin Portal (`/admin/...`). A
 * `basePath` under `/admin` is the super admin's.
 */
export const ATTENDANCE_PATH = '/teacher-attendance'
/** The old Grants & testimonials address: it redirects to a tab of the attendance page (kept for old links). */
export const GRANTS_PATH = '/teacher-grants'

export function attendancePath(basePath: string): string {
  return basePath.startsWith('/admin') ? `/admin${ATTENDANCE_PATH}` : ATTENDANCE_PATH
}

/** Grants and testimonials are tabs of the attendance page now: callers add `?section=grants|testimonials`. */
export function grantsPath(basePath: string): string {
  return attendancePath(basePath)
}
