/**
 * PD-99 over real HTTP.
 *
 *   1. The seven new subjects have a link and a form (a copy of the general form, no Quran recitation); the names are the known ones.
 *   2. Arabs / non-Arabs (Quran, Arabic, Islamic Studies): required; only the recordings that match the answer are asked and required.
 *   3. The Quran form's two yes/no questions with optional notes; the answers are stored and shown.
 *   4. The applicants list shows the answer and filters Arabs / non-Arabs ("both" under each); the trial instructions follow the answer.
 *   5. Adding a subject: link, form (a copy of the general form), names everywhere, permissions, no duplicates.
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
const PASSWORD = 'pd99-applications-spec-password-1';
const DOMAIN = 'pd99.qa.jawwid.test';
const SLUG = 'pd99-';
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




beforeAll(async () => {
  await g.prisma.$connect();
  await clearApplications();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-99 QA academy')`);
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




const owner = () => m.superAdmin.subject;
const teachersMgr = () => m.teachersManager.subject;
const sales = () => m.salesManager.subject;
const admin = (path = '') => `/teacher-applications${path}`;
const keysOf = (r: { json: any }) => (r.json.questions as any[]).map((q) => q.key);


const SEVEN = [
  ['islamic_studies', 'التربية الإسلامية', 'Islamic Studies'], ['biology', 'الأحياء', 'Biology'], ['chemistry', 'الكيمياء', 'Chemistry'],
  ['physics', 'الفيزياء', 'Physics'], ['geography', 'الجغرافيا', 'Geography'], ['history', 'التاريخ', 'History'], ['national_education', 'التربية الوطنية', 'National Education'],
] as const;
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(40, 1)]);
/** A recording uploaded for one question (the storage double stands in for the bucket). */
async function voice(token: string, questionKey: string, extra: Record<string, unknown> = {}): Promise<{ uploadIds: string[]; links: string[] }> {
  const up = await http(null, 'POST', '/apply/uploads', { formToken: token, questionKey, mimeType: 'audio/mpeg', byteSize: MP3.length, fileName: 'v.mp3', ...extra });
  expect(up.status).toBe(200);
  objects.set(new URL(up.json.uploadUrl).pathname.slice(1), { bytes: MP3, mime: 'audio/mpeg' });
  expect((await http(null, 'POST', `/apply/uploads/${up.json.uploadId}/complete`, { formToken: token, ...extra })).status).toBe(200);
  return { uploadIds: [up.json.uploadId], links: [] };
}
const submit = (token: string, subject: string | undefined, answers: Record<string, unknown>) =>
  http(null, 'POST', '/apply', { formToken: token, website: '', ...(subject ? { subject } : {}), answers });
const stored = async (trackingToken: string) =>
  (await g.prisma.$queryRaw<Array<{ id: string; subject: string; teaching_audience: string | null; answers: any[] }>>`
    SELECT id::text AS id, subject, teaching_audience, answers FROM chat.teacher_application WHERE token = ${trackingToken}`)[0]!;
const fieldOf = (r: { json: any }) => r.json.error?.detail?.field;

describe('1. the seven new subjects', () => {
  it('each has a link and a form: a copy of the general form, with no Quran recitation and no Arabs / non-Arabs question', async () => {
    const general = keysOf(await http(null, 'GET', '/apply/form'));
    for (const [key] of SEVEN.filter(([k]) => k !== 'islamic_studies')) {
      const f = await http(null, 'GET', `/apply/form?subject=${key}`);
      expect(f.status).toBe(200);
      expect(f.json.subject.value).toBe(key);
      expect(keysOf(f)).not.toContain('subject');
      expect(keysOf(f)).not.toContain('quran_voice');
      expect(keysOf(f)).not.toContain('audience_pref');
      expect(general.filter((k) => !['quran_voice', 'subject', 'audience_pref', 'intro_voice_ar', 'intro_voice_en'].includes(k)).every((k) => keysOf(f).includes(k))).toBe(true);
    }
    const islamic = await http(null, 'GET', '/apply/form?subject=islamic_studies');
    expect(keysOf(islamic)).toEqual(expect.arrayContaining(['audience_pref', 'intro_voice_en', 'intro_voice_ar']));
    expect(keysOf(islamic)).not.toContain('quran_voice');
  });
  it('the names are the known ones, in Arabic and in English, in the form, the subject line and the general form\'s choices', async () => {
    for (const [key, ar, en] of SEVEN) {
      expect((await http(null, 'GET', `/apply/form?subject=${key}`)).json.subject.label).toBe(ar);
      expect((await http(null, 'GET', `/apply/form?subject=${key}&lang=en`)).json.subject.label).toBe(en);
    }
    const ar = (await http(null, 'GET', '/apply/form')).json.questions.find((q: any) => q.key === 'subject').options;
    const en = (await http(null, 'GET', '/apply/form?lang=en')).json.questions.find((q: any) => q.key === 'subject').options;
    expect(ar.map((o: any) => o.label)).toEqual(['القرآن الكريم', 'اللغة العربية', 'التربية الإسلامية', 'الرياضيات', 'اللغة الإنجليزية', 'العلوم', 'الأحياء', 'الكيمياء', 'الفيزياء', 'الجغرافيا', 'التاريخ', 'التربية الوطنية']);
    expect(en.map((o: any) => o.label)).toEqual(['Holy Quran', 'Arabic Language', 'Islamic Studies', 'Mathematics', 'English Language', 'Science', 'Biology', 'Chemistry', 'Physics', 'Geography', 'History', 'National Education']);
    expect(ar.map((o: any) => o.value)).toEqual(['quran', 'arabic', 'islamic_studies', 'math', 'english', 'science', 'biology', 'chemistry', 'physics', 'geography', 'history', 'national_education']);
  });
  it('an application on a new subject\'s link is saved under it and shows in the admin list with its name', async () => {
    const r = await submit(oldToken(), 'biology', goodAnswers({ subject: undefined }));
    expect(r.status).toBe(200);
    expect((await stored(r.json.trackingToken)).subject).toBe('biology');
    const list = await http(teachersMgr(), 'GET', admin('?subject=biology'));
    expect(list.json.items.length).toBeGreaterThan(0);
    expect(list.json.items[0]).toMatchObject({ subject: 'biology', subjectName: { ar: 'الأحياء', en: 'Biology' }, teachingAudience: null });
    expect(list.json.subjects.map((s: any) => s.key)).toContain('national_education');
    const page = (await http(null, 'GET', `/apply/status/${r.json.trackingToken}`)).json;
    expect([page.subject, page.subjectName]).toEqual(['biology', 'الأحياء']);
    expect((await http(null, 'GET', `/apply/status/${r.json.trackingToken}?lang=en`)).json.subjectName).toBe('Biology');
  });
});

describe('2. Arabs or non-Arabs (Quran, Arabic, Islamic Studies)', () => {
  const asked = async (subject: string | undefined, picked: string | undefined) => {
    const f = await http(null, 'GET', subject ? `/apply/form?subject=${subject}` : '/apply/form');
    const answers: Record<string, unknown> = { subject: subject ?? 'arabic', ...(picked ? { audience_pref: picked } : {}) };
    return { f, answers };
  };
  it('the question is first in its step, required, with the Arabic and the English wording', async () => {
    for (const s of ['quran', 'arabic', 'islamic_studies']) {
      const q = (await http(null, 'GET', `/apply/form?subject=${s}`)).json.questions.find((x: any) => x.key === 'audience_pref');
      expect(q).toMatchObject({ kind: 'choice', required: true, step: 2, label: 'لمن تفضّل أن تدرّس؟' });
      expect(q.options.map((o: any) => [o.value, o.label])).toEqual([['arabs', 'عرب'], ['non_arabs', 'أعاجم (غير العرب)'], ['both', 'الاثنان']]);
      const en = (await http(null, 'GET', `/apply/form?subject=${s}&lang=en`)).json.questions.find((x: any) => x.key === 'audience_pref');
      expect([en.label, en.options.map((o: any) => o.label)]).toEqual(['Who do you prefer to teach?', ['Arabs', 'Non-Arabs', 'Both']]);
    }
    // not asked for the other subjects, even in the general form
    expect(keysOf(await http(null, 'GET', '/apply/form?subject=math'))).not.toContain('audience_pref');
    const general = (await http(null, 'GET', '/apply/form')).json.questions.find((x: any) => x.key === 'audience_pref');
    expect(general.condition).toEqual({ key: 'subject', in: ['quran', 'arabic', 'islamic_studies'] });
    void asked;
  });
  it('is required on the three subjects and ignored on the others', async () => {
    for (const s of ['quran', 'arabic', 'islamic_studies']) {
      const r = await submit(oldToken(), s, goodAnswers({ subject: undefined, audience_pref: undefined, also_arabic: false, also_islamic: false }));
      expect([s, r.status, fieldOf(r)]).toEqual([s, 400, 'audience_pref']);
    }
    const math = await submit(oldToken(), 'math', goodAnswers({ subject: undefined, audience_pref: 'non_arabs' }));
    expect(math.status).toBe(200);
    expect((await stored(math.json.trackingToken)).teaching_audience).toBeNull(); // not asked: the answer is ignored
  });
  it('Arabic and Islamic Studies: Arabs record in Arabic; non-Arabs one in English; both one in Arabic and one in English', async () => {
    for (const s of ['arabic', 'islamic_studies']) {
      const base = { subject: undefined as unknown };
      let token = oldToken();
      const noAr = await submit(token, s, goodAnswers({ ...base, audience_pref: 'arabs' }));
      expect([noAr.status, fieldOf(noAr)]).toEqual([400, 'intro_voice_ar']);
      const ar0 = await voice(token, 'intro_voice_ar', { subject: s });
      const arabs = await submit(token, s, goodAnswers({ ...base, audience_pref: 'arabs', intro_voice_ar: ar0 }));
      expect(arabs.status).toBe(200);
      const arow = await stored(arabs.json.trackingToken);
      expect(arow.teaching_audience).toBe('arabs');
      expect(arow.answers.map((a) => a.key)).toEqual(expect.arrayContaining(['audience_pref', 'intro_voice_ar']));
      expect(arow.answers.map((a) => a.key)).not.toContain('intro_voice_en');

      token = oldToken();
      const noEn = await submit(token, s, goodAnswers({ ...base, audience_pref: 'non_arabs' }));
      expect([noEn.status, fieldOf(noEn)]).toEqual([400, 'intro_voice_en']);
      const en = await voice(token, 'intro_voice_en', { subject: s });
      const non = await submit(token, s, goodAnswers({ ...base, audience_pref: 'non_arabs', intro_voice_en: en }));
      expect(non.status).toBe(200);
      const row = await stored(non.json.trackingToken);
      expect(row.teaching_audience).toBe('non_arabs');
      expect(row.answers.map((a) => a.key)).toEqual(expect.arrayContaining(['audience_pref', 'intro_voice_en']));
      expect(row.answers.map((a) => a.key)).not.toContain('intro_voice_ar');

      token = oldToken();
      const en2 = await voice(token, 'intro_voice_en', { subject: s });
      const onlyEn = await submit(token, s, goodAnswers({ ...base, audience_pref: 'both', intro_voice_en: en2 }));
      expect([onlyEn.status, fieldOf(onlyEn)]).toEqual([400, 'intro_voice_ar']);
      const ar2 = await voice(token, 'intro_voice_ar', { subject: s });
      const both = await submit(token, s, goodAnswers({ ...base, audience_pref: 'both', intro_voice_en: en2, intro_voice_ar: ar2 }));
      expect(both.status).toBe(200);
      expect((await stored(both.json.trackingToken)).teaching_audience).toBe('both');
    }
  });
  it('Quran: the Surat Hud recitation is required of every Quran teacher; non-Arabs also record the English introduction; Arabs only the recitation; both all', async () => {
    const q = { subject: undefined as unknown, also_arabic: false, also_islamic: false };
    let token = oldToken();
    const arabsNoVoice = await submit(token, 'quran', goodAnswers({ ...q, audience_pref: 'arabs' }));
    expect([arabsNoVoice.status, fieldOf(arabsNoVoice)]).toEqual([400, 'quran_voice']);
    const hud = await voice(token, 'quran_voice', { subject: 'quran' });
    expect((await submit(token, 'quran', goodAnswers({ ...q, audience_pref: 'arabs', quran_voice: hud }))).status).toBe(200);
    // an English recording sent by an Arabs-only teacher is not asked, so it is ignored
    token = oldToken();
    const hud2 = await voice(token, 'quran_voice', { subject: 'quran' });
    const en0 = await voice(token, 'intro_voice_en', { subject: 'quran' });
    const arabs = await submit(token, 'quran', goodAnswers({ ...q, audience_pref: 'arabs', quran_voice: hud2, intro_voice_en: en0 }));
    expect(arabs.status).toBe(200);
    expect((await stored(arabs.json.trackingToken)).answers.map((a) => a.key)).not.toContain('intro_voice_en');

    token = oldToken();
    const non = await submit(token, 'quran', goodAnswers({ ...q, audience_pref: 'non_arabs' }));
    expect([non.status, fieldOf(non)]).toEqual([400, 'quran_voice']); // the recitation is asked of non-Arabs too
    const hudN = await voice(token, 'quran_voice', { subject: 'quran' });
    const noEn = await submit(token, 'quran', goodAnswers({ ...q, audience_pref: 'non_arabs', quran_voice: hudN }));
    expect([noEn.status, fieldOf(noEn)]).toEqual([400, 'intro_voice_en']);
    const en = await voice(token, 'intro_voice_en', { subject: 'quran' });
    const ok = await submit(token, 'quran', goodAnswers({ ...q, audience_pref: 'non_arabs', quran_voice: hudN, intro_voice_en: en }));
    expect(ok.status).toBe(200);
    expect((await stored(ok.json.trackingToken)).answers.map((a) => a.key)).toEqual(expect.arrayContaining(['quran_voice', 'intro_voice_en']));

    token = oldToken();
    const en3 = await voice(token, 'intro_voice_en', { subject: 'quran' });
    const bothNoHud = await submit(token, 'quran', goodAnswers({ ...q, audience_pref: 'both', intro_voice_en: en3 }));
    expect([bothNoHud.status, fieldOf(bothNoHud)]).toEqual([400, 'quran_voice']);
    const hud3 = await voice(token, 'quran_voice', { subject: 'quran' });
    expect((await submit(token, 'quran', goodAnswers({ ...q, audience_pref: 'both', intro_voice_en: en3, quran_voice: hud3 }))).status).toBe(200);
  });
  it('the general form asks the same when one of the three is chosen, and nothing extra for another subject', async () => {
    const q = { also_arabic: false, also_islamic: false };
    const missing = await submit(oldToken(), undefined, goodAnswers({ subject: 'arabic', audience_pref: undefined }));
    expect([missing.status, fieldOf(missing)]).toEqual([400, 'audience_pref']);
    let token = oldToken();
    const en = await voice(token, 'intro_voice_en');
    const ok = await submit(token, undefined, goodAnswers({ subject: 'islamic_studies', audience_pref: 'non_arabs', intro_voice_en: en }));
    expect(ok.status).toBe(200);
    expect((await stored(ok.json.trackingToken))).toMatchObject({ subject: 'islamic_studies', teaching_audience: 'non_arabs' });
    expect((await submit(oldToken(), undefined, goodAnswers({ subject: 'physics', audience_pref: undefined }))).status).toBe(200);
    void q;
  });
  it('a value that is not a choice is refused', async () => {
    const r = await submit(oldToken(), 'arabic', goodAnswers({ subject: undefined, audience_pref: 'martians' }));
    expect([r.status, fieldOf(r)]).toEqual([400, 'audience_pref']);
  });
});

describe('3. Quran teachers who also teach Arabic or Islamic Studies (Quran form only)', () => {
  it('two separate yes/no questions, each with an optional note and a hint; in both languages; not in other forms', async () => {
    const ar = (await http(null, 'GET', '/apply/form?subject=quran')).json.questions;
    const by = Object.fromEntries(ar.map((x: any) => [x.key, x]));
    expect(by.also_arabic).toMatchObject({ kind: 'yesno', required: true, label: 'هل تدرّس اللغة العربية أيضًا؟' });
    expect(by.also_islamic).toMatchObject({ kind: 'yesno', required: true, label: 'هل تدرّس التربية الإسلامية أيضًا؟' });
    expect(by.also_arabic_note).toMatchObject({ kind: 'text', required: false, help: 'مثال: مع الأطفال الصغار فقط' });
    expect(by.also_islamic_note).toMatchObject({ kind: 'text', required: false, help: 'مثال: مع الأطفال الصغار فقط' });
    const en = Object.fromEntries((await http(null, 'GET', '/apply/form?subject=quran&lang=en')).json.questions.map((x: any) => [x.key, x]));
    expect([en.also_arabic.label, en.also_islamic.label, en.also_arabic_note.help]).toEqual(['Do you also teach Arabic Language?', 'Do you also teach Islamic Studies?', 'Example: young children only']);
    for (const s of ['arabic', 'math', 'islamic_studies']) expect(keysOf(await http(null, 'GET', `/apply/form?subject=${s}`)).filter((k) => k.startsWith('also_'))).toEqual([]);
    expect(keysOf(await http(null, 'GET', '/apply/form')).filter((k) => k.startsWith('also_'))).toEqual([]);
  });
  it('both answers are required; the notes are optional; everything is stored with its wording', async () => {
    const base = { subject: undefined as unknown, audience_pref: 'non_arabs' };
    let token = oldToken();
    const en = await voice(token, 'intro_voice_en', { subject: 'quran' });
    const hudB = await voice(token, 'quran_voice', { subject: 'quran' });
    Object.assign(base, { quran_voice: hudB });
    const none = await submit(token, 'quran', goodAnswers({ ...base, intro_voice_en: en }));
    expect([none.status, fieldOf(none)]).toEqual([400, 'also_arabic']);
    const half = await submit(token, 'quran', goodAnswers({ ...base, intro_voice_en: en, also_arabic: true }));
    expect([half.status, fieldOf(half)]).toEqual([400, 'also_islamic']);
    const ok = await submit(token, 'quran', goodAnswers({ ...base, intro_voice_en: en, also_arabic: true, also_arabic_note: 'مع الأطفال الصغار فقط', also_islamic: false }));
    expect(ok.status).toBe(200);
    const row = await stored(ok.json.trackingToken);
    const by = Object.fromEntries(row.answers.map((a: any) => [a.key, a]));
    expect(by.also_arabic).toMatchObject({ value: true, label: 'هل تدرّس اللغة العربية أيضًا؟' });
    expect(by.also_arabic_note).toMatchObject({ value: 'مع الأطفال الصغار فقط', label: 'ملاحظة عن تدريس اللغة العربية (اختياري)' });
    expect(by.also_islamic).toMatchObject({ value: false });
    expect(by.also_islamic_note).toBeUndefined();
    // the staff file shows them
    const detail = (await http(teachersMgr(), 'GET', admin(`/${row.id}`))).json;
    expect(detail.answers.map((a: any) => a.key)).toEqual(expect.arrayContaining(['also_arabic', 'also_arabic_note', 'also_islamic']));
    expect(detail.teachingAudience).toBe('non_arabs');
  });
});

describe('4. the applicants list and the trial instructions', () => {
  let ids: Record<string, string> = {};
  beforeAll(async () => {
    for (const [name, picked] of [['arabs', 'arabs'], ['non', 'non_arabs'], ['both', 'both']] as const) {
      const token = oldToken();
      const answers: Record<string, unknown> = { subject: undefined, audience_pref: picked, also_arabic: false, also_islamic: false };
      if (picked !== 'arabs') answers.intro_voice_en = await voice(token, 'intro_voice_en', { subject: 'arabic' });
      if (picked !== 'non_arabs') answers.intro_voice_ar = await voice(token, 'intro_voice_ar', { subject: 'arabic' });
      const r = await submit(token, 'arabic', goodAnswers({ ...answers, name: `مقدم ${name}` }));
      expect(r.status).toBe(200);
      ids[name] = (await stored(r.json.trackingToken)).id;
    }
  });
  it('shows each applicant\'s answer, and filters: Arabs include "both", non-Arabs include "both"', async () => {
    const all = (await http(teachersMgr(), 'GET', admin('?subject=arabic'))).json.items as any[];
    expect(all.find((i) => i.id === ids.non).teachingAudience).toBe('non_arabs');
    const arabs = (await http(teachersMgr(), 'GET', admin('?audience=arabs'))).json.items as any[];
    const non = (await http(teachersMgr(), 'GET', admin('?audience=non_arabs'))).json.items as any[];
    expect(arabs.map((i) => i.id)).toEqual(expect.arrayContaining([ids.arabs, ids.both]));
    expect(arabs.map((i) => i.id)).not.toContain(ids.non);
    expect(non.map((i) => i.id)).toEqual(expect.arrayContaining([ids.non, ids.both]));
    expect(non.map((i) => i.id)).not.toContain(ids.arabs);
    expect((await http(teachersMgr(), 'GET', admin('?audience=arabs&subject=math'))).json.items.every((i: any) => i.teachingAudience === null || i.teachingAudience !== 'non_arabs')).toBe(true);
  });
  it('the first interview sends: Arabs the Khaliji/Fusha rule; non-Arabs "the lesson is in English" instead; both the rule and the English line', async () => {
    const interview = { to: 'first_interview', interviewAt: new Date(Date.now() + 48 * 3_600_000).toISOString(), timeZone: 'Asia/Riyadh', meetingLink: 'https://meet.qa.jawwid.test/r' };
    const text = async (id: string) => {
      expect((await http(m.teacherSupervisors[0]!.subject, 'POST', admin(`/${id}/stage`), interview)).status).toBe(201);
      return (await http(teachersMgr(), 'GET', admin(`/${id}`))).json.outgoingText as string;
    };
    const dialect = 'غير مسموح باستخدام اللهجة العامية';
    const arabs = await text(ids.arabs!), non = await text(ids.non!), both = await text(ids.both!);
    expect(arabs).toContain(dialect);
    expect(arabs).not.toContain('given in English');
    expect(non).toContain('The lesson is given in English');
    expect(non).not.toContain(dialect);
    expect(both).toContain(dialect);
    expect(both).toContain('Part of the lesson is given in English');
    const page = (await http(null, 'GET', `/apply/status/${(await g.prisma.$queryRaw<Array<{ token: string }>>`SELECT token FROM chat.teacher_application WHERE id = ${ids.non}::uuid`)[0]!.token}`)).json;
    expect(page.trialInstructions).toContain('The lesson is given in English');
    // a subject that is not one of the three keeps the dialect rule whatever was sent
    const bio = await submit(oldToken(), 'biology', goodAnswers({ subject: undefined, audience_pref: 'non_arabs' }));
    const bioId = (await stored(bio.json.trackingToken)).id;
    expect(await text(bioId)).toContain(dialect);
  });
  it('the texts are editable by the teachers supervision, and listed with each subject by its name', async () => {
    const texts = (await http(teachersMgr(), 'GET', admin('/form/texts'))).json.texts as any[];
    const keys = texts.map((t) => t.key);
    expect(keys).toEqual(expect.arrayContaining(['trial.non_arabs', 'trial.both', 'trial.biology', 'trial.islamic_studies', 'trial.national_education']));
    expect(texts.find((t) => t.key === 'trial.biology').label).toContain('الأحياء');
    expect((await http(teachersMgr(), 'PUT', admin('/form/texts/trial.non_arabs'), { body: 'الشرح بالإنجليزية فقط' })).status).toBe(200);
    expect((await http(sales(), 'PUT', admin('/form/texts/trial.non_arabs'), { body: 'x' })).status).toBe(403);
  });
});

describe('5. adding a subject', () => {
  it('creates its link and its form, a copy of the general form (same names everywhere)', async () => {
    const r = await http(teachersMgr(), 'POST', admin('/form/subjects'), { nameAr: 'اللغة الفرنسية', nameEn: 'French Language' });
    expect(r.status).toBe(201);
    const row = r.json.subjects.find((s: any) => s.nameEn === 'French Language');
    expect(row).toMatchObject({ subject: 'french_language', nameAr: 'اللغة الفرنسية', builtin: false, path: '/apply/subjects/french_language', url: 'https://apply.qa.jawwid.test/apply/subjects/french_language', audienceLinks: [] });
    expect(row.questionCount).toBeGreaterThan(10);
    const f = await http(null, 'GET', '/apply/form?subject=french_language');
    expect(f.status).toBe(200);
    expect(f.json.subject).toEqual({ value: 'french_language', label: 'اللغة الفرنسية' });
    expect((await http(null, 'GET', '/apply/form?subject=french_language&lang=en')).json.subject.label).toBe('French Language');
    expect(keysOf(f)).toEqual(expect.arrayContaining(['name', 'whatsapp', 'email', 'qualification', 'laptop']));
    expect(keysOf(f)).not.toContain('audience_pref');
    // the general form lists it
    const options = (await http(null, 'GET', '/apply/form?lang=en')).json.questions.find((q: any) => q.key === 'subject').options;
    expect(options.at(-1)).toEqual({ value: 'french_language', label: 'French Language' });
    // it takes an application, in the list under its name
    const app1 = await submit(oldToken(), 'french_language', goodAnswers({ subject: undefined }));
    expect(app1.status).toBe(200);
    const via = await submit(oldToken(), undefined, goodAnswers({ subject: 'french_language' }));
    expect(via.status).toBe(200);
    const items = (await http(teachersMgr(), 'GET', admin('?subject=french_language'))).json.items as any[];
    expect(items.length).toBe(2);
    expect(items[0].subjectName).toEqual({ ar: 'اللغة الفرنسية', en: 'French Language' });
    expect((await http(teachersMgr(), 'GET', admin('/form/texts'))).json.texts.find((t: any) => t.key === 'trial.french_language').label).toContain('اللغة الفرنسية');
  });
  it('its form is its own: editing it leaves the general form and the other subjects as they were', async () => {
    const before = JSON.stringify((await http(teachersMgr(), 'GET', admin('/form/questions'))).json.questions);
    const q = (await http(teachersMgr(), 'GET', admin('/form/questions?subject=french_language'))).json.questions.find((x: any) => x.key === 'laptop');
    expect((await http(teachersMgr(), 'DELETE', admin(`/form/questions/${q.id}`))).status).toBe(200);
    expect(keysOf(await http(null, 'GET', '/apply/form?subject=french_language'))).not.toContain('laptop');
    expect(JSON.stringify((await http(teachersMgr(), 'GET', admin('/form/questions'))).json.questions)).toBe(before);
    expect(keysOf(await http(null, 'GET', '/apply/form?subject=math'))).toContain('laptop');
  });
  it('refuses a duplicate name, a blank or too-long name; the same people who edit the forms may add; nobody else', async () => {
    expect((await http(teachersMgr(), 'POST', admin('/form/subjects'), { nameAr: 'اللغة الفرنسية', nameEn: 'French 2' })).status).toBe(409);
    expect((await http(teachersMgr(), 'POST', admin('/form/subjects'), { nameAr: 'مادة جديدة', nameEn: 'french language' })).status).toBe(409);
    expect((await http(teachersMgr(), 'POST', admin('/form/subjects'), { nameAr: '', nameEn: 'X' })).status).toBe(400);
    expect((await http(teachersMgr(), 'POST', admin('/form/subjects'), { nameAr: 'ص'.repeat(81), nameEn: 'X' })).status).toBe(400);
    expect((await http(sales(), 'POST', admin('/form/subjects'), { nameAr: 'الألمانية', nameEn: 'German' })).status).toBe(403);
    expect((await http(null, 'POST', admin('/form/subjects'), { nameAr: 'الألمانية', nameEn: 'German' })).status).toBe(401);
    expect((await http(owner(), 'POST', admin('/form/subjects'), { nameAr: 'الألمانية', nameEn: 'German' })).status).toBe(201);
  });
  it('a name with no Latin letters still gets a valid, unique key; and an unknown subject stays refused', async () => {
    const r = await http(teachersMgr(), 'POST', admin('/form/subjects'), { nameAr: 'اللغة الصينية', nameEn: '中文' });
    expect(r.status).toBe(201);
    const key = r.json.subjects.find((s: any) => s.nameAr === 'اللغة الصينية').subject;
    expect(key).toMatch(/^[a-z][a-z0-9_]{1,39}$/);
    expect((await http(null, 'GET', '/apply/form?subject=astrology')).status).toBe(400);
  });
  it('the ready links of the three subjects: Arabs and non-Arabs, with their addresses', async () => {
    const r = await http(teachersMgr(), 'GET', admin('/form/subjects'));
    const quran = r.json.subjects.find((s: any) => s.subject === 'quran');
    expect(quran.audienceLinks).toEqual([
      { audience: 'arabs', path: '/apply/subjects/quran/arabs', url: 'https://apply.qa.jawwid.test/apply/subjects/quran/arabs' },
      { audience: 'non_arabs', path: '/apply/subjects/quran/non-arabs', url: 'https://apply.qa.jawwid.test/apply/subjects/quran/non-arabs' },
    ]);
    expect(r.json.subjects.find((s: any) => s.subject === 'islamic_studies').audienceLinks).toHaveLength(2);
    expect(r.json.subjects.find((s: any) => s.subject === 'math').audienceLinks).toEqual([]);
  });
});
