/**
 * PD-83 (owner 2026-12-19): a backup (substitute) supervisor has EXACTLY the rights of the main supervisor, everywhere.
 *
 * Pure, no database. Four layers, each of which fails the moment a supervisor-only right is missing for the backup:
 *   1. the permission keys: every (department, position) bundle is identical for `admin` and `coverage`;
 *   2. the DB-free policies and authorization rules: identical decisions for the two roles;
 *   3. the source: no supervisor check anywhere in the API, the migrations, the Admin Web or the mobile app names the
 *      main supervisor's role (`admin`) without the backup's (`coverage`) -- a NEW check that does so fails here;
 *   4. the database rule: the latest chat.backup_is_active() does not gate access on the activation window, and
 *      chat.staff_owns_family() admits the backup basis.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { StaffRole, SUPERVISOR_STAFF_ROLES, isSupervisorRole } from '@communication/contracts/vocab';
import { decideBillingAccess, decidePd012PageAccess, decidePd012StaffAccess } from '@platform/pd012-policy';
import { decideTeacherFileAccess } from '@platform/teacher-file-policy';
import { decidePageBasis } from '@platform/teacher-scope';
import { decideSalesBasis } from '@platform/teacher-records-policy';
import { decideTeacherOnboarding } from '@platform/teacher-onboarding-policy';
import { canCarryOverPackage, canGrantSubscriptionException } from '@platform/subscription-policy';
import { accountAdminActs } from '@platform/account-admin-policy';
import { legacyBundleNames, legacyBundle, legacyTierOf, permissionsOf, type StaffPlacement } from '@platform/permissions/legacy-bundles';
import { PERMISSION_KEYS } from '@platform/permissions/catalogue';
import { admin, authzWithScope } from '../../support/fixtures';

const REPO = join(__dirname, '..', '..', '..', '..', '..');
const main = (id = 'sup-1') => admin(id, 'admin');
const backup = (id = 'bk-1') => admin(id, 'coverage');

const KINDS = [null, 'operations', 'teachers', 'sales'] as const;
const POSITIONS = [null, 'manager', 'member'] as const;
const placements: StaffPlacement[] = KINDS.flatMap((kind) => POSITIONS.map((position) => ({ kind, position }) as StaffPlacement));

describe('1. permission keys', () => {
  it('the backup is the supervisor tier, exactly like the main supervisor', () => {
    expect(legacyTierOf('coverage')).toBe('supervisor');
    expect(legacyTierOf('coverage')).toBe(legacyTierOf('admin'));
  });

  it.each(placements.map((p) => [`${p.kind}/${p.position}`, p] as const))('holds the same keys in every department placement: %s', (_label, placement) => {
    const a = [...permissionsOf(main(), placement)].sort();
    const b = [...permissionsOf(backup(), placement)].sort();
    expect(b).toEqual(a);
    expect(legacyBundle(legacyTierOf('coverage'), placement)).toEqual(legacyBundle(legacyTierOf('admin'), placement));
  });

  it('an Operations backup holds the Parents, family-entry, teachers and billing keys the main supervisor holds', () => {
    const keys = permissionsOf(backup(), { kind: 'operations', position: 'member' });
    for (const k of ['parents.view', 'parents.edit', 'billing.view', 'billing.record', 'new_students.view', 'new_students.manage', 'students.manage', 'teacher_files.view', 'teachers.create', 'certificates.request.student']) {
      expect(keys.has(k)).toBe(true);
    }
  });

  it('every supervisor-tier bundle only names keys of the catalogue', () => {
    for (const name of legacyBundleNames()) expect(name.length).toBeGreaterThan(0);
    for (const p of placements) for (const k of permissionsOf(backup(), p)) expect(PERMISSION_KEYS.has(k)).toBe(true);
  });

  it('isSupervisorRole is the one shared rule: admin and coverage, nobody else', () => {
    expect([...SUPERVISOR_STAFF_ROLES].sort()).toEqual(['admin', 'coverage']);
    for (const r of [StaffRole.ADMIN, StaffRole.COVERAGE]) expect(isSupervisorRole(r)).toBe(true);
    for (const r of [StaffRole.MANAGER, StaffRole.SUPER_ADMIN, StaffRole.FINANCE, StaffRole.TECHNICAL, StaffRole.ACADEMIC, StaffRole.SPECIALIST, undefined, null, '']) {
      expect(isSupervisorRole(r as string | undefined | null)).toBe(false);
    }
  });
});

describe('2. policies and authorization rules decide the same for both roles', () => {
  const roles = ['member', 'manager', null] as const;

  it('billing, PD-12, teacher file, page basis, onboarding, sales basis, subscriptions, account administration', () => {
    for (const ops of roles) {
      for (const sales of roles) {
        expect(decideBillingAccess(backup(), ops, sales)).toEqual(decideBillingAccess(main(), ops, sales));
      }
      expect(decidePd012StaffAccess(backup(), ops)).toEqual(decidePd012StaffAccess(main(), ops));
      expect(decidePd012PageAccess(decidePd012StaffAccess(backup(), ops), 'operations')).toEqual(decidePd012PageAccess(decidePd012StaffAccess(main(), ops), 'operations'));
      for (const sales of roles) {
        expect(canCarryOverPackage(backup(), ops, sales)).toEqual(canCarryOverPackage(main(), ops, sales));
        expect(canGrantSubscriptionException(backup(), ops, sales)).toEqual(canGrantSubscriptionException(main(), ops, sales));
      }
      for (const teachers of roles) {
        expect(decidePageBasis(backup(), teachers, ops)).toEqual(decidePageBasis(main(), teachers, ops));
        expect(decideTeacherFileAccess(backup(), { organizationId: 'org-1', teachersDepartmentRole: teachers, recordsDepartmentRole: ops } as never))
          .toEqual(decideTeacherFileAccess(main(), { organizationId: 'org-1', teachersDepartmentRole: teachers, recordsDepartmentRole: ops } as never));
        expect(decideTeacherOnboarding(backup(), { teachersDepartmentRole: teachers, recordsDepartmentRole: ops } as never))
          .toEqual(decideTeacherOnboarding(main(), { teachersDepartmentRole: teachers, recordsDepartmentRole: ops } as never));
      }
      expect(decideSalesBasis(backup(), ops)).toEqual(decideSalesBasis(main(), ops));
      for (const kind of ['family', 'teacher', 'staff']) {
        expect(accountAdminActs(backup(), { operationsRole: ops, teachersRole: null, salesRole: null } as never, kind))
          .toEqual(accountAdminActs(main(), { operationsRole: ops, teachersRole: null, salesRole: null } as never, kind));
      }
    }
  });

  it('speaking in the supervisor\'s name, and the supervisor\'s own cover', () => {
    const authz = authzWithScope();
    expect(authz.canSpeakAsSupervisor(backup())).toEqual(authz.canSpeakAsSupervisor(main()));
    expect(authz.canSpeakAsSupervisor(backup()).allowed).toBe(true);
    for (const action of ['start', 'extend', 'end'] as const) {
      const target = { organizationId: 'org-1', actsForPrimary: 'self' as const, isCoveringBackup: false };
      expect(authz.canManageCover(backup(), target, action)).toEqual(authz.canManageCover(main(), target, action));
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
function walk(dir: string, accept: (file: string) => boolean, skip: ReadonlySet<string> = new Set(['node_modules', 'dist', 'build', '.dart_tool', 'coverage'])): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (skip.has(name)) return [];
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full, accept, skip);
    return accept(full) ? [full] : [];
  });
}
const isTest = (f: string) => /\.(test|spec)\.[tj]sx?$|\/test\/|__tests__/.test(f);
const lines = (f: string) => readFileSync(f, 'utf8').split('\n');

/** A line that names the main supervisor's role and whose neighbourhood (2 lines either side) does not name the backup's. */
function adminWithoutBackup(file: string, pattern: RegExp, backupWord: RegExp): string[] {
  const ls = lines(file);
  const out: string[] = [];
  ls.forEach((line, i) => {
    if (!pattern.test(line) || /^\s*(\/\/|\*|\/\*)/.test(line)) return;
    const near = ls.slice(Math.max(0, i - 2), i + 3).join('\n');
    if (!backupWord.test(near)) out.push(`${relative(REPO, file)}:${i + 1}: ${line.trim().slice(0, 140)}`);
  });
  return out;
}

describe('3. no supervisor-only check leaves the backup out', () => {
  it('API source: StaffRole.ADMIN is always next to StaffRole.COVERAGE (or isSupervisorRole)', () => {
    const files = walk(join(REPO, 'apps/api/src'), (f) => f.endsWith('.ts') && !isTest(f));
    const bad = files.flatMap((f) => adminWithoutBackup(f, /StaffRole\.ADMIN\b/, /StaffRole\.COVERAGE|isSupervisorRole|SUPERVISOR_STAFF_ROLES/));
    expect(bad).toEqual([]);
  });

  it("API source: a literal 'admin' staff role is always next to 'coverage'", () => {
    const files = walk(join(REPO, 'apps/api/src'), (f) => f.endsWith('.ts') && !isTest(f));
    const literal = /(staffRole|\.role|role)\s*(===|!==|==|!=)\s*'admin'|role\s+(IN|in)\s*\([^)]*'admin'|role\s*:\s*\{\s*in\s*:\s*\[[^\]]*'admin'/;
    const bad = files.flatMap((f) => adminWithoutBackup(f, literal, /coverage|isSupervisorRole/));
    expect(bad).toEqual([]);
  });

  it("migrations: a role test on 'admin' always names 'coverage' too", () => {
    const files = walk(join(REPO, 'supabase/migrations'), (f) => f.endsWith('.sql'));
    // `member_role`, `via_role`, `p_role` are conversation / mention roles, not staff roles.
    const literal = /(?<![a-z_])role\s*(=|<>|!=)\s*'admin'|(?<![a-z_])role\s+in\s*\([^)]*'admin'/i;
    const bad = files.flatMap((f) => adminWithoutBackup(f, literal, /coverage/));
    expect(bad).toEqual([]);
  });

  it("Admin Web source: a role test on 'admin' always names 'coverage' too", () => {
    const files = walk(join(REPO, 'apps/admin-web/src'), (f) => /\.(ts|tsx)$/.test(f) && !isTest(f));
    const literal = /(staff\??\.role|role)\s*(===|!==)\s*'admin'|\[[^\]]*'admin'[^\]]*\]\.includes\(/;
    const bad = files.flatMap((f) => adminWithoutBackup(f, literal, /coverage/));
    expect(bad).toEqual([]);
  });

  it("mobile app source: a staff role 'admin' is always next to 'coverage'", () => {
    const files = walk(join(REPO, 'lib'), (f) => f.endsWith('.dart') && !/l10n|app_localizations/.test(f));
    // The wire strings that are NOT staff roles: a conversation member's role and a mention target.
    const literal = /'admin'\s*(=>|\|\|)|==\s*'admin'/;
    const bad = files
      .filter((f) => !/wire_vocab|mention_repository|message_composer/.test(f))
      .flatMap((f) => adminWithoutBackup(f, literal, /coverage/));
    expect(bad).toEqual([]);
  });
});

describe('4. the database rule', () => {
  const migrations = walk(join(REPO, 'supabase/migrations'), (f) => f.endsWith('.sql')).sort();
  const lastDefining = (fn: string) => {
    const f = [...migrations].reverse().find((m) => new RegExp(`function\\s+${fn.replace('.', '\\.')}\\s*\\(`, 'i').test(readFileSync(m, 'utf8')));
    if (!f) throw new Error(`${fn} is defined nowhere`);
    const text = readFileSync(f, 'utf8');
    const i = text.search(new RegExp(`function\\s+${fn.replace('.', '\\.')}\\s*\\(`, 'i'));
    return text.slice(i, text.indexOf('$$;', text.indexOf('$$', i) + 2) + 3);
  };

  it('chat.backup_is_active(): a standing link answers yes; the activation window does not gate access', () => {
    const body = lastDefining('chat.backup_is_active');
    expect(body).not.toMatch(/activated_at|deactivated_at|active_until/);
    expect(body).toMatch(/ended_at is null/);
    expect(body).toMatch(/is_active and bs\.left_at is null/);
  });

  it("chat.staff_owns_family(): the backup basis opens a family the main supervisor's children are in", () => {
    expect(lastDefining('chat.staff_owns_family')).toMatch(/in \('self', 'backup', 'manager'\)/);
  });
});
