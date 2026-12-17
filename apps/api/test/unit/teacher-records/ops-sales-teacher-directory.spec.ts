/**
 * Owner 2026-12-17: Operations and Sales see every teacher, open a teacher's file (never its pay), add a teacher,
 * and record and excuse lateness and absences for any teacher.
 *
 * What each role can see and do, decided by the DB-free policies the services use (the services re-check them on
 * every route; the database repeats the writes in chat.is_teacher_records_clerk):
 *   - the keys each bundle holds,
 *   - the Teacher File access (decideTeacherFileAccess), the add-a-teacher rule (decideTeacherOnboarding),
 *   - the teacher-records access answer (decideTeacherRecordsAccess).
 */
import { StaffRole } from '@communication/contracts/vocab';
import { decidePd012StaffAccess } from '@platform/pd012-policy';
import { legacyBundle, legacyTierOf, type StaffPlacement } from '@platform/permissions/legacy-bundles';
import { decideTeacherFileAccess, type RecordsDepartmentRole, type TeachersDepartmentRole } from '@platform/teacher-file-policy';
import { decideTeacherOnboarding } from '@platform/teacher-onboarding-policy';
import { decideTeacherRecordsAccess, type RecordsBasis } from '@platform/teacher-records-policy';
import type { Actor } from '@platform/types';
import { collectRoutes } from '../../support/route-inventory';
import { admin } from '../../support/fixtures';

type Who = {
  name: string;
  actor: Actor;
  placement: StaffPlacement;
  basis: RecordsBasis | null;
  teachers: TeachersDepartmentRole;
  records: RecordsDepartmentRole;
  clerk: boolean;
};

const who = (name: string, role: string, kind: StaffPlacement['kind'], position: 'manager' | 'member' | null, basis: RecordsBasis | null): Who => {
  const inTeachers = kind === 'teachers';
  const inRecords = kind === 'operations' || kind === 'sales';
  return {
    name,
    actor: admin(name, role),
    placement: { kind, position },
    basis,
    teachers: inTeachers ? position : null,
    records: inRecords ? position : null,
    clerk: inRecords,
  };
};

const OPS_MANAGER = who('ops manager', StaffRole.MANAGER, 'operations', 'manager', 'operations');
const OPS_MEMBER = who('ops member', StaffRole.ADMIN, 'operations', 'member', 'operations');
const SALES_MANAGER = who('sales manager', StaffRole.MANAGER, 'sales', 'manager', 'sales');
const SALES_MEMBER = who('sales member', StaffRole.COVERAGE, 'sales', 'member', 'sales');
const TEACHERS_MANAGER = who('teachers manager', StaffRole.MANAGER, 'teachers', 'manager', 'teachers');
const TEACHERS_MEMBER = who('teachers member', StaffRole.ADMIN, 'teachers', 'member', 'teachers');
const SUPER = who('super admin', StaffRole.SUPER_ADMIN, null, null, 'super_admin');

const keys = (w: Who) => legacyBundle(legacyTierOf(w.actor.staffRole), w.placement);
const file = (w: Who) =>
  decideTeacherFileAccess(w.actor, { organizationId: w.actor.organizationId!, teachersDepartmentRole: w.teachers, recordsDepartmentRole: w.records });
const onboarding = (w: Who) => decideTeacherOnboarding(w.actor, w.teachers, w.records);
const records = (w: Who) =>
  decideTeacherRecordsAccess({
    basis: w.basis,
    pd012: decidePd012StaffAccess(w.actor, w.teachers),
    file: decideTeacherFileAccess(w.actor, { organizationId: w.actor.organizationId!, teachersDepartmentRole: w.teachers, recordsDepartmentRole: w.records }),
    keys: keys(w),
    clerk: w.clerk,
  });

const CLERKS = [OPS_MANAGER, OPS_MEMBER, SALES_MANAGER, SALES_MEMBER];

describe('Operations and Sales: the directory, the file without pay, adding a teacher', () => {
  it.each(CLERKS.map((w) => [w.name, w] as const))('%s holds the keys for the list, the file, adding a teacher and excusing', (_n, w) => {
    for (const k of ['teacher_files.view', 'teachers.create', 'teacher_attendance.excuse', 'teacher_attendance.view', 'teacher_attendance.record']) {
      expect({ k, held: keys(w).has(k) }).toEqual({ k, held: true });
    }
  });

  it.each(CLERKS.map((w) => [w.name, w] as const))('%s holds no pay, edit, evaluation, offboarding or moderation-for-members key it did not hold', (_n, w) => {
    for (const k of ['teacher_files.finance', 'teacher_files.edit', 'teacher_files.evaluate', 'teacher_files.supervise', 'teachers.offboard', 'leave.allowance', 'moderation.child_safety']) {
      expect({ k, held: keys(w).has(k) }).toEqual({ k, held: false });
    }
  });

  it('the البلاغات tab stays moderation.view\'s: no member of Operations or Sales gains it, and nothing here grants it', () => {
    for (const w of [OPS_MEMBER, SALES_MEMBER]) expect(keys(w).has('moderation.view')).toBe(false);
    // Unchanged by this work: the department managers hold it (PD-57), the super admin holds every key.
    for (const w of [OPS_MANAGER, SALES_MANAGER]) expect(keys(w).has('moderation.view')).toBe(true);
    expect(keys(TEACHERS_MEMBER).has('moderation.view')).toBe(false);
  });

  it.each(CLERKS.map((w) => [w.name, w] as const))('%s reads the file and nothing else: canView stays false so evaluations, deletion requests and search stay closed', (_n, w) => {
    expect(file(w)).toEqual({ canView: false, canEditPersonal: false, canWriteSupervision: false, canViewFinance: false, recordsReader: true });
  });

  it.each(CLERKS.map((w) => [w.name, w] as const))('%s adds a teacher but never sees the first sign-in code, manages a sign-in, offboards or reactivates', (_n, w) => {
    expect(onboarding(w)).toEqual({ canCreate: true, canManageSignIn: false, seesFirstLoginCode: false, canOffboard: false, canReactivate: false });
  });

  it('the Teachers department and the super admin keep exactly what they had', () => {
    expect(file(TEACHERS_MANAGER)).toEqual({ canView: true, canEditPersonal: true, canWriteSupervision: true, canViewFinance: true, recordsReader: false });
    expect(file(TEACHERS_MEMBER)).toEqual({ canView: true, canEditPersonal: false, canWriteSupervision: true, canViewFinance: false, recordsReader: false });
    expect(file(SUPER)).toEqual({ canView: true, canEditPersonal: true, canWriteSupervision: true, canViewFinance: true, recordsReader: false });
    expect(onboarding(TEACHERS_MEMBER)).toMatchObject({ canCreate: true, canManageSignIn: true, canOffboard: false });
    expect(onboarding(TEACHERS_MANAGER)).toMatchObject({ canCreate: true, canManageSignIn: true, seesFirstLoginCode: true, canOffboard: true });
    expect(onboarding(SUPER)).toMatchObject({ canCreate: true, canManageSignIn: true, canOffboard: true, canReactivate: true });
  });
});

describe('Operations and Sales: the Attendance, Lateness, Excuses & Complaints page', () => {
  it.each([OPS_MANAGER, OPS_MEMBER].map((w) => [w.name, w] as const))('%s: sees the page, records, excuses any teacher, opens the file, no balance or amount', (_n, w) => {
    expect(records(w)).toEqual({
      basis: 'operations',
      attendance: { view: true, record: true, decide: true, excuse: true },
      grants: { view: true, record: true },
      leaveBalance: false,
      amounts: false,
      opensFile: true,
    });
  });

  it.each([SALES_MANAGER, SALES_MEMBER].map((w) => [w.name, w] as const))('%s: sees the page, records, excuses any teacher (never decides the ladder), opens the file, no balance or amount', (_n, w) => {
    expect(records(w)).toEqual({
      basis: 'sales',
      attendance: { view: true, record: true, decide: false, excuse: true },
      grants: { view: true, record: true },
      leaveBalance: false,
      amounts: false,
      opensFile: true,
    });
  });

  it('a clerk whose role lost the excuse key may no longer excuse (a key is necessary, not only the department)', () => {
    const without = new Set([...keys(SALES_MEMBER)].filter((k) => k !== 'teacher_attendance.excuse'));
    const got = decideTeacherRecordsAccess({
      basis: 'sales',
      pd012: decidePd012StaffAccess(SALES_MEMBER.actor, null),
      file: file(SALES_MEMBER),
      keys: without,
      clerk: true,
    });
    expect(got.attendance).toMatchObject({ view: true, record: true, excuse: false });
  });

  it('the excuse key without the department is nothing: only a clerk excuses', () => {
    const got = decideTeacherRecordsAccess({
      basis: 'teachers',
      pd012: decidePd012StaffAccess(TEACHERS_MEMBER.actor, 'member'),
      file: file(TEACHERS_MEMBER),
      keys: new Set([...keys(TEACHERS_MEMBER), 'teacher_attendance.excuse']),
      clerk: false,
    });
    expect(got.attendance.excuse).toBe(false);
  });

  it('the Teachers department and the super admin are unchanged (they decide, so they need no excuse flag)', () => {
    expect(records(TEACHERS_MANAGER)).toMatchObject({ basis: 'teachers', attendance: { view: true, record: true, decide: true, excuse: false }, leaveBalance: true, opensFile: true });
    expect(records(TEACHERS_MEMBER)).toMatchObject({ basis: 'teachers', attendance: { view: true, record: true, decide: true, excuse: false }, leaveBalance: true, opensFile: true });
    expect(records(SUPER)).toMatchObject({ basis: 'super_admin', attendance: { view: true, record: true, decide: true, excuse: false }, amounts: true, opensFile: true });
  });
});

describe('the routes that carry these rights', () => {
  const routes = collectRoutes();
  const opened = (key: string) =>
    routes
      .filter((r) => r.access?.kind === 'requires' && r.access.anyOf.includes(key as never))
      .map((r) => `${r.method} ${r.path}`)
      .sort();

  it('teacher_attendance.excuse opens the decide route and nothing else (the service lets it excuse only)', () => {
    expect(opened('teacher_attendance.excuse')).toEqual(['POST /discipline/violations/:id/decide']);
  });

  it('every pay route stays behind teacher_files.finance alone, and teacher_files.view opens no pay route', () => {
    const pay = routes.filter((r) => /\/finance|\/rewards|deduction-defaults|payroll|payslip/i.test(r.path));
    expect(pay.length).toBeGreaterThan(0);
    for (const r of pay) {
      if (r.access?.kind !== 'requires') continue;
      const anyOf = r.access.anyOf as readonly string[];
      expect({ route: `${r.method} ${r.path}`, viewOpens: anyOf.includes('teacher_files.view') || anyOf.includes('teachers.create') }).toEqual({ route: `${r.method} ${r.path}`, viewOpens: false });
    }
  });
});
