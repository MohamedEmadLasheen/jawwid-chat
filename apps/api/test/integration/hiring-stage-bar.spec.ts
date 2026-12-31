/**
 * The hiring-stage bar and the contract celebration over real HTTP and a real database.
 *
 *   1. A teacher walks the circle (training, probation, contract), and every move shows up on the NEXT answer of their own app.
 *   2. A skipped training, and a rejection after the account exists (bar gone, no negative wording).
 *   3. The celebration shows once for the account, on any phone; a contract from before the feature never celebrates.
 *   4. Every control of the section: main switch, each bar, the celebration, edited text, normal / important; saved on the server,
 *      audited, and the very next answer reflects it; a bad text is refused.
 *   5. Privacy: nobody else (another teacher, a parent, staff) gets anyone's stage; only the super admin touches the settings.
 *
 * Synthetic people only. Storage is an in-memory double; the mailer records instead of sending.
 */
import { randomUUID } from 'node:crypto';
import { Logger, type INestApplication } from '@nestjs/common';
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
import { TeacherFileModule } from '../../src/teacher-file/teacher-file.module';
import { LessonModule } from '../../src/lessons/lesson.module';
import { StaffAccountsModule } from '../../src/staff-accounts/staff-accounts.module';
import { HiringStageBarModule } from '../../src/hiring-stage-bar/hiring-stage-bar.module';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { FIRST_LOGIN_MAILER, type MailSender } from '../../src/account-recovery/recovery-delivery';
import { OBJECT_STORAGE } from '../../src/platform/tokens';
import type { ObjectStorage } from '../../src/communication/attachments/object-storage';
import { issueApplyToken } from '../../src/teacher-file/applications/application-form-token';
import { buildGraph, truncate } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';
process.env.APPLY_PUBLIC_URL = 'https://apply.qa.jawwid.test';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'hsb-applications-spec-password-1';
const DOMAIN = 'hsb.qa.jawwid.test';
const SLUG = 'hsb-';
const INTERNAL = 'INTERNAL-ONLY-REASON-9d2f';
const VISIBLE = 'الحفظ يحتاج إلى مراجعة';

const g = buildGraph();
let m: SeedManifest;
let orgId: string;
let app: INestApplication;
let base: string;

const mailer: MailSender & { sent: Array<{ to: string; subject: string; text: string }> } = {
  available: true,
  sent: [],
  async send(to, mail) {
    mailer.sent.push({ to, ...mail });
  },
};

/** In-memory object store. A "PUT" is a write into the map. */
const objects = new Map<string, { bytes: Buffer; mime: string }>();
const storage: ObjectStorage = {
  async authorizeUpload({ prefix, mimeType, byteSize }: { prefix: string; mimeType: string; byteSize: number }) {
    const objectKey = `${prefix}/${randomUUID()}`;
    return { objectKey, uploadUrl: `http://storage.test/${objectKey}`, method: 'PUT', headers: { 'content-type': mimeType, 'content-length': String(byteSize) }, expiresAt: new Date(Date.now() + 600_000).toISOString() };
  },
  async signedReadUrl(key: string) { return `http://storage.test/read/${key}?sig=1`; },
  async delete(key: string) { objects.delete(key); },
  async readHead(key: string, max: number) {
    const o = objects.get(key);
    return o ? { head: o.bytes.subarray(0, max), byteSize: o.bytes.length, contentType: o.mime } : null;
  },
} as unknown as ObjectStorage;

const tokens = new Map<string, string>();
async function tokenFor(subject: string): Promise<string> {
  if (!tokens.has(subject)) tokens.set(subject, (await app.get(AuthService).login(subject, PASSWORD)).accessToken);
  return tokens.get(subject)!;
}
async function http(subject: string | null, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { ...(subject ? { authorization: `Bearer ${await tokenFor(subject)}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const json = (text ? JSON.parse(text) : {}) as { error: { code?: string; message?: string; detail: Record<string, any> } } & Record<string, any>;
  return { status: r.status, code: (json.error as { code?: string } | undefined)?.code, json, text, headers: r.headers };
}

async function clearApplications() {
  await g.prisma.$executeRawUnsafe(`delete from chat.config where key like 'hiring_stage_bar.%'`);
  for (const t of ['hiring_task_submission', 'hiring_application_task', 'teacher_application_message', 'teacher_application_event', 'teacher_application_file', 'teacher_application', 'hiring_job', 'hiring_department', 'teacher_application_text', 'teacher_application_question']) {
    await g.prisma.$executeRawUnsafe(`delete from chat.${t}`);
  }
}
const oldToken = () => issueApplyToken(Date.now() - 60_000);
let seq = 0;
const mail = (l: string) => `${l}-${++seq}@${DOMAIN}`;
const goodAnswers = (over: Record<string, unknown> = {}) => ({
  name: 'منى أحمد علي', whatsapp: `+2010055${String(5000 + ++seq).padStart(5, '0')}`, email: mail('app'), country: 'مصر', age: 28, subject: 'math', laptop: true, gulf_experience_years: 2, interactive_tools: 'سبورة تفاعلية وألعاب',
  qualification: 'بكالوريوس تربية', experience_years: 4, taught_children: true, taught_online: false, dialect: 'khaliji',
  video: { uploadIds: [], links: ['https://youtu.be/example'] }, work_type: 'part_time', availability: 'مساءً بتوقيت القاهرة', ...over,
});
async function apply(over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  return http(null, 'POST', '/apply', { formToken: oldToken(), website: '', answers: goodAnswers(over), ...extra });
}
const manager = () => m.teachersManager.subject;
const member = () => m.teacherSupervisors[0]!.subject;
const interview = (hours = 48) => ({ interviewAt: new Date(Date.now() + hours * 3_600_000).toISOString(), timeZone: 'Asia/Riyadh', meetingLink: 'https://meet.qa.jawwid.test/room1' });
const idOf = async (token: string) => (await g.prisma.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM chat.teacher_application WHERE token = ${token}`)[0]!.id;

beforeAll(async () => {
  await g.prisma.$connect();
  await clearApplications();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'Hiring stage bar QA academy')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
  });
  process.env.APPLY_ORGANIZATION_ID = orgId;
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });

  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({ imports: [PlatformModule, AuthModule, CommunicationModule, TeacherFileModule, LessonModule, StaffAccountsModule, HiringStageBarModule] })
    .overrideProvider(FIRST_LOGIN_MAILER).useValue(mailer)
    .overrideProvider(OBJECT_STORAGE).useValue(storage)
    .compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;
  Logger.overrideLogger(false);
});

afterAll(async () => {
  const presence = app?.get<Redis>(REDIS_CLIENT);
  await app?.close();
  for (let i = 0; i < 40 && presence && presence.status !== 'end'; i++) await new Promise((r) => setTimeout(r, 50));
  await clearApplications();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
  await g.prisma.$disconnect();
  delete process.env.APPLY_ORGANIZATION_ID;
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL; else process.env.REDIS_URL = inheritedRedisUrl;
});


const owner = () => m.superAdmin.subject;
const TEACHER_PASSWORD = 'new-teacher-pass-1';
const settingsOf = async () => (await http(owner(), 'GET', '/hiring-stage/settings')).json.settings;

/** A real application, moved to `training` (or straight to `probation`) by the Teachers manager: the account is created by the real flow. */
async function hireTo(stage: 'training' | 'probation', label: string) {
  const email = mail(label);
  const sub = await apply({ email });
  const id = await idOf(sub.json.trackingToken);
  const A = (path: string) => `/teacher-applications/${id}${path}`;
  expect((await http(member(), 'POST', A('/stage'), { to: 'first_interview', ...interview(72) })).status).toBe(201);
  const moved = await http(manager(), 'POST', A('/stage'), { to: stage });
  expect(moved.status).toBe(201);
  expect((await http(null, 'POST', '/auth/password-reset', { username: email, code: moved.json.account.firstLogin.code, password: TEACHER_PASSWORD })).status).toBe(200);
  const token = (await app.get(AuthService).login(email, TEACHER_PASSWORD)).accessToken;
  return { email, id, A, teacherId: moved.json.teacherId as string, token };
}
async function mine(token: string) {
  const r = await fetch(`${base}/hiring-stage/me`, { headers: { authorization: `Bearer ${token}` } });
  expect(r.status).toBe(200);
  return (await r.json()) as { bar: null | { stage: string; type: string; textAr: string; textEn: string }; celebration: null | { titleAr: string; titleEn: string } };
}
async function celebrationSeen(token: string) {
  const r = await fetch(`${base}/hiring-stage/me/celebration-seen`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
  expect(r.status).toBe(201);
}
const DEFAULT_SETTINGS = () => settingsOf();

describe('1. a teacher walks the circle', () => {
  it('nothing before the account exists; training, probation, then the contract: bar, bar, celebration once', async () => {
    const email = mail('walk');
    const sub = await apply({ email });
    const id = await idOf(sub.json.trackingToken);
    const A = (p: string) => `/teacher-applications/${id}${p}`;
    expect((await http(member(), 'POST', A('/stage'), { to: 'first_interview', ...interview(72) })).status).toBe(201);

    const tr = await http(manager(), 'POST', A('/stage'), { to: 'training' });
    expect(tr.status).toBe(201);
    await http(null, 'POST', '/auth/password-reset', { username: email, code: tr.json.account.firstLogin.code, password: TEACHER_PASSWORD });
    const token = (await app.get(AuthService).login(email, TEACHER_PASSWORD)).accessToken;

    // training: the calm bar, in the original words, closable
    expect(await mine(token)).toEqual({ bar: { stage: 'training', type: 'normal', textAr: 'أنت الآن في فترة التدريب', textEn: 'You are now in your training period' }, celebration: null });

    // staff move the stage: the next answer changes by itself
    expect((await http(member(), 'POST', A('/stage'), { to: 'probation' })).status).toBe(201);
    expect(await mine(token)).toEqual({ bar: { stage: 'probation', type: 'normal', textAr: 'أنت الآن في فترة الاختبار', textEn: 'You are now in your probation period' }, celebration: null });

    // the contract: the bar is gone, the celebration is there ...
    expect((await http(manager(), 'POST', A('/stage'), { to: 'contract' })).status).toBe(201);
    const done = await mine(token);
    expect(done.bar).toBeNull();
    expect(done.celebration).toEqual({ titleAr: 'مبارك انضمامك لأسرة جَوِّد', titleEn: 'Congratulations on joining the Jawwid family' });
    // ... on every phone, until the button is pressed on one of them
    expect(await mine(token)).toEqual(done);
    await celebrationSeen(token);
    expect(await mine(token)).toEqual({ bar: null, celebration: null });
    await celebrationSeen(token); // pressing again changes nothing
    expect(await mine(token)).toEqual({ bar: null, celebration: null });
    // a fresh sign-in (another phone) does not bring it back
    const again = (await app.get(AuthService).login(email, TEACHER_PASSWORD)).accessToken;
    expect(await mine(again)).toEqual({ bar: null, celebration: null });
  });

  it('a skipped training goes straight to the probation bar', async () => {
    const t = await hireTo('probation', 'skip');
    expect((await mine(t.token)).bar?.stage).toBe('probation');
  });

  it('a rejection after the account exists: the bar disappears, the account stays when asked to, and nothing negative is in the answer', async () => {
    const t = await hireTo('training', 'reject');
    expect((await mine(t.token)).bar?.stage).toBe('training');
    const rej = await http(manager(), 'POST', t.A('/stage'), { to: 'rejected', visibleReason: 'الحفظ يحتاج إلى مراجعة', internalReason: 'INTERNAL-ONLY', disableAccount: false });
    expect(rej.status).toBe(201);
    const after = await mine(t.token);
    expect(after).toEqual({ bar: null, celebration: null });
    expect(JSON.stringify(after)).not.toMatch(/رفض|لم يتم|reject|INTERNAL|مراجعة/i);
  });

  it('an account with no application sees nothing, and so does a teacher hired before the feature (a contract older than the feature)', async () => {
    const plain = (await app.get(AuthService).login(m.teachers[0]!.subject, PASSWORD)).accessToken;
    expect(await mine(plain)).toEqual({ bar: null, celebration: null });

    const t = await hireTo('probation', 'old');
    expect((await http(manager(), 'POST', t.A('/stage'), { to: 'contract' })).status).toBe(201);
    expect((await mine(t.token)).celebration).not.toBeNull();
    // the contract was done long before the feature existed: never celebrates, whatever the switches say
    await g.prisma.$executeRaw`UPDATE chat.teacher_application SET contract_at = '2026-12-20T10:00:00Z' WHERE id = ${t.id}::uuid`;
    expect(await mine(t.token)).toEqual({ bar: null, celebration: null });
  });
});

describe('2. management controls', () => {
  it('reads the original settings, and only the super admin may read or save', async () => {
    const r = await http(owner(), 'GET', '/hiring-stage/settings');
    expect(r.status).toBe(200);
    expect(r.json.settings.master).toBe(true);
    expect(r.json.settings).toEqual(r.json.defaults);
    for (const who of [manager(), member(), m.operationsManager.subject, m.teachers[0]!.subject, m.families[0]!.parent.subject]) {
      expect([who, (await http(who, 'GET', '/hiring-stage/settings')).status]).toEqual([who, 403]);
      expect([who, (await http(who, 'PUT', '/hiring-stage/settings', r.json.settings)).status]).toEqual([who, 403]);
    }
    expect((await http(null, 'GET', '/hiring-stage/settings')).status).toBe(401);
  });

  it('main switch, each bar, edited text, normal / important: each saved on the server and shown by the very next answer; every save is audited', async () => {
    const t = await hireTo('training', 'controls');
    const original = await settingsOf();
    const put = async (edit: (s: any) => void) => {
      const s = structuredClone(await settingsOf());
      edit(s);
      return http(owner(), 'PUT', '/hiring-stage/settings', s);
    };
    const auditCount = async () => (await g.prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.audit_log WHERE action = 'hiring_stage_bar.saved'`)[0]!.n;
    const before = await auditCount();

    // the main switch: off removes the bar from the open app; on brings it back
    expect((await put((s) => { s.master = false; })).status).toBe(200);
    expect((await mine(t.token)).bar).toBeNull();
    expect((await put((s) => { s.master = true; })).status).toBe(200);
    expect((await mine(t.token)).bar?.stage).toBe('training');

    // the training bar off, the probation bar untouched
    expect((await put((s) => { s.teacher.training.enabled = false; })).status).toBe(200);
    expect((await mine(t.token)).bar).toBeNull();
    expect((await http(member(), 'POST', t.A('/stage'), { to: 'probation' })).status).toBe(201);
    expect((await mine(t.token)).bar?.stage).toBe('probation');
    expect((await put((s) => { s.teacher.training.enabled = true; })).status).toBe(200);

    // employees are controlled separately: switching their bars off changes nothing for a teacher
    expect((await put((s) => { s.employee.probation.enabled = false; })).status).toBe(200);
    expect((await mine(t.token)).bar?.stage).toBe('probation');

    // edited text and "important"
    expect((await put((s) => { s.teacher.probation.textAr = 'مرحبًا في فترة الاختبار'; s.teacher.probation.textEn = 'Welcome to probation'; s.teacher.probation.type = 'important'; })).status).toBe(200);
    expect((await mine(t.token)).bar).toEqual({ stage: 'probation', type: 'important', textAr: 'مرحبًا في فترة الاختبار', textEn: 'Welcome to probation' });

    // hiding a bar changes only what the app shows: the real stage and the history are untouched
    expect((await put((s) => { s.master = false; })).status).toBe(200);
    const real = await g.prisma.$queryRaw<Array<{ stage: string }>>`SELECT stage FROM chat.teacher_application WHERE id = ${t.id}::uuid`;
    expect(real[0]!.stage).toBe('probation');
    expect((await http(null, 'GET', `/apply/status/${(await g.prisma.$queryRaw<Array<{ token: string }>>`SELECT token FROM chat.teacher_application WHERE id = ${t.id}::uuid`)[0]!.token}`)).json.stage).toBe('probation');

    // the celebration has its own switch: off, then the contract shows nothing; the bar switch does not govern it
    expect((await put((s) => { s.teacher.celebration.enabled = false; })).status).toBe(200);
    expect((await http(manager(), 'POST', t.A('/stage'), { to: 'contract' })).status).toBe(201);
    expect(await mine(t.token)).toEqual({ bar: null, celebration: null });
    // turned back on later: the contract is recent and the person never saw it, so it shows; an old one would not (section 1)
    expect((await put((s) => { s.teacher.celebration.enabled = true; s.teacher.celebration.titleAr = 'أهلًا بك في أسرة جَوِّد'; })).status).toBe(200);
    expect((await mine(t.token)).celebration?.titleAr).toBe('أهلًا بك في أسرة جَوِّد');

    // who changed what, and when
    expect(await auditCount()).toBeGreaterThanOrEqual(before + 8);
    const last = (await g.prisma.$queryRaw<Array<{ actor_id: string; created_at: Date }>>`SELECT actor_id::text AS actor_id, at AS created_at FROM chat.audit_log WHERE action = 'hiring_stage_bar.saved' ORDER BY at DESC LIMIT 1`)[0]!;
    expect(last.actor_id).toBe(m.superAdmin.id);
    expect(last.created_at).toBeInstanceOf(Date);

    // restore the original text: saving the defaults returns every phone to them
    expect((await http(owner(), 'PUT', '/hiring-stage/settings', original)).status).toBe(200);
    expect(await settingsOf()).toEqual(original);
  });

  it('a malformed or misspelt text is refused and nothing changes', async () => {
    const s = structuredClone(await settingsOf());
    const before = JSON.stringify(s);
    for (const edit of [
      (x: any) => { x.teacher.training.textAr = 'أنت في جويد'; },
      (x: any) => { x.teacher.training.textAr = ''; },
      (x: any) => { x.teacher.training.type = 'urgent'; },
      (x: any) => { x.master = 'no'; },
      (x: any) => { delete x.employee; },
    ]) {
      const bad = structuredClone(s);
      edit(bad);
      const r = await http(owner(), 'PUT', '/hiring-stage/settings', bad);
      expect([r.status, r.code]).toEqual([400, 'COMM.HIRING_STAGE_INVALID']);
    }
    expect(JSON.stringify(await settingsOf())).toBe(before);
  });
});

describe('3. privacy: only the account\'s owner gets their stage', () => {
  it('another teacher, a parent, a supervisor, a manager and the owner each get nothing, even while a teacher is in training', async () => {
    const t = await hireTo('training', 'priv');
    expect((await mine(t.token)).bar?.stage).toBe('training');
    for (const who of [m.teachers[1]!.subject, m.families[0]!.parent.subject, m.supervisors[0]!.subject, manager(), m.operationsManager.subject, owner()]) {
      const token = (await app.get(AuthService).login(who, PASSWORD)).accessToken;
      expect([who, JSON.stringify(await mine(token))]).toEqual([who, JSON.stringify({ bar: null, celebration: null })]);
    }
    // no route names a person: a query or body cannot pick someone else's stage
    const spoof = await fetch(`${base}/hiring-stage/me?teacherId=${t.teacherId}&id=${t.teacherId}`, { headers: { authorization: `Bearer ${(await app.get(AuthService).login(m.teachers[1]!.subject, PASSWORD)).accessToken}` } });
    expect(await spoof.json()).toEqual({ bar: null, celebration: null });
    expect((await fetch(`${base}/hiring-stage/me`)).status).toBe(401);
    // another teacher pressing the button never records the first teacher's celebration
    const other = (await app.get(AuthService).login(m.teachers[1]!.subject, PASSWORD)).accessToken;
    await celebrationSeen(other);
    expect((await g.prisma.config.findMany({ where: { key: `hiring_stage_bar.seen.${t.teacherId}` } })).length).toBe(0);
  });

  it('the existing management pages for applicants are untouched: the tracking page and the staff detail say what they said before', async () => {
    const t = await hireTo('probation', 'pages');
    const detail = await http(manager(), 'GET', t.A(''));
    expect(detail.status).toBe(200);
    expect(detail.json.stage).toBe('probation');
    expect(detail.json.hasAccount).toBe(true);
  });
});

/** PD-101: an employee who applied through the hiring form gets a stage bar once their account is made FROM the application. */
describe('6. employees from the hiring form', () => {
  let jobRef = '';
  const newApplication = async (label: string, stage: string, fixedEmail?: string) => {
    if (!jobRef) {
      await g.prisma.$executeRaw`INSERT INTO chat.hiring_department (organization_id, key, label_ar) VALUES (${orgId}::uuid, 'ops', 'التشغيل') ON CONFLICT DO NOTHING`;
      jobRef = (await g.prisma.$queryRaw<Array<{ id: string }>>`INSERT INTO chat.hiring_job (organization_id, slug, department_key, level, title_ar, is_open) VALUES (${orgId}::uuid, 'ops-coordinator', 'ops', 'employee', 'منسق تشغيل', true) RETURNING id::text AS id`)[0]!.id;
    }
    const email = fixedEmail ?? mail(label);
    const id = (await g.prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO chat.teacher_application (organization_id, token, name, email, whatsapp, circle, job_id, stage, contract_at)
      VALUES (${orgId}::uuid, ${randomUUID()}, 'سلمى يوسف', ${email}, '+201005550000', 'hiring', ${jobRef}::uuid, ${stage}, ${stage === 'contract' ? new Date() : null})
      RETURNING id::text AS id`)[0]!.id;
    return { id, email };
  };
  const createFrom = (applicationId: string, over: Record<string, unknown> = {}) =>
    http(owner(), 'POST', '/admin/staff-accounts', { applicationId, name: 'سلمى يوسف', email: 'ignored@example.com', tier: 'specialist', roleIds: [], reason: 'تعيين موظفة جديدة من الاستمارة', ...over });
  const staffToken = async (email: string, code: string) => {
    expect((await http(null, 'POST', '/auth/password-reset', { username: email, code, password: TEACHER_PASSWORD })).status).toBe(200);
    return (await app.get(AuthService).login(email, TEACHER_PASSWORD)).accessToken;
  };
  const move = (id: string, stage: string) => g.prisma.$executeRaw`UPDATE chat.teacher_application SET stage = ${stage}, stage_entered_at = now(), contract_at = ${stage === 'contract' ? new Date() : null} WHERE id = ${id}::uuid`;

  it('the account is made with the e-mail of the form and linked; training, probation, contract: bar, bar, celebration once; rejection: nothing', async () => {
    const { id, email } = await newApplication('emp', 'training');
    const r = await createFrom(id);
    expect(r.status).toBe(201);
    expect(r.json.signIn).toBe(email); // the e-mail typed on the form, not the one in the body
    expect((await g.prisma.$queryRaw<Array<{ staff_id: string | null }>>`SELECT staff_id::text FROM chat.teacher_application WHERE id = ${id}::uuid`)[0]!.staff_id).toBe(r.json.account.staffId);
    const token = await staffToken(email, r.json.firstLogin.code);

    expect((await mine(token)).bar).toMatchObject({ stage: 'training', textAr: 'أنت الآن في فترة التدريب' });
    await move(id, 'probation');
    expect((await mine(token)).bar).toMatchObject({ stage: 'probation', textAr: 'أنت الآن في فترة الاختبار' });
    await move(id, 'contract');
    const done = await mine(token);
    expect(done.bar).toBeNull();
    expect(done.celebration?.titleAr).toBe('مبارك انضمامك لأسرة جَوِّد');
    await celebrationSeen(token);
    expect(await mine(token)).toEqual({ bar: null, celebration: null });
    await move(id, 'rejected');
    expect(await mine(token)).toEqual({ bar: null, celebration: null });
  });

  it('employee settings are separate from teacher settings', async () => {
    const { id, email } = await newApplication('empsw', 'probation');
    const r = await createFrom(id);
    const token = await staffToken(email, r.json.firstLogin.code);
    const s = structuredClone(await settingsOf());
    s.employee.probation.enabled = false;
    expect((await http(owner(), 'PUT', '/hiring-stage/settings', s)).status).toBe(200);
    expect((await mine(token)).bar).toBeNull();
    s.employee.probation.enabled = true;
    expect((await http(owner(), 'PUT', '/hiring-stage/settings', s)).status).toBe(200);
    expect((await mine(token)).bar?.stage).toBe('probation');
  });

  it('an existing employee and an existing teacher with no application see nothing; so does an account made without choosing an application', async () => {
    for (const who of [m.operationsManager.subject, member(), m.teachers[0]!.subject]) {
      const t = (await app.get(AuthService).login(who, PASSWORD)).accessToken;
      expect([who, await mine(t)]).toEqual([who, { bar: null, celebration: null }]);
    }
    const plain = await http(owner(), 'POST', '/admin/staff-accounts', { name: 'موظف قديم', email: mail('old'), tier: 'specialist', roleIds: [], reason: 'نقل موظف قديم إلى التطبيق' });
    expect(plain.status).toBe(201);
    const t = await staffToken(plain.json.signIn, plain.json.firstLogin.code);
    expect(await mine(t)).toEqual({ bar: null, celebration: null });
  });

  it('refused: an e-mail that already signs in (shown, never linked silently), a second account for one application, a stage too early, another kind of application', async () => {
    const taken = await newApplication('taken', 'training', m.operationsManager.subject);
    const dup = await createFrom(taken.id);
    expect(dup.status).toBe(409);
    expect((await g.prisma.$queryRaw<Array<{ staff_id: string | null }>>`SELECT staff_id::text FROM chat.teacher_application WHERE id = ${taken.id}::uuid`)[0]!.staff_id).toBeNull();

    const once = await newApplication('once', 'training');
    expect((await createFrom(once.id)).status).toBe(201);
    expect((await createFrom(once.id)).status).toBe(409);

    const early = await newApplication('early', 'first_interview');
    expect((await createFrom(early.id)).status).toBe(400);
    const rejected = await newApplication('rej', 'rejected');
    expect((await createFrom(rejected.id)).status).toBe(400);

    const teacherApp = await apply({ email: mail('tch') });
    const tid = await idOf(teacherApp.json.trackingToken);
    expect((await createFrom(tid)).status).toBe(400);
  });

  it('nobody else gets the employee\'s stage: the answer is for the caller only, whatever the request says', async () => {
    const { id, email } = await newApplication('priv', 'training');
    const r = await createFrom(id);
    const owned = await staffToken(email, r.json.firstLogin.code);
    expect((await mine(owned)).bar?.stage).toBe('training');
    const other = (await app.get(AuthService).login(m.operationsManager.subject, PASSWORD)).accessToken;
    const spoof = await fetch(`${base}/hiring-stage/me?staffId=${r.json.account.staffId}&applicationId=${id}`, { headers: { authorization: `Bearer ${other}` } });
    expect(await spoof.json()).toEqual({ bar: null, celebration: null });
  });

  describe('the move into training makes the account in the same step', () => {
    const accountBody = (over: Record<string, unknown> = {}) => ({ tier: 'specialist', roleIds: [], reason: 'تعيين موظفة جديدة', ...over });
    const stageOf = async (id: string) => (await g.prisma.$queryRaw<Array<{ stage: string; staff_id: string | null }>>`SELECT stage, staff_id::text FROM chat.teacher_application WHERE id = ${id}::uuid`)[0]!;

    it('training with the role chosen: stage, account and link are made together, the bar follows, probation needs nothing more', async () => {
      const { id, email } = await newApplication('mv', 'second_interview');
      const r = await http(owner(), 'POST', `/hiring-applications/${id}/stage`, { to: 'training', account: accountBody(), sendEmail: false });
      expect(r.status).toBe(201);
      expect(r.json.account.signIn).toBe(email);
      expect(await stageOf(id)).toEqual({ stage: 'training', staff_id: r.json.account.account.staffId });
      const token = await staffToken(email, r.json.account.firstLogin.code);
      expect((await mine(token)).bar?.stage).toBe('training');
      expect((await http(owner(), 'POST', `/hiring-applications/${id}/stage`, { to: 'management_meeting', sendEmail: false })).status).toBe(201);
      const p = await http(owner(), 'POST', `/hiring-applications/${id}/stage`, { to: 'probation', sendEmail: false });
      expect(p.status).toBe(201);
      expect(p.json.account).toBeNull(); // already has one
      expect((await mine(token)).bar?.stage).toBe('probation');
    });

    it('skipping training: the move straight to probation makes the account too', async () => {
      const { id, email } = await newApplication('skip', 'management_meeting');
      const r = await http(owner(), 'POST', `/hiring-applications/${id}/stage`, { to: 'probation', account: accountBody(), sendEmail: false });
      expect(r.status).toBe(201);
      const token = await staffToken(email, r.json.account.firstLogin.code);
      expect((await mine(token)).bar?.stage).toBe('probation');
    });

    it('an e-mail that already signs in refuses the whole move: the stage does not change and nothing is left behind', async () => {
      const { id } = await newApplication('dupmv', 'second_interview', manager());
      const staffBefore = (await g.prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.staff`)[0]!.n;
      const r = await http(owner(), 'POST', `/hiring-applications/${id}/stage`, { to: 'training', account: accountBody(), sendEmail: false });
      expect(r.status).toBe(409);
      expect(await stageOf(id)).toEqual({ stage: 'second_interview', staff_id: null });
      expect((await g.prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.staff`)[0]!.n).toBe(staffBefore);
    });

    it('a move without an account still works as before (the application waits for someone to make one), and a later button makes it', async () => {
      const { id, email } = await newApplication('late', 'second_interview');
      const r = await http(owner(), 'POST', `/hiring-applications/${id}/stage`, { to: 'training', sendEmail: false });
      expect(r.status).toBe(201);
      expect(r.json.account).toBeNull();
      expect((await stageOf(id)).staff_id).toBeNull();
      const late = await createFrom(id);
      expect(late.status).toBe(201);
      expect((await mine(await staffToken(email, late.json.firstLogin.code))).bar?.stage).toBe('training');
    });

    it('the rights are not widened: a person who may not make accounts cannot send one with the move; a bad role or tier refuses the move', async () => {
      const a = await newApplication('rights', 'second_interview');
      const bySupervisor = await http(member(), 'POST', `/hiring-applications/${a.id}/stage`, { to: 'training', account: accountBody(), sendEmail: false });
      expect([401, 403]).toContain(bySupervisor.status);
      expect((await stageOf(a.id)).stage).toBe('second_interview');
      const badTier = await http(owner(), 'POST', `/hiring-applications/${a.id}/stage`, { to: 'training', account: accountBody({ tier: 'super_admin' }), sendEmail: false });
      expect(badTier.status).toBe(400);
      const badRole = await http(owner(), 'POST', `/hiring-applications/${a.id}/stage`, { to: 'training', account: accountBody({ roleIds: [randomUUID()] }), sendEmail: false });
      expect(badRole.status).toBeGreaterThanOrEqual(400);
      expect(await stageOf(a.id)).toEqual({ stage: 'second_interview', staff_id: null });
    });
  });
});
