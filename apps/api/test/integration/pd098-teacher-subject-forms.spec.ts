/**
 * PD-98 over real HTTP: a direct link and an editable form for each teaching subject.
 *
 *   1. /apply/form?subject=<s>: that subject's questions, the subject already chosen and not asked; an unknown subject is refused.
 *   2. An application on a subject's link is saved under that subject (whatever the body says) and shows under it in the admin.
 *   3. Editing one subject's form (add, edit, reorder, remove) never changes another subject's or the general form.
 *   4. The general /apply form keeps working. A staff job cannot be combined with a subject.
 *   5. Permissions: the teachers department and the owner edit; a parent / nobody are refused.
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
const PASSWORD = 'pd98-applications-spec-password-1';
const DOMAIN = 'pd98.qa.jawwid.test';
const SLUG = 'pd98-';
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
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-98 QA academy')`);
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




// PD-99: twelve built-in subjects now (the first five are PD-98's)
const SUBJECTS = ['quran', 'arabic', 'islamic_studies', 'math', 'english', 'science', 'biology', 'chemistry', 'physics', 'geography', 'history', 'national_education'] as const;
const owner = () => m.superAdmin.subject;
const teachersMgr = () => m.teachersManager.subject;
const sales = () => m.salesManager.subject;
const admin = (path = '') => `/teacher-applications${path}`;
const keysOf = (r: { json: any }) => (r.json.questions as any[]).map((q) => q.key);

describe('1. a subject link', () => {
  it('serves that subject\'s form with the subject chosen and not asked', async () => {
    for (const s of SUBJECTS) {
      const f = await http(null, 'GET', `/apply/form?subject=${s}`);
      expect(f.status).toBe(200);
      expect(f.json.subject.value).toBe(s);
      expect(keysOf(f)).not.toContain('subject');
      expect(keysOf(f)).toEqual(expect.arrayContaining(['name', 'whatsapp', 'email']));
    }
    expect((await http(null, 'GET', '/apply/form?subject=quran')).json.questions.map((q: any) => q.key)).toContain('quran_voice');
    expect(keysOf(await http(null, 'GET', '/apply/form?subject=math'))).not.toContain('quran_voice'); // meant for the Quran only
    const general = await http(null, 'GET', '/apply/form');
    expect(general.json.subject).toBeNull();
    expect(keysOf(general)).toContain('subject');
  });
  it('refuses an unknown subject, and a subject together with a staff job', async () => {
    expect((await http(null, 'GET', '/apply/form?subject=astrology')).status).toBe(400);
    expect((await http(null, 'GET', '/apply/form?subject=math&job=follow-supervisor')).status).toBe(400);
  });
});

describe('2. applying on a subject link', () => {
  it('is saved under the link\'s subject, even if the body says another', async () => {
    const r = await http(null, 'POST', '/apply', { formToken: oldToken(), website: '', subject: 'math', answers: goodAnswers({ subject: 'quran' }) });
    expect(r.status).toBe(200);
    const row = (await g.prisma.$queryRaw<Array<{ subject: string; circle: string }>>`SELECT subject, circle FROM chat.teacher_application WHERE token = ${r.json.trackingToken}`)[0]!;
    expect(row).toEqual({ subject: 'math', circle: 'teacher' });
    const list = await http(teachersMgr(), 'GET', admin('?subject=math'));
    expect(list.json.items.some((i: any) => i.subject === 'math')).toBe(true);
    expect((await http(teachersMgr(), 'GET', admin('?subject=quran'))).json.items).toHaveLength(0);
    expect((await http(null, 'GET', `/apply/status/${r.json.trackingToken}`)).status).toBe(200);
  });
  it('the quran link asks for the recitation; another subject does not', async () => {
    const noVoice = await http(null, 'POST', '/apply', { formToken: oldToken(), website: '', subject: 'quran', answers: goodAnswers({ also_arabic: false, also_islamic: false }) });
    expect([noVoice.status, noVoice.json.error.detail.field]).toEqual([400, 'quran_voice']);
    expect((await http(null, 'POST', '/apply', { formToken: oldToken(), website: '', subject: 'science', answers: goodAnswers() })).status).toBe(200);
  });
  it('the general form still works and keeps the subject the applicant chose', async () => {
    const r = await apply({ subject: 'english' });
    expect(r.status).toBe(200);
    expect((await g.prisma.$queryRaw<Array<{ subject: string }>>`SELECT subject FROM chat.teacher_application WHERE token = ${r.json.trackingToken}`)[0]!.subject).toBe('english');
  });
});

describe('3. editing one subject never changes another', () => {
  it('lists the subjects with their direct links', async () => {
    const r = await http(teachersMgr(), 'GET', admin('/form/subjects'));
    expect(r.status).toBe(200);
    expect(r.json.subjects.map((s: any) => s.subject)).toEqual([...SUBJECTS]);
    expect(r.json.subjects.find((x: any) => x.subject === 'math')).toMatchObject({ subject: 'math', path: '/apply/subjects/math', url: 'https://apply.qa.jawwid.test/apply/subjects/math' });
    expect(r.json.general).toMatchObject({ path: '/apply', url: 'https://apply.qa.jawwid.test/apply' });
  });
  it('add, edit, reorder and remove on math leave the other subjects and the general form as they were', async () => {
    const before = Object.fromEntries(await Promise.all([...SUBJECTS, 'general'].map(async (s) => [s, JSON.stringify((await http(teachersMgr(), 'GET', admin(`/form/questions${s === 'general' ? '' : `?subject=${s}`}`))).json.questions)])));
    const math = await http(teachersMgr(), 'GET', admin('/form/questions?subject=math'));
    expect(math.json.subject).toBe('math');
    expect(keysOf(math)).not.toContain('subject');

    const added = await http(teachersMgr(), 'POST', admin('/form/questions?subject=math'), { kind: 'text', step: 2, label: 'ما المنهج الذي تدرّسه؟', required: true });
    expect(added.status).toBe(201);
    const newQ = added.json.questions.find((q: any) => q.labelAr === 'ما المنهج الذي تدرّسه؟');
    expect(newQ).toBeTruthy();
    expect(keysOf(await http(null, 'GET', '/apply/form?subject=math'))).toContain(newQ.key);

    const edited = await http(teachersMgr(), 'PATCH', admin(`/form/questions/${newQ.id}`), { kind: 'text', step: 2, label: 'ما المنهج؟', required: false });
    expect(edited.status).toBe(200);
    expect(edited.json.subject).toBe('math');

    const order = (edited.json.questions as any[]).map((q) => ({ id: q.id, step: q.step })).reverse();
    expect((await http(teachersMgr(), 'POST', admin('/form/questions/reorder?subject=math'), { order })).status).toBe(201);

    for (const s of [...SUBJECTS.filter((x) => x !== 'math'), 'general']) {
      const now = JSON.stringify((await http(teachersMgr(), 'GET', admin(`/form/questions${s === 'general' ? '' : `?subject=${s}`}`))).json.questions);
      expect([s, now]).toEqual([s, before[s]]);
      expect(keysOf(await http(null, 'GET', `/apply/form${s === 'general' ? '' : `?subject=${s}`}`))).not.toContain(newQ.key);
    }

    const removed = await http(teachersMgr(), 'DELETE', admin(`/form/questions/${newQ.id}`));
    expect(removed.status).toBe(200);
    expect(keysOf(await http(null, 'GET', '/apply/form?subject=math'))).not.toContain(newQ.key);
  });
  it('an older application keeps what it was asked after its subject form changes', async () => {
    const r = await http(null, 'POST', '/apply', { formToken: oldToken(), website: '', subject: 'arabic', answers: goodAnswers() });
    expect(r.status).toBe(200);
    const q = (await http(teachersMgr(), 'GET', admin('/form/questions?subject=arabic'))).json.questions.find((x: any) => x.key === 'laptop');
    expect((await http(teachersMgr(), 'DELETE', admin(`/form/questions/${q.id}`))).status).toBe(200);
    const id = (await g.prisma.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM chat.teacher_application WHERE token = ${r.json.trackingToken}`)[0]!.id;
    const detail = await http(teachersMgr(), 'GET', admin(`/${id}`));
    expect(detail.json.answers.some((a: any) => a.key === 'laptop')).toBe(true);
  });
  it('the essential questions of a subject form cannot be removed', async () => {
    const name = (await http(teachersMgr(), 'GET', admin('/form/questions?subject=science'))).json.questions.find((x: any) => x.key === 'name');
    expect((await http(teachersMgr(), 'DELETE', admin(`/form/questions/${name.id}`))).status).toBe(409);
  });
  it('the owner may edit; sales and nobody may not', async () => {
    expect((await http(owner(), 'GET', admin('/form/questions?subject=quran'))).status).toBe(200);
    expect((await http(sales(), 'GET', admin('/form/questions?subject=quran'))).status).toBe(403);
    expect((await http(sales(), 'GET', admin('/form/subjects'))).status).toBe(403);
    expect((await http(null, 'GET', admin('/form/subjects'))).status).toBe(401);
    expect((await http(teachersMgr(), 'GET', admin('/form/questions?subject=astrology'))).status).toBe(400);
  });
});
