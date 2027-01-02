/**
 * Management app notifications: what can reach a lock screen, what the catalog says, and the once-only / rights filter of `tell`.
 * Pure: no database (the real-schema behaviour is test/integration/management-notices.spec.ts).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalogEntry } from '../../../src/communication/notifications/notification-catalog';
import { composeNoticePush, PUSH_BRAND } from '../../../src/communication/notifications/push-details';
import { ManagementNoticesService, type ManagementNoticeKind } from '../../../src/communication/notifications/management-notices.service';
import { ActorKind } from '../../../src/communication/contracts/vocab';

const KINDS: ManagementNoticeKind[] = [
  'family_waiting_supervisor', 'family_waiting_manager', 'payroll_submitted', 'payroll_approved', 'payroll_returned',
  'receipt_arrived', 'applicant_staff', 'applicant_teacher', 'applicant_final',
];
const sql = readFileSync(join(__dirname, '../../../../../supabase/migrations/20270102100000_chat_management_notifications.sql'), 'utf8');
const row = /\(\s*'([a-z_.]+)',\s*'(ar|en)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)'\s*\)/g;
const templates = new Map<string, { title: string; body: string }>();
for (const m of sql.matchAll(row)) templates.set(`${m[1]}|${m[2]}`, { title: m[3]!.replace(/''/g, "'"), body: m[4]!.replace(/''/g, "'") });

describe('the lock screen (push) texts of the management notices', () => {
  it('seeds a push text and a Center text in both languages for every kind', () => {
    for (const k of KINDS) for (const l of ['ar', 'en']) {
      expect(templates.get(`${k}|${l}`)).toBeDefined();
      expect(templates.get(`inbox.${k}|${l}`)).toBeDefined();
    }
  });

  it('a push text has no placeholder, no digit and no currency: nothing variable can reach a lock screen', () => {
    for (const k of KINDS) for (const l of ['ar', 'en']) {
      const t = templates.get(`${k}|${l}`)!;
      expect(`${t.title} ${t.body}`).not.toMatch(/[{}\d$]|EGP|USD|AED|ج\.م|جنيه|دولار|درهم/);
    }
  });

  it('names no salary, no family and no applicant: fixed words only', () => {
    for (const k of KINDS) {
      const ar = templates.get(`${k}|ar`)!;
      // Arabic pushes use the academy name with its marks, as everywhere.
      expect(ar.title).toBe('جَوِّد');
      expect(ar.body).not.toMatch(/جويد/);
    }
  });

  it('the only variable in the Center texts is a count of minutes, on the two waiting notices', () => {
    for (const k of KINDS) for (const l of ['ar', 'en']) {
      const t = templates.get(`inbox.${k}|${l}`)!;
      const vars = [...`${t.title} ${t.body}`.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      expect(vars).toEqual(k.startsWith('family_waiting') ? ['minutes'] : []);
    }
  });

  it('the composer adds no detail even when the facts carry an amount, a name or a family', () => {
    const z = { zone: 'Africa/Cairo', own: true, label: 'x' };
    for (const k of KINDS) {
      const text = composeNoticePush({
        key: k, zone: z,
        vars: { amount: '9000', currency: 'EGP', child: 'learner_l', learner: 'learner_l', name: 'applicant_z', teacher: 'teacher_c', addedBy: 'x', supervisor: 'admin_a' },
      });
      expect(text).toBeNull(); // null: the plain template above is sent, unchanged
    }
    expect(PUSH_BRAND).toBe('Jawwid');
  });
});

describe('the catalog', () => {
  it('knows every kind: a Center entry of its own, filed where staff look, with a button that opens its place', () => {
    const want: Record<string, string> = {
      family_waiting_supervisor: 'open_conversation', family_waiting_manager: 'open_conversation',
      payroll_submitted: 'open_payroll', payroll_approved: 'open_payroll', payroll_returned: 'open_payroll',
      receipt_arrived: 'open_receipts', applicant_staff: 'open_hiring', applicant_teacher: 'open_applicant', applicant_final: 'open_hiring',
    };
    for (const k of KINDS) {
      const e = catalogEntry(null, k);
      expect(e.inbox).toBe(`inbox.${k}`);
      expect(e.action).toBe(want[k]);
      // No named variant: there is nothing a person can turn on to see more on a lock screen.
      expect(e.namedPush).toBeUndefined();
    }
  });

  it('a trial reminder opens the trial', () => {
    expect(catalogEntry('trial_owner_t30m', 'trial_scheduled').action).toBe('open_trial');
  });

  it('a task and a missed call still open what they opened', () => {
    expect(catalogEntry('task_assigned', 'task_assigned').action).toBe('open_task');
    expect(catalogEntry('missed_call', 'call_missed').action).toBe('open_calls');
  });
});

describe('ManagementNoticesService.tell', () => {
  function build(opts: { actors?: Record<string, { kind: ActorKind; isActive: boolean }> } = {}) {
    const emitted: Array<Record<string, unknown>> = [];
    const pipeline = { emit: jest.fn(async (i: Record<string, unknown>) => { emitted.push(i); return `item-${emitted.length}`; }) };
    const actors = opts.actors ?? {};
    const identity = { resolveActor: jest.fn(async (id: string) => (actors[id] ? { actorId: id, locale: 'ar', ...actors[id] } : null)) };
    const svc = new ManagementNoticesService({} as never, pipeline as never, {} as never, identity as never);
    return { svc, emitted, pipeline };
  }
  const staff = { kind: ActorKind.STAFF, isActive: true };

  it('tells each active staff member once, with a key that carries the thing, in quiet-hours-respecting form', async () => {
    const { svc, emitted } = build({ actors: { a: staff, b: staff } });
    const n = await svc.tell({ kind: 'receipt_arrived', organizationId: 'o', recipients: ['b', 'a', 'a'], once: 'rcpt-1', variables: {} });
    expect(n).toBe(2);
    expect(emitted.map((e) => e.dedupeKey)).toEqual(['receipt_arrived:rcpt-1:a', 'receipt_arrived:rcpt-1:b']);
    expect(emitted.every((e) => e.respectQuietHours === true && e.eventType === 'receipt_arrived' && e.templateKey === 'receipt_arrived')).toBe(true);
  });

  it('skips a parent, a teacher, a person who left, an unknown id, and anyone the rights service refuses', async () => {
    const { svc, emitted } = build({
      actors: { ok: staff, parent: { kind: ActorKind.CONTACT, isActive: true }, teacher: { kind: ActorKind.TEACHER, isActive: true }, gone: { kind: ActorKind.STAFF, isActive: false }, no: staff },
    });
    await svc.tell({
      kind: 'payroll_submitted', organizationId: 'o', recipients: ['ok', 'parent', 'teacher', 'gone', 'missing', 'no'], once: 's1',
      authorize: async (id) => id !== 'no',
    });
    expect(emitted.map((e) => e.recipientId)).toEqual(['ok']);
  });

  it('passes the push switch through (a muted chat keeps its entry, not its push)', async () => {
    const { svc, emitted } = build({ actors: { a: staff } });
    await svc.tell({ kind: 'family_waiting_supervisor', organizationId: 'o', recipients: ['a'], once: 'c:0', push: false, variables: { minutes: 30 } });
    expect(emitted[0]).toMatchObject({ push: false, variables: { minutes: 30 } });
  });

  it('counts only what the pipeline made new (a repeat is absorbed by the key)', async () => {
    const pipeline = { emit: jest.fn().mockResolvedValueOnce('i1').mockResolvedValueOnce(null) };
    const identity = { resolveActor: async (id: string) => ({ actorId: id, locale: 'ar', ...staff }) };
    const svc = new ManagementNoticesService({} as never, pipeline as never, {} as never, identity as never);
    expect(await svc.tell({ kind: 'applicant_staff', organizationId: 'o', recipients: ['a'], once: 'x' })).toBe(1);
    expect(await svc.tell({ kind: 'applicant_staff', organizationId: 'o', recipients: ['a'], once: 'x' })).toBe(0);
  });

  it('safely() swallows a failure: a notice never undoes the action that caused it', async () => {
    const { svc } = build();
    await expect(svc.safely('x', async () => { throw new Error('boom'); })).resolves.toBeUndefined();
  });
});
