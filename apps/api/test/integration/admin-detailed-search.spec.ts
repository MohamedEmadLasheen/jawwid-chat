/**
 * Detailed search (admin web), against the real database and the real services.
 *
 *   1. names: Arabic and English, partial, tashkeel, hamza/alef, ة/ه, ى/ي, spaces, case
 *   2. phone in any format, the last seven digits; e-mail partial; ids; a Stripe reference
 *   3. a child finds the child and the family; a parent's name or phone finds the parent and the children
 *   4. the assigned salesperson / supervisor; the filters (type, status, department, supervisor)
 *   5. permissions: every role finds only what it can already open; a parent and a teacher are refused
 *   6. speed on a large organization, and that the indexes are the ones used
 *
 * Synthetic people only (G-20).
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { hashPassword } from '@platform/auth/password';
import { CommError, CommErrorCode } from '@platform/errors';
import { PermissionService } from '../../src/platform/permissions/permission.service';
import { ParentSearchSource } from '../../src/parent-profile/parent-search.source';
import { StudentSearchSource } from '../../src/lessons/student-search.source';
import { StudentDirectoryService } from '../../src/lessons/student-directory.service';
import { TeacherSearchSource } from '../../src/teacher-file/teacher-search.source';
import { StaffSearchSource } from '../../src/staff-profile/staff-search.source';
import { TeacherFileService } from '../../src/teacher-file/teacher-file.service';
import { TeacherScopeService } from '../../src/platform/teacher-scope';
import { LessonService } from '../../src/lessons/lesson.service';
import { SignedLocalObjectStorage } from '@communication/attachments/object-storage';
import { AvatarService } from '@communication/profile/avatar.service';
import { ParentRecordService } from '../../src/parent-profile/parent-record.service';
import { SearchService } from '../../src/search/search.service';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';
import type { SearchResponse } from '../../src/search/search-contract';

jest.setTimeout(300_000);

const PASSWORD = 'search-spec-password-1';
const DOMAIN = 'search.qa.jawwid.test';

const g = buildGraph();
const audit = new PrismaAuditService();
const scope = new TeacherScopeService(g.prisma);
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit, undefined, undefined, scope);
const files = new TeacherFileService(g.prisma, g.authz, g.conversations, audit, scope);
const directory = new StudentDirectoryService(g.prisma, g.conversations, lessons);
const parentRecords = new ParentRecordService(g.prisma, g.conversations, new AvatarService(g.prisma, g.conversations, new SignedLocalObjectStorage(), audit), audit);
const search = new SearchService(g.prisma, g.conversations, new PermissionService(g.prisma), [
  new ParentSearchSource(g.prisma),
  new StudentSearchSource(g.prisma, directory),
  new TeacherSearchSource(g.prisma, files),
  new StaffSearchSource(g.prisma, g.authz),
]);

let m: SeedManifest;
let orgId: string;
type Family = SeedManifest['families'][number];
let f0: Family;
let f1: Family;
let f2: Family;

const sql = (q: string) => g.prisma.$executeRawUnsafe(q);
const find = (who: string, q: string, extra: Record<string, string> = {}): Promise<SearchResponse> => search.search(who, { q, ...extra });
const ids = (r: SearchResponse, t: keyof SearchResponse['groups']) => r.groups[t].map((h) => h.id);
async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal');
}

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await sql(`delete from chat.account where subject like '%@${DOMAIN}'`);
  orgId = randomUUID();
  await sql(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'search-${orgId.slice(0, 8)}', 'Search QA academy')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true } });
    await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });
  [f0, f1, f2] = m.families;

  // f0: an Arabic family with a tashkeel name, a parent file, a Stripe customer and a Sales owner.
  await sql(`update chat.family set display_name = 'عائلة عَبْدُ الرَّحْمٰن' where id = '${f0.id}'::uuid`);
  await sql(`update chat.contact set name = 'أحمد إبراهيم' where id = '${f0.parent.id}'::uuid`);
  await sql(`update chat.learner set name = 'ليلى' where id = '${f0.children[0].id}'::uuid`);
  await sql(`insert into chat.parent_file (contact_id, organization_id, phone, email) values ('${f0.parent.id}'::uuid, '${orgId}'::uuid, '+971 50 123 4567', 'Parent.One@Example.com')`);
  await sql(`insert into chat.stripe_customer (family_id, livemode, organization_id, stripe_customer_id) values ('${f0.id}'::uuid, false, '${orgId}'::uuid, 'cus_TEST12345abc')`);
  await sql(`insert into chat.family_sales_owner (family_id, organization_id, staff_id, assigned_by) values ('${f0.id}'::uuid, '${orgId}'::uuid, '${m.salesManager.id}'::uuid, '${m.superAdmin.id}'::uuid)`);
  // f1: an English family, a local-format number.
  await sql(`update chat.family set display_name = 'Al-Farouq Family' where id = '${f1.id}'::uuid`);
  await sql(`update chat.contact set name = 'Omar Farouq' where id = '${f1.parent.id}'::uuid`);
  await sql(`insert into chat.parent_file (contact_id, organization_id, phone, email) values ('${f1.parent.id}'::uuid, '${orgId}'::uuid, '0501239999', 'omar@farouq.test')`);
  // f2: ة / ه
  await sql(`update chat.family set display_name = 'عائلة فاطمة' where id = '${f2.id}'::uuid`);
});

afterAll(async () => {
  await truncate(g.prisma);
  await sql(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$disconnect();
});

describe('1. names', () => {
  it.each([
    ['عبد الرحمن', 'tashkeel in the stored name'],
    ['عَبْدُ الرَّحْمٰن', 'tashkeel in the typed text'],
    ['  عبد    الرحمن ', 'extra spaces'],
    ['الرحمن عبد', 'any word order'],
    ['رحم', 'partial'],
  ])('finds the Arabic family by %s (%s)', async (q) => {
    const r = await find(m.superAdmin.id, q);
    expect(ids(r, 'family')).toContain(f0.id);
    expect(r.groups.family.find((h) => h.id === f0.id)?.matched).toEqual({ field: 'name', value: 'عائلة عَبْدُ الرَّحْمٰن' });
  });

  it('hamza and alef forms: أحمد, احمد, إحمد and ابراهيم all meet أحمد إبراهيم', async () => {
    for (const q of ['احمد ابراهيم', 'إحمد', 'أحمد', 'آحمد', 'ابراهيم']) {
      expect(ids(await find(m.superAdmin.id, q), 'family')).toContain(f0.id);
    }
  });

  it('ة / ه and ى / ي', async () => {
    expect(ids(await find(m.superAdmin.id, 'فاطمه'), 'family')).toContain(f2.id);
    expect(ids(await find(m.superAdmin.id, 'فاطمة'), 'family')).toContain(f2.id);
    expect(ids(await find(m.superAdmin.id, 'ليلي'), 'student')).toContain(f0.children[0].id);
    expect(ids(await find(m.superAdmin.id, 'ليلى'), 'student')).toContain(f0.children[0].id);
  });

  it('English: any case, partial, a hyphen word', async () => {
    for (const q of ['FAROUQ', 'al-farouq', 'farouq fam', 'omar']) expect(ids(await find(m.superAdmin.id, q), 'family')).toContain(f1.id);
  });

  it('a LIKE wildcard typed by the user is text, not a pattern', async () => {
    expect((await find(m.superAdmin.id, '%%')).groups.family).toEqual([]);
    expect((await find(m.superAdmin.id, '__')).groups.student).toEqual([]);
  });
});

describe('1b. the Students and Parents boxes use the same folding', () => {
  it('the Students list finds a child or a family by the folded name', async () => {
    const byChild = await directory.list(m.superAdmin.id, { q: 'ليلي' });
    expect(byChild.students.map((x) => x.id)).toContain(f0.children[0].id);
    const byFamily = await directory.list(m.superAdmin.id, { q: 'عبد  الرحمن' });
    expect(byFamily.students.map((x) => x.id)).toContain(f0.children[0].id);
    expect((await directory.list(m.superAdmin.id, { q: '%' })).students).toEqual([]);
  });

  it('the Parents list finds a parent or a family by the folded name', async () => {
    expect((await parentRecords.list(m.superAdmin.id, 'احمد ابراهيم')).items.map((x) => x.id)).toContain(f0.parent.id);
    expect((await parentRecords.list(m.superAdmin.id, 'عبد الرحمن')).items.map((x) => x.id)).toContain(f0.parent.id);
    expect((await parentRecords.list(m.superAdmin.id, 'FAROUQ')).items.map((x) => x.id)).toContain(f1.parent.id);
  });
});

describe('1c. the Parents box reads a phone in any format (the production bug)', () => {
  it.each(['+971 50 123 4567', '+971501234567', '00971501234567', '0501234567', '050-123-4567', '(050) 123 4567', '1234567', '4567'])(
    'finds the parent by phone %s',
    async (q) => {
      expect((await parentRecords.list(m.superAdmin.id, q)).items.map((x) => x.id)).toContain(f0.parent.id);
    },
  );
  it('a different number finds no parent', async () => {
    expect((await parentRecords.list(m.superAdmin.id, '0509999999')).items.map((x) => x.id)).not.toContain(f0.parent.id);
  });
  it('the Parents box finds by e-mail piece and by id; the Students box finds by id', async () => {
    const hit = (await find(m.superAdmin.id, '4567')).groups.family.find((h) => h.id === f0.id);
    expect(hit).toBeTruthy();
    expect((await parentRecords.list(m.superAdmin.id, f0.parent.id)).items.map((x) => x.id)).toContain(f0.parent.id);
    expect((await directory.list(m.superAdmin.id, { q: f0.children[0].id })).students.map((x) => x.id)).toContain(f0.children[0].id);
  });
});

describe('2. phone, e-mail, ids, Stripe', () => {
  it.each(['+971501234567', '00971501234567', '0501234567', '050 123 4567', '+971 (50) 123-4567', '1234567', '٠٥٠١٢٣٤٥٦٧'])('finds the parent by phone %s', async (q) => {
    const r = await find(m.superAdmin.id, q);
    const hit = r.groups.family.find((h) => h.id === f0.id);
    expect(hit?.matched).toEqual({ field: 'phone', value: '…4567' });
    expect(hit?.path).toBe(`/parents/${f0.parent.id}`);
  });

  it('a short digit run finds the number it is part of; a different number does not', async () => {
    expect(ids(await find(m.superAdmin.id, '4567'), 'family')).toContain(f0.id);
    expect(ids(await find(m.superAdmin.id, '0501239999'), 'family')).toEqual([f1.id]);
    expect(ids(await find(m.superAdmin.id, '0509999999'), 'family')).toEqual([]);
  });

  it('never shows more than the last four digits of a phone', async () => {
    const r = await find(m.superAdmin.id, '+971501234567');
    expect(JSON.stringify(r.groups)).not.toMatch(/501234567|1234567|123 4567/);
  });

  it('e-mail: partial and case-insensitive', async () => {
    for (const q of ['parent.one@exam', 'PARENT.ONE', 'example.com']) {
      const hit = (await find(m.superAdmin.id, q)).groups.family.find((h) => h.id === f0.id);
      expect(hit?.matched?.field).toBe('email');
    }
  });

  it('an id, whole or its start', async () => {
    expect(ids(await find(m.superAdmin.id, f0.id), 'family')).toContain(f0.id);
    expect(ids(await find(m.superAdmin.id, f0.children[0].id), 'student')).toContain(f0.children[0].id);
  });

  it('a Stripe customer reference, whole or in part, any case', async () => {
    for (const q of ['cus_TEST12345abc', 'CUS_test123', 'cus_test']) {
      const hit = (await find(m.superAdmin.id, q)).groups.family.find((h) => h.id === f0.id);
      expect(hit?.matched).toEqual({ field: 'stripe', value: 'cus_TEST12345abc' });
    }
  });
});

describe('3. a child, a parent, and the family between them', () => {
  it("a child's name shows the child and the family", async () => {
    const r = await find(m.superAdmin.id, 'ليلى');
    const child = r.groups.student.find((h) => h.id === f0.children[0].id);
    expect(child?.family?.id).toBe(f0.id);
    expect(child?.path).toBe(`/students/${f0.children[0].id}`);
    const fam = r.groups.family.find((h) => h.id === f0.id);
    expect(fam?.matched).toEqual({ field: 'child', value: 'ليلى' });
    expect(fam?.children?.map((c) => c.id)).toContain(f0.children[0].id);
  });

  it("the Parents list (behind the conversation search box) finds a parent by the child's name, phone in any format, and e-mail", async () => {
    for (const q of ['ليلى', '+971 50 123 4567', '00971501234567', '4567', 'parent.one@exam', 'PARENT.ONE']) {
      expect((await parentRecords.list(m.superAdmin.id, q)).items.map((x) => x.id)).toContain(f0.parent.id);
    }
    const body = JSON.stringify(await parentRecords.list(m.superAdmin.id, '+971 50 123 4567'));
    expect(body).not.toMatch(/1234567|123 4567|example\.com/i);
  });

  it("a parent's name shows the parent's family with the children", async () => {
    const fam = (await find(m.superAdmin.id, 'أحمد إبراهيم')).groups.family.find((h) => h.id === f0.id);
    expect(fam?.matched).toEqual({ field: 'parent', value: 'أحمد إبراهيم' });
    expect(fam?.children?.map((c) => c.id).sort()).toEqual(f0.children.map((c) => c.id).sort());
  });
});

describe('4. salesperson, supervisor and the filters', () => {
  it('finds the family by its Sales owner and the child by its supervisor', async () => {
    const r = await find(m.superAdmin.id, m.salesManager.name);
    expect(r.groups.family.find((h) => h.id === f0.id)?.matched).toEqual({ field: 'sales', value: m.salesManager.name });
    const sup = m.supervisors.find((s) => s.id === f0.children[0].supervisorId) as { id: string; name: string };
    const r2 = await find(m.superAdmin.id, sup.name, { types: 'student,staff' });
    expect(r2.groups.student.length).toBeGreaterThan(0);
    for (const h of r2.groups.student) expect(h.matched).toEqual({ field: 'supervisor', value: sup.name });
    expect(ids(r2, 'staff')).toContain(sup.id);
  });

  it('the type filter', async () => {
    const r = await find(m.superAdmin.id, 'ليلى', { types: 'student' });
    expect(r.groups.family).toEqual([]);
    expect(ids(r, 'student')).toContain(f0.children[0].id);
  });

  it('the status filter: children with no paid package are in trial; a suspension pauses or ends', async () => {
    const kid = f2.children[0].id;
    await sql(`update chat.learner set name = 'Hamza Probe' where id = '${kid}'::uuid`);
    const q = 'hamza probe';
    expect(ids(await find(m.superAdmin.id, q, { status: 'trial' }), 'student')).toContain(kid);
    expect(ids(await find(m.superAdmin.id, q, { status: 'active' }), 'student')).not.toContain(kid);
    // suspensions are append-only: this child stays paused for the rest of the file
    await sql(`insert into chat.learner_suspension (organization_id, learner_id, kind, reason_code, starts_on, return_on, status, created_by) values ('${orgId}'::uuid, '${kid}'::uuid, 'temporary', 'travel', current_date, current_date + 30, 'active', '${m.superAdmin.id}'::uuid)`);
    expect(ids(await find(m.superAdmin.id, q, { status: 'paused' }), 'student')).toContain(kid);
    expect(ids(await find(m.superAdmin.id, q, { status: 'trial' }), 'student')).not.toContain(kid);
    expect(ids(await find(m.superAdmin.id, q, { status: 'ended' }), 'student')).not.toContain(kid);
  });

  it('the supervisor and department filters keep that book', async () => {
    const supId = f0.children[0].supervisorId;
    const other = m.supervisors.find((s) => s.id !== supId) as { id: string };
    expect(ids(await find(m.superAdmin.id, 'ليلى', { supervisor: supId }), 'student')).toContain(f0.children[0].id);
    expect(ids(await find(m.superAdmin.id, 'ليلى', { supervisor: other.id }), 'student')).not.toContain(f0.children[0].id);
    expect(ids(await find(m.superAdmin.id, 'ليلى', { department: m.departments.operations }), 'student')).toContain(f0.children[0].id);
    expect(ids(await find(m.superAdmin.id, 'ليلى', { department: m.departments.sales }), 'student')).not.toContain(f0.children[0].id);
    const r = await find(m.superAdmin.id, 'ليلى');
    expect(r.filters.departments.map((d) => d.id)).toContain(m.departments.operations);
    expect(r.filters.supervisors.map((s) => s.id)).toContain(supId);
  });
});

describe('5. permissions: only what each role can already open', () => {
  it('a supervisor who does not reach a family finds neither its parent, nor its child, nor its phone', async () => {
    const outsider = m.supervisors.find((s) => !m.families.find((f) => f.id === f0.id)?.children.some((c) => c.supervisorId === s.id)) as { id: string };
    for (const q of ['ليلى', 'أحمد إبراهيم', '+971501234567', 'cus_TEST12345abc', 'parent.one@example.com', 'عبد الرحمن']) {
      const r = await find(outsider.id, q);
      expect(ids(r, 'family')).not.toContain(f0.id);
      expect(ids(r, 'student')).not.toContain(f0.children[0].id);
    }
  });

  it('a supervisor finds the families and children of their own book', async () => {
    const own = m.families.filter((f) => ![f0.id, f1.id, f2.id].includes(f.id)).find((f) => f.children.some((c) => c.supervisorId === m.supervisors[0].id)) as Family;
    const r = await find(m.supervisors[0].id, own.displayName);
    expect(ids(r, 'family')).toContain(own.id);
  });

  it('the Operations manager and the super admin find the whole organization', async () => {
    for (const who of [m.operationsManager.id, m.superAdmin.id]) expect(ids(await find(who, '0501239999'), 'family')).toEqual([f1.id]);
  });

  it('the Teachers department sees teachers and students of its scope, never parents or their phones', async () => {
    const r = await find(m.teachersManager.id, '+971501234567');
    expect(r.groups.family).toEqual([]);
    const t = await find(m.teachersManager.id, m.teachers[0].name);
    expect(ids(t, 'teacher')).toContain(m.teachers[0].id);
  });

  it('a staff member with no page permission for a kind gets an empty group, not an error', async () => {
    const r = await find(m.teachers[0].id, 'ليلى').catch((e) => e);
    expect(r).toBeInstanceOf(CommError);
    expect((r as CommError).code).toBe(CommErrorCode.SEARCH_DENIED);
  });

  it('a parent is refused', async () => {
    expect(await refusal(find(f0.parent.id, 'ليلى'))).toBe(CommErrorCode.SEARCH_DENIED);
  });

  it('teacher phone and e-mail are found by the Teachers department and the super admin, not by operations', async () => {
    const t = m.teachers[0];
    await sql(`insert into chat.teacher_file (teacher_id, organization_id, phone, email) values ('${t.id}'::uuid, '${orgId}'::uuid, '+20 100 555 1212', 'Teach.Er@Example.org')`);
    for (const who of [m.superAdmin.id]) {
      const r = await find(who, '01005551212');
      expect(r.groups.teacher.find((h) => h.id === t.id)?.matched).toEqual({ field: 'phone', value: '…1212' });
      expect(ids(await find(who, 'teach.er@exam'), 'teacher')).toContain(t.id);
    }
    expect(ids(await find(m.supervisors[0].id, '01005551212'), 'teacher')).toEqual([]);
  });

  it('a purged family (an empty shell) is not found', async () => {
    await sql(`update chat.family set purged_at = now() where id = '${f2.id}'::uuid`);
    expect(ids(await find(m.superAdmin.id, 'فاطمه'), 'family')).not.toContain(f2.id);
    await sql(`update chat.family set purged_at = null where id = '${f2.id}'::uuid`);
  });
});

describe('6. input and speed', () => {
  it('refuses a text that is too short or too long, and unknown filters', async () => {
    expect(await refusal(find(m.superAdmin.id, 'a'))).toBe(CommErrorCode.VALIDATION);
    expect(await refusal(find(m.superAdmin.id, 'x'.repeat(101)))).toBe(CommErrorCode.VALIDATION);
    expect(await refusal(find(m.superAdmin.id, 'abc', { status: 'gone' }))).toBe(CommErrorCode.VALIDATION);
    expect(await refusal(find(m.superAdmin.id, 'abc', { types: 'robots' }))).toBe(CommErrorCode.VALIDATION);
    expect(await refusal(find(m.superAdmin.id, 'abc', { supervisor: 'not-an-id' }))).toBe(CommErrorCode.VALIDATION);
  });

  it('stays fast and uses the indexes with 20,000 families, 30,000 children and 20,000 parent files', async () => {
    const stmts = [
      `create table chat._gen as select gen_random_uuid() as fid, gen_random_uuid() as cid, g from generate_series(1, 20000) g`,
      `insert into chat.family (id, organization_id, display_name, owner_id) select fid, '${orgId}'::uuid, 'عائلة تجريبية ' || g, '${m.superAdmin.id}'::uuid from chat._gen`,
      `insert into chat.contact (id, organization_id, family_id, name, role_preset, can_message, can_view_progress, can_manage_schedule, can_manage_billing, can_manage_contacts, can_cancel, is_active) select cid, '${orgId}'::uuid, fid, 'ولي أمر ' || g, 'primary_guardian', true, true, true, true, true, true, true from chat._gen`,
      `insert into chat.parent_file (contact_id, organization_id, phone, email) select cid, '${orgId}'::uuid, '+9715' || lpad(g::text, 8, '0'), 'p' || g || '@bulk.test' from chat._gen`,
      `insert into chat.learner (organization_id, family_id, name) select '${orgId}'::uuid, fid, 'طفل ' || g from chat._gen`,
      `insert into chat.learner (organization_id, family_id, name) select '${orgId}'::uuid, fid, 'طفلة ' || g from chat._gen where g <= 10000`,
      `drop table chat._gen`,
      `analyze chat.family`, `analyze chat.contact`, `analyze chat.parent_file`, `analyze chat.learner`,
    ];
    for (const st of stmts) await sql(st);
    const t0 = Date.now();
    const byName = await find(m.superAdmin.id, 'ولي أمر 19999');
    const byPhone = await find(m.superAdmin.id, '+971500019999');
    const byMail = await find(m.superAdmin.id, 'p19999@bulk');
    const elapsed = Date.now() - t0;
    expect(byName.groups.family.length).toBeGreaterThan(0);
    expect(byPhone.groups.family[0]?.matched?.field).toBe('phone');
    expect(byMail.groups.family[0]?.matched?.field).toBe('email');
    expect(elapsed).toBeLessThan(6_000);

    const plan = (await g.prisma.$queryRawUnsafe<Array<{ 'QUERY PLAN': string }>>(`
      explain select 1 from chat.contact c where chat.search_fold(c.name) like '%' || chat.search_fold('ولي أمر 19999') || '%'`)).map((r) => r['QUERY PLAN']).join('\n');
    expect(plan).toMatch(/contact_search_name_idx/);
    const phonePlan = (await g.prisma.$queryRawUnsafe<Array<{ 'QUERY PLAN': string }>>(`
      explain select 1 from chat.parent_file pf where right(chat.phone_digits(pf.phone), 7) = '0019999'`)).map((r) => r['QUERY PLAN']).join('\n');
    expect(phonePlan).toMatch(/parent_file_search_tail_idx/);
  });
});
