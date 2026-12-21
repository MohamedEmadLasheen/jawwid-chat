import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { foldedIds } from '../search/search-query';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { AUDIT_SERVICE, OBJECT_STORAGE } from '../platform/tokens';
import type { ObjectStorage } from '../communication/attachments/object-storage';
import type { AuditService } from '../platform/audit.service';
import { AuthorizationService, type AccountAdminAct, type AccountAdminTarget } from '../platform/authorization.service';
import { accountAdminActs, accountKindsAdministered, type AccountAdminStanding } from '../platform/account-admin-policy';
import { accountAdminStandingOf } from '../platform/account-admin-standing';
import { AuthService } from '../platform/auth/auth.service';
import { toSessionListDto, type SessionDto } from '../platform/auth/auth.dto';
import { PasswordResetService, RESET_CODE_MINUTES } from '../platform/auth/password-reset.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { FIRST_LOGIN_MAILER, recoveryMail, sendWithin, type MailSender } from '../account-recovery/recovery-delivery';
import type { Actor } from '../platform/types';
import { AccountAdminScope } from '../platform/account-admin-scope';
import { recordUse } from './family-access.service';

export const ACCOUNT_AUDIT = {
  SUSPENDED: 'account.suspended',
  REACTIVATED: 'account.reactivated',
  /** PD-73: written by chat.account_purge itself, in the same transaction as the deletion. */
  PURGED: 'account.purged',
} as const;

/** The revocation reason a suspension writes on every session it ends. */
export const SUSPENSION_REVOCATION_REASON = 'account suspended';

/** PD-23: the revocation reason an administrator's sign-out writes, followed by their reason. */
export const ADMIN_SIGN_OUT_REASON = 'signed out by an administrator';

const LIST_LIMIT = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REASON = 500;
const MAX_QUERY = 80;
const MAIL_TIMEOUT_MS = 10_000;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export interface AccountSummaryDto {
  accountId: string;
  kind: 'staff' | 'family' | 'teacher';
  /** The person: the staff member, the teacher, or the family's parent. */
  name: string;
  staffRole: string | null;
  /** Family accounts: the family, and its children -- an administrator looks a student up by name. */
  familyName: string | null;
  /** ADMIN-002: the family, so a grantor can open it to one Operations staff member. */
  familyId: string | null;
  children: string[];
  /** provisioned | active | suspended | deactivated */
  status: string;
  /** Has a password at all (a PD-16 parent who never signed up has none). */
  hasLogin: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  /** What THIS caller may do now. Advisory: every action is decided again on the server. */
  allowed: { resetPassword: boolean; suspend: boolean; reactivate: boolean; impersonate: boolean; signOut: boolean; purge: boolean };
}

const ACCOUNT_SELECT = {
  id: true,
  organizationId: true,
  kind: true,
  status: true,
  isActive: true,
  lastLoginAt: true,
  credential: { select: { lockedUntil: true } },
  staff: { select: { id: true, name: true, role: true } },
  teacher: { select: { id: true, name: true } },
  contacts: {
    select: {
      id: true,
      name: true,
      familyId: true,
      family: { select: { displayName: true, learners: { select: { name: true }, orderBy: { name: 'asc' }, take: 10 } } },
    },
    orderBy: { createdAt: 'asc' },
    take: 1,
  },
} satisfies Prisma.AccountSelect;

type AccountRow = Prisma.AccountGetPayload<{ select: typeof ACCOUNT_SELECT }>;

/**
 * PD-21: account administration from the Admin Portal -- find an account,
 * reset its password, suspend it, reactivate it.
 *
 * EVERY ACTION IS DECIDED HERE, on the server, by
 * AuthorizationService.canAdministerAccount, before the target's state is even
 * read; the `allowed` flags in the list are a convenience for the UI and
 * nothing more. Every write is audited in the same transaction as the change
 * it records, with the administrator as actor and their reason.
 *
 * No route here ever returns a password, a password hash, a login identifier
 * or a contact channel. A reset code a manager issues for a staff account is
 * not returned either (PD-40, review of #212): it goes to the sign-in address.
 */
@Injectable()
export class AccountAdminService {
  private readonly log = new Logger('AccountAdmin');
  /** TEACHER-011: the per-account narrowing (a teacher account: the caller's PD-35 scope). */
  private scopeRule?: AccountAdminScope;
  private get scope(): AccountAdminScope {
    return (this.scopeRule ??= new AccountAdminScope(this.prisma));
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly auth: AuthService,
    private readonly resets: PasswordResetService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Optional() @Inject(FIRST_LOGIN_MAILER) private readonly mailer?: MailSender,
    @Optional() @Inject(OBJECT_STORAGE) private readonly storage?: ObjectStorage,
  ) {}

  /**
   * The accounts this caller may administer (PD-40): parents for the
   * Operations and Sales departments, teachers for the Teachers department,
   * all three kinds for the super admin, nothing for anyone else. Never the
   * caller's own, never the super admin's. Searchable by the person's, the
   * family's or a child's name. `administers` tells the page which kinds to
   * offer; an empty list is an answer, not an error.
   */
  async list(
    actor: Actor,
    query: { q?: string; kind?: string },
  ): Promise<{ accounts: AccountSummaryDto[]; truncated: boolean; administers: string[] }> {
    const organizationId = this.requireStaff(actor);
    const standing = await accountAdminStandingOf(this.prisma, actor);
    const kinds: string[] = accountKindsAdministered(actor, standing);
    if (kinds.length === 0) return { accounts: [], truncated: false, administers: [] };
    const kind = query.kind && kinds.includes(query.kind) ? [query.kind] : kinds;
    const q = query.q?.trim().slice(0, MAX_QUERY);
    const ids = q
      ? await Promise.all((['staff', 'teacher', 'contact', 'family', 'learner'] as const).map((t) => foldedIds(this.prisma, t, organizationId, q)))
      : null;
    const [staffIds, teacherIds, contactIds, familyIds, learnerIds] = ids ?? [[], [], [], [], []];
    // PD-42 S3: under the Sales switch 'own', a Sales member sees the parents of their own families only.
    const owned = await this.salesOwnedFamilies(actor, standing);
    const scope = await this.scope.listFilter(actor);

    const rows = await this.prisma.account.findMany({
      where: {
        organizationId,
        kind: { in: kind },
        // Never the caller's own, never the super admin's.
        NOT: [{ staff: { id: actor.actorId } }, { staff: { role: StaffRole.SUPER_ADMIN } }],
        // TEACHER-011: a teacher account within the caller's teacher scope only.
        AND: [scope.where],
        ...(owned ? { contacts: { some: { familyId: { in: owned } } } } : {}),
        ...(ids
          ? {
              OR: [
                { staff: { id: { in: staffIds } } },
                { teacher: { id: { in: teacherIds } } },
                {
                  contacts: {
                    some: {
                      OR: [
                        { id: { in: contactIds } },
                        { family: { id: { in: familyIds } } },
                        { family: { learners: { some: { id: { in: learnerIds } } } } },
                      ],
                    },
                  },
                },
              ],
            }
          : {}),
      },
      select: ACCOUNT_SELECT,
      orderBy: { createdAt: 'desc' },
      take: LIST_LIMIT + 1,
    });

    const shown = rows.slice(0, LIST_LIMIT);
    await this.logGrantedViews(actor, shown, scope.grantedFamilies);
    return {
      truncated: rows.length > LIST_LIMIT,
      accounts: shown.map((row) => this.summary(actor, row, standing)),
      administers: kinds,
    };
  }

  async get(actor: Actor, accountId: string): Promise<AccountSummaryDto> {
    this.requireStaff(actor);
    const row = await this.loadRow(accountId);
    const standing = await accountAdminStandingOf(this.prisma, actor);
    // Another tenant's account, the caller's own, the super admin's, or a kind
    // the caller does not administer: not listed, so not found either (the
    // decision says which, for the logs). Every kind's acts include a reset.
    const decision = this.authz.canAdministerAccount(actor, toTarget(row, await this.managed(actor, row)), 'reset_password', standing);
    if (!decision.allowed) throw new CommError(CommErrorCode.ACCOUNT_ADMIN_NOT_FOUND, decision.reason);
    await this.requireInScope(actor, row, 'view');
    await this.requireOwnedFamily(actor, standing, row);
    return this.summary(actor, row, standing, await this.managed(actor, row));
  }

  // -------------------------------------------------------------------------
  // Password reset
  // -------------------------------------------------------------------------

  /**
   * Issues a one-time reset code and returns it to the administrator ONCE.
   * The administrator passes it on; the person sets their own password with
   * POST /auth/password-reset. The administrator never learns a password.
   *
   * PD-40 (review of #212, P1): a code a MANAGER issues for a staff account is
   * never returned -- holding it is holding the account, and with it every key
   * the account holds. It goes to the account's sign-in address only; with the
   * e-mail channel off, a manager issues none. Only the super admin sees a
   * staff member's code.
   */
  async issuePasswordReset(
    actor: Actor,
    actorAccountId: string,
    accountId: string,
    input: { reason?: unknown; signOutEverywhere?: unknown },
  ): Promise<{ code?: string; emailed?: boolean; expiresAt: string; expiresInMinutes: number; signedOutSessions: number }> {
    const reason = requireReason(input.reason);
    const { row } = await this.authorize(actor, accountId, 'reset_password');
    // Offboarded is final; a suspended account may be reset (and then reactivated).
    if (row.status === 'deactivated') {
      throw new CommError(CommErrorCode.ACCOUNT_ADMIN_STATE, 'a deactivated account has no password to reset', 409);
    }
    const emailOnly = row.kind === 'staff' && actor.staffRole !== StaffRole.SUPER_ADMIN;
    let signIn: string | null = null;
    if (emailOnly) {
      signIn = (await this.prisma.account.findUniqueOrThrow({ where: { id: row.id }, select: { subject: true } })).subject;
      if (!this.mailer?.available || !EMAIL.test(signIn)) {
        throw new CommError(CommErrorCode.ACCOUNT_ADMIN_STATE, 'this code can only be e-mailed, and e-mail is not available for it; ask the super admin', 409);
      }
    }
    const issued = await this.resets.issue({
      accountId: row.id,
      organizationId: row.organizationId,
      issuedByStaffId: actor.actorId,
      issuedByAccountId: actorAccountId,
      reason,
      signOutEverywhere: input.signOutEverywhere === true,
    });
    const expiry = { expiresAt: issued.expiresAt.toISOString(), expiresInMinutes: RESET_CODE_MINUTES, signedOutSessions: issued.revokedSessions };
    if (!emailOnly || !this.mailer || signIn === null) return { code: issued.code, ...expiry };
    const sent = await sendWithin(this.mailer, signIn, recoveryMail(issued.code, RESET_CODE_MINUTES), MAIL_TIMEOUT_MS);
    if (!sent.sent) this.log.error(`reset code for account ${row.id} not e-mailed: ${sent.failure}`);
    return { emailed: sent.sent, ...expiry };
  }

  // -------------------------------------------------------------------------
  // Suspend / reactivate
  // -------------------------------------------------------------------------

  /**
   * Sets an account inactive. ONE TRANSACTION: the account is suspended
   * through chat.deactivate_principal (RT-032 journal: open sockets, call rooms
   * and scheduled notifications are cleaned up after commit), every session is
   * revoked -- so a later reactivation cannot revive one -- and the suspension
   * is audited. Then the realtime barrier: not reported done until confirmed.
   *
   * Idempotent: suspending a suspended account changes nothing, writes no
   * audit row, and re-runs the barrier (the retry of an unconfirmed one).
   */
  async suspend(
    actor: Actor,
    actorAccountId: string,
    accountId: string,
    input: { reason?: unknown },
  ): Promise<AccountSummaryDto> {
    const reason = requireReason(input.reason);
    await this.authorize(actor, accountId, 'suspend');

    const outcome = await this.prisma.$transaction((tx) => this.suspendInTx(tx, actor, actorAccountId, accountId, reason));
    await this.afterSuspend(actor, accountId, outcome);
    const after = await this.loadRow(accountId);
    return this.summary(actor, after, await accountAdminStandingOf(this.prisma, actor), await this.managed(actor, after));
  }

  /**
   * PD-57: the suspension's checks, run before a caller's own transaction
   * (moderation resolves a report and suspends in ONE transaction, so a
   * resolution that loses a race suspends nobody).
   */
  async authorizeSuspend(actor: Actor, accountId: string): Promise<void> {
    await this.authorize(actor, accountId, 'suspend');
  }

  /** The suspension's writes, inside the caller's transaction. Call authorizeSuspend first, afterSuspend after commit. */
  async suspendInTx(
    tx: Prisma.TransactionClient,
    actor: Actor,
    actorAccountId: string,
    accountId: string,
    reason: string,
  ): Promise<{ changed: boolean; revoked: number }> {
    await nameAdministrator(tx, actor);
    const status = await lockStatus(tx, accountId);
    if (status === 'suspended') return { changed: false, revoked: 0 };
    if (status !== 'active') {
      throw new CommError(CommErrorCode.ACCOUNT_ADMIN_STATE, `a ${status} account cannot be suspended`, 409);
    }
    await tx.$queryRaw`
      SELECT chat.deactivate_principal('account', ${accountId}::uuid, ${`suspended by an administrator: ${reason}`},
                                       ${actor.actorId}::uuid, 'suspended')::text`;
    await tx.account.update({ where: { id: accountId }, data: { deactivatedBy: actorAccountId } });
    const revoked = await this.auth.revokeAccountSessionsInTx(tx, accountId, SUSPENSION_REVOCATION_REASON, {
      revokedBy: actorAccountId,
      actorId: actor.actorId,
    });
    await this.audit.audit(tx, {
      actorId: actor.actorId,
      action: ACCOUNT_AUDIT.SUSPENDED,
      entity: 'account',
      entityId: accountId,
      before: { status: 'active' },
      after: { status: 'suspended', revokedSessions: revoked },
      reason,
    });
    return { changed: true, revoked };
  }

  // -------------------------------------------------------------------------
  // PD-73: "Delete account completely"
  // -------------------------------------------------------------------------

  /**
   * What deleting this account would remove, and what stops it. The database runs the real
   * deletion and rolls it back, so this is the true outcome. Same decision as the deletion.
   */
  async purgePreview(actor: Actor, accountId: string): Promise<PurgePreviewDto> {
    const { row } = await this.authorize(actor, accountId, 'purge');
    const raw = await this.prisma.$transaction(
      async (tx) => {
        const r = await tx.$queryRaw<Array<{ r: PurgeRaw }>>`
          SELECT chat.account_purge_preview(${row.id}::uuid, ${actor.actorId}::uuid) AS r`;
        return r[0]!.r;
      },
      { timeout: 60_000, maxWait: 10_000 },
    ).catch((error) => {
      throw purgeFailure(error);
    });
    return toPurgePreview(row.id, raw);
  }

  /**
   * Deletes the account and everything linked to it. The administrator types the person's name
   * and a reason; the database refuses a real card payment, held work and a shared family before
   * it writes anything, and writes ONE audit line (who, whom, when) in the same transaction.
   */
  async purge(
    actor: Actor,
    actorAccountId: string,
    accountId: string,
    input: { reason?: unknown; confirmName?: unknown },
  ): Promise<{ deleted: true; kind: string; name: string }> {
    const reason = requireReason(input.reason);
    const { row } = await this.authorize(actor, accountId, 'purge');
    const name = row.staff?.name ?? row.teacher?.name ?? row.contacts[0]?.name ?? '';
    if (typeof input.confirmName !== 'string' || !sameName(input.confirmName, name)) {
      throw new CommError(CommErrorCode.VALIDATION, 'confirmName: type the person\'s name exactly', 400);
    }
    const raw = await this.prisma
      .$transaction(
        async (tx) => {
          const r = await tx.$queryRaw<Array<{ r: PurgeRaw }>>`
            SELECT chat.account_purge(${row.id}::uuid, ${actor.actorId}::uuid, ${reason}) AS r`;
          return r[0]!.r;
        },
        { timeout: 120_000, maxWait: 10_000 },
      )
      .catch((error) => {
        throw purgeFailure(error);
      });
    // After the commit: drop the account's sockets, and its files from storage (best effort).
    await this.auth.enforceAccountRevocation(row.id, true);
    for (const key of raw.objectKeys ?? []) {
      try {
        await this.storage?.delete(key);
      } catch (error) {
        this.log.warn(`could not delete a file of a deleted account: ${(error as Error).message}`);
      }
    }
    this.log.log(`account ${row.id} (${row.kind}) deleted completely by staff ${actor.actorId}`);
    return { deleted: true, kind: row.kind, name };
  }

  /**
   * PD-73 amendment 3: the people a task or a trial chat can be handed to (live staff and teachers of the organisation,
   * never the person being deleted). The pickers of the delete dialog read this once.
   */
  async purgeTargets(actor: Actor, accountId: string): Promise<{ staff: Array<{ id: string; name: string }>; teachers: Array<{ id: string; name: string }> }> {
    const { row } = await this.authorize(actor, accountId, 'purge');
    const staff = await this.prisma.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT s.id::text AS id, s.name FROM chat.staff s
       WHERE s.organization_id = ${row.organizationId}::uuid AND s.is_active AND s.left_at IS NULL
         AND s.account_id IS DISTINCT FROM ${row.id}::uuid
       ORDER BY s.name LIMIT 1000`;
    const teachers = await this.prisma.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT t.id::text AS id, t.name FROM chat.teacher t
       WHERE t.organization_id = ${row.organizationId}::uuid AND t.is_active AND t.left_at IS NULL
         AND t.account_id IS DISTINCT FROM ${row.id}::uuid
       ORDER BY t.name LIMIT 2000`;
    return { staff, teachers };
  }

  /**
   * Hands a task of the person on to a live staff member or teacher, or closes it with a written note.
   * Body: `{ taskId, action: 'reassign' | 'close', to?: { kind: 'staff' | 'teacher', id }, note? }`.
   */
  async purgeResolveTask(actor: Actor, accountId: string, body: Record<string, unknown>): Promise<{ ok: true }> {
    const { row } = await this.authorize(actor, accountId, 'purge');
    const taskId = requireUuid(body.taskId, 'taskId');
    const action = body.action === 'reassign' || body.action === 'close' ? body.action : null;
    if (!action) throw new CommError(CommErrorCode.VALIDATION, 'action: reassign or close', 400);
    const to = body.to as { kind?: unknown; id?: unknown } | undefined;
    const toKind = action === 'reassign' ? (to?.kind === 'staff' || to?.kind === 'teacher' ? to.kind : null) : null;
    const toId = action === 'reassign' ? requireUuid(to?.id, 'to.id') : null;
    if (action === 'reassign' && !toKind) throw new CommError(CommErrorCode.VALIDATION, 'to.kind: staff or teacher', 400);
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    await this.prisma
      .$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT chat.account_purge_resolve_task(${row.id}::uuid, ${actor.actorId}::uuid, ${taskId}::uuid, ${action},
                                                 ${toKind}, ${toId}::uuid, ${note || null}) AS r`;
      })
      .catch((error) => {
        throw resolveFailure(error);
      });
    return { ok: true };
  }

  /**
   * Moves a trial chat of the teacher to another teacher, or closes it with a written note.
   * Body: `{ conversationId, action: 'move' | 'close', toTeacherId?, note? }`.
   */
  async purgeResolveTrial(actor: Actor, accountId: string, body: Record<string, unknown>): Promise<{ ok: true }> {
    const { row } = await this.authorize(actor, accountId, 'purge');
    const conversationId = requireUuid(body.conversationId, 'conversationId');
    const action = body.action === 'move' || body.action === 'close' ? body.action : null;
    if (!action) throw new CommError(CommErrorCode.VALIDATION, 'action: move or close', 400);
    const toTeacherId = action === 'move' ? requireUuid(body.toTeacherId, 'toTeacherId') : null;
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    await this.prisma
      .$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT chat.account_purge_resolve_trial(${row.id}::uuid, ${actor.actorId}::uuid, ${conversationId}::uuid, ${action},
                                                  ${toTeacherId}::uuid, ${note || null}) AS r`;
      })
      .catch((error) => {
        throw resolveFailure(error);
      });
    return { ok: true };
  }

  /** After the suspension committed: enforce the session revocation. */
  async afterSuspend(actor: Actor, accountId: string, outcome: { changed: boolean; revoked: number }): Promise<void> {
    await this.auth.enforceAccountRevocation(accountId, outcome.revoked > 0);
    if (outcome.changed) this.log.log(`account ${accountId} suspended by staff ${actor.actorId}`);
  }

  /**
   * Returns a SUSPENDED account to active. Its sessions stay revoked: the
   * person signs in again. Never reverses a deactivation (offboarding).
   * Idempotent on an active account.
   */
  async reactivate(
    actor: Actor,
    accountId: string,
    input: { reason?: unknown },
  ): Promise<AccountSummaryDto> {
    const reason = requireReason(input.reason);
    await this.authorize(actor, accountId, 'reactivate');

    const changed = await this.prisma.$transaction(async (tx) => {
      await nameAdministrator(tx, actor);
      const status = await lockStatus(tx, accountId);
      if (status === 'active') return false;
      if (status !== 'suspended') {
        throw new CommError(CommErrorCode.ACCOUNT_ADMIN_STATE, `a ${status} account is not reactivated from here`, 409);
      }
      const [row] = await tx.$queryRaw<Array<{ ok: boolean }>>`
        SELECT chat.reactivate_account(${accountId}::uuid, ${reason}) AS ok`;
      if (!row?.ok) throw new CommError(CommErrorCode.ACCOUNT_ADMIN_STATE, 'the account changed; reload it', 409);
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: ACCOUNT_AUDIT.REACTIVATED,
        entity: 'account',
        entityId: accountId,
        before: { status: 'suspended' },
        after: { status: 'active' },
        reason,
      });
      return true;
    });
    if (changed) this.log.log(`account ${accountId} reactivated by staff ${actor.actorId}`);
    const after = await this.loadRow(accountId);
    return this.summary(actor, after, await accountAdminStandingOf(this.prisma, actor), await this.managed(actor, after));
  }

  // -------------------------------------------------------------------------

  /** The decision first, then the row's existence is revealed: never the other way round. */
  // -------------------------------------------------------------------------
  // PD-23: the account's devices & sessions
  // -------------------------------------------------------------------------

  /** The account's live sessions. Read under the same decision as ending them. */
  async listSessions(actor: Actor, accountId: string): Promise<{ sessions: SessionDto[] }> {
    const { row } = await this.authorize(actor, accountId, 'sign_out');
    return toSessionListDto(await this.auth.listLiveSessions(row.id), null);
  }

  /** Ends one session of the account. Audited by AuthService.revoke with the administrator's reason. */
  async revokeSession(
    actor: Actor,
    actorAccountId: string,
    accountId: string,
    sessionId: string,
    input: { reason?: unknown },
  ): Promise<{ ok: true }> {
    const reason = requireReason(input.reason);
    const { row } = await this.authorize(actor, accountId, 'sign_out');
    const ended = UUID.test(sessionId)
      ? await this.auth.revokeSessionOf(row.id, sessionId, `${ADMIN_SIGN_OUT_REASON}: ${reason}`, {
          revokedBy: actorAccountId,
          actorId: actor.actorId,
        })
      : false;
    if (!ended) throw new CommError(CommErrorCode.SESSION_NOT_FOUND, 'no such session');
    this.log.log(`session ${sessionId} of account ${row.id} ended by staff ${actor.actorId}`);
    return { ok: true };
  }

  /**
   * Ends every session of the account -- including a support session, the same
   * as a suspension does. The account stays active: the person signs in again.
   */
  async revokeAllSessions(
    actor: Actor,
    actorAccountId: string,
    accountId: string,
    input: { reason?: unknown },
  ): Promise<{ revoked: number }> {
    const reason = requireReason(input.reason);
    const { row } = await this.authorize(actor, accountId, 'sign_out');
    const revoked = await this.prisma.$transaction((tx) =>
      this.auth.revokeAccountSessionsInTx(tx, row.id, `${ADMIN_SIGN_OUT_REASON}: ${reason}`, {
        revokedBy: actorAccountId,
        actorId: actor.actorId,
      }),
    );
    await this.auth.enforceAccountRevocation(row.id, revoked > 0);
    this.log.log(`all ${revoked} sessions of account ${row.id} ended by staff ${actor.actorId}`);
    return { revoked };
  }

  private async authorize(actor: Actor, accountId: string, act: AccountAdminAct): Promise<{ row: AccountRow }> {
    this.requireStaff(actor);
    const row = await this.loadRow(accountId);
    const standing = await accountAdminStandingOf(this.prisma, actor);
    const decision = this.authz.canAdministerAccount(actor, toTarget(row, await this.managed(actor, row)), act, standing);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);
    await this.requireInScope(actor, row, act);
    await this.requireOwnedFamily(actor, standing, row);
    return { row };
  }

  /**
   * ADMIN-002: a list that shows a family only an exceptional grant opened is a
   * use of that grant -- the parent's name, the family's and the children's are
   * on the screen. One 'used' row (act 'list') per such grant per request.
   */
  private async logGrantedViews(actor: Actor, shown: AccountRow[], grantedFamilies: Map<string, string>) {
    if (grantedFamilies.size === 0) return;
    const byGrant = new Map<string, string[]>();
    for (const row of shown) {
      const grantId = grantedFamilies.get(row.contacts[0]?.familyId ?? '');
      if (grantId) byGrant.set(grantId, [...(byGrant.get(grantId) ?? []), row.id]);
    }
    if (byGrant.size === 0) return;
    const grants = await this.prisma.familyAccessGrant.findMany({ where: { id: { in: [...byGrant.keys()] } } });
    for (const grant of grants) await recordUse(this.audit, this.prisma, grant, actor.actorId, 'list', byGrant.get(grant.id)!);
  }

  /**
   * TEACHER-011 / ADMIN-002: an account outside the caller's scope (a teacher
   * not theirs, a family they do not reach) reads as not found; one opened
   * only by an exceptional grant is allowed, and this use is logged.
   */
  private async requireInScope(actor: Actor, row: AccountRow, act: string) {
    const decision = await this.scope.decide(actor, { kind: row.kind, teacherId: row.teacher?.id, familyId: row.contacts[0]?.familyId });
    if (!decision.allowed) {
      // Word for word what an absent account says: out of scope is not told apart from absent.
      throw new CommError(CommErrorCode.ACCOUNT_ADMIN_NOT_FOUND, 'no such account');
    }
    if (decision.grant) await recordUse(this.audit, this.prisma, decision.grant, actor.actorId, act, row.id);
  }

  /**
   * PD-42 S3: while the Sales switch is 'own', the families a Sales member (not
   * the Sales manager, not Operations, not the super admin) administers parent
   * accounts of: the ones they own. null when nothing narrows the caller.
   */
  private async salesOwnedFamilies(actor: Actor, standing: AccountAdminStanding): Promise<string[] | null> {
    if (actor.staffRole === StaffRole.SUPER_ADMIN || standing.sales !== 'member') return null;
    if (accountAdminActs(actor, standing, 'family').has('suspend')) return null; // Operations administers its own way.
    const [{ scope }] = await this.prisma.$queryRaw<Array<{ scope: string }>>`SELECT chat.sales_family_scope() AS scope`;
    if (scope !== 'own') return null;
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT f.id::text AS id FROM chat.family f
       WHERE f.organization_id = ${actor.organizationId as string}::uuid
         AND chat.staff_owns_family(${actor.actorId}::uuid, f.id)`;
    return rows.map((r) => r.id);
  }

  /** A parent account of a family the narrowed Sales member does not own reads as not found. */
  private async requireOwnedFamily(actor: Actor, standing: AccountAdminStanding, row: AccountRow) {
    if (row.kind !== 'family') return;
    const owned = await this.salesOwnedFamilies(actor, standing);
    if (owned === null) return;
    const familyId = row.contacts[0]?.familyId;
    if (!familyId || !owned.includes(familyId)) {
      throw new CommError(CommErrorCode.ACCOUNT_ADMIN_NOT_FOUND, 'a Sales supervisor administers the parents of their own families only');
    }
  }

  /** Refuses non-staff before ANY lookup, so a parent or teacher learns nothing about account ids. */
  private requireStaff(actor: Actor): string {
    if (!actor.isActive) throw new CommError(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not administer accounts');
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId) {
      throw new CommError(CommErrorCode.ACCOUNT_ADMIN_DENIED, 'only staff administer accounts');
    }
    return actor.organizationId;
  }

  private async loadRow(accountId: string): Promise<AccountRow> {
    const row = UUID.test(accountId)
      ? await this.prisma.account.findUnique({ where: { id: accountId }, select: ACCOUNT_SELECT })
      : null;
    if (!row) throw new CommError(CommErrorCode.ACCOUNT_ADMIN_NOT_FOUND, 'no such account');
    return row;
  }

  /**
   * PD-40 PR-3: is the actor the manager of the department this staff account
   * (a specialist) belongs to? The database's own rule, asked, never re-derived.
   */
  private async managed(actor: Actor, row: AccountRow): Promise<boolean> {
    if (row.kind !== 'staff' || !row.staff || actor.staffRole !== StaffRole.MANAGER) return false;
    const rows = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
      SELECT chat.may_administer_staff_account(${actor.actorId}::uuid, ${row.staff.id}::uuid) AS ok`;
    return rows[0]?.ok === true;
  }

  private summary(actor: Actor, row: AccountRow, standing: AccountAdminStanding, managedByActor = false): AccountSummaryDto {
    const target = toTarget(row, managedByActor);
    const may = (act: AccountAdminAct) => this.authz.canAdministerAccount(actor, target, act, standing).allowed;
    const contact = row.contacts[0];
    const lockedUntil = row.credential?.lockedUntil && row.credential.lockedUntil > new Date() ? row.credential.lockedUntil : null;
    return {
      accountId: row.id,
      kind: row.kind as AccountSummaryDto['kind'],
      name: row.staff?.name ?? row.teacher?.name ?? contact?.name ?? '',
      staffRole: row.staff?.role ?? null,
      familyName: contact?.family.displayName ?? null,
      familyId: contact?.familyId ?? null,
      children: contact?.family.learners.map((l) => l.name) ?? [],
      status: row.status,
      hasLogin: row.credential !== null,
      lockedUntil: lockedUntil?.toISOString() ?? null,
      lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
      allowed: {
        resetPassword: may('reset_password') && row.status !== 'deactivated',
        suspend: may('suspend') && row.status === 'active',
        reactivate: may('reactivate') && row.status === 'suspended',
        // PD-21: only an account that could sign in itself can be opened.
        impersonate: may('impersonate') && row.status === 'active',
        // PD-23: a suspended account's sessions are already gone.
        signOut: may('sign_out') && row.status === 'active',
        // PD-73: any state, even deactivated; the database refuses what must not go.
        purge: may('purge'),
      },
    };
  }
}

function toTarget(row: AccountRow, managedByActor = false): AccountAdminTarget {
  return {
    accountId: row.id,
    organizationId: row.organizationId,
    kind: row.kind,
    staffId: row.staff?.id ?? null,
    staffRole: row.staff?.role ?? null,
    managedByActor,
  };
}

/**
 * PD-40: names the administrator for the database's own check on a staff
 * account's suspension or reactivation (chat.guard_staff_account_status).
 */
async function nameAdministrator(tx: Prisma.TransactionClient, actor: Actor): Promise<void> {
  await tx.$queryRaw`SELECT set_config('chat.account_admin_actor', ${actor.actorId}::text, true)`;
}

/** Locks the account row for the rest of the transaction and reads its status. */
async function lockStatus(tx: Prisma.TransactionClient, accountId: string): Promise<string> {
  const [row] = await tx.$queryRaw<Array<{ status: string }>>`
    SELECT status FROM chat.account WHERE id = ${accountId}::uuid FOR UPDATE`;
  if (!row) throw new CommError(CommErrorCode.ACCOUNT_ADMIN_NOT_FOUND, 'no such account');
  return row.status;
}

function requireReason(raw: unknown): string {
  const reason = typeof raw === 'string' ? raw.trim() : '';
  if (!reason) throw new CommError(CommErrorCode.VALIDATION, 'reason: required', 400);
  if (reason.length > MAX_REASON) throw new CommError(CommErrorCode.VALIDATION, `reason: at most ${MAX_REASON} characters`, 400);
  return reason;
}

/** What chat.account_purge[_preview] answers (jsonb). */
interface PurgeRaw {
  kind: string;
  name: string;
  tables: Record<string, unknown> & { _money?: PurgeMoney; _kept?: Record<string, number> };
  blockers: Array<{ code: string } & Record<string, unknown>>;
  warnings: Array<{ code: string; count?: number }>;
  objectKeys?: string[];
}
interface PurgeMoney {
  invoices: Array<{ currency: string; count: number; totalMinor: number | string }>;
  instalments: Array<{ currency: string; count: number; totalMinor: number | string; paid: number }>;
  payments: Array<{ currency: string; method: string; count: number; totalMinor: number | string }>;
}
export interface PurgePreviewDto {
  accountId: string;
  kind: string;
  /** The name the administrator must type to confirm. */
  name: string;
  /** Rows that will be deleted, per table (the Admin Web names the known ones). */
  tables: Record<string, number>;
  /**
   * PD-73 amendment: records about a teacher or a lesson that STAY (complaints, praise, reports, violations, lessons),
   * per table, and their total. Their family, child and parent stay only as empty shells.
   */
  kept: Record<string, number>;
  keptTotal: number;
  invoices: Array<{ currency: string; count: number; totalMinor: number }>;
  instalments: Array<{ currency: string; count: number; totalMinor: number; paid: number }>;
  payments: Array<{ currency: string; method: string; count: number; totalMinor: number }>;
  /** What stops the deletion. Empty: it can go ahead. */
  blockers: PurgeRaw['blockers'];
  /** Other people's records the deletion touches: said, never blocking. */
  warnings: PurgeRaw['warnings'];
}

function toPurgePreview(accountId: string, raw: PurgeRaw): PurgePreviewDto {
  const money = raw.tables?._money;
  const num = <T extends { totalMinor: number | string }>(rows: T[] | undefined) => (rows ?? []).map((r) => ({ ...r, totalMinor: Number(r.totalMinor) }));
  const tables: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw.tables ?? {})) if (k !== '_money' && k !== '_kept' && typeof v === 'number') tables[k] = v;
  const kept: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw.tables?._kept ?? {})) if (typeof v === 'number' && v > 0) kept[k] = v;
  return {
    accountId,
    kind: raw.kind,
    name: raw.name,
    tables,
    kept,
    keptTotal: Object.values(kept).reduce((a, n) => a + n, 0),
    invoices: num(money?.invoices),
    instalments: num(money?.instalments),
    payments: num(money?.payments),
    blockers: raw.blockers ?? [],
    warnings: raw.warnings ?? [],
  };
}

/** The same name, ignoring case, surrounding and repeated spaces. */
function sameName(typed: string, name: string): boolean {
  const norm = (x: string) => x.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  return name.length > 0 && norm(typed) === norm(name);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function requireUuid(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) throw new CommError(CommErrorCode.VALIDATION, `${field}: a valid id is required`, 400);
  return raw;
}

/** A resolve action the database refused: its reason is a code the Admin Web words in Arabic. */
function resolveFailure(error: unknown): unknown {
  const message = error instanceof Error ? error.message : String(error);
  const refused = /PURGE_RESOLVE: ([a-z_]+)/.exec(message);
  if (refused) return new CommError(CommErrorCode.ACCOUNT_ADMIN_STATE, `cannot resolve: ${refused[1]}`, 409, { reason: refused[1] });
  return error;
}

/** The database refused: a blocker (named), or a limit; anything else is an unexpected error. */
function purgeFailure(error: unknown): unknown {
  const message = error instanceof Error ? error.message : String(error);
  const blocked = /ACCOUNT_PURGE_BLOCKED: (.*)/s.exec(message);
  if (blocked) {
    let blockers: unknown = [{ code: 'still_referenced', detail: blocked[1]!.slice(0, 400) }];
    try {
      // Prisma wraps the database's message in text of its own: take the JSON array out of it.
      const array = /\[.*\]/s.exec(blocked[1]!);
      const parsed: unknown = array ? JSON.parse(array[0]) : null;
      if (Array.isArray(parsed)) blockers = parsed;
    } catch {
      /* a foreign-key message, kept as text */
    }
    return new CommError(CommErrorCode.ACCOUNT_ADMIN_STATE, 'this account cannot be deleted completely yet', 409, { blockers });
  }
  if (/lock timeout|canceling statement due to lock/i.test(message)) {
    return new CommError(CommErrorCode.ACCOUNT_ADMIN_STATE, 'the system is busy: try again in a moment', 409);
  }
  return error;
}
