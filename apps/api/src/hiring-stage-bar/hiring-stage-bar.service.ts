import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { Invalid, NOTHING, decide, defaultSettings, parseSettings, readStored, type StageBarAnswer, type StageBarSettings } from './hiring-stage-bar-rules';

const SETTINGS_KEY = 'hiring_stage_bar.settings';
const seenKey = (accountId: string) => `hiring_stage_bar.seen.${accountId}`;

/**
 * The bar at the top of the app that shows a new teacher their hiring stage, the celebration when the contract is done, and the
 * super admin's controls over both. Stored in `chat.config` (a change needs no build and no migration); read straight from the
 * table, never a cache, so a save is the next thing every phone sees.
 *
 * Privacy: `forMe` takes no person. It answers for the verified caller about the caller's OWN application only; a parent, a
 * student or a colleague has no route that returns anyone's stage.
 */
@Injectable()
export class HiringStageBarService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  private async requireSuperAdmin(actorId: string): Promise<string> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    if (!actor.isActive || actor.kind !== ActorKind.STAFF || actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new CommError(CommErrorCode.HIRING_STAGE_FORBIDDEN, 'only the super admin may read or change the stage bar settings', 403);
    }
    return actor.actorId;
  }

  private async read(): Promise<StageBarSettings> {
    const row = await this.prisma.config.findUnique({ where: { key: SETTINGS_KEY } });
    return readStored(row?.value);
  }

  async settings(actorId: string): Promise<{ settings: StageBarSettings; defaults: StageBarSettings }> {
    await this.requireSuperAdmin(actorId);
    return { settings: await this.read(), defaults: defaultSettings() };
  }

  async save(actorId: string, body: unknown): Promise<{ settings: StageBarSettings; defaults: StageBarSettings }> {
    const id = await this.requireSuperAdmin(actorId);
    let next: StageBarSettings;
    try {
      next = parseSettings(body);
    } catch (e) {
      if (e instanceof Invalid) throw new CommError(CommErrorCode.HIRING_STAGE_INVALID, e.message, 400);
      throw e;
    }
    const before = await this.read();
    if (JSON.stringify(before) !== JSON.stringify(next)) {
      await this.prisma.$transaction(async (tx) => {
        await tx.config.upsert({
          where: { key: SETTINGS_KEY },
          update: { value: next as never, updatedAt: new Date() },
          create: { key: SETTINGS_KEY, value: next as never, scope: 'hiring_stage_bar' },
        });
        await this.audit.audit(tx, {
          actorId: id,
          action: 'hiring_stage_bar.saved',
          entity: 'hiring_stage_bar',
          entityId: id,
          before: before as never,
          after: next as never,
          reason: next.master ? 'stage bar settings saved' : 'stage bar settings saved (main switch off: no stage bar shows)',
        });
      });
    }
    return { settings: next, defaults: defaultSettings() };
  }

  /**
   * What the app of the signed-in caller shows: a teacher through `teacher_application.teacher_id`, an employee through
   * `teacher_application.staff_id` (PD-101: set when the account is made for an applicant of the hiring form). Someone with no
   * linked application (every teacher or employee who was already working here, or an account made without choosing an application)
   * gets nothing. Never an id from the request: only the verified caller's own application.
   */
  async forMe(actorId: string, now: Date = new Date()): Promise<StageBarAnswer> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor || !actor.isActive || (actor.kind !== ActorKind.TEACHER && actor.kind !== ActorKind.STAFF)) return NOTHING;
    const teacher = actor.kind === ActorKind.TEACHER;
    const settings = await this.read();
    const [app] = teacher
      ? await this.prisma.$queryRaw<Array<{ stage: string; contract_at: Date | null }>>`
          SELECT stage, COALESCE(contract_at, stage_entered_at) AS contract_at
            FROM chat.teacher_application
           WHERE teacher_id = ${actor.actorId}::uuid AND circle = 'teacher'
           ORDER BY created_at DESC, id DESC
           LIMIT 1`
      : await this.prisma.$queryRaw<Array<{ stage: string; contract_at: Date | null }>>`
          SELECT stage, COALESCE(contract_at, stage_entered_at) AS contract_at
            FROM chat.teacher_application
           WHERE staff_id = ${actor.actorId}::uuid AND circle = 'hiring'
           ORDER BY created_at DESC, id DESC
           LIMIT 1`;
    if (!app) return NOTHING;
    const seen = app.stage === 'contract' ? await this.prisma.config.findUnique({ where: { key: seenKey(actor.actorId) } }) : null;
    return decide(settings, teacher ? 'teacher' : 'employee', { stage: app.stage, contractAt: app.contract_at, celebrationSeen: seen !== null }, now);
  }

  /** The person pressed the celebration's button: it never shows again for this account, on any phone. Idempotent. */
  async celebrationSeen(actorId: string): Promise<{ ok: true }> {
    const actor = await this.identity.resolveActor(actorId);
    if (actor && actor.isActive && (actor.kind === ActorKind.TEACHER || actor.kind === ActorKind.STAFF)) {
      const key = seenKey(actor.actorId);
      const at = new Date();
      await this.prisma.config.upsert({ where: { key }, update: {}, create: { key, value: { seenAt: at.toISOString() }, scope: 'hiring_stage_bar' } });
    }
    return { ok: true };
  }
}
