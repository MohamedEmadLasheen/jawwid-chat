import type { NewStudentStatsDto } from './api'

/** A quiet month for tests of the page around the numbers: nothing joined, nothing undated. Fixed days, not the clock. */
export const QUIET_STATS: NewStudentStatsDto = {
  today: '2026-12-29',
  range: { from: '2026-12-01', to: '2026-12-31' },
  previousRange: { from: '2026-10-31', to: '2026-11-30' },
  current: { families: 0, students: 0 },
  previous: { families: 0, students: 0 },
  thisMonth: { families: 0, students: 0 },
  lastMonth: { families: 0, students: 0 },
  months: [{ month: '2026-12', families: 0, students: 0 }],
  families: [],
  unknown: { families: 0, students: 0, list: [], truncated: false },
  supervisors: [],
}
