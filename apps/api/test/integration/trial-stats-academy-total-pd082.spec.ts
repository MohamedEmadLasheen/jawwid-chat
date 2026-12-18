/**
 * PD-82: the teachers statistics carry the academy's trial total beside each teacher's own trials (subscribed vs not).
 * A fixed past month (2026-11); synthetic people only.
 */
import { PrismaAuditService } from '@platform/audit.service';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { StatsService } from '../../src/lessons/stats.service';
import { buildGraph, seed, seedSuperAdmin, truncate, type Scenario } from './harness';

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);
const stats = new StatsService(g.prisma, g.conversations, lessons, scheduling, g.config);

let s: Scenario;
let ownerId: string;
let prospectId: string;

async function trial(teacherId: string, at: string, result: 'subscribed' | 'not_subscribed' | 'no_show') {
  const start = new Date(at);
  const l = await g.prisma.lesson.create({
    data: {
      organizationId: (await g.prisma.teacher.findUniqueOrThrow({ where: { id: teacherId } })).organizationId, kind: 'trial', prospectId, teacherId,
      startsAt: start, endsAt: new Date(start.getTime() + 30 * 60_000), createdByKind: 'staff', createdBy: ownerId,
    },
  });
  const when = new Date(start.getTime() + 3_600_000).toISOString();
  const close = result === 'no_show'
    ? g.prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'student_no_show', outcome_by_kind = 'staff', outcome_by = $1::uuid, outcome_at = $2::timestamptz where id = $3::uuid`, ownerId, when, l.id)
    : g.prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'held', outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = $2::timestamptz where id = $3::uuid`, teacherId, when, l.id);
  const steps = [close];
  if (result !== 'no_show') {
    steps.push(g.prisma.$executeRawUnsafe(
      result === 'subscribed'
        ? `insert into chat.trial_outcome (lesson_id, organization_id, result, recorded_by) select id, organization_id, 'subscribed', '${ownerId}'::uuid from chat.lesson where id = $1::uuid`
        : `insert into chat.trial_outcome (lesson_id, organization_id, result, reason_code, recorded_by) select id, organization_id, 'not_subscribed', 'price', '${ownerId}'::uuid from chat.lesson where id = $1::uuid`, l.id));
  }
  await g.prisma.$transaction(steps);
}

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => { await g.prisma.$executeRawUnsafe(`truncate chat.trial_outcome cascade`); await truncate(g.prisma); await g.prisma.$disconnect(); });
beforeEach(async () => {
  await g.prisma.$executeRawUnsafe(`truncate chat.trial_outcome cascade`);
  await truncate(g.prisma);
  s = await seed(g.prisma);
  ownerId = await seedSuperAdmin(g.prisma, 'owner_trial_stats');
  prospectId = (await g.prisma.$queryRawUnsafe<{ id: string }[]>(
    `insert into chat.trial_prospect (organization_id, display_name, created_by) values (chat.default_organization_id(), 'prospect_stats', $1::uuid) returning id::text`, ownerId))[0].id;
});

it('lists each teacher\'s trials (subscribed vs not) and the academy total of the month', async () => {
  await trial(s.teacherId, '2026-11-10T10:00:00Z', 'subscribed');
  await trial(s.teacherId, '2026-11-11T10:00:00Z', 'not_subscribed');
  await trial(s.newTeacherId, '2026-11-12T10:00:00Z', 'subscribed');
  await trial(s.newTeacherId, '2026-11-13T10:00:00Z', 'no_show');
  await trial(s.newTeacherId, '2026-10-30T10:00:00Z', 'subscribed'); // another month

  const r = await stats.teachers(ownerId, '2026-11');
  const of = (id: string) => r.teachers.find((t) => t.teacher.id === id)!.trials;
  expect(of(s.teacherId)).toMatchObject({ total: 2, subscribed: 1, notSubscribed: 1, noShow: 0 });
  expect(of(s.newTeacherId)).toMatchObject({ total: 2, subscribed: 1, noShow: 1 });
  expect(of(s.unrelatedTeacherId)).toMatchObject({ total: 0, subscribed: 0 });
  expect(r.trialsTotal).toMatchObject({ total: 4, conducted: 3, subscribed: 2, notSubscribed: 1, noShow: 1, conversionRate: 0.667 });
  // the next month has none
  expect((await stats.teachers(ownerId, '2026-12')).trialsTotal).toMatchObject({ total: 0, subscribed: 0, conversionRate: null });
});
