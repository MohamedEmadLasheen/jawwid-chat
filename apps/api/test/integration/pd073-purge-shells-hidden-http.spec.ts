/**
 * PD-73 amendment: an empty shell ("حساب محذوف") kept for a teacher's records is never listed as a child, a family or a
 * parent. Every list that enumerates the organization is read as the super admin before the purge (the family is there)
 * and after (nothing of it, and not the shell's label).
 *
 * Synthetic people only (G-20).
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import { PlatformModule } from '@platform/platform.module';
import { AuthModule } from '@platform/auth/auth.module';
import { AuthService } from '@platform/auth/auth.service';
import { hashPassword } from '@platform/auth/password';
import { CommunicationModule } from '@communication/communication.module';
import { CommErrorFilter } from '@communication/api/http-exception.filter';
import { REDIS_CLIENT } from '@communication/realtime/redis.provider';
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { AccountAdminModule } from '../../src/account-admin/account-admin.module';
import { AdminModule } from '../../src/admin/admin.module';
import { BillingModule } from '../../src/billing/billing.module';
import { OrgStructureModule } from '../../src/org/org-structure.module';
import { OccasionsModule } from '../../src/occasions/occasions.module';
import { ParentRecordModule } from '../../src/parent-profile/parent-record.module';
import { ownershipReport } from '../../src/new-students/ownership-report';
import { NewStudentsModule } from '../../src/new-students/new-students.module';
import { TeacherFileModule } from '../../src/teacher-file/teacher-file.module';
import { LessonModule } from '../../src/lessons/lesson.module';
import { backfillFamilyContactKeys } from '../../src/parent-profile/family-contact-keys';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd73-shell-http-password-1';
const DOMAIN = 'pd73shell.qa.jawwid.test';
const SLUG = 'pd73s-';
const OWNER = `owner@${DOMAIN}`;
const DELETED = 'حساب محذوف';

const g = buildGraph();
let m: SeedManifest;
let orgId: string;
let ownerStaffId: string;
let app: INestApplication;
let base: string;

const tokens = new Map<string, string>();
async function tokenFor(subject: string): Promise<string> {
  if (!tokens.has(subject)) tokens.set(subject, (await app.get(AuthService).login(subject, PASSWORD)).accessToken);
  return tokens.get(subject)!;
}
async function get(path: string) {
  const r = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${await tokenFor(OWNER)}` } });
  const text = await r.text();
  return { status: r.status, text };
}

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-73 QA academy')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: OWNER, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    ownerStaffId = (await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } })).id;
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });
  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, AccountAdminModule, NewStudentsModule, TeacherFileModule, LessonModule,
      AdminModule, BillingModule, OrgStructureModule, OccasionsModule, ParentRecordModule],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;
});

afterAll(async () => {
  const presence = app?.get<Redis>(REDIS_CLIENT);
  await app?.close();
  for (let i = 0; i < 40 && presence && presence.status !== 'end'; i++) await new Promise((r) => setTimeout(r, 50));
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});

describe('PD-73 amendment: shells are not listed', () => {
  it('a purged family with a kept lesson report is in no list of children, families or parents', async () => {
    const tag = randomUUID().slice(0, 6);
    const teacherId = m.teachers[0]!.id;
    const subject = `parent.${tag}@${DOMAIN}`;
    const account = await g.prisma.account.create({ data: { organizationId: orgId, subject, kind: 'family', status: 'active', isActive: true } });
    const family = await g.prisma.family.create({ data: { organizationId: orgId, displayName: `ShellFamily ${tag}`, ownerId: m.supervisors[0]!.id, language: 'ar' } });
    const contact = await g.prisma.contact.create({
      data: { organizationId: orgId, familyId: family.id, name: `ShellParent ${tag}`, relationship: 'parent', rolePreset: 'primary_guardian', canMessage: true, canViewProgress: true, canManageSchedule: true, canManageBilling: true, canManageContacts: true, canCancel: true, accountId: account.id, isActive: true },
    });
    await g.prisma.family.update({ where: { id: family.id }, data: { primaryContactId: contact.id } });
    const learner = await g.prisma.learner.create({ data: { organizationId: orgId, familyId: family.id, name: `ShellChild ${tag}` } });
    const lesson = randomUUID();
    const start = new Date(Date.now() - 20 * 86_400_000);
    await g.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
      await tx.$executeRawUnsafe(`update chat.learner set teacher_id = '${teacherId}' where id = '${learner.id}'`);
      await tx.$executeRawUnsafe(
        `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, outcome, outcome_by_kind, outcome_by, outcome_at, created_by_kind)
         values ('${lesson}', '${orgId}', '${learner.id}', '${teacherId}', 'regular', '${start.toISOString()}'::timestamptz, '${new Date(start.getTime() + 1_800_000).toISOString()}'::timestamptz, 'held', 'teacher', '${teacherId}', now(), 'system')`);
      await tx.$executeRawUnsafe(
        `insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, entered_by_kind, entered_by) values ('${lesson}', '${orgId}', '${teacherId}', 'a topic', 'teacher', '${teacherId}')`);
    });

    const lists = [
      '/learners?limit=100',
      '/lessons/roster',
      '/org/learners?unassigned=true',
      '/org/learners',
      '/parent-profiles?q=Shell',
      '/admin/overview',
      '/occasions/people',
      '/instalments',
    ];
    // Before: the family is in the lists that can show it at all (the parents list, the students list).
    expect((await get('/parent-profiles?q=Shell')).text).toContain(`ShellParent ${tag}`);
    expect((await get('/learners?limit=100')).text).toContain(`ShellChild ${tag}`);
    expect(JSON.stringify(await ownershipReport(g.prisma))).toContain(family.id); // unowned before: the test can see it
    const overviewBefore = JSON.parse((await get('/admin/overview')).text) as { families: number; contacts: number };

    const purged = await g.prisma.$queryRaw<Array<{ r: { deleted: boolean } }>>`select chat.account_purge(${account.id}::uuid, ${ownerStaffId}::uuid, 'shell list test') as r`;
    expect(purged[0]!.r.deleted).toBe(true);
    expect(await g.prisma.learner.count({ where: { id: learner.id, purgedAt: { not: null } } })).toBe(1); // the shell is there

    for (const path of lists) {
      const r = await get(path);
      expect({ path, status: r.status < 500 }).toEqual({ path, status: true });
      expect({ path, shown: r.text.includes(DELETED) || r.text.includes(learner.id) || r.text.includes(family.id) || r.text.includes(contact.id) }).toEqual({ path, shown: false });
    }
    // The totals no longer count the family or the parent.
    const overviewAfter = JSON.parse((await get('/admin/overview')).text) as typeof overviewBefore;
    expect(overviewAfter.families).toBe(overviewBefore.families - 1);
    expect(overviewAfter.contacts).toBe(overviewBefore.contacts - 1);
    // The ownership report (an unowned family is a task) does not count it.
    const report = await ownershipReport(g.prisma);
    expect(JSON.stringify(report)).not.toContain(family.id);
  });
});
