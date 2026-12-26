import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import {
  EMPTY_SETTING,
  noticeFor,
  parsePlatform,
  parseSetting,
  type AppUpdatePlatform,
  type AppUpdateSetting,
} from './app-update-rules';

const keyOf = (p: AppUpdatePlatform) => `app_update.${p}`;

/**
 * "A new version is available": what the super admin says is live in each store, and how hard the app should push.
 * Stored in `chat.config` (one JSON row per platform), so a change needs no build and no migration, and an empty
 * version -- the state before anyone sets anything -- means no notice. The app compares; the server only says what is live.
 */
@Injectable()
export class AppUpdateService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  private async requireSuperAdmin(actorId: string): Promise<string> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    if (!actor.isActive || actor.kind !== ActorKind.STAFF || actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new CommError(CommErrorCode.APP_UPDATE_FORBIDDEN, 'only the super admin may read or change the app update notice', 403);
    }
    return actor.actorId;
  }

  /** Read straight from the table, never a cache: a save must be the next thing every phone sees. */
  private async read(platform: AppUpdatePlatform): Promise<AppUpdateSetting> {
    const row = await this.prisma.config.findUnique({ where: { key: keyOf(platform) } });
    return parseSetting(row?.value) ?? EMPTY_SETTING;
  }

  async settings(actorId: string): Promise<Record<AppUpdatePlatform, AppUpdateSetting>> {
    await this.requireSuperAdmin(actorId);
    return { ios: await this.read('ios'), android: await this.read('android') };
  }

  async save(actorId: string, platformRaw: string, body: unknown): Promise<AppUpdateSetting> {
    const id = await this.requireSuperAdmin(actorId);
    const platform = parsePlatform(platformRaw);
    if (!platform) throw new CommError(CommErrorCode.APP_UPDATE_INVALID, 'platform must be ios or android', 400);
    const next = parseSetting(body);
    if (!next) throw new CommError(CommErrorCode.APP_UPDATE_INVALID, 'version must look like 1.0.3 (or be empty) and type must be normal or required', 400);
    const before = await this.read(platform);
    if (before.version === next.version && before.type === next.type) return before;
    const value = { version: next.version, type: next.type };
    await this.prisma.$transaction(async (tx) => {
      await tx.config.upsert({
        where: { key: keyOf(platform) },
        update: { value, updatedAt: new Date() },
        create: { key: keyOf(platform), value, scope: 'app_update' },
      });
      await this.audit.audit(tx, {
        actorId: id,
        action: 'app_update.saved',
        entity: 'app_update',
        entityId: platform,
        before: { platform, ...before },
        after: { platform, ...next },
        reason: next.version === '' ? `${platform}: update notice switched off` : `${platform}: ${next.type} update notice for ${next.version}`,
      });
    });
    return next;
  }

  /**
   * What an app of `platform` is told, for ANY signed-in role. Nothing about the caller is read: the answer is the same for
   * everyone on that platform. An unknown platform gets no notice rather than an error (a build this contract does not name).
   */
  async notice(platformRaw: unknown): Promise<{ notice: AppUpdateSetting | null }> {
    const platform = parsePlatform(platformRaw);
    if (!platform) return { notice: null };
    return { notice: noticeFor(await this.read(platform)) };
  }
}
