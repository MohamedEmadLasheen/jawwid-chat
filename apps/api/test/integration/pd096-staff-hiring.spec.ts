/**
 * PD-96 over real HTTP: staff hiring ("وظائف جَوِّد") on top of the teacher application circle.
 *
 *   1. The public jobs page and each job's own form: open jobs only, a closed link says so, employees never asked "manager or employee".
 *   2. The form: AI question + voice are required, marketing asks for samples, the manager form asks for its own two questions.
 *   3. Permissions: super admin, department managers (their own department only), a supervisor, a teacher, a parent, nobody.
 *   4. The whole circle: first interview with the practical task, a second task, the applicant's answer, the owner's meeting
 *      (assign / skip), probation, contract; a rejection with a visible and an internal reason.
 *   5. The teacher circle keeps working; its management meeting is optional.
 *
 * Synthetic people only. Storage is an in-memory double; the mailer records instead of sending.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
const PASSWORD = 'pd96-applications-spec-password-1';
const DOMAIN = 'pd96.qa.jawwid.test';
const SLUG = 'pd96-';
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
  for (const t of ['hiring_task_submission', 'hiring_application_task', 'teacher_application_message', 'teacher_application_event', 'teacher_application_file', 'teacher_application', 'hiring_task', 'hiring_job', 'hiring_department', 'teacher_application_text', 'teacher_application_question']) {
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
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-96 QA academy')`);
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



// ---------------------------------------------------------------------------------------------------- helpers (hiring)
const owner = () => m.superAdmin.subject;
const follow = () => m.operationsManager.subject; // manager of the Operations department = المتابعة
const sales = () => m.salesManager.subject;
const teachersMgr = () => m.teachersManager.subject;

const staffAnswers = (over: Record<string, unknown> = {}) => ({
  name: 'كريم محمود سعيد', whatsapp: `+2010066${String(6000 + ++seq).padStart(5, '0')}`, email: mail('job'), country: 'مصر', age: 27,
  experience: 'سنتان في خدمة العملاء', ai_use: false, availability: 'من 9 إلى 5', salary: '9000 جنيه', start_date: 'بعد أسبوعين', ...over,
});
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(40, 1)]);
async function voiceUpload(token: string, job: string, key = 'voice') {
  const up = await http(null, 'POST', '/apply/uploads', { formToken: token, job, questionKey: key, mimeType: 'audio/mpeg', byteSize: MP3.length, fileName: 'me.mp3' });
  expect(up.status).toBe(200);
  objects.set(new URL(up.json.uploadUrl).pathname.slice(1), { bytes: MP3, mime: 'audio/mpeg' });
  expect((await http(null, 'POST', `/apply/uploads/${up.json.uploadId}/complete`, { formToken: token, job })).status).toBe(200);
  return up.json.uploadId as string;
}
async function applyJob(job: string, over: Record<string, unknown> = {}, opts: { voice?: boolean } = {}) {
  const token = oldToken();
  const answers: Record<string, unknown> = staffAnswers(over);
  if (opts.voice !== false && !('voice' in answers)) answers.voice = { uploadIds: [await voiceUpload(token, job)], links: [] };
  return http(null, 'POST', '/apply', { formToken: token, website: '', job, answers });
}
const hire = (path = '') => `/hiring-applications${path}`;
const jobId = async (slug: string) => (await g.prisma.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM chat.hiring_job WHERE slug = ${slug}`)[0]!.id;
const future = (h = 72) => new Date(Date.now() + h * 3_600_000).toISOString();

describe('1. the jobs page', () => {
  it('lists the open jobs only: the three supervisions, nothing closed', async () => {
    const r = await http(null, 'GET', '/apply/jobs');
    expect(r.status).toBe(200);
    expect(r.json.jobs.map((j: any) => j.title).sort()).toEqual(['مشرف/مشرفة المبيعات', 'مشرف/مشرفة التشغيل', 'مشرف/مشرفة المعلمين'].sort());
    expect(r.text).not.toMatch(/ديزاينر|مدير قسم|البرمجة/);
  });
  it('a closed job has a link that says it is closed, and takes no application', async () => {
    const f = await http(null, 'GET', '/apply/form?job=designer');
    expect(f.status).toBe(200);
    expect(f.json).toMatchObject({ closed: true, closedMessage: 'التقديم مقفول حاليًا' });
    expect(f.json.questions ?? []).toHaveLength(0);
    const sub = await http(null, 'POST', '/apply', { formToken: oldToken(), job: 'designer', answers: staffAnswers({ voice: { uploadIds: [], links: [] } }) });
    expect([sub.status, sub.json.error?.detail?.closed]).toEqual([409, true]);
    expect((await http(null, 'GET', '/apply/form?job=nope')).status).toBe(404);
  });
  it('an employee form never asks manager or employee; AI, voice and (preferred) video are there; marketing adds samples; the manager form its own two', async () => {
    const f = await http(null, 'GET', '/apply/form?job=follow-supervisor');
    const by = Object.fromEntries((f.json.questions as any[]).map((q) => [q.key, q]));
    expect(f.json.closed).toBe(false);
    expect(JSON.stringify(f.json)).not.toMatch(/مدير أم موظف/);
    expect(by.ai_use).toMatchObject({ required: true });
    expect(by.voice).toMatchObject({ kind: 'audio', required: true });
    expect(by.video).toMatchObject({ kind: 'video', required: false });
    expect(by.video.label).toContain('يفضّل');
    expect(by.work_samples).toBeUndefined();
    expect(by.largest_team).toBeUndefined();
    expect(by.ai_tools).toMatchObject({ condition: { key: 'ai_use', equals: true } });
    // the owner opens the marketing and the manager jobs
    for (const slug of ['designer', 'manager-follow']) { const rr = await http(owner(), 'PATCH', hire(`/jobs/${await jobId(slug)}`), { open: true }); if (rr.status !== 200) console.log(slug, rr.status, rr.text); expect(rr.status).toBe(200); }
    const mk = await http(null, 'GET', '/apply/form?job=designer');
    expect((mk.json.questions as any[]).find((q) => q.key === 'work_samples')).toMatchObject({ required: true });
    const mg = await http(null, 'GET', '/apply/form?job=manager-follow');
    const mkeys = (mg.json.questions as any[]).map((q) => q.key);
    expect(mkeys).toEqual(expect.arrayContaining(['largest_team', 'hard_situation', 'voice']));
  });
});

describe('2. applying', () => {
  it('the voice is required, and the AI example when they use AI', async () => {
    const noVoice = await applyJob('follow-supervisor', {}, { voice: false });
    expect([noVoice.status, noVoice.json.error.detail.field]).toEqual([400, 'voice']);
    const noExample = await applyJob('follow-supervisor', { ai_use: true, ai_tools: 'ChatGPT', ai_purpose: 'كتابة الردود' });
    expect([noExample.status, noExample.json.error.detail.field]).toEqual([400, 'ai_example']);
    expect(await g.prisma.$queryRaw`SELECT 1 FROM chat.teacher_application WHERE circle = 'hiring'`).toHaveLength(0);
  });
  it('a good application is stored; the tracking page shows every stage and the owner’s welcome', async () => {
    mailer.sent.length = 0;
    const e = mail('good');
    const r = await applyJob('follow-supervisor', { email: e, ai_use: true, ai_tools: 'ChatGPT', ai_purpose: 'كتابة الردود', ai_example: { uploadIds: [], links: ['https://example.com/prompt'] } });
    expect(r.status).toBe(200);
    const page = await http(null, 'GET', `/apply/status/${r.json.trackingToken}`);
    expect(page.json.stages.map((s: any) => s.key)).toEqual(['received', 'practical_task', 'first_interview', 'training', 'management_meeting', 'probation', 'contract']);
    expect(page.json.message.body).toContain('وصلنا طلبك لوظيفة مشرف/مشرفة التشغيل في جَوِّد');
    expect(page.json.stages.find((s: any) => s.key === 'first_interview').label).toBe('الانترفيو الأول');
    expect(mailer.sent.some((x) => x.to === e && x.text.includes('/apply/status/'))).toBe(true);
  });
  it('a manager applicant sees no management meeting on the line', async () => {
    const r = await applyJob('manager-follow', { largest_team: '12 موظفًا', hard_situation: 'خلاف بين اثنين من الفريق وحللته بجلسة صلح' });
    expect(r.status).toBe(200);
    const page = await http(null, 'GET', `/apply/status/${r.json.trackingToken}`);
    expect(page.json.stages.map((s: any) => s.key)).not.toContain('management_meeting');
  });
  it('one open application per e-mail per job, but another job is fine', async () => {
    const e = mail('dup');
    expect((await applyJob('follow-supervisor', { email: e })).status).toBe(200);
    expect((await applyJob('follow-supervisor', { email: e })).status).toBe(409);
    expect((await applyJob('sales-supervisor', { email: e })).status).toBe(200);
  });
});

describe('3. permissions', () => {
  let fid: string; let sid: string; let did: string; let mid: string;
  beforeAll(async () => {
    const f = await applyJob('follow-supervisor'); fid = await idOf(f.json.trackingToken);
    const s = await applyJob('sales-supervisor'); sid = await idOf(s.json.trackingToken);
    const d = await applyJob('designer', { work_samples: { uploadIds: [], links: ['https://example.com/portfolio'] } }); did = await idOf(d.json.trackingToken);
    const mg = await applyJob('manager-follow', { largest_team: '5', hard_situation: 'موقف' }); mid = await idOf(mg.json.trackingToken);
  });
  const ids = async (who: string) => ((await http(who, 'GET', hire())).json.items as any[]).map((x) => x.id);

  it('the owner sees everything', async () => {
    const all = await ids(owner());
    for (const id of [fid, sid, did, mid]) expect(all).toContain(id);
  });
  it('a department manager sees only their department (the follow manager: follow, not sales, not marketing)', async () => {
    const mine = await ids(follow());
    expect(mine).toContain(fid); expect(mine).toContain(mid);
    for (const id of [sid, did]) expect(mine).not.toContain(id);
    expect((await http(follow(), 'GET', hire(`/${sid}`))).status).toBe(403);
    expect((await http(follow(), 'POST', hire(`/${sid}/stage`), { to: 'first_interview' })).status).toBe(403);
    expect((await http(sales(), 'GET', hire(`/${sid}`))).status).toBe(200);
    expect((await http(sales(), 'GET', hire(`/${fid}`))).status).toBe(403);
  });
  it('a department with no manager (marketing) is the owner’s alone', async () => {
    for (const who of [follow(), sales(), teachersMgr()]) expect([who, (await http(who, 'GET', hire(`/${did}`))).status]).toEqual([who, 403]);
    expect((await http(owner(), 'GET', hire(`/${did}`))).status).toBe(200);
  });
  it('a supervisor, a teacher and a stranger get 403 / 401 everywhere', async () => {
    for (const who of [m.supervisors[0]!.subject, m.teacherSupervisors[0]!.subject, m.teachers[0]!.subject]) {
      for (const [method, path, body] of [['GET', hire(), undefined], ['GET', hire(`/${fid}`), undefined], ['POST', hire(`/${fid}/stage`), { to: 'first_interview' }], ['PATCH', hire(`/jobs/${await jobId('designer')}`), { open: true }], ['GET', hire('/jobs'), undefined]] as const) {
        const r = await http(who, method, path, body);
        expect([who, method, path, r.status]).toEqual([who, method, path, 403]);
      }
    }
    expect((await http(null, 'GET', hire())).status).toBe(401);
  });
  it('only the owner opens or closes a job', async () => {
    const id = await jobId('motion-graphics');
    expect((await http(follow(), 'PATCH', hire(`/jobs/${id}`), { open: true })).status).toBe(403);
    expect((await http(owner(), 'PATCH', hire(`/jobs/${id}`), { open: true })).status).toBe(200);
    expect(((await http(null, 'GET', '/apply/jobs')).json.jobs as any[]).map((j) => j.slug)).toContain('motion-graphics');
    expect((await http(owner(), 'PATCH', hire(`/jobs/${id}`), { open: false })).status).toBe(200);
    expect(((await http(null, 'GET', '/apply/jobs')).json.jobs as any[]).map((j) => j.slug)).not.toContain('motion-graphics');
  });
  it('a manager moves their own applicant to the interview, but final acceptance is the owner’s: the manager cannot start the test period or sign the contract', async () => {
    const r = await http(follow(), 'POST', hire(`/${fid}/stage`), { to: 'first_interview', ...interview(), taskDueAt: future() });
    expect(r.status).toBe(201);
    const moves = (await http(follow(), 'GET', hire(`/${fid}`))).json.moves.map((x: any) => x.to);
    expect(moves).toEqual(expect.arrayContaining(['second_interview', 'training', 'management_meeting', 'rejected']));
    expect(moves).not.toContain('probation'); expect(moves).not.toContain('contract');
    for (const to of ['probation', 'contract']) expect([to, (await http(follow(), 'POST', hire(`/${fid}/stage`), { to })).status >= 400]).toEqual([to, true]);
    // a manager applicant: the department manager cannot accept them either
    await http(follow(), 'POST', hire(`/${mid}/stage`), { to: 'first_interview', ...interview(), taskDueAt: future() });
    const mm = (await http(follow(), 'GET', hire(`/${mid}`))).json.moves.map((x: any) => x.to);
    expect(mm).not.toContain('probation');
    expect((await http(owner(), 'GET', hire(`/${mid}`))).json.moves.map((x: any) => x.to)).toContain('probation');
  });
});

describe('4. the whole circle (an employee)', () => {
  let id: string; let token: string;
  beforeAll(async () => {
    const r = await applyJob('teachers-supervisor');
    token = r.json.trackingToken; id = await idOf(token);
  });

  it('first interview: the saved task (verbatim, with the AI line) is sent with a due date and appears on the tracking page', async () => {
    mailer.sent.length = 0;
    const r = await http(teachersMgr(), 'POST', hire(`/${id}/stage`), { to: 'first_interview', ...interview(), taskDueAt: future(96) });
    expect(r.status).toBe(201);
    const page = await http(null, 'GET', `/apply/status/${token}`);
    expect(page.json.stage).toBe('first_interview');
    expect(page.json.tasks).toHaveLength(1);
    expect(page.json.tasks[0].body).toContain('حضرت حصة قرآن لطفل عمره 6 سنوات');
    expect(page.json.tasks[0].body.endsWith('استخدام الـ AI مسموح ومرحب به. اكتب لنا أين استخدمته، وماذا عدّلت بنفسك.')).toBe(true);
    const mail1 = mailer.sent.find((x) => x.text.includes('المهمة العملية'));
    expect(mail1).toBeTruthy();
    expect(mail1!.text).toContain('سعدنا بإجابتك على المهمة ويسعدنا أن نتعرف عليك');
  });
  it('management adds another task beside it, edited for this applicant only', async () => {
    const r = await http(teachersMgr(), 'POST', hire(`/${id}/tasks`), { body: 'مهمة إضافية: اكتب خطة متابعة أسبوعية لمعلم متأخر.', dueAt: future(120) });
    expect(r.status).toBeLessThan(300);
    const page = await http(null, 'GET', `/apply/status/${token}`);
    expect(page.json.tasks).toHaveLength(2);
    const saved = await http(owner(), 'GET', hire(`/jobs/${await jobId('teachers-supervisor')}/tasks`));
    expect(saved.json.tasks ?? saved.json.items).toHaveLength(1);
  });
  it('the applicant answers with text, a link and a voice file; a wrong token or task is refused', async () => {
    const page = await http(null, 'GET', `/apply/status/${token}`);
    const taskId = page.json.tasks[0].id;
    const up = await http(null, 'POST', `/apply/status/${token}/uploads`, { mimeType: 'audio/mpeg', byteSize: MP3.length, fileName: 'answer.mp3' });
    expect(up.status).toBe(200);
    objects.set(new URL(up.json.uploadUrl).pathname.slice(1), { bytes: MP3, mime: 'audio/mpeg' });
    expect((await http(null, 'POST', `/apply/status/${token}/uploads/${up.json.uploadId}/complete`, {})).status).toBe(200);
    const sub = await http(null, 'POST', `/apply/status/${token}/tasks/${taskId}/submissions`, { text: 'ردي هو كذا. استخدمت ChatGPT للصياغة وعدّلت النبرة.', links: ['https://example.com/x'], uploadIds: [up.json.uploadId] });
    expect(sub.status).toBe(200);
    expect((await http(null, 'POST', `/apply/status/${'x'.repeat(32)}/tasks/${taskId}/submissions`, { body: 'x' })).status).toBe(404);
    const staff = (await http(teachersMgr(), 'GET', hire(`/${id}`))).json;
    expect(JSON.stringify(staff)).toContain('استخدمت ChatGPT');
  });
  it('second interview, then training skipped, the department opinion and rating, and the owner’s meeting', async () => {
    expect((await http(teachersMgr(), 'POST', hire(`/${id}/stage`), { to: 'second_interview', ...interview(100) })).status).toBe(201);
    expect((await http(teachersMgr(), 'PUT', hire(`/${id}/evaluation`), { opinion: 'مناسب جدًا', trainingRating: 4, trainingNote: 'ممتاز في التواصل' })).status).toBe(200);
    expect((await http(owner(), 'GET', hire(`/${id}`))).json.evaluation).toMatchObject({ opinion: 'مناسب جدًا', trainingRating: 4, trainingNote: 'ممتاز في التواصل' });
    expect((await http(teachersMgr(), 'POST', hire(`/${id}/stage`), { to: 'management_meeting', ...interview(120) })).status).toBe(201);
    // the department manager cannot hold the owner's meeting, cannot accept
    expect((await http(teachersMgr(), 'POST', hire(`/${id}/stage`), { to: 'probation' })).status).toBeGreaterThanOrEqual(400);
    const d = (await http(owner(), 'GET', hire(`/${id}`))).json;
    expect(JSON.stringify(d)).toContain('مناسب جدًا');
    // the owner hands the meeting to someone else, who can then open it and write the note; nobody else
    const holder = m.supervisors[0]!.subject; const holderId = m.supervisors[0]!.id;
    expect((await http(holder, 'GET', hire(`/${id}`))).status).toBe(403);
    expect((await http(owner(), 'PUT', hire(`/${id}/meeting/assignee`), { staffId: holderId })).status).toBeLessThan(300);
    expect((await http(holder, 'GET', hire(`/${id}`))).status).toBe(200);
    expect((await http(holder, 'POST', hire(`/${id}/stage`), { to: 'probation' })).status).toBe(403);
    expect((await http(holder, 'PUT', hire(`/${id}/meeting/note`), { note: 'لقاء ممتاز' })).status).toBe(200);
    expect((await http(owner(), 'GET', hire(`/${id}`))).json.meeting).toMatchObject({ note: 'لقاء ممتاز', assigneeId: holderId });
    expect((await http(m.supervisors[1]!.subject, 'GET', hire(`/${id}`))).status).toBe(403);
  });
  it('the owner alone starts the test period (skipping the meeting is a move on) and signs the contract; each stage sends the owner’s message', async () => {
    mailer.sent.length = 0;
    expect((await http(teachersMgr(), 'POST', hire(`/${id}/stage`), { to: 'probation', ...interview(24) })).status).toBe(403);
    const p = await http(owner(), 'POST', hire(`/${id}/stage`), { to: 'probation', ...interview(24) });
    expect(p.status).toBe(201);
    expect(mailer.sent.some((x) => x.text.includes('أهلًا بك في فريق جَوِّد يا كريم'))).toBe(true);
    expect((await http(teachersMgr(), 'POST', hire(`/${id}/stage`), { to: 'contract' })).status).toBe(403);
    const c = await http(owner(), 'POST', hire(`/${id}/stage`), { to: 'contract' });
    expect(c.status).toBe(201);
    const page = await http(null, 'GET', `/apply/status/${token}`);
    expect(page.json.stage).toBe('contract');
    expect(page.json.message.body).toContain('مبارك يا كريم، أصبحت رسميًا من عائلة جَوِّد');
  });
});

describe('4b. the practical task is a stage of its own, before the first interview (2026-12-29)', () => {
  let id: string; let token: string;
  beforeAll(async () => {
    const r = await applyJob('sales-supervisor');
    token = r.json.trackingToken; id = await idOf(token);
  });
  it('received -> practical task sends the saved task with a due date; no interview time is needed yet', async () => {
    mailer.sent.length = 0;
    const noDue = await http(owner(), 'POST', hire(`/${id}/stage`), { to: 'practical_task' });
    expect(noDue.status).toBe(400);
    const r = await http(owner(), 'POST', hire(`/${id}/stage`), { to: 'practical_task', taskDueAt: future(72) });
    expect(r.status).toBe(201);
    const page = await http(null, 'GET', `/apply/status/${token}`);
    expect(page.json.stage).toBe('practical_task');
    expect(page.json.stageLabel).toBe('المهمة العملية');
    expect(page.json.tasks).toHaveLength(1);
    expect(page.json.stages.map((x: any) => x.key)).not.toContain('second_interview');
    expect(mailer.sent.some((x) => x.text.includes('المهمة العملية'))).toBe(true);
  });
  it('approving the answer sets the first interview directly; the task is not sent again and the message does not repeat it', async () => {
    const detail = (await http(owner(), 'GET', hire(`/${id}`))).json;
    expect(detail.moves.map((m: any) => m.to)).toEqual(expect.arrayContaining(['first_interview', 'rejected']));
    expect(detail.moves.find((m: any) => m.to === 'first_interview').sendsTasks).toBe(false);
    expect((await http(owner(), 'POST', hire(`/${id}/stage`), { to: 'first_interview' })).status).toBe(400); // an interview time is required
    mailer.sent.length = 0;
    expect((await http(owner(), 'POST', hire(`/${id}/stage`), { to: 'first_interview', ...interview() })).status).toBe(201);
    const page = await http(null, 'GET', `/apply/status/${token}`);
    expect(page.json.stage).toBe('first_interview');
    expect(page.json.tasks).toHaveLength(1);
    expect(mailer.sent.some((x) => x.text.includes('سعدنا بإجابتك على المهمة'))).toBe(true);
  });
  it('the second interview is an addition the manager or owner makes, and then it is on the applicant’s line', async () => {
    const detail = (await http(owner(), 'GET', hire(`/${id}`))).json;
    expect(detail.moves.find((m: any) => m.to === 'second_interview').label).toBe('إضافة انترفيو ثانٍ');
    expect((await http(owner(), 'POST', hire(`/${id}/stage`), { to: 'second_interview', ...interview(100) })).status).toBe(201);
    const page = await http(null, 'GET', `/apply/status/${token}`);
    expect(page.json.stages.map((x: any) => x.key)).toContain('second_interview');
  });
  it('an applicant who skips the task stage (received -> first interview) still gets the task, as before', async () => {
    const r = await applyJob('follow-supervisor');
    const sid = await idOf(r.json.trackingToken);
    expect((await http(owner(), 'POST', hire(`/${sid}/stage`), { to: 'first_interview', ...interview(), taskDueAt: future() })).status).toBe(201);
    expect((await http(null, 'GET', `/apply/status/${r.json.trackingToken}`)).json.tasks).toHaveLength(1);
  });
  it('the department manager moves their own applicant into the task stage; another department’s is refused', async () => {
    const r = await applyJob('follow-supervisor');
    const fid2 = await idOf(r.json.trackingToken);
    expect((await http(follow(), 'POST', hire(`/${fid2}/stage`), { to: 'practical_task', taskDueAt: future() })).status).toBe(201);
    expect((await http(follow(), 'POST', hire(`/${id}/stage`), { to: 'rejected' })).status).toBe(403);
  });
});

describe('5. rejection', () => {
  it('a visible reason is shown to the applicant; the internal one never leaves management', async () => {
    const r = await applyJob('follow-supervisor');
    const id = await idOf(r.json.trackingToken);
    mailer.sent.length = 0;
    const x = await http(follow(), 'POST', hire(`/${id}/stage`), { to: 'rejected', visibleReason: VISIBLE, internalReason: INTERNAL });
    expect(x.status).toBe(201);
    const page = await http(null, 'GET', `/apply/status/${r.json.trackingToken}`);
    expect(page.json.rejected).toBe(true);
    expect(page.text).toContain(VISIBLE);
    expect(page.text).not.toContain(INTERNAL);
    expect(page.json.message.body).toContain('لن نكمل معك هذه المرة');
    expect(page.json.message.body).toContain(`ملاحظة قد تفيدك: ${VISIBLE}.`);
    expect(mailer.sent.map((m2) => m2.text).join('\n')).not.toContain(INTERNAL);
    expect(JSON.stringify((await http(follow(), 'GET', hire(`/${id}`))).json)).toContain(INTERNAL);
  });
  it('a rejection with no visible reason has no note line', async () => {
    const r = await applyJob('sales-supervisor');
    const id = await idOf(r.json.trackingToken);
    await http(sales(), 'POST', hire(`/${id}/stage`), { to: 'rejected', internalReason: INTERNAL });
    const page = await http(null, 'GET', `/apply/status/${r.json.trackingToken}`);
    expect(page.json.message.body).not.toContain('ملاحظة قد تفيدك');
    expect(page.text).not.toContain(INTERNAL);
  });
});

describe('6. the teacher circle', () => {
  it('still works and its management meeting is an optional stage chosen per teacher', async () => {
    const r = await apply();
    expect(r.status).toBe(200);
    const id = await idOf(r.json.trackingToken);
    for (const to of ['first_interview', 'second_interview']) expect((await http(manager(), 'POST', `/teacher-applications/${id}/stage`, { to, ...interview() })).status).toBe(201);
    expect((await http(manager(), 'POST', `/teacher-applications/${id}/stage`, { to: 'training' })).status).toBe(201);
    // the line the applicant sees has no meeting until this teacher is sent to it
    expect((await http(null, 'GET', `/apply/status/${r.json.trackingToken}`)).json.stages.map((s: any) => s.key)).not.toContain('management_meeting');
    expect((await http(member(), 'POST', `/teacher-applications/${id}/stage`, { to: 'management_meeting', ...interview() })).status).toBe(201);
    expect((await http(null, 'GET', `/apply/status/${r.json.trackingToken}`)).json.stages.map((s: any) => s.key)).toContain('management_meeting');
    expect((await http(manager(), 'POST', `/teacher-applications/${id}/stage`, { to: 'probation' })).status).toBe(201);
    // hiring people never appear in the teachers list and the other way round
    expect(((await http(manager(), 'GET', '/teacher-applications')).json.items as any[]).every((x) => x.circle !== 'hiring')).toBe(true);
  });
});

describe('7. the teachers’ form and Cairo time (2026-12-29)', () => {
  it('the new questions are on the form; age, experience and video are required; the recitation is voice, required, Quran only', async () => {
    const f = (await http(null, 'GET', '/apply/form')).json;
    const by: Record<string, any> = Object.fromEntries((f.questions as any[]).map((q) => [q.key, q]));
    expect(by.laptop).toMatchObject({ kind: 'yesno', required: true });
    expect(by.gulf_experience_years).toMatchObject({ kind: 'number', required: true });
    expect(by.interactive_tools.label).toBe('الأدوات التفاعلية الحديثة التي يستخدمها المعلم في السيشن أو في الحصة');
    for (const k of ['age', 'experience_years', 'video']) expect([k, by[k].required]).toEqual([k, true]);
    expect(by.quran_voice).toMatchObject({ kind: 'audio', required: true, condition: { all: [{ key: 'subject', equals: 'quran' }, { key: 'audience_pref', in: ['arabs', 'both'] }] } });
    expect(by.quran_voice.help).toBe('تسجيل صوتي لسورة هود من بداية قوله تعالى وقال اركبوا فيها بسم الله مجريها ومرساها إلى نهاية الوجه');
    expect(by.availability.help).toContain('بتوقيت القاهرة');
  });
  it('a missing laptop answer, years with Gulf students, tools, age or video is refused; zero years is fine (no minimum yet)', async () => {
    for (const k of ['laptop', 'gulf_experience_years', 'interactive_tools', 'age', 'video', 'experience_years']) {
      const a: Record<string, unknown> = goodAnswers();
      delete a[k];
      expect([k, (await http(null, 'POST', '/apply', { formToken: oldToken(), website: '', answers: a })).status]).toEqual([k, 400]);
    }
    expect((await apply({ experience_years: 0, gulf_experience_years: 1 })).status).toBe(200);
    expect((await apply({ gulf_experience_years: 0 })).status).toBe(400);
  });
  it('a Quran teacher must record the recitation; another subject is not asked for it', async () => {
    const token = oldToken();
    const noVoice = await http(null, 'POST', '/apply', { formToken: token, website: '', answers: goodAnswers({ subject: 'quran' }) });
    expect(noVoice.status).toBe(400);
    const up = await http(null, 'POST', '/apply/uploads', { formToken: token, questionKey: 'quran_voice', mimeType: 'audio/mpeg', byteSize: MP3.length, fileName: 'hud.mp3' });
    expect(up.status).toBe(200);
    objects.set(new URL(up.json.uploadUrl).pathname.slice(1), { bytes: MP3, mime: 'audio/mpeg' });
    expect((await http(null, 'POST', `/apply/uploads/${up.json.uploadId}/complete`, { formToken: token })).status).toBe(200);
    const ok = await http(null, 'POST', '/apply', { formToken: token, website: '', answers: goodAnswers({ subject: 'quran', audience_pref: 'arabs', also_arabic: false, also_islamic: false, quran_voice: { uploadIds: [up.json.uploadId], links: [] } }) });
    expect(ok.status).toBe(200);
    expect((await apply({ subject: 'math' })).status).toBe(200);
  });
  it('an application already stored without these answers still opens', async () => {
    const r = await apply({ subject: 'english' });
    const id = await idOf(r.json.trackingToken);
    await g.prisma.$executeRawUnsafe(`ALTER TABLE chat.teacher_application DISABLE TRIGGER USER`);
    try {
      await g.prisma.$executeRaw`UPDATE chat.teacher_application SET answers = '[]'::jsonb WHERE id = ${id}::uuid`;
    } finally {
      await g.prisma.$executeRawUnsafe(`ALTER TABLE chat.teacher_application ENABLE TRIGGER USER`);
    }
    expect((await http(manager(), 'GET', `/teacher-applications/${id}`)).status).toBe(200);
    expect((await http(null, 'GET', `/apply/status/${r.json.trackingToken}`)).status).toBe(200);
  });
  it('the interview time is Cairo time: "بتوقيت القاهرة", never the system’s "شرق أوروبا"', async () => {
    const r = await applyJob('follow-supervisor');
    const sid = await idOf(r.json.trackingToken);
    await http(owner(), 'POST', hire(`/${sid}/stage`), { to: 'first_interview', interviewAt: new Date(Date.now() + 48 * 3_600_000).toISOString(), timeZone: 'Africa/Cairo', taskDueAt: future() });
    const page = (await http(null, 'GET', `/apply/status/${r.json.trackingToken}`)).json;
    expect(page.message.body).toContain('بتوقيت القاهرة');
    expect(page.message.body).not.toContain('شرق أوروبا');
    expect(JSON.stringify(page)).not.toContain('شرق أوروبا');
  });
});

describe('8. the English version of the public pages (2026-12-29)', () => {
  it('?lang=en gives English questions, choices, steps, job names and stage names; Arabic stays the default', async () => {
    const ar = (await http(null, 'GET', '/apply/form')).json;
    const en = (await http(null, 'GET', '/apply/form?lang=en')).json;
    expect(ar.steps[0].title).toBe('بياناتك');
    expect(en.steps.map((s: any) => s.title)).toEqual(['About you', 'Experience and qualifications', 'Your teaching style', 'When you can work']);
    const by: Record<string, any> = Object.fromEntries((en.questions as any[]).map((q) => [q.key, q]));
    expect(by.laptop.label).toBe('Do you have a laptop?');
    expect(by.subject.options.map((o: any) => o.label)).toContain('Holy Quran');
    expect(by.subject.options.map((o: any) => o.value)).toEqual(((ar.questions as any[]).find((q) => q.key === 'subject').options as any[]).map((o) => o.value));
    expect(by.quran_voice.help).toContain('وقال اركبوا فيها بسم الله مجريها ومرساها');
    expect(by.availability.help).toContain('Cairo time');
    const jobs = (await http(null, 'GET', '/apply/jobs?lang=en')).json.jobs as any[];
    expect(jobs.find((j) => j.slug === 'designer').title).toBe('Graphic designer');
    const staff = (await http(null, 'GET', '/apply/form?job=designer&lang=en')).json;
    expect(staff.steps[0].title).toBe('About you');
    expect(staff.job.title).toBe('Graphic designer');
    expect((staff.questions as any[]).every((q) => /^[\x00-\x7F’“”–—…]+$/.test(q.label) || q.key === 'voice')).toBe(true);
  });
  it('a staff-typed English wins; empty English shows the Arabic, never blank; the tracking page speaks English too', async () => {
    const q = (await g.prisma.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM chat.teacher_application_question WHERE audience = 'teacher' AND key = 'country'`)[0]!;
    const put = await http(owner(), 'PATCH', `/teacher-applications/form/questions/${q.id}`, { kind: 'text', step: 1, label: 'بلد الإقامة', labelEn: 'Where do you live?' });
    expect([200, 204]).toContain(put.status);
    const en = (await http(null, 'GET', '/apply/form?lang=en')).json.questions.find((x: any) => x.key === 'country');
    expect(en.label).toBe('Where do you live?');
    await g.prisma.$executeRaw`UPDATE chat.teacher_application_question SET label_en = NULL, label_ar = 'سؤال مخصص بلا إنجليزي' WHERE id = ${q.id}::uuid`;
    // no staff English and a seeded English exists for the key: the seeded English; a custom key with none falls back to Arabic
    await g.prisma.$executeRaw`UPDATE chat.teacher_application_question SET key = 'q_custom1' WHERE id = ${q.id}::uuid`;
    const custom = (await http(null, 'GET', '/apply/form?lang=en')).json.questions.find((x: any) => x.key === 'q_custom1');
    expect(custom.label).toBe('سؤال مخصص بلا إنجليزي');
    await g.prisma.$executeRaw`UPDATE chat.teacher_application_question SET key = 'country', label_ar = 'بلد الإقامة' WHERE id = ${q.id}::uuid`;
    const r = await applyJob('follow-supervisor');
    const en2 = (await http(null, 'GET', `/apply/status/${r.json.trackingToken}?lang=en`)).json;
    expect(en2.jobTitle).toBe('Operations supervisor');
    expect(en2.stageLabel).toBe('Waiting for review');
    expect((await http(null, 'GET', `/apply/status/${r.json.trackingToken}`)).json.stageLabel).toBe('في انتظار المراجعة');
    expect((await http(null, 'GET', '/apply/form?job=designer&lang=fr')).json.steps[0].title).toBe('بياناتك');
  });
});

describe('9. a Safari recording (audio/mp4, 2026-12-29)', () => {
  const SAFARI = readFileSync(join(__dirname, '../fixtures/safari-recording.mp4'));
  async function mp4Upload(token: string, key: string, job?: string) {
    const up = await http(null, 'POST', '/apply/uploads', { formToken: token, ...(job ? { job } : {}), questionKey: key, mimeType: 'audio/mp4', byteSize: SAFARI.length, fileName: 'recording.mp4' });
    expect(up.status).toBe(200);
    objects.set(new URL(up.json.uploadUrl).pathname.slice(1), { bytes: SAFARI, mime: 'audio/mp4' });
    expect((await http(null, 'POST', `/apply/uploads/${up.json.uploadId}/complete`, { formToken: token, ...(job ? { job } : {}) })).status).toBe(200);
    return up.json.uploadId as string;
  }
  it('a staff applicant’s voice (general recording) in audio/mp4 is accepted, and the owner gets a playable url with the same type', async () => {
    const token = oldToken();
    const id = await mp4Upload(token, 'voice', 'follow-supervisor');
    const r = await http(null, 'POST', '/apply', { formToken: token, website: '', job: 'follow-supervisor', answers: staffAnswers({ voice: { uploadIds: [id], links: [] } }) });
    expect(r.status).toBe(200);
    const aid = await idOf(r.json.trackingToken);
    const detail = (await http(owner(), 'GET', hire(`/${aid}`))).json;
    const file = (detail.files as any[]).find((f) => f.questionKey === 'voice');
    expect(file).toMatchObject({ kind: 'audio', mimeType: 'audio/mp4' });
    const url = await http(owner(), 'GET', hire(`/${aid}/files/${file.id}/url`));
    expect(url.status).toBe(200);
    expect(url.json.mimeType).toBe('audio/mp4');
  });
  it('the Surat Hud recitation in audio/mp4 is accepted for a Quran teacher and staff can play it', async () => {
    const token = oldToken();
    const id = await mp4Upload(token, 'quran_voice');
    const r = await http(null, 'POST', '/apply', { formToken: token, website: '', answers: goodAnswers({ subject: 'quran', audience_pref: 'arabs', also_arabic: false, also_islamic: false, quran_voice: { uploadIds: [id], links: [] } }) });
    expect(r.status).toBe(200);
    const aid = await idOf(r.json.trackingToken);
    const detail = (await http(manager(), 'GET', `/teacher-applications/${aid}`)).json;
    const file = (detail.files as any[]).find((f) => f.questionKey === 'quran_voice');
    expect(file.mimeType).toBe('audio/mp4');
    const url = await http(manager(), 'GET', `/teacher-applications/${aid}/files/${file.id}/url`);
    expect(url.status).toBe(200);
    expect(url.json.mimeType).toBe('audio/mp4');
  });
  it('a file that says audio/mp4 but is not one is refused', async () => {
    const token = oldToken();
    const up = await http(null, 'POST', '/apply/uploads', { formToken: token, questionKey: 'quran_voice', mimeType: 'audio/mp4', byteSize: 40, fileName: 'x.mp4' });
    objects.set(new URL(up.json.uploadUrl).pathname.slice(1), { bytes: Buffer.alloc(40, 7), mime: 'audio/mp4' });
    expect((await http(null, 'POST', `/apply/uploads/${up.json.uploadId}/complete`, { formToken: token })).status).toBe(400);
  });
  it('a refused upload says why in English when the applicant chose English', async () => {
    const token = oldToken();
    const r = await http(null, 'POST', '/apply/uploads?lang=en', { formToken: token, questionKey: 'quran_voice', mimeType: 'application/zip', byteSize: 10, fileName: 'x.zip' });
    expect(r.status).toBe(400);
    expect(r.json.error.message).toMatch(/not supported/);
  });
});
