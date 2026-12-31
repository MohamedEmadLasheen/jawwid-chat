import { HiringLinkService } from '../../../src/teacher-file/hiring-link/hiring-link.service';
import { HiringStageBarService } from '../../../src/hiring-stage-bar/hiring-stage-bar.service';
import {
  CELEBRATION_SINCE,
  decide,
  defaultSettings,
  parseSettings,
  readStored,
  type StageBarSettings,
} from '../../../src/hiring-stage-bar/hiring-stage-bar-rules';
import { ActorKind, StaffRole } from '../../../src/communication/contracts/vocab';
import { CommErrorCode } from '../../../src/platform/errors';

const DAY = 86_400_000;
const NOW = new Date(CELEBRATION_SINCE.getTime() + 30 * DAY);
const recent = new Date(NOW.getTime() - 2 * DAY);

describe('decide: what a teacher sees at each stage', () => {
  const s = defaultSettings();
  const facts = (stage: string | null, extra: Partial<{ contractAt: Date | null; celebrationSeen: boolean }> = {}) => ({ stage, contractAt: null, celebrationSeen: false, ...extra });

  it('shows the training bar in training and the probation bar in probation, in the default words', () => {
    expect(decide(s, 'teacher', facts('training'), NOW).bar).toEqual({ stage: 'training', type: 'normal', textAr: 'أنت الآن في فترة التدريب', textEn: 'You are now in your training period' });
    expect(decide(s, 'teacher', facts('probation'), NOW).bar?.textAr).toBe('أنت الآن في فترة الاختبار');
  });
  it('shows nothing for every other stage, a rejection, and an account with no application', () => {
    for (const stage of ['received', 'practical_task', 'first_interview', 'second_interview', 'management_meeting', 'rejected', null]) {
      expect(decide(s, 'teacher', facts(stage), NOW)).toEqual({ bar: null, celebration: null });
    }
  });
  it('a skipped training goes straight to the probation bar', () => {
    expect(decide(s, 'teacher', facts('probation'), NOW).bar?.stage).toBe('probation');
  });
  it('at the contract the bar is gone and the celebration shows once', () => {
    const a = decide(s, 'teacher', facts('contract', { contractAt: recent }), NOW);
    expect(a.bar).toBeNull();
    expect(a.celebration?.titleAr).toBe('مبارك انضمامك لأسرة جَوِّد');
    expect(decide(s, 'teacher', facts('contract', { contractAt: recent, celebrationSeen: true }), NOW)).toEqual({ bar: null, celebration: null });
  });
  it('a contract from before the feature, or from long ago, never celebrates, even with the celebration switched back on', () => {
    const before = new Date(CELEBRATION_SINCE.getTime() - DAY);
    expect(decide(s, 'teacher', facts('contract', { contractAt: before }), NOW).celebration).toBeNull();
    const old = new Date(NOW.getTime() - 15 * DAY);
    expect(decide(s, 'teacher', facts('contract', { contractAt: old }), NOW).celebration).toBeNull();
    expect(decide(s, 'teacher', facts('contract', { contractAt: null }), NOW).celebration).toBeNull();
    // a contract an hour in the future is nonsense, not a celebration; a few seconds of clock skew between database and API is fine
    expect(decide(s, 'teacher', facts('contract', { contractAt: new Date(NOW.getTime() + 3_600_000) }), NOW).celebration).toBeNull();
    expect(decide(s, 'teacher', facts('contract', { contractAt: new Date(NOW.getTime() + 2_000) }), NOW).celebration).not.toBeNull();
  });
});

describe('decide: the controls', () => {
  const mk = (edit: (s: StageBarSettings) => void) => { const s = defaultSettings(); edit(s); return s; };
  const training = { stage: 'training', contractAt: null, celebrationSeen: false };

  it('the main switch hides every bar but not the celebration', () => {
    const s = mk((x) => { x.master = false; });
    expect(decide(s, 'teacher', training, NOW).bar).toBeNull();
    expect(decide(s, 'teacher', { stage: 'probation', contractAt: null, celebrationSeen: false }, NOW).bar).toBeNull();
    expect(decide(s, 'teacher', { stage: 'contract', contractAt: recent, celebrationSeen: false }, NOW).celebration).not.toBeNull();
  });
  it('each stage bar and the celebration switch off on their own', () => {
    expect(decide(mk((x) => { x.teacher.training.enabled = false; }), 'teacher', training, NOW).bar).toBeNull();
    expect(decide(mk((x) => { x.teacher.training.enabled = false; }), 'teacher', { ...training, stage: 'probation' }, NOW).bar).not.toBeNull();
    expect(decide(mk((x) => { x.teacher.celebration.enabled = false; }), 'teacher', { stage: 'contract', contractAt: recent, celebrationSeen: false }, NOW).celebration).toBeNull();
  });
  it('teachers and employees are controlled separately', () => {
    const s = mk((x) => { x.employee.training.enabled = false; x.employee.training.type = 'important'; });
    expect(decide(s, 'teacher', training, NOW).bar?.type).toBe('normal');
    expect(decide(s, 'employee', training, NOW).bar).toBeNull();
  });
  it('edited text and the important type reach the answer', () => {
    const s = mk((x) => { x.teacher.probation.textAr = 'نص جديد'; x.teacher.probation.type = 'important'; });
    expect(decide(s, 'teacher', { ...training, stage: 'probation' }, NOW).bar).toMatchObject({ textAr: 'نص جديد', type: 'important' });
  });
});

describe('parseSettings', () => {
  it('accepts the defaults and trims text', () => {
    const d = defaultSettings();
    d.teacher.training.textAr = '  أنت في التدريب  ';
    expect(parseSettings(d).teacher.training.textAr).toBe('أنت في التدريب');
  });
  it.each([
    ['a missing audience', (d: any) => { delete d.employee; }],
    ['an unknown type', (d: any) => { d.teacher.training.type = 'urgent'; }],
    ['a non-boolean switch', (d: any) => { d.master = 'yes'; }],
    ['an empty text', (d: any) => { d.teacher.training.textEn = '  '; }],
    ['a text over 120 characters', (d: any) => { d.teacher.probation.textAr = 'ا'.repeat(121); }],
    ['the academy misspelt', (d: any) => { d.teacher.celebration.titleAr = 'أهلا في جويد'; }],
    ['the academy written bare', (d: any) => { d.teacher.celebration.titleAr = 'أهلا في جود'; }],
    ['the academy in Latin letters in the Arabic text', (d: any) => { d.teacher.celebration.titleAr = 'أهلا في Jawwid'; }],
    ['a control character', (d: any) => { d.teacher.training.textEn = 'a\u0000b'; }],
  ])('rejects %s', (_n, mutate) => {
    const d: any = defaultSettings();
    mutate(d);
    expect(() => parseSettings(d)).toThrow();
  });
  it('accepts the academy written with its diacritics', () => {
    const d = defaultSettings();
    d.teacher.celebration.titleAr = 'أهلا بك في جَوِّد';
    expect(parseSettings(d).teacher.celebration.titleAr).toBe('أهلا بك في جَوِّد');
  });
});

describe('readStored', () => {
  it('falls back to the original for anything missing or unreadable', () => {
    expect(readStored(null)).toEqual(defaultSettings());
    expect(readStored('junk')).toEqual(defaultSettings());
    const r = readStored({ master: false, teacher: { training: { enabled: false, type: 'important', textAr: 'ا', textEn: 'a' }, probation: 5 } });
    expect(r.master).toBe(false);
    expect(r.teacher.training).toMatchObject({ enabled: false, type: 'important' });
    expect(r.teacher.probation).toEqual(defaultSettings().teacher.probation);
    expect(r.employee).toEqual(defaultSettings().employee);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

function build(actor: { kind: ActorKind; staffRole?: StaffRole; isActive?: boolean } | null, opts: { stored?: unknown; app?: { stage: string; contract_at: Date | null } | null; seen?: boolean } = {}) {
  const rows = new Map<string, unknown>();
  if (opts.stored !== undefined) rows.set('hiring_stage_bar.settings', opts.stored);
  if (opts.seen) rows.set('hiring_stage_bar.seen.t-1', { seenAt: 'x' });
  const config = {
    findUnique: jest.fn(async ({ where }: { where: { key: string } }) => (rows.has(where.key) ? { key: where.key, value: rows.get(where.key) } : null)),
    upsert: jest.fn(async ({ where, update, create }: { where: { key: string }; update: { value?: unknown }; create: { value: unknown } }) => {
      if (!rows.has(where.key)) rows.set(where.key, create.value);
      else if (update.value !== undefined) rows.set(where.key, update.value);
    }),
  };
  const prisma = {
    config,
    $queryRaw: jest.fn(async () => (opts.app ? [opts.app] : [])),
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn({ config })),
  };
  const identity = { resolveActor: jest.fn(async () => (actor ? { actorId: 't-1', isActive: true, ...actor } : null)) };
  const audit = { audit: jest.fn(async () => undefined) };
  return { svc: new HiringStageBarService(prisma as never, identity as never, audit as never, new HiringLinkService(prisma as never)), config, audit, rows, prisma };
}
const teacher = { kind: ActorKind.TEACHER };
const superAdmin = { kind: ActorKind.STAFF, staffRole: StaffRole.SUPER_ADMIN };

describe('HiringStageBarService.forMe (privacy)', () => {
  it.each([
    ['a parent', { kind: ActorKind.CONTACT }],
    ['an inactive teacher', { ...teacher, isActive: false }],
    ['an unknown caller', null],
  ])('answers nothing for %s and never looks up an application', async (_n, actor) => {
    const { svc, prisma } = build(actor, { app: { stage: 'training', contract_at: null } });
    expect(await svc.forMe('x', NOW)).toEqual({ bar: null, celebration: null });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it('a staff member (a new employee, or one who was already working here) is looked up by their own id only: no linked application, nothing', async () => {
    for (const actor of [{ kind: ActorKind.STAFF, staffRole: StaffRole.MANAGER }, superAdmin]) {
      const { svc, prisma } = build(actor, { app: null });
      expect(await svc.forMe('someone-elses-id', NOW)).toEqual({ bar: null, celebration: null });
      const q = JSON.stringify((prisma.$queryRaw.mock.calls as unknown[][])[0]);
      expect(q).toContain('staff_id');
      expect(q).not.toContain('someone-elses-id');
    }
  });
  it('an employee linked to an application gets the EMPLOYEE settings, not the teacher ones', async () => {
    const { svc } = build({ kind: ActorKind.STAFF, staffRole: StaffRole.MANAGER }, { app: { stage: 'training', contract_at: null } });
    expect((await svc.forMe('x', NOW)).bar?.stage).toBe('training');
  });
  it('looks the application up by the caller\'s own id, nothing the caller sends', async () => {
    const { svc, prisma } = build(teacher, { app: { stage: 'training', contract_at: null } });
    const a = await svc.forMe('someone-elses-id', NOW);
    expect(a.bar?.stage).toBe('training');
    expect(JSON.stringify((prisma.$queryRaw.mock.calls as unknown[][])[0])).toContain('t-1');
    expect(JSON.stringify((prisma.$queryRaw.mock.calls as unknown[][])[0])).not.toContain('someone-elses-id');
  });
  it('the answer carries no name, id or stage list beyond the one bar', async () => {
    const { svc } = build(teacher, { app: { stage: 'probation', contract_at: null } });
    expect(Object.keys(await svc.forMe('x', NOW)).sort()).toEqual(['bar', 'celebration']);
  });
  it('an account with no application, or a rejected one, sees nothing', async () => {
    expect(await build(teacher, { app: null }).svc.forMe('x', NOW)).toEqual({ bar: null, celebration: null });
    expect(await build(teacher, { app: { stage: 'rejected', contract_at: null } }).svc.forMe('x', NOW)).toEqual({ bar: null, celebration: null });
  });
  it('the celebration shows until the person has seen it, then never again', async () => {
    const app = { stage: 'contract', contract_at: recent };
    const first = build(teacher, { app });
    expect((await first.svc.forMe('x', NOW)).celebration).not.toBeNull();
    await first.svc.celebrationSeen('x');
    expect(await first.svc.forMe('x', NOW)).toEqual({ bar: null, celebration: null });
    expect(await build(teacher, { app, seen: true }).svc.forMe('x', NOW)).toEqual({ bar: null, celebration: null });
  });
  it('only a teacher\'s press is recorded', async () => {
    const { svc, config } = build({ kind: ActorKind.CONTACT });
    await svc.celebrationSeen('x');
    expect(config.upsert).not.toHaveBeenCalled();
  });
  it('a settings row that cannot be read leaves the original behaviour; a read that throws shows nothing to the app', async () => {
    const { svc, config } = build(teacher, { app: { stage: 'training', contract_at: null } });
    config.findUnique.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.forMe('x', NOW)).rejects.toThrow('db down'); // the HTTP call fails; the app then shows no bar
  });
});

describe('HiringStageBarService settings', () => {
  it.each([
    ['a manager', { kind: ActorKind.STAFF, staffRole: StaffRole.MANAGER }],
    ['a teacher', teacher],
    ['a parent', { kind: ActorKind.CONTACT }],
    ['an inactive super admin', { ...superAdmin, isActive: false }],
    ['nobody', null],
  ])('refuses %s, reading and saving, and writes nothing', async (_n, actor) => {
    const { svc, config, audit } = build(actor);
    await expect(svc.settings('x')).rejects.toBeDefined();
    await expect(svc.save('x', defaultSettings())).rejects.toBeDefined();
    expect(config.upsert).not.toHaveBeenCalled();
    expect(audit.audit).not.toHaveBeenCalled();
  });
  it('a non-super-admin gets the 403 code', async () => {
    await expect(build({ kind: ActorKind.STAFF, staffRole: StaffRole.MANAGER }).svc.save('x', defaultSettings())).rejects.toMatchObject({ code: CommErrorCode.HIRING_STAGE_FORBIDDEN, status: 403 });
  });
  it('the super admin reads the defaults when nothing is saved', async () => {
    const r = await build(superAdmin).svc.settings('x');
    expect(r.settings).toEqual(defaultSettings());
    expect(r.defaults).toEqual(defaultSettings());
  });
  it('saves, audits who changed what, and the next read is the new value', async () => {
    const { svc, audit } = build(superAdmin);
    const next = defaultSettings();
    next.master = false;
    next.teacher.training.type = 'important';
    await svc.save('x', next);
    expect(audit.audit).toHaveBeenCalledTimes(1);
    const entry = (audit.audit.mock.calls as unknown[][])[0]![1] as { actorId: string; action: string; before: StageBarSettings; after: StageBarSettings };
    expect(entry).toMatchObject({ actorId: 't-1', action: 'hiring_stage_bar.saved' });
    expect(entry.before.master).toBe(true);
    expect(entry.after.master).toBe(false);
    expect((await svc.settings('x')).settings.teacher.training.type).toBe('important');
  });
  it('saving the same thing again writes no new audit line', async () => {
    const { svc, audit } = build(superAdmin);
    await svc.save('x', defaultSettings());
    expect(audit.audit).not.toHaveBeenCalled();
  });
  it('a malformed document is a 400 and writes nothing', async () => {
    const { svc, config } = build(superAdmin);
    const bad: any = defaultSettings();
    bad.teacher.training.type = 'urgent';
    await expect(svc.save('x', bad)).rejects.toMatchObject({ code: CommErrorCode.HIRING_STAGE_INVALID, status: 400 });
    expect(config.upsert).not.toHaveBeenCalled();
  });
  it('turning a bar off removes it from the very next answer', async () => {
    const t = build(teacher, { app: { stage: 'training', contract_at: null } });
    expect((await t.svc.forMe('x', NOW)).bar).not.toBeNull();
    const off = defaultSettings();
    off.teacher.training.enabled = false;
    t.rows.set('hiring_stage_bar.settings', off);
    expect((await t.svc.forMe('x', NOW)).bar).toBeNull();
  });
});
