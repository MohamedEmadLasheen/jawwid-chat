import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { isUuid } from '../communication/conversations/conversation.service';
import type { Actor } from '../platform/types';
import { FIRST_LOGIN_CODE_HOURS, PasswordResetService } from '../platform/auth/password-reset.service';
import { FIRST_LOGIN_MAILER, firstLoginMail, sendWithin, type MailSender } from '../account-recovery/recovery-delivery';
import { PermissionService } from '../platform/permissions/permission.service';
import { PERMISSIONS } from '../platform/permissions/catalogue';
import {
  decideStaffAccountCreate,
  decideStaffAccountManage,
  type StaffAccountStanding,
  type StaffAccountTarget,
} from '../platform/staff-account-policy';
import { accessRoleConflict } from './access-role-conflict';
import { AccountDeletionService } from '../account-deletion/account-deletion.service';
import { previewOf, reportOf, type HeldPage, type AccessPreview, type SourceRow } from './access-report';
import { denyRefusal } from './deny-errors';
import { parseOccasionDates, writeOccasionDates } from '../occasions/occasion-dates';

export interface DenyDto {
  id: string;
  permissionKey: string;
  reason: string;
  by: { id: string; name: string | null; role: 'super_admin' | 'manager' };
  createdAt: string;
  expiresAt: string | null;
  permanent: boolean;
  reviewBy: string | null;
  /** In force now: not lifted and not expired. */
  active: boolean;
  liftedBy: { id: string; name: string | null; reason: string; at: string } | null;
}

interface DenyRow {
  id: string; key: string; reason: string; created_by: string; created_by_name: string | null; created_by_role: 'super_admin' | 'manager';
  created_at: Date; expires_at: Date | null; permanent: boolean; review_by: Date | null; revoked_at: Date | null; revoked_by: string | null;
  revoked_by_name: string | null; revoke_reason: string | null; active: boolean;
}

function denyDto(r: DenyRow): DenyDto {
  return {
    id: r.id, permissionKey: r.key, reason: r.reason,
    by: { id: r.created_by, name: r.created_by_name, role: r.created_by_role },
    createdAt: r.created_at.toISOString(), expiresAt: r.expires_at?.toISOString() ?? null, permanent: r.permanent, reviewBy: r.review_by?.toISOString() ?? null,
    active: r.active,
    liftedBy: r.revoked_at && r.revoked_by ? { id: r.revoked_by, name: r.revoked_by_name, reason: r.revoke_reason ?? '', at: r.revoked_at.toISOString() } : null,
  };
}

export interface StaffAccountRoleDto {
  id: string;
  key: string;
  nameEn: string;
  nameAr: string;
}

export interface StaffAccountDto {
  staffId: string;
  accountId: string;
  name: string;
  /** chat.staff.role: specialist | admin | coverage | manager | finance | technical | academic */
  tier: string;
  /** provisioned | active | suspended | deactivated */
  status: string;
  /** Where the account belongs: a specialist's department (chat.department_account) or a supervisor's (chat.department_member); null for anyone else. */
  departmentId: string | null;
  /** A supervisor's place in that department: the supervisor, or a substitute (backup_supervisor). Null for anyone else. */
  position: 'supervisor' | 'backup_supervisor' | null;
  /** The one lifecycle every staff account follows: invited (first code not used yet) -> active -> suspended -> closed (anonymised). */
  lifecycle: 'invited' | 'active' | 'suspended' | 'closed';
  roles: StaffAccountRoleDto[];
  lastLoginAt: string | null;
  /** Provisioned, with a live first sign-in code waiting. */
  setupPending: boolean;
}

export interface FirstLoginDto {
  /**
   * Shown once, to the super admin, and to the manager who CREATES the account.
   * Absent when a manager reissues it: then it goes by e-mail only, so nobody
   * but the person holds a way into a live identity (review of #212, P1).
   */
  code?: string;
  expiresAt: string;
  /** Sent to the sign-in address. False: the channel is off or the provider failed -- hand the code over. */
  emailed: boolean;
}

export interface AccessRoleDto {
  id: string;
  key: string;
  nameEn: string;
  nameAr: string;
  description: string | null;
  maxTier: string;
  permissions: string[];
  archived: boolean;
  /** Seeded for every organization (role-templates.ts, PD-40 PR-4); otherwise ordinary data. */
  template: boolean;
  /** May THIS caller grant it now (S1, H5)? Advisory: the database decides again. */
  grantable: boolean;
}

interface TargetRow {
  staff_id: string;
  account_id: string | null;
  organization_id: string;
  name: string;
  role: string;
  status: string | null;
  department_id: string | null;
  position: string | null;
  closed: boolean;
  last_login_at: Date | null;
  setup_pending: boolean;
}

/** invited -> active -> suspended -> closed: the one lifecycle, from the account's status and whether it was anonymised. */
function lifecycleOf(row: Pick<TargetRow, 'status' | 'closed'>): StaffAccountDto['lifecycle'] {
  if (row.closed) return 'closed';
  if (row.status === 'suspended') return 'suspended';
  if (row.status === 'provisioned') return 'invited';
  return row.status === 'active' ? 'active' : 'closed';
}

const MAX_ROLES = 10;
const MAIL_TIMEOUT_MS = 10_000;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** The stages of a hiring application at which an account may be made for the applicant (PD-101): training, probation, or a contract reached directly. */
export interface PreparedAccount { org: string; name: string; email: string; tier: string; departmentId: string | null; roleIds: string[]; reason: string; dates: ReturnType<typeof parseOccasionDates>; position: string; applicationId: string | null }
export interface CreatedAccount { staffId: string; accountId: string; issued: { id: string; code: string; expiresAt: Date } }
const HIRING_ACCOUNT_STAGES = ['training', 'probation', 'contract'];
const invalid = (why: string) => new CommError(CommErrorCode.STAFF_ACCOUNT_INVALID, why, 400);
const denied = (why: string) => new CommError(CommErrorCode.STAFF_ACCOUNT_DENIED, why);
const notFound = () => new CommError(CommErrorCode.STAFF_ACCOUNT_NOT_FOUND, 'no such staff account');
const roleInvalid = (why: string) => new CommError(CommErrorCode.ACCESS_ROLE_INVALID, why, 400);

/**
 * PD-40 PR-3: staff accounts and access roles, from creation to first sign-in
 * and day-to-day management, under the owner's safeguards (2026-10-28, plan
 * §13).
 *
 * The rules are decided twice and agree: here first (staff-account-policy.ts,
 * so a refusal is a clear 403 before anything is written), then by the SQL
 * functions that are the only writers -- chat.create_staff_account,
 * chat.grant_access_role / revoke_access_role, chat.define_access_role and
 * siblings, the password-reset-code guard. A refusal from the database is
 * mapped to the same codes.
 *
 * The first sign-in code is PD-43's primitive (PasswordResetService,
 * purpose first_login): issued in the transaction that creates the account,
 * shown once in this response, e-mailed after the commit, never written to the
 * audit trail or a log line. A REISSUE by a manager is e-mailed only and never
 * returned (review of #212, P1): only the super admin sees a reissued code.
 */
@Injectable()
export class StaffAccountsService {
  private readonly log = new Logger('StaffAccounts');

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PermissionService,
    private readonly resets: PasswordResetService,
    @Inject(FIRST_LOGIN_MAILER) private readonly mailer: MailSender,
    private readonly deletion: AccountDeletionService,
  ) {}

  // -------------------------------------------------------------------------
  // Staff accounts
  // -------------------------------------------------------------------------

  /** The super admin: every staff account but their own and the super admin's. A department manager: the specialists of their department. */
  async list(actor: Actor): Promise<{ accounts: StaffAccountDto[] }> {
    const standing = await this.standing(actor);
    const org = requireStaff(actor);
    let ids: string[];
    if (actor.staffRole === StaffRole.SUPER_ADMIN) {
      const rows = await this.prisma.staff.findMany({
        where: { organizationId: org, role: { not: StaffRole.SUPER_ADMIN }, id: { not: actor.actorId } },
        select: { id: true },
        orderBy: { name: 'asc' },
        take: 500,
      });
      ids = rows.map((r) => r.id);
    } else if (actor.staffRole === StaffRole.MANAGER && standing.managedDepartmentId) {
      // The ones they may administer: their specialists and supervisors. One holding more than the manager may grant is the super admin's (H5).
      const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT s.id::text AS id
          FROM chat.staff s
         WHERE ((s.role = 'specialist' AND EXISTS (SELECT 1 FROM chat.department_account da
                                                    WHERE da.staff_id = s.id AND da.department_id = ${standing.managedDepartmentId}::uuid))
             OR (s.role IN ('admin', 'coverage') AND EXISTS (SELECT 1 FROM chat.department_member dm
                                                              WHERE dm.staff_id = s.id AND dm.department_id = ${standing.managedDepartmentId}::uuid)))
           AND chat.may_administer_staff_account(${actor.actorId}::uuid, s.id)
         ORDER BY s.name`;
      ids = rows.map((r) => r.id);
    } else {
      throw denied('only the super admin and department managers see staff accounts');
    }
    const accounts = await Promise.all(ids.map((id) => this.dtoOf(id)));
    return { accounts: accounts.filter((a): a is StaffAccountDto => a !== null) };
  }

  async get(actor: Actor, staffId: string): Promise<StaffAccountDto> {
    const { row } = await this.reach(actor, staffId);
    return this.toDto(row, await this.rolesOf(row.staff_id));
  }

  /**
   * Access management M1: what this account holds and where each key comes from. Read-only, and visible to exactly
   * the people who may see the account (reach). The rows come from chat.staff_access_sources, which follows
   * chat.staff_access_profile's rules; the totals are not recomputed here.
   */
  async accessOf(actor: Actor, staffId: string): Promise<{ staffId: string; tier: string | null; departmentKind: string | null; placement: string | null; pages: HeldPage[] }> {
    const { row } = await this.reach(actor, staffId);
    const target = { ...actor, actorId: row.staff_id, organizationId: row.organization_id } as Actor;
    const [profile, rows] = await Promise.all([this.access.profileOf(target), this.sources(row.staff_id)]);
    return { staffId: row.staff_id, tier: profile.tier, departmentKind: profile.departmentKind, placement: profile.placement, pages: reportOf(rows) };
  }

  /**
   * What granting and/or revoking roles would change, before anyone saves. Informational: the grant itself is decided
   * again by the database (H3, H5). Only roles of the account's own organization count.
   */
  async previewAccess(actor: Actor, staffId: string, body: Record<string, unknown>): Promise<AccessPreview> {
    const { row } = await this.reach(actor, staffId);
    const ids = (v: unknown, what: string): string[] => {
      if (v === undefined) return [];
      if (!Array.isArray(v) || v.length > 20 || v.some((x) => typeof x !== 'string' || !isUuid(x))) throw invalid(`${what}: up to 20 role ids`);
      return v as string[];
    };
    const addIds = ids(body.addRoleIds, 'addRoleIds');
    const remove = ids(body.removeRoleIds, 'removeRoleIds');
    const added = addIds.length
      ? await this.prisma.$queryRaw<Array<{ role_id: string; key: string }>>`
          SELECT r.id::text AS role_id, arp.permission_key AS key
            FROM chat.access_role r
            JOIN chat.access_role_permission arp ON arp.role_id = r.id
            JOIN chat.permission p ON p.key = arp.permission_key AND p.in_roles
           WHERE r.organization_id = ${row.organization_id}::uuid AND r.id = ANY(${addIds}::uuid[])`
      : [];
    const add = addIds.map((roleId) => ({ roleId, keys: added.filter((a) => a.role_id === roleId).map((a) => a.key) }));
    return previewOf(await this.sources(row.staff_id), { add, remove });
  }

  /**
   * Access management M3: the restrictions (denies) on an account, newest first, with whether each applies now. Visible to whoever may see the
   * account. `enforced` says whether this database enforces denies at all (production: not yet).
   */
  async deniesOf(actor: Actor, staffId: string): Promise<{ enforced: boolean; denies: DenyDto[] }> {
    const { row } = await this.reach(actor, staffId);
    const [on, rows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ on: boolean }>>`SELECT chat.deny_enforcement_on() AS on`,
      this.prisma.$queryRaw<DenyRow[]>`
        SELECT d.id::text AS id, d.permission_key AS key, d.reason, d.created_by::text AS created_by, cb.name AS created_by_name, d.created_by_role,
               d.created_at, d.expires_at, d.permanent, d.review_by, d.revoked_at, d.revoked_by::text AS revoked_by, rb.name AS revoked_by_name, d.revoke_reason,
               (d.revoked_at IS NULL AND (d.permanent OR d.expires_at > now())) AS active
          FROM chat.staff_permission_deny d
          JOIN chat.staff cb ON cb.id = d.created_by
          LEFT JOIN chat.staff rb ON rb.id = d.revoked_by
         WHERE d.staff_id = ${row.staff_id}::uuid
         ORDER BY d.created_at DESC LIMIT 200`,
    ]);
    return { enforced: on[0]?.on === true, denies: rows.map(denyDto) };
  }

  /** Body: `{ permissionKey, reason, expiresAt?, permanent?, reviewBy? }`. The database decides who may restrict what (Decision 3). */
  async deny(actor: Actor, staffId: string, body: Record<string, unknown>): Promise<{ id: string }> {
    const { row } = await this.reach(actor, staffId);
    const key = text('permissionKey', body.permissionKey, 120);
    const reason = text('reason', body.reason, 500);
    const date = (name: string, v: unknown): Date | null => {
      if (v === undefined || v === null || v === '') return null;
      const d = typeof v === 'string' ? new Date(v) : null;
      if (!d || Number.isNaN(d.getTime())) throw invalid(`${name}: an ISO date`);
      return d;
    };
    const expiresAt = date('expiresAt', body.expiresAt);
    const reviewBy = date('reviewBy', body.reviewBy);
    const permanent = body.permanent === true;
    try {
      const r = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT chat.deny_permission(${row.staff_id}::uuid, ${key}::text, ${reason}::text, ${expiresAt}::timestamptz, ${permanent}::boolean, ${reviewBy}::timestamptz, ${actor.actorId}::uuid)::text AS id`;
      return { id: r[0]!.id };
    } catch (e) {
      throw denyRefusal(e);
    }
  }

  /** Body: `{ reason }`. */
  async liftDeny(actor: Actor, staffId: string, denyId: string, body: Record<string, unknown>): Promise<{ lifted: true }> {
    const { row } = await this.reach(actor, staffId);
    const id = uuid('denyId', denyId);
    const reason = text('reason', body.reason, 500);
    // The restriction must be on THIS account: the path names both, and neither may point at the other's.
    const own = await this.prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.staff_permission_deny WHERE id = ${id}::uuid AND staff_id = ${row.staff_id}::uuid`;
    if (own[0]?.n !== 1) throw notFound();
    try {
      await this.prisma.$queryRaw`SELECT chat.revoke_permission_deny(${id}::uuid, ${reason}::text, ${actor.actorId}::uuid)`;
    } catch (e) {
      throw denyRefusal(e);
    }
    return { lifted: true };
  }

  private async sources(staffId: string): Promise<SourceRow[]> {
    return this.prisma.$queryRaw<SourceRow[]>`
      SELECT permission_key, source, role_id::text AS role_id, role_key, name_en, name_ar, granted_by::text AS granted_by, granted_by_name, granted_at, reason, denied
        FROM chat.staff_access_sources(${staffId}::uuid)`;
  }

  /**
   * Everything that can be refused before anything is written. `stageAfterMove`: the account is made in the same step that moves a hiring
   * application into that stage (PD-101), so the application is checked as if it were already there.
   */
  private async prepareCreate(actor: Actor, body: Record<string, unknown>, stageAfterMove?: string): Promise<PreparedAccount> {
    const org = requireStaff(actor);
    let name = text('name', body.name, 120);
    let email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    // PD-101: an account made for someone who applied through the hiring form is made with the e-mail they gave there and is linked to
    // that application (as a teacher's is), so the app can show them their hiring stage. Never linked silently to an existing account:
    // an e-mail that already signs in is refused below, and the person making the account sees it.
    const applicationId = body.applicationId === undefined || body.applicationId === null ? null : uuid('applicationId', body.applicationId);
    if (applicationId) {
      const [app] = await this.prisma.$queryRaw<Array<{ name: string; email: string; stage: string; staff_id: string | null }>>`
        SELECT name, email, stage, staff_id::text AS staff_id FROM chat.teacher_application
         WHERE id = ${applicationId}::uuid AND organization_id = ${org}::uuid AND circle = 'hiring'`;
      if (!app) throw invalid('applicationId: no such hiring application');
      if (app.staff_id) throw new CommError(CommErrorCode.STAFF_ACCOUNT_CONFLICT, 'applicationId: this application already has an account', 409);
      if (!HIRING_ACCOUNT_STAGES.includes(stageAfterMove ?? app.stage)) throw invalid('applicationId: an account is made once the applicant is in training, on probation or has a contract');
      email = app.email.trim().toLowerCase();
      if (!name.trim()) name = app.name;
    }
    if (!EMAIL.test(email) || email.length > 254) throw invalid('email: must be an e-mail address');
    const tier = typeof body.tier === 'string' ? body.tier : '';
    const departmentId = body.departmentId === undefined || body.departmentId === null ? null : uuid('departmentId', body.departmentId);
    const roleIds = roleList(body.roleIds);
    const reason = text('reason', body.reason, 500);
    // Owner 2026-12-17: the person's optional birthday and joining day.
    const dates = parseOccasionDates(body);
    const position = body.position === undefined || body.position === null ? 'supervisor' : body.position;
    if (position !== 'supervisor' && position !== 'backup_supervisor') throw invalid('position: supervisor or backup_supervisor');

    const standing = await this.standing(actor);
    const decision = decideStaffAccountCreate(actor, standing, { tier, departmentId });
    if (!decision.allowed) {
      if (!['specialist', 'admin', 'coverage', 'manager'].includes(tier)) throw invalid(`tier: ${decision.reason}`);
      if (actor.staffRole === StaffRole.SUPER_ADMIN) throw invalid(decision.reason);
      throw denied(decision.reason);
    }
    return { org, name, email, tier, departmentId, roleIds, reason, dates, position, applicationId };
  }

  /** The writes of one account, inside the caller's transaction (the move of a hiring application shares it). */
  private async insertAccount(tx: Prisma.TransactionClient, actor: Actor, actorAccountId: string, p: PreparedAccount): Promise<CreatedAccount> {
    const { org, name, email, tier, departmentId, roleIds, reason, dates, position, applicationId } = p;
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT chat.create_staff_account(${name}::text, ${email}::text, ${tier}::text, ${departmentId}::uuid,
                                       ${reason}::text, ${actor.actorId}::uuid, ${position}::text)::text AS id`;
    const staffId = rows[0]!.id;
    for (const roleId of roleIds) {
      await tx.$queryRaw`SELECT chat.grant_access_role(${staffId}::uuid, ${roleId}::uuid, ${reason}::text, ${actor.actorId}::uuid)`;
    }
    const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { accountId: true } });
    if (applicationId) {
      const linked = await tx.$executeRaw`
        UPDATE chat.teacher_application SET staff_id = ${staffId}::uuid
         WHERE id = ${applicationId}::uuid AND circle = 'hiring' AND staff_id IS NULL AND stage = ANY(${HIRING_ACCOUNT_STAGES}::text[])`;
      if (linked !== 1) throw new CommError(CommErrorCode.STAFF_ACCOUNT_CONFLICT, 'applicationId: the application changed or already has an account', 409);
    }
    await writeOccasionDates(tx, { organizationId: org, kind: 'staff', id: staffId, actorId: actor.actorId, dates, reason: 'dates entered when the account was created' });
    const issued = await this.resets.issueInTx(tx, {
      accountId: staff.accountId as string,
      organizationId: org,
      issuedByStaffId: actor.actorId,
      issuedByAccountId: actorAccountId,
      reason: 'a new staff account’s first sign-in',
      signOutEverywhere: false,
      purpose: 'first_login',
    });
    return { staffId, accountId: staff.accountId as string, issued };
  }

  private async finishCreate(p: PreparedAccount, created: CreatedAccount): Promise<{ account: StaffAccountDto; signIn: string; firstLogin: FirstLoginDto }> {
    const emailed = await this.deliver(p.email, created.issued);
    const account = await this.dtoOf(created.staffId);
    return {
      account: account as StaffAccountDto,
      signIn: p.email,
      firstLogin: { code: created.issued.code, expiresAt: created.issued.expiresAt.toISOString(), emailed },
    };
  }

  /** Body: `{ name, email, tier, departmentId?, roleIds?, reason, applicationId? }`. Returns the code ONCE. */
  async create(
    actor: Actor,
    actorAccountId: string,
    body: Record<string, unknown>,
  ): Promise<{ account: StaffAccountDto; signIn: string; firstLogin: FirstLoginDto }> {
    const p = await this.prepareCreate(actor, body);
    let created: CreatedAccount;
    try {
      created = await this.prisma.$transaction((tx) => this.insertAccount(tx, actor, actorAccountId, p));
    } catch (e) {
      throw refusal(e);
    }
    return this.finishCreate(p, created);
  }

  /** May this caller make staff accounts at all (the super admin, or a department manager holding the permission)? */
  async mayCreate(actor: Actor): Promise<boolean> {
    if (actor.kind !== ActorKind.STAFF) return false;
    const standing = await this.standing(actor);
    return decideStaffAccountCreate(actor, standing, { tier: 'specialist', departmentId: standing.managedDepartmentId }).allowed;
  }

  /**
   * PD-101: the hiring move into training or probation also makes the employee's account (their role chosen in the same step), in
   * ONE transaction with the move: if the account is refused (an e-mail that already signs in, a role the caller may not grant) the
   * move does not happen. Used by the hiring service: `prepare` before its transaction, `write` inside it, `finish` after it.
   */
  async prepareForMove(actor: Actor, body: Record<string, unknown>, stageAfterMove: string): Promise<PreparedAccount> {
    return this.prepareCreate(actor, body, stageAfterMove);
  }
  writeInMove(tx: Prisma.TransactionClient, actor: Actor, actorAccountId: string, p: PreparedAccount): Promise<CreatedAccount> {
    return this.insertAccount(tx, actor, actorAccountId, p).catch((e) => { throw refusal(e); });
  }
  finishMove(p: PreparedAccount, created: CreatedAccount) {
    return this.finishCreate(p, created);
  }

  /**
   * The super admin closes (anonymises) a staff account (owner 2026-12-02). Never their own, never the
   * super admin's; the database refuses a person who still holds work, naming it. Body: `{ reason }`.
   */
  async erase(actor: Actor, actorAccountId: string, staffId: string, body: Record<string, unknown>): Promise<{ closed: true }> {
    requireStaff(actor);
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) throw denied('only the super admin closes a staff account');
    if (!isUuid(staffId)) throw notFound();
    const reason = text('reason', body.reason, 500);
    if (staffId === actor.actorId) throw denied('nobody closes their own account here');
    const row = await this.row(staffId);
    if (!row || row.organization_id !== actor.organizationId) throw notFound();
    if (row.role === StaffRole.SUPER_ADMIN) throw denied("the super admin's account is never closed");
    try {
      await this.deletion.eraseStaffByAdmin(staffId, { staffId: actor.actorId, staffAccountId: actorAccountId }, reason);
    } catch (e) {
      throw refusal(e);
    }
    return { closed: true };
  }

  /** Body: `{ roleId, reason }`. */
  async grantRole(actor: Actor, staffId: string, body: Record<string, unknown>): Promise<StaffAccountDto> {
    const { row } = await this.reach(actor, staffId);
    const roleId = uuid('roleId', body.roleId);
    const reason = text('reason', body.reason, 500);
    try {
      await this.prisma.$queryRaw`SELECT chat.grant_access_role(${row.staff_id}::uuid, ${roleId}::uuid, ${reason}::text, ${actor.actorId}::uuid)`;
    } catch (e) {
      throw refusal(e);
    }
    return this.get(actor, staffId);
  }

  /** Body: `{ reason }`. */
  async revokeRole(actor: Actor, staffId: string, roleId: string, body: Record<string, unknown>): Promise<StaffAccountDto> {
    const { row } = await this.reach(actor, staffId);
    const id = uuid('roleId', roleId);
    const reason = text('reason', body.reason, 500);
    try {
      await this.prisma.$queryRaw`SELECT chat.revoke_access_role(${row.staff_id}::uuid, ${id}::uuid, ${reason}::text, ${actor.actorId}::uuid)`;
    } catch (e) {
      throw refusal(e);
    }
    return this.get(actor, staffId);
  }

  /**
   * A new first sign-in code for an account that has not signed in yet. It
   * kills every earlier one. The super admin sees it; a manager's goes by e-mail
   * only -- and with the channel off, a manager issues none (it would kill the
   * live code and deliver nothing). Body: `{ reason }`.
   */
  async reissueSetupCode(actor: Actor, actorAccountId: string, staffId: string, body: Record<string, unknown>): Promise<{ firstLogin: FirstLoginDto }> {
    const { row } = await this.reach(actor, staffId);
    const reason = text('reason', body.reason, 500);
    if (!row.account_id || row.status !== 'provisioned') {
      throw new CommError(CommErrorCode.ACCOUNT_ADMIN_STATE, 'this account has signed in already; reset its password instead', 409);
    }
    const seesCode = actor.staffRole === StaffRole.SUPER_ADMIN;
    if (!seesCode && !this.mailer.available) {
      throw new CommError(CommErrorCode.ACCOUNT_ADMIN_STATE, 'the e-mail channel is off, so only the super admin can issue a new code', 409);
    }
    const accountId = row.account_id;
    const subject = (await this.prisma.account.findUniqueOrThrow({ where: { id: accountId }, select: { subject: true } })).subject;
    let issued: { id: string; code: string; expiresAt: Date };
    try {
      issued = await this.prisma.$transaction((tx) =>
        this.resets.issueInTx(tx, {
          accountId,
          organizationId: row.organization_id,
          issuedByStaffId: actor.actorId,
          issuedByAccountId: actorAccountId,
          reason,
          signOutEverywhere: false,
          purpose: 'first_login',
        }),
      );
    } catch (e) {
      throw refusal(e);
    }
    const emailed = await this.deliver(subject, issued);
    const expiresAt = issued.expiresAt.toISOString();
    return { firstLogin: seesCode ? { code: issued.code, expiresAt, emailed } : { expiresAt, emailed } };
  }

  // -------------------------------------------------------------------------
  // Access roles and the catalogue
  // -------------------------------------------------------------------------

  async roles(actor: Actor): Promise<{ roles: AccessRoleDto[] }> {
    const org = requireStaff(actor);
    // ADMIN-005: the role definitions are the catalogue's readers' -- the same rule.
    await this.requireCatalogueReader(actor);
    const standing = await this.standing(actor);
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; key: string; name_en: string; name_ar: string; description: string | null; max_tier: string; archived: boolean; template: boolean; permissions: string[] | null }>
    >`
      SELECT r.id::text AS id, r.key, r.name_en, r.name_ar, r.description, r.max_tier, r.archived_at IS NOT NULL AS archived, r.is_template AS template,
             array_agg(arp.permission_key ORDER BY arp.permission_key) FILTER (WHERE arp.permission_key IS NOT NULL) AS permissions
        FROM chat.access_role r
        LEFT JOIN chat.access_role_permission arp ON arp.role_id = r.id
       WHERE r.organization_id = ${org}::uuid
       GROUP BY r.id
       ORDER BY r.name_en`;
    const byKey = new Map(PERMISSIONS.map((p) => [p.key, p]));
    return {
      roles: rows.map((r) => {
        const keys = r.permissions ?? [];
        const grantable =
          !r.archived &&
          (actor.staffRole === StaffRole.SUPER_ADMIN ||
            (actor.staffRole === StaffRole.MANAGER &&
              standing.managedDepartmentId !== null &&
              standing.permissions.has('staff_accounts.manage') &&
              r.max_tier === 'specialist' &&
              keys.every((k) => byKey.get(k)?.delegable && byKey.get(k)?.inRoles && standing.permissions.has(k))));
        return {
          id: r.id,
          key: r.key,
          nameEn: r.name_en,
          nameAr: r.name_ar,
          description: r.description,
          maxTier: r.max_tier,
          permissions: keys,
          archived: r.archived,
          template: r.template,
          grantable,
        };
      }),
    };
  }

  /** The super admin defines a role from a checklist in one step (S4). Body: `{ key, nameEn, nameAr, description?, maxTier?, permissions, reason }`. */
  async defineRole(actor: Actor, body: Record<string, unknown>): Promise<{ role: AccessRoleDto }> {
    requireStaff(actor);
    const key = typeof body.key === 'string' ? body.key : '';
    const permissions = keyList(body.permissions);
    const maxTier = body.maxTier === undefined ? 'specialist' : String(body.maxTier);
    let id: string;
    try {
      const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT chat.define_access_role(${key}::text, ${str(body.nameEn)}::text, ${str(body.nameAr)}::text,
                                       ${optionalStr(body.description)}::text, ${maxTier}::text, ${permissions}::text[],
                                       ${str(body.reason)}::text, ${actor.actorId}::uuid)::text AS id`;
      id = rows[0]!.id;
    } catch (e) {
      throw roleRefusal(e);
    }
    return { role: (await this.roles(actor)).roles.find((r) => r.id === id) as AccessRoleDto };
  }

  /** Body: `{ nameEn?, nameAr?, description?, permissions?, reason }`. */
  async updateRole(actor: Actor, roleId: string, body: Record<string, unknown>): Promise<{ role: AccessRoleDto }> {
    requireStaff(actor);
    const id = uuid('roleId', roleId);
    const permissions = body.permissions === undefined ? null : keyList(body.permissions);
    try {
      await this.prisma.$executeRaw`
        SELECT chat.update_access_role(${id}::uuid, ${optionalStr(body.nameEn)}::text, ${optionalStr(body.nameAr)}::text,
                                       ${optionalStr(body.description)}::text, ${permissions}::text[], ${str(body.reason)}::text,
                                       ${actor.actorId}::uuid)`;
    } catch (e) {
      throw roleRefusal(e);
    }
    const role = (await this.roles(actor)).roles.find((r) => r.id === id);
    if (!role) throw notFound();
    return { role };
  }

  /** Body: `{ reason }`. Existing grants keep working; nobody can be granted it again. */
  async archiveRole(actor: Actor, roleId: string, body: Record<string, unknown>): Promise<{ role: AccessRoleDto }> {
    requireStaff(actor);
    const id = uuid('roleId', roleId);
    try {
      await this.prisma.$executeRaw`SELECT chat.archive_access_role(${id}::uuid, ${str(body.reason)}::text, ${actor.actorId}::uuid)`;
    } catch (e) {
      throw roleRefusal(e);
    }
    const role = (await this.roles(actor)).roles.find((r) => r.id === id);
    if (!role) throw notFound();
    return { role };
  }

  /**
   * TEACHER-004 / ADMIN-005: the permission catalogue and the access-role list
   * are for whoever manages staff accounts or roles -- staff_accounts.view or
   * access_roles.manage, the routes' own keys (the super admin holds every
   * key). PermissionGuard runs in shadow mode on some stacks and lets non-staff
   * through to the service, so the service decides.
   */
  private async requireCatalogueReader(actor: Actor): Promise<void> {
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return;
    const held = (await this.access.profileOf(actor)).permissions;
    if (!held.has('staff_accounts.view') && !held.has('access_roles.manage')) {
      throw denied('access roles and their permissions are for whoever manages staff accounts or access roles');
    }
  }

  /** The checklist a role is made from: every key, its page, risk, and whether it goes in roles and may be delegated. */
  /**
   * The catalogue the role editor builds from. TEACHER-004: for whoever manages
   * staff accounts or roles (staff_accounts.view, access_roles.manage -- the
   * route's own keys; the super admin holds every key), never a teacher, a
   * parent or a supervisor: PermissionGuard lets non-staff through to the
   * service, so the service decides.
   */
  async permissions(
    actor: Actor,
  ): Promise<{ permissions: Array<{ key: string; page: string; action: string; label: { en: string; ar: string }; risk: string; delegable: boolean; inRoles: boolean }> }> {
    requireStaff(actor);
    await this.requireCatalogueReader(actor);
    return {
      permissions: PERMISSIONS.map((p) => ({
        key: p.key,
        page: p.page,
        action: p.action,
        label: p.label,
        risk: p.risk,
        delegable: p.delegable,
        inRoles: p.inRoles,
      })),
    };
  }

  // -------------------------------------------------------------------------

  private async standing(actor: Actor): Promise<StaffAccountStanding> {
    const [profile, dept] = await Promise.all([
      this.access.profileOf(actor),
      this.prisma.department.findFirst({ where: { managerId: actor.actorId, organizationId: actor.organizationId ?? undefined }, select: { id: true } }),
    ]);
    return { managedDepartmentId: dept?.id ?? null, permissions: profile.permissions };
  }

  /** The target, if the caller may manage it; anything else answers not found (S2: no account outside one's reach is confirmed). */
  private async reach(actor: Actor, staffId: string): Promise<{ row: TargetRow }> {
    requireStaff(actor);
    if (!isUuid(staffId)) throw notFound();
    const row = await this.row(staffId);
    if (!row) throw notFound();
    const held = await this.prisma.$queryRaw<Array<{ key: string }>>`
      SELECT DISTINCT arp.permission_key AS key
        FROM chat.staff_access_role sar JOIN chat.access_role_permission arp ON arp.role_id = sar.role_id
       WHERE sar.staff_id = ${row.staff_id}::uuid`;
    const target: StaffAccountTarget = {
      staffId: row.staff_id,
      organizationId: row.organization_id,
      role: row.role,
      departmentId: row.department_id,
      permissions: new Set(held.map((h) => h.key)),
    };
    if (!decideStaffAccountManage(actor, await this.standing(actor), target).allowed) throw notFound();
    return { row };
  }

  private async row(staffId: string): Promise<TargetRow | null> {
    const rows = await this.prisma.$queryRaw<TargetRow[]>`
      SELECT s.id::text AS staff_id, s.account_id::text AS account_id, s.organization_id::text AS organization_id, s.name, s.role,
             a.status, coalesce(da.department_id, dm.department_id)::text AS department_id, dm.position AS position,
             coalesce(a.subject LIKE 'erased:%', false) AS closed, a.last_login_at,
             (a.status = 'provisioned' AND EXISTS (
                SELECT 1 FROM chat.password_reset_code c
                 WHERE c.account_id = a.id AND c.purpose = 'first_login'
                   AND c.used_at IS NULL AND c.superseded_at IS NULL AND c.expires_at > now())) AS setup_pending
        FROM chat.staff s
        LEFT JOIN chat.account a ON a.id = s.account_id
        LEFT JOIN chat.department_account da ON da.staff_id = s.id
        LEFT JOIN chat.department_member dm ON dm.staff_id = s.id
       WHERE s.id = ${staffId}::uuid`;
    return rows[0] ?? null;
  }

  private async rolesOf(staffId: string): Promise<StaffAccountRoleDto[]> {
    return this.prisma.$queryRaw<StaffAccountRoleDto[]>`
      SELECT r.id::text AS id, r.key, r.name_en AS "nameEn", r.name_ar AS "nameAr"
        FROM chat.staff_access_role sar JOIN chat.access_role r ON r.id = sar.role_id
       WHERE sar.staff_id = ${staffId}::uuid
       ORDER BY r.name_en`;
  }

  private async dtoOf(staffId: string): Promise<StaffAccountDto | null> {
    const row = await this.row(staffId);
    return row ? this.toDto(row, await this.rolesOf(staffId)) : null;
  }

  private toDto(row: TargetRow, roles: StaffAccountRoleDto[]): StaffAccountDto {
    return {
      staffId: row.staff_id,
      accountId: row.account_id ?? '',
      name: row.name,
      tier: row.role,
      status: row.status ?? 'deactivated',
      departmentId: row.department_id,
      position: row.position === 'supervisor' || row.position === 'backup_supervisor' ? row.position : null,
      lifecycle: lifecycleOf(row),
      roles,
      lastLoginAt: row.last_login_at?.toISOString() ?? null,
      setupPending: row.setup_pending,
    };
  }

  /** After the commit, to the sign-in address; on failure only the code's id is logged -- never the code, the address or the provider's text. */
  private async deliver(to: string, issued: { id: string; code: string }): Promise<boolean> {
    if (!this.mailer.available) return false;
    const result = await sendWithin(this.mailer, to, firstLoginMail(issued.code, FIRST_LOGIN_CODE_HOURS, to), MAIL_TIMEOUT_MS);
    if (!result.sent) this.log.error(`first sign-in code ${issued.id} not e-mailed: ${result.failure}`);
    return result.sent;
  }
}

function requireStaff(actor: Actor): string {
  if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) throw denied('only staff manage staff accounts');
  return actor.organizationId;
}

function text(field: string, value: unknown, max: number): string {
  const t = typeof value === 'string' ? value.trim() : '';
  if (t.length < 1 || t.length > max) throw invalid(`${field}: must be 1 to ${max} characters`);
  return t;
}

function uuid(field: string, value: unknown): string {
  if (!isUuid(value)) throw invalid(`${field}: must be a uuid`);
  return (value as string).toLowerCase();
}

function roleList(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_ROLES) throw invalid(`roleIds: at most ${MAX_ROLES} role ids`);
  return [...new Set(value.map((v) => uuid('roleIds', v)))];
}

function keyList(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 200 || value.some((v) => typeof v !== 'string')) {
    throw roleInvalid('permissions: a list of permission keys');
  }
  return value as string[];
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const optionalStr = (v: unknown) => (typeof v === 'string' ? v : null);

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A database refusal of an account write, as the API's codes. Unknown errors pass through untouched. */
function refusal(e: unknown): unknown {
  if (e instanceof CommError) return e;
  const t = errorText(e);
  if (/this e-mail already signs in to Chat/.test(t)) return new CommError(CommErrorCode.STAFF_ACCOUNT_CONFLICT, 'email: this e-mail already signs in to Chat', 409);
  if (/may not grant|changes the access|only the super admin (changes|creates|grants)|creates accounts in the department|only the super admin and department managers|nobody changes their own access|never granted a role/.test(t)) {
    return denied(t.replace(/^[\s\S]*?(?:ERROR|Message):\s*/i, '').split('\n')[0]!.slice(0, 300));
  }
  if (/archived role|may be granted up to|no such staff member or role|a staff account|e-mail address|department/.test(t)) {
    return invalid(t.replace(/^[\s\S]*?(?:ERROR|Message):\s*/i, '').split('\n')[0]!.slice(0, 300));
  }
  return e;
}

function roleRefusal(e: unknown): unknown {
  if (e instanceof CommError) return e;
  const t = errorText(e);
  if (/only the super admin defines/.test(t)) return new CommError(CommErrorCode.STAFF_ACCOUNT_DENIED, 'only the super admin defines and changes access roles');
  // Parsed from the full text before the message is cut: detail.grants names every blocking grant (review of #239).
  if (/their granting manager may not grant/.test(t)) return accessRoleConflict(t);
  if (/no such role/.test(t)) return notFound();
  if (/unknown permission|super admin's own powers|super admin''s own powers|at least one permission|access_role_key|violates check constraint|a reason is required|duplicate key|access_role_key_per_organization/.test(t)) {
    return roleInvalid(t.replace(/^[\s\S]*?(?:ERROR|Message):\s*/i, '').split('\n')[0]!.slice(0, 300));
  }
  return e;
}
