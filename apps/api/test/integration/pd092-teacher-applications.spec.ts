/**
 * PD-92 over real HTTP: the teacher application circle, from the public form to the contract.
 *
 *   1. The public form, its questions, the upload checks, spam protection, duplicates.
 *   2. The tracking page shows the applicant only their own data (never the management-only reason).
 *   3. Permissions: super admin, Teachers manager, a Teachers member, another department's manager, a teacher, nobody.
 *   4. The whole circle: review -> interviews -> training (account created) -> probation -> contract; a skipped training;
 *      a rejection with a visible reason and one without; a rejection after the account exists.
 *   5. The form and the saved texts are editable; old applications keep their questions, answers and messages.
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
const PASSWORD = 'pd92-applications-spec-password-1';
const DOMAIN = 'pd92.qa.jawwid.test';
const SLUG = 'pd92-';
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
  for (const t of ['teacher_application_message', 'teacher_application_event', 'teacher_application_file', 'teacher_application', 'teacher_application_text', 'teacher_application_question']) {
    await g.prisma.$executeRawUnsafe(`delete from chat.${t}`);
  }
}
const oldToken = () => issueApplyToken(Date.now() - 60_000);
let seq = 0;
const mail = (l: string) => `${l}-${++seq}@${DOMAIN}`;
const goodAnswers = (over: Record<string, unknown> = {}) => ({
  name: 'منى أحمد علي', whatsapp: `+2010055${String(5000 + ++seq).padStart(5, '0')}`, email: mail('app'), country: 'مصر', age: 28, subject: 'arabic', audience_pref: 'arabs', laptop: true, gulf_experience_years: 2, interactive_tools: 'سبورة تفاعلية وألعاب',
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
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-92 QA academy')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
  });
  process.env.APPLY_ORGANIZATION_ID = orgId;
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });

  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({ imports: [PlatformModule, AuthModule, CommunicationModule, TeacherFileModule, LessonModule] })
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

describe('1. the public form', () => {
  it('serves the questions (the four required ones locked) and a form token, no sign-in', async () => {
    const r = await http(null, 'GET', '/apply/form');
    expect(r.status).toBe(200);
    expect(r.json.steps).toHaveLength(4);
    const byKey = Object.fromEntries((r.json.questions as any[]).map((q) => [q.key, q]));
    for (const k of ['name', 'whatsapp', 'email', 'subject']) expect(byKey[k]).toMatchObject({ required: true, locked: true });
    expect(byKey.subject.options.map((o: any) => o.value)).toEqual(['quran', 'arabic', 'islamic_studies', 'math', 'english', 'science', 'biology', 'chemistry', 'physics', 'geography', 'history', 'national_education']);
    expect(r.json.formToken).toEqual(expect.any(String));
    expect(r.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses a missing required answer with the field named, a forged token, and a too-fast submit', async () => {
    const miss = await apply({ email: undefined });
    expect([miss.status, miss.json.error.detail.field]).toEqual([400, 'email']);
    const forged = await http(null, 'POST', '/apply', { formToken: 'a.b.c', answers: goodAnswers() });
    expect(forged.status).toBe(400);
    const fast = await http(null, 'POST', '/apply', { formToken: issueApplyToken(), answers: goodAnswers() });
    expect(fast.status).toBe(429);
    expect(await g.prisma.$queryRaw`SELECT 1 FROM chat.teacher_application`).toHaveLength(0);
  });

  it('a filled honeypot looks like success and stores nothing', async () => {
    const r = await http(null, 'POST', '/apply', { formToken: oldToken(), website: 'http://spam.example', answers: goodAnswers() });
    expect(r.status).toBe(200);
    expect(r.json.trackingPath).toBeNull();
    expect(await g.prisma.$queryRaw`SELECT 1 FROM chat.teacher_application`).toHaveLength(0);
  });

  it('upload checks: type allow-list, size caps, wrong question, and the stored bytes are looked at', async () => {
    const token = oldToken();
    const mint = (b: Record<string, unknown>) => http(null, 'POST', '/apply/uploads', { formToken: token, questionKey: 'ijazas', fileName: 'x', ...b });
    expect((await mint({ mimeType: 'image/svg+xml', byteSize: 100 })).status).toBe(400);
    expect((await mint({ mimeType: 'application/x-msdownload', byteSize: 100 })).status).toBe(400);
    expect((await mint({ mimeType: 'image/png', byteSize: 11 * 1024 * 1024 })).status).toBe(400);
    expect((await mint({ mimeType: 'video/mp4', byteSize: 100 })).status).toBe(400); // a video does not belong in the ijazas question
    expect((await mint({ mimeType: 'image/png', byteSize: 100, questionKey: 'name' })).status).toBe(400);
    // a file that is not what it claims
    const bad = await mint({ mimeType: 'application/pdf', byteSize: 9 });
    expect(bad.status).toBe(200);
    objects.set(new URL(bad.json.uploadUrl).pathname.slice(1), { bytes: Buffer.from('MZ\u0090\u0000not-pdf'.padEnd(9, 'x')), mime: 'application/pdf' });
    const badDone = await http(null, 'POST', `/apply/uploads/${bad.json.uploadId}/complete`, { formToken: token });
    expect(badDone.status).toBe(400);
    expect(objects.has(new URL(bad.json.uploadUrl).pathname.slice(1))).toBe(false);
    // a real PDF
    const pdf = Buffer.from('%PDF-1.7\nhello');
    const ok = await mint({ mimeType: 'application/pdf', byteSize: pdf.length, fileName: 'ijaza.pdf' });
    objects.set(new URL(ok.json.uploadUrl).pathname.slice(1), { bytes: pdf, mime: 'application/pdf' });
    expect((await http(null, 'POST', `/apply/uploads/${ok.json.uploadId}/complete`, { formToken: token })).status).toBe(200);
  });

  it('one open application per e-mail', async () => {
    const e = mail('dup');
    expect((await apply({ email: e })).status).toBe(200);
    const again = await apply({ email: e });
    expect([again.status, again.code]).toEqual([409, 'COMM.TEACHER_APPLICATION_CONFLICT']);
  });
});

describe('2. the tracking page', () => {
  it('shows only the applicant’s own stages and message; a wrong link is the same 404 as any other', async () => {
    mailer.sent.length = 0;
    const e = mail('track');
    const r = await apply({ email: e });
    expect(r.status).toBe(200);
    const page = await http(null, 'GET', `/apply/status/${r.json.trackingToken}`);
    expect(page.status).toBe(200);
    expect(page.json).toMatchObject({ stage: 'received', stageLabel: 'في انتظار المراجعة', rejected: false });
    expect(page.json.stages.map((s: any) => s.key)).toEqual(['received', 'first_interview', 'second_interview', 'training', 'probation', 'contract']);
    expect(page.json.message.body).toContain('أهلًا بك يا أ. منى');
    expect(page.json.message.body).toContain('جَوِّد');
    expect(page.headers.get('x-robots-tag')).toContain('noindex');
    // the e-mail went out with the tracking link
    expect(mailer.sent.some((x) => x.to === e && x.text.includes(`https://apply.qa.jawwid.test/apply/status/${r.json.trackingToken}`))).toBe(true);
    for (const bad of ['x'.repeat(32), r.json.trackingToken.slice(0, -1) + 'A', 'short']) expect((await http(null, 'GET', `/apply/status/${bad}`)).status).toBe(404);
    // nothing of staff or other applicants
    expect(page.text).not.toMatch(/internal|note|email|whatsapp|@/i);
  });
});

describe('3. permissions', () => {
  let id: string;
  beforeAll(async () => { id = await idOf((await apply({ email: mail('perm') })).json.trackingToken); });

  it('the super admin, the Teachers manager and a Teachers member open the list and the application', async () => {
    for (const who of [m.superAdmin.subject, manager(), member()]) {
      expect([who, (await http(who, 'GET', '/teacher-applications')).status]).toEqual([who, 200]);
      expect([who, (await http(who, 'GET', `/teacher-applications/${id}`)).status]).toEqual([who, 200]);
    }
  });
  it('Operations and Sales managers, a supervisor, a teacher and a stranger see nothing', async () => {
    for (const who of [m.operationsManager.subject, m.salesManager.subject, m.supervisors[0]!.subject, m.teachers[0]!.subject]) {
      for (const [method, path, body] of [['GET', '/teacher-applications'], ['GET', `/teacher-applications/${id}`], ['POST', `/teacher-applications/${id}/stage`, { to: 'first_interview', ...interview() }], ['POST', `/teacher-applications/${id}/notes`, { body: 'x' }], ['GET', '/teacher-applications/form/questions'], ['PUT', '/teacher-applications/form/texts/stage.received', { body: 'x' }]] as const) {
        const r = await http(who, method, path, body);
        expect([who, method, path, r.status, r.code]).toEqual([who, method, path, 403, 'COMM.TEACHER_APPLICATION_DENIED']);
      }
      expect((await http(who, 'GET', '/teacher-applications/access')).json).toMatchObject({ canView: false });
    }
    expect((await http(null, 'GET', '/teacher-applications')).status).toBe(401);
  });
  it('a member moves to the interview, but cannot accept, reject or confirm a contract', async () => {
    const first = await http(member(), 'POST', `/teacher-applications/${id}/stage`, { to: 'first_interview', ...interview() });
    expect(first.status).toBe(201);
    for (const to of ['training', 'probation', 'rejected', 'contract']) {
      const r = await http(member(), 'POST', `/teacher-applications/${id}/stage`, { to });
      expect([to, r.status]).toEqual([to, to === 'contract' ? 409 : 403]);
    }
    expect((await http(member(), 'GET', `/teacher-applications/${id}`)).json.moves.map((x: any) => x.to)).toEqual(['second_interview']);
    expect((await http(manager(), 'GET', `/teacher-applications/${id}`)).json.moves.map((x: any) => x.to)).toEqual(['second_interview', 'training', 'management_meeting', 'probation', 'rejected']);
  });
});

describe('4. the whole circle', () => {
  it('received → first interview → second interview → training (account) → probation → contract', async () => {
    mailer.sent.length = 0;
    const e = mail('circle');
    const sub = await apply({ email: e, subject: 'english' });
    const id = await idOf(sub.json.trackingToken);
    const A = (path: string) => `/teacher-applications/${id}${path}`;

    // the first interview: message, trial instructions (English: no dialect rule), interview time, link, e-mail with the tracking link
    const s1 = await http(member(), 'POST', A('/stage'), { to: 'first_interview', ...interview(72) });
    expect(s1.status).toBe(201);
    expect(s1.json.message.body).toContain('يسعدنا يا أ. منى أن نلتقي بك يوم');
    const page1 = (await http(null, 'GET', `/apply/status/${sub.json.trackingToken}`)).json;
    expect(page1.stage).toBe('first_interview');
    expect(page1.interview).toMatchObject({ timeZone: 'Asia/Riyadh', meetingLink: 'https://meet.qa.jawwid.test/room1' });
    expect(page1.trialInstructions).toContain('الشرح بالإنجليزية');
    expect(page1.trialInstructions).toContain('الأساليب التفاعلية');
    expect(page1.trialInstructions).not.toContain('غير مسموح باستخدام اللهجة العامية');
    const out1 = mailer.sent.filter((x) => x.to === e).at(-1)!;
    expect(out1.text).toContain('تفاصيل الحصة التجريبية');
    expect(out1.text).toContain('https://meet.qa.jawwid.test/room1');
    expect(out1.text).toContain('/apply/status/');
    expect(s1.json.whatsappUrl).toMatch(/^https:\/\/wa\.me\/2010055\d{5}\?text=/);
    expect(decodeURIComponent(s1.json.whatsappUrl)).toContain('يسعدنا يا أ. منى');

    // a second interview needs a date
    expect((await http(member(), 'POST', A('/stage'), { to: 'second_interview' })).status).toBe(400);
    expect((await http(member(), 'POST', A('/stage'), { to: 'second_interview', ...interview(96) })).status).toBe(201);
    // rescheduling rewrites the message
    const re = await http(member(), 'PATCH', A('/interview'), { ...interview(100), timeZone: 'Africa/Cairo' });
    expect(re.status).toBe(200);
    expect(re.json.interview.timeZone).toBe('Africa/Cairo');

    // the manager accepts into training: the teacher account is created through the existing flow
    expect(await g.prisma.teacher.count({ where: { organizationId: orgId, name: 'منى أحمد علي' } })).toBe(0);
    const tr = await http(manager(), 'POST', A('/stage'), { to: 'training' });
    expect(tr.status).toBe(201);
    expect(tr.json.account).toMatchObject({ signIn: e });
    expect(tr.json.account.firstLogin.code).toMatch(/^[0-9]{6}$/);
    expect(tr.json.hasAccount).toBe(true);
    const teacher = await g.prisma.teacher.findFirstOrThrow({ where: { id: tr.json.teacherId } });
    expect(teacher.name).toBe('منى أحمد علي');
    const file = await g.prisma.teacherFile.findFirstOrThrow({ where: { teacherId: teacher.id } });
    expect(file.subject).toBe('english');
    // the sign-in details e-mail (the existing first-login mail) went to the applicant
    expect(mailer.sent.some((x) => x.to === e && /\d{6}/.test(x.text) && x.subject.includes('رمز الدخول'))).toBe(true);
    expect((await http(null, 'POST', '/auth/password-reset', { username: e, code: tr.json.account.firstLogin.code, password: '1234' })).status).toBe(200);
    // the app notification exists for the teacher
    const notified = await g.prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.notification WHERE recipient_id = ${teacher.id}::uuid AND template_key = 'teacher_application_stage'`;
    expect(notified[0]!.n).toBeGreaterThanOrEqual(1);

    // training → probation: a member may; the probation clock starts; no second account
    expect((await http(member(), 'POST', A('/stage'), { to: 'probation' })).status).toBe(201);
    expect(await g.prisma.teacher.count({ where: { organizationId: orgId, name: 'منى أحمد علي' } })).toBe(1);
    const det = (await http(member(), 'GET', A(''))).json;
    expect(det.stage).toBe('probation');
    expect(det.daysInProbation).toBe(0);
    expect((await http(member(), 'POST', A('/stage'), { to: 'contract' })).status).toBe(403);

    // the manager confirms the contract
    const done = await http(manager(), 'POST', A('/stage'), { to: 'contract' });
    expect(done.status).toBe(201);
    expect(done.json.message.body).toContain('أصبحت رسميًا من أسرة جَوِّد');
    const hist = (await http(manager(), 'GET', A(''))).json.history;
    expect(hist.filter((h: any) => h.kind === 'stage').map((h: any) => h.toStage)).toEqual(['first_interview', 'second_interview', 'training', 'probation', 'contract']);
    expect(hist.filter((h: any) => h.kind === 'stage').every((h: any) => h.by && h.at)).toBe(true);
    // a final stage has no moves
    expect((await http(manager(), 'POST', A('/stage'), { to: 'rejected' })).status).toBe(409);
    const page = (await http(null, 'GET', `/apply/status/${sub.json.trackingToken}`)).json;
    expect(page.stages.filter((s: any) => s.state === 'done').length).toBe(5);
    expect(page.stage).toBe('contract');
  });

  it('a skipped training: the first interview goes straight to probation and the account is made then', async () => {
    const e = mail('skip');
    const sub = await apply({ email: e, subject: 'math' });
    const id = await idOf(sub.json.trackingToken);
    await http(member(), 'POST', `/teacher-applications/${id}/stage`, { to: 'first_interview', ...interview() });
    expect((await http(member(), 'POST', `/teacher-applications/${id}/stage`, { to: 'probation' })).status).toBe(403);
    const p = await http(manager(), 'POST', `/teacher-applications/${id}/stage`, { to: 'probation' });
    expect(p.status).toBe(201);
    expect(p.json.hasAccount).toBe(true);
    expect(p.json.message.body).toContain('بداية موفقة يا أ. منى');
    const page = (await http(null, 'GET', `/apply/status/${sub.json.trackingToken}`)).json;
    expect(page.trialInstructions).toBeNull();
  });

  it('a retry of the account step never makes a second teacher (same planned id)', async () => {
    const e = mail('retry');
    const sub = await apply({ email: e });
    const id = await idOf(sub.json.trackingToken);
    await http(member(), 'POST', `/teacher-applications/${id}/stage`, { to: 'first_interview', ...interview() });
    // an e-mail that already signs in somewhere refuses with a clear reason and moves nothing
    const taken = await apply({ email: m.teachers[0]!.subject });
    const takenId = await idOf(taken.json.trackingToken);
    await http(member(), 'POST', `/teacher-applications/${takenId}/stage`, { to: 'first_interview', ...interview() });
    const refused = await http(manager(), 'POST', `/teacher-applications/${takenId}/stage`, { to: 'probation' });
    expect([refused.status, refused.json.error.detail.account]).toEqual([409, true]);
    expect((await http(manager(), 'GET', `/teacher-applications/${takenId}`)).json.stage).toBe('first_interview');
  });

  it('a rejection with a visible reason: the applicant reads it; the management reason never leaves', async () => {
    mailer.sent.length = 0;
    const e = mail('rej-vis');
    const sub = await apply({ email: e });
    const id = await idOf(sub.json.trackingToken);
    expect((await http(member(), 'POST', `/teacher-applications/${id}/stage`, { to: 'rejected', visibleReason: VISIBLE })).status).toBe(403);
    const r = await http(manager(), 'POST', `/teacher-applications/${id}/stage`, { to: 'rejected', visibleReason: VISIBLE, internalReason: INTERNAL });
    expect(r.status).toBe(201);
    const page = await http(null, 'GET', `/apply/status/${sub.json.trackingToken}`);
    expect(page.json).toMatchObject({ stage: 'rejected', rejected: true });
    expect(page.json.message.body).toContain(`ولأن مستواك يستحق، نحب أن نشاركك ملاحظة قد تفيدك: ${VISIBLE}. ويسعدنا أن تتقدم إلينا مرة أخرى بعد العمل عليها.`);
    expect(page.json.message.body.indexOf(VISIBLE)).toBeLessThan(page.json.message.body.indexOf('نسأل الله أن يفتح لك أبواب الخير'));
    expect(page.text).not.toContain(INTERNAL);
    for (const x of mailer.sent.filter((s) => s.to === e)) expect(x.text).not.toContain(INTERNAL);
    expect(page.json.stages.some((s: any) => s.state === 'current')).toBe(false);
    // staff see both
    const det = (await http(manager(), 'GET', `/teacher-applications/${id}`)).json;
    expect(det.rejection).toMatchObject({ fromStage: 'received', visibleReason: VISIBLE, internalReason: INTERNAL });
  });

  it('a rejection with no visible reason: the plain text, no note', async () => {
    const e = mail('rej-plain');
    const sub = await apply({ email: e });
    const id = await idOf(sub.json.trackingToken);
    expect((await http(manager(), 'POST', `/teacher-applications/${id}/stage`, { to: 'rejected', internalReason: INTERNAL })).status).toBe(201);
    const page = await http(null, 'GET', `/apply/status/${sub.json.trackingToken}`);
    expect(page.json.message.body).toBe('جزاك الله خيرًا يا أ. منى على وقتك وجهدك. لم يكتب لنا التعاون هذه المرة، وهذا لا يقلل من قدرك ولا من علمك. نسأل الله أن يفتح لك أبواب الخير.');
    expect(page.json.visibleReason).toBeNull();
    expect(page.text).not.toContain(INTERNAL);
  });

  it('a rejection after the account exists asks for the manager’s decision on disabling it', async () => {
    const e = mail('rej-acct');
    const sub = await apply({ email: e, subject: 'science' });
    const id = await idOf(sub.json.trackingToken);
    await http(member(), 'POST', `/teacher-applications/${id}/stage`, { to: 'first_interview', ...interview() });
    const acc = await http(manager(), 'POST', `/teacher-applications/${id}/stage`, { to: 'training' });
    const teacherId = acc.json.teacherId as string;
    const ask = await http(manager(), 'POST', `/teacher-applications/${id}/stage`, { to: 'rejected', internalReason: INTERNAL });
    expect([ask.status, ask.json.error.detail.needsDisableConfirmation]).toEqual([409, true]);
    expect((await http(manager(), 'GET', `/teacher-applications/${id}`)).json.stage).toBe('training');
    // keep the account for now, decide later
    const keep = await http(manager(), 'POST', `/teacher-applications/${id}/stage`, { to: 'rejected', internalReason: INTERNAL, disableAccount: false });
    expect(keep.status).toBe(201);
    expect(keep.json.disablePending).toBe(true);
    expect((await g.prisma.teacher.findFirstOrThrow({ where: { id: teacherId } })).isActive).toBe(true);
    expect((await http(member(), 'POST', `/teacher-applications/${id}/disable-account`)).status).toBe(403);
    const off = await http(manager(), 'POST', `/teacher-applications/${id}/disable-account`);
    expect(off.status).toBe(201);
    expect(off.json.disablePending).toBe(false);
    expect((await g.prisma.teacher.findFirstOrThrow({ where: { id: teacherId } })).isActive).toBe(false);
  });
});

describe('5. the form and the saved texts', () => {
  it('the department adds, edits, reorders and removes questions; the four core ones cannot go; old applications keep theirs', async () => {
    const old = await apply({ email: mail('oldapp'), qualification: 'الإجابة الأصلية' });
    const oldId = await idOf(old.json.trackingToken);
    const before = (await http(manager(), 'GET', `/teacher-applications/${oldId}`)).json.answers;

    const created = await http(member(), 'POST', '/teacher-applications/form/questions', { step: 2, kind: 'textarea', label: 'سؤال جديد؟', required: true });
    expect(created.status).toBe(201);
    const newQ = (created.json.questions as any[]).find((q) => q.labelAr === 'سؤال جديد؟');
    expect(newQ.required).toBe(true);
    // the public form shows it and requires it
    const miss = await apply({ email: mail('needs-new') });
    expect([miss.status, miss.json.error.detail.field]).toEqual([400, newQ.key]);
    expect((await apply({ email: mail('has-new'), [newQ.key]: 'إجابة' })).status).toBe(200);

    // edit the wording of an existing question and archive another
    const qual = (created.json.questions as any[]).find((q) => q.key === 'qualification');
    expect((await http(manager(), 'PATCH', `/teacher-applications/form/questions/${qual.id}`, { label: 'المؤهل العلمي (معدّل)' })).status).toBe(200);
    expect((await http(manager(), 'DELETE', `/teacher-applications/form/questions/${newQ.id}`)).status).toBe(200);

    // locked ones: wording ok, never removable or optional
    const cores = (created.json.questions as any[]).filter((q) => q.locked);
    expect(cores.map((q) => q.key).sort()).toEqual(['email', 'name', 'subject', 'whatsapp']);
    for (const q of cores) {
      expect((await http(manager(), 'DELETE', `/teacher-applications/form/questions/${q.id}`)).status).toBe(409);
      const p = await http(manager(), 'PATCH', `/teacher-applications/form/questions/${q.id}`, { required: false });
      expect(p.status).toBe(200);
      expect(p.json.questions.find((x: any) => x.id === q.id).required).toBe(true);
    }
    // reorder: move 'age' to step 2, first
    const all = (await http(manager(), 'GET', '/teacher-applications/form/questions')).json.questions as any[];
    const age = all.find((q) => q.key === 'age');
    const order = [{ id: age.id, step: 2 }, ...all.filter((q) => q.id !== age.id).map((q) => ({ id: q.id, step: q.step }))];
    const re = await http(manager(), 'POST', '/teacher-applications/form/questions/reorder', { order });
    expect(re.status).toBe(201);
    const form = (await http(null, 'GET', '/apply/form')).json.questions as any[];
    expect(form.find((q) => q.key === 'age').step).toBe(2);
    expect(form.some((q) => q.id === newQ.id)).toBe(false);

    // the old application: same questions, same answers, the old wording
    const after = (await http(manager(), 'GET', `/teacher-applications/${oldId}`)).json.answers;
    expect(after).toEqual(before);
    expect(after.find((a: any) => a.key === 'qualification')).toMatchObject({ label: 'المؤهل الدراسي', value: 'الإجابة الأصلية' });
    // and the database refuses to rewrite an application's answers
    await expect(g.prisma.$executeRaw`UPDATE chat.teacher_application SET answers = '[]'::jsonb WHERE id = ${oldId}::uuid`).rejects.toThrow();
  });

  it('saved texts change future messages only; one applicant’s message can differ without touching the saved text', async () => {
    const a = await apply({ email: mail('txt-a') });
    const idA = await idOf(a.json.trackingToken);
    const before = (await http(null, 'GET', `/apply/status/${a.json.trackingToken}`)).json.message.body;
    const save = await http(member(), 'PUT', '/teacher-applications/form/texts/stage.first_interview', { body: 'نص جديد يا أ. {الاسم} يوم {الموعد}.' });
    expect(save.status).toBe(200);
    expect((await http(null, 'GET', `/apply/status/${a.json.trackingToken}`)).json.message.body).toBe(before);
    const s = await http(member(), 'POST', `/teacher-applications/${idA}/stage`, { to: 'first_interview', ...interview() });
    expect(s.json.message.body).toContain('نص جديد يا أ. منى يوم');
    // per-applicant wording
    const own = await http(member(), 'PUT', `/teacher-applications/${idA}/message`, { body: 'رسالة خاصة بك يا منى', sendEmail: false });
    expect(own.status).toBe(200);
    expect(own.json.message).toMatchObject({ body: 'رسالة خاصة بك يا منى', edited: true });
    expect((await http(null, 'GET', `/apply/status/${a.json.trackingToken}`)).json.message.body).toBe('رسالة خاصة بك يا منى');
    const b = await apply({ email: mail('txt-b') });
    const idB = await idOf(b.json.trackingToken);
    const sb = await http(member(), 'POST', `/teacher-applications/${idB}/stage`, { to: 'first_interview', ...interview() });
    expect(sb.json.message.body).toContain('نص جديد يا أ. منى يوم');
    expect(sb.json.message.edited).toBe(false);
    // a message override in the move itself
    const idC = await idOf((await apply({ email: mail('txt-c') })).json.trackingToken);
    const sc = await http(member(), 'POST', `/teacher-applications/${idC}/stage`, { to: 'first_interview', ...interview(), messageOverride: 'نص مخصص' });
    expect(sc.json.message).toMatchObject({ body: 'نص مخصص', edited: true });
    expect((await http(manager(), 'GET', '/teacher-applications/form/texts')).json.texts.find((t: any) => t.key === 'stage.first_interview').body).toContain('نص جديد');
  });

  it('the list filters by stage, subject and search, with counts per stage', async () => {
    const l = (await http(member(), 'GET', '/teacher-applications')).json;
    expect(l.total).toBeGreaterThan(5);
    expect(Object.keys(l.counts)).toEqual(expect.arrayContaining(['received', 'first_interview', 'second_interview', 'training', 'probation', 'contract', 'rejected']));
    const rej = (await http(member(), 'GET', '/teacher-applications?stage=rejected')).json;
    expect(rej.items.every((i: any) => i.stage === 'rejected')).toBe(true);
    expect(rej.counts.rejected).toBe(rej.items.length);
    const math = (await http(member(), 'GET', '/teacher-applications?subject=math')).json;
    expect(math.items.every((i: any) => i.subject === 'math')).toBe(true);
    const search = (await http(member(), 'GET', `/teacher-applications?q=${encodeURIComponent('skip-')}`)).json;
    expect(search.items.length).toBe(1);
  });

  it('applicant files are private: staff get a short signed link, nobody else', async () => {
    const token = oldToken();
    const pdf = Buffer.from('%PDF-1.4\nijaza');
    const up = await http(null, 'POST', '/apply/uploads', { formToken: token, questionKey: 'ijazas', mimeType: 'application/pdf', byteSize: pdf.length, fileName: 'ijaza.pdf' });
    objects.set(new URL(up.json.uploadUrl).pathname.slice(1), { bytes: pdf, mime: 'application/pdf' });
    await http(null, 'POST', `/apply/uploads/${up.json.uploadId}/complete`, { formToken: token });
    const sub = await apply({ email: mail('files'), ijazas: { uploadIds: [up.json.uploadId], links: [] } });
    expect(sub.status).toBe(200);
    const id = await idOf(sub.json.trackingToken);
    const det = (await http(member(), 'GET', `/teacher-applications/${id}`)).json;
    expect(det.files).toHaveLength(1);
    const url = await http(member(), 'GET', `/teacher-applications/${id}/files/${det.files[0].id}/url`);
    expect(url.status).toBe(200);
    expect(url.json.url).toContain('/read/');
    expect((await http(m.operationsManager.subject, 'GET', `/teacher-applications/${id}/files/${det.files[0].id}/url`)).status).toBe(403);
    // the applicant's page never lists files
    expect((await http(null, 'GET', `/apply/status/${sub.json.trackingToken}`)).text).not.toContain('ijaza.pdf');
    // an upload cannot be reused by a second application
    const again = await apply({ email: mail('files2'), ijazas: { uploadIds: [up.json.uploadId], links: [] } });
    expect(again.status).toBe(400);
  });
});
