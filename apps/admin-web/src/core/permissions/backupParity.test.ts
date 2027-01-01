/**
 * PD-83 (owner 2026-12-19): a backup (substitute) supervisor has exactly the main supervisor's pages, buttons and
 * navigation. Everything the role decides on this side -- the areas it may open, the navigation it is shown for every
 * answer of the server's probes -- is identical for `admin` and `coverage`.
 */
import { describe, expect, it } from 'vitest'
import { destinationsFor } from '@/app/navigation'
import { canOpenArea, isDepartment, isManager, isOperator, isSuperAdmin, navAreas, visibleAreas, type DepartmentAccess } from './capabilities'

const KEYS: Array<keyof DepartmentAccess> = [
  'lessonManager', 'sales', 'operations', 'billingReader', 'materialsWorkspace', 'calendar', 'supervisionPage', 'teacherFiles', 'certificates',
  'teacherAttendance', 'teacherGrants', 'moderation', 'announcements', 'moneyIn', 'moneyOut', 'monthResult', 'supervisorMonth', 'payrollTabs',
]

/** Every on/off combination would be 2^17; each key alone, none and all cover every branch of the area table. */
const ACCESS: DepartmentAccess[] = [
  {},
  Object.fromEntries(KEYS.map((k) => [k, true])) as DepartmentAccess,
  ...KEYS.map((k) => ({ [k]: true }) as DepartmentAccess),
  { operations: true, billingReader: true, teacherFiles: true, calendar: true, announcements: true },
]

describe('a backup supervisor is the main supervisor, in the navigation', () => {
  it('is the same kind of account', () => {
    expect(isOperator('coverage')).toBe(isOperator('admin'))
    expect(isManager('coverage')).toBe(isManager('admin'))
    expect(isDepartment('coverage')).toBe(isDepartment('admin'))
    expect(isSuperAdmin('coverage')).toBe(isSuperAdmin('admin'))
  })

  it('may open exactly the same areas, Parents and Teachers included', () => {
    expect(visibleAreas('coverage')).toEqual(visibleAreas('admin'))
    for (const area of visibleAreas('admin')) expect(canOpenArea('coverage', area)).toBe(true)
    expect(visibleAreas('coverage')).toEqual(expect.arrayContaining(['parents', 'teachers', 'new-students', 'students', 'instalments']))
  })

  it.each(ACCESS.map((a, i) => [i, a] as const))('is offered the same pages for the server answers #%i', (_i, access) => {
    expect(navAreas('coverage', access)).toEqual(navAreas('admin', access))
    expect(destinationsFor('coverage', access)).toEqual(destinationsFor('admin', access))
  })
})
