import { AppUpdateService } from '../../../src/app-update/app-update.service';
import { compareVersions, isValidVersion, parseSetting } from '../../../src/app-update/app-update-rules';
import { ActorKind, StaffRole } from '../../../src/communication/contracts/vocab';
import { CommErrorCode } from '../../../src/platform/errors';

describe('version comparison', () => {
  it('compares number by number, not as text: 1.0.10 is newer than 1.0.9', () => {
    expect(compareVersions('1.0.10', '1.0.9')).toBe(1);
    expect(compareVersions('1.0.9', '1.0.10')).toBe(-1);
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('2.0.0', '1.99.99')).toBe(1);
  });
  it('treats a missing part as 0 and equal versions as equal', () => {
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.3', '1.0.3')).toBe(0);
    expect(compareVersions('1.0.3.1', '1.0.3')).toBe(1);
  });
  it('never calls an unknown version older', () => {
    expect(compareVersions('abc', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0', '')).toBe(0);
  });
  it('accepts only dotted numbers', () => {
    for (const ok of ['1.0', '1.0.3', '10.20.30', '1.0.3.4']) expect(isValidVersion(ok)).toBe(true);
    for (const bad of ['', '1', 'v1.0.3', '1.0.x', '1..3', '1.0.3-beta', '1.0.3 ', '1.0.3.4.5', '1.0.1234567', null, 3]) expect(isValidVersion(bad)).toBe(false);
  });
});

describe('parseSetting', () => {
  it('defaults the type to normal and allows an empty version (no notice)', () => {
    expect(parseSetting({ version: '1.0.3' })).toEqual({ version: '1.0.3', type: 'normal' });
    expect(parseSetting({ version: '', type: 'required' })).toEqual({ version: '', type: 'required' });
    expect(parseSetting({})).toEqual({ version: '', type: 'normal' });
  });
  it('rejects a bad version or type', () => {
    expect(parseSetting({ version: '1.x' })).toBeNull();
    expect(parseSetting({ version: '1.0.3', type: 'urgent' })).toBeNull();
    expect(parseSetting({ version: 5 })).toBeNull();
    expect(parseSetting(null)).toBeNull();
  });
});

function build(role: { kind: ActorKind; staffRole?: StaffRole; isActive?: boolean } | null, stored: Record<string, unknown> = {}) {
  const rows = new Map(Object.entries(stored));
  const config = {
    findUnique: jest.fn(async ({ where }: { where: { key: string } }) => (rows.has(where.key) ? { key: where.key, value: rows.get(where.key) } : null)),
    upsert: jest.fn(async ({ where, update }: { where: { key: string }; update: { value: unknown } }) => void rows.set(where.key, update.value)),
  };
  const prisma = { config, $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn({ config })) };
  const identity = { resolveActor: jest.fn(async () => (role ? { actorId: 'a-1', isActive: true, ...role } : null)) };
  const audit = { audit: jest.fn(async () => undefined) };
  return { svc: new AppUpdateService(prisma as never, identity as never, audit as never), config, audit, rows };
}
const superAdmin = { kind: ActorKind.STAFF, staffRole: StaffRole.SUPER_ADMIN };

describe('AppUpdateService permissions', () => {
  it.each([
    ['a manager', { kind: ActorKind.STAFF, staffRole: StaffRole.MANAGER }],
    ['a teacher', { kind: ActorKind.TEACHER }],
    ['a parent', { kind: ActorKind.CONTACT }],
    ['an inactive super admin', { ...superAdmin, isActive: false }],
  ])('%s can neither read nor change the setting', async (_n, role) => {
    const { svc, config } = build(role);
    await expect(svc.settings('a-1')).rejects.toMatchObject({ status: 403, code: CommErrorCode.APP_UPDATE_FORBIDDEN });
    await expect(svc.save('a-1', 'ios', { version: '1.0.3', type: 'normal' })).rejects.toMatchObject({ status: 403 });
    expect(config.upsert).not.toHaveBeenCalled();
  });

  it('an unknown actor is refused with 401', async () => {
    await expect(build(null).svc.save('x', 'ios', { version: '1.0.3' })).rejects.toMatchObject({ status: 401 });
  });
});

describe('AppUpdateService save and notice', () => {
  it('the super admin saves one platform, and it is audited; the other platform is untouched', async () => {
    const { svc, audit, rows } = build(superAdmin);
    await svc.save('a-1', 'ios', { version: '1.0.3', type: 'required' });
    expect(rows.get('app_update.ios')).toEqual({ version: '1.0.3', type: 'required' });
    expect(rows.has('app_update.android')).toBe(false);
    expect(audit.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'app_update.saved', entityId: 'ios' }));
    expect(await svc.settings('a-1')).toEqual({ ios: { version: '1.0.3', type: 'required' }, android: { version: '', type: 'normal' } });
  });

  it('rejects an invalid version, type and platform without writing', async () => {
    const { svc, config } = build(superAdmin);
    await expect(svc.save('a-1', 'ios', { version: '1.0' + '.x' })).rejects.toMatchObject({ status: 400, code: CommErrorCode.APP_UPDATE_INVALID });
    await expect(svc.save('a-1', 'ios', { version: '1.0.3', type: 'urgent' })).rejects.toMatchObject({ status: 400 });
    await expect(svc.save('a-1', 'windows', { version: '1.0.3' })).rejects.toMatchObject({ status: 400 });
    expect(config.upsert).not.toHaveBeenCalled();
  });

  it('saving the same value again writes and audits nothing; switching back to normal is a normal save', async () => {
    const { svc, audit, config } = build(superAdmin, { 'app_update.android': { version: '1.0.3', type: 'required' } });
    await svc.save('a-1', 'android', { version: '1.0.3', type: 'required' });
    expect(config.upsert).not.toHaveBeenCalled();
    await svc.save('a-1', 'android', { version: '1.0.3', type: 'normal' });
    expect(config.upsert).toHaveBeenCalledTimes(1);
    expect(audit.audit).toHaveBeenCalledTimes(1);
  });

  it('any role may read the notice for its own platform; empty or unset means no notice', async () => {
    const { svc } = build({ kind: ActorKind.CONTACT }, { 'app_update.ios': { version: '1.0.3', type: 'normal' }, 'app_update.android': { version: '', type: 'required' } });
    expect(await svc.notice('ios')).toEqual({ notice: { version: '1.0.3', type: 'normal' } });
    expect(await svc.notice('android')).toEqual({ notice: null });
    expect(await svc.notice('windows')).toEqual({ notice: null });
    expect(await svc.notice(undefined)).toEqual({ notice: null });
  });

  it('a corrupt stored row means no notice, never an error', async () => {
    const { svc } = build(null, { 'app_update.ios': 'garbage' });
    expect(await svc.notice('ios')).toEqual({ notice: null });
  });
});
