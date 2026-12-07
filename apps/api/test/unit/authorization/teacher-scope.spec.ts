/**
 * The one predicate every Teachers-department surface shares. A teacher has no
 * single supervisor; the scope itself is SQL (chat.staff_teacher_scope), proven
 * in test/integration/teachers-team-access.spec.ts.
 */
import { ALL_TEACHERS, scopeCovers } from '@platform/teacher-scope';

describe('scopeCovers', () => {
  it('everything for a department-wide scope; only the listed teachers otherwise; never no teacher', () => {
    expect(scopeCovers(ALL_TEACHERS, 't-1')).toBe(true);
    const mine = { all: false as const, teacherIds: new Set(['t-1']) };
    expect(scopeCovers(mine, 't-1')).toBe(true);
    expect(scopeCovers(mine, 't-2')).toBe(false);
    expect(scopeCovers(mine, null)).toBe(false);
    expect(scopeCovers(mine, undefined)).toBe(false);
  });
});
