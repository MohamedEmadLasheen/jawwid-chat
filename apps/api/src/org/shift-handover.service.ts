import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { AuthorizationService } from '../platform/authorization.service';
import type { Actor } from '../platform/types';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { StaffRole } from '../communication/contracts/vocab';

export interface ShiftHandoverDto {
  id: string;
  primaryStaffId: string;
  primaryName: string;
  substituteStaffId: string;
  substituteName: string;
  createdByName: string;
  createdAt: string;
}

const invalid = (msg: string) => new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, msg, 409);
const denied = (msg: string) => new CommError(CommErrorCode.ORG_STRUCTURE_DENIED, msg, 403);

/**
 * Shift handover (owner, 2026-12-08). A primary supervisor's chats -- every group she runs and her private chats with
 * parents -- are held by a substitute until the handover is ended. NO dates anywhere: it lasts until an explicit action.
 *
 *   who creates it   the operations manager over the primary, the super admin, or the primary herself (her own chats only).
 *                    Nobody else (DEC-21, 2026-12-08).
 *   who ends it      the same. The substitute cannot end it; the primary never loses access while it runs.
 *   how many         one substitute may hold handovers from any number of supervisors at once.
 *
 * What the substitute may then do is decided elsewhere, by the database (chat.handover_primary / active_substitution)
 * and the 'handover' basis: write in the chats as below, and nothing that needs being in charge.
 */
@Injectable()
export class ShiftHandoverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly authz: AuthorizationService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  private async staffActor(actorId: string): Promise<Actor & { organizationId: string }> {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== 'staff' || !actor.organizationId || !actor.isActive) throw denied('only staff hand over chats');
    return actor as Actor & { organizationId: string };
  }

  /** May this actor create or end a handover of `primaryId`'s chats? The primary herself, the manager over her, or the super admin. */
  private async mayManage(actor: Actor, primaryId: string): Promise<boolean> {
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return true; // the organization is checked by the actor and the database guard
    if (actor.staffRole === StaffRole.ADMIN || actor.staffRole === StaffRole.COVERAGE) return actor.actorId === primaryId;
    if (actor.staffRole !== StaffRole.MANAGER) return false; // not a backup, not a substitute
    return (await this.authz.actsFor(actor, primaryId, new Date())) === 'manager';
  }

  private async toDtos(rows: Array<{ id: string; primaryStaffId: string; substituteStaffId: string; createdBy: string; createdAt: Date }>): Promise<ShiftHandoverDto[]> {
    const ids = [...new Set(rows.flatMap((r) => [r.primaryStaffId, r.substituteStaffId, r.createdBy]))];
    const staff = await this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    const name = new Map(staff.map((s) => [s.id, s.name]));
    return rows.map((r) => ({
      id: r.id,
      primaryStaffId: r.primaryStaffId,
      primaryName: name.get(r.primaryStaffId) ?? '',
      substituteStaffId: r.substituteStaffId,
      substituteName: name.get(r.substituteStaffId) ?? '',
      createdByName: name.get(r.createdBy) ?? '',
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /**
   * The handovers THIS person can see: a supervisor sees those of her own chats and those she holds; a manager those of
   * the supervisors under him; the super admin all of them. Live ones only.
   */
  async list(actorId: string): Promise<ShiftHandoverDto[]> {
    const actor = await this.staffActor(actorId);
    const rows = await this.prisma.shiftHandover.findMany({
      where: { organizationId: actor.organizationId, endedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const visible: typeof rows = [];
    for (const r of rows) {
      if (r.primaryStaffId === actor.actorId || r.substituteStaffId === actor.actorId || (await this.mayManage(actor, r.primaryStaffId))) visible.push(r);
    }
    return this.toDtos(visible);
  }

  /** The two pickers: whose chats this person may hand over, and who can hold them. */
  async candidates(actorId: string): Promise<{ primaries: Array<{ id: string; name: string }>; substitutes: Array<{ id: string; name: string }> }> {
    const actor = await this.staffActor(actorId);
    const staff = await this.prisma.staff.findMany({
      where: { organizationId: actor.organizationId, isActive: true, leftAt: null, role: { in: ['admin', 'coverage'] } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const primaries: Array<{ id: string; name: string }> = [];
    for (const s of staff) if (await this.mayManage(actor, s.id)) primaries.push(s);
    return { primaries, substitutes: staff };
  }

  async start(actorId: string, body: Record<string, unknown>): Promise<ShiftHandoverDto> {
    const actor = await this.staffActor(actorId);
    const primaryStaffId = String(body.primaryStaffId ?? '');
    const substituteStaffId = String(body.substituteStaffId ?? '');
    if (!isUuid(primaryStaffId) || !isUuid(substituteStaffId)) throw invalid('choose both people');
    if (primaryStaffId === substituteStaffId) throw invalid('a person cannot hold her own chats for herself');
    const primary = await this.prisma.staff.findUnique({ where: { id: primaryStaffId }, select: { organizationId: true } });
    if (!primary || primary.organizationId !== actor.organizationId) throw denied('choose a supervisor of your organization');
    if (!(await this.mayManage(actor, primaryStaffId))) {
      throw denied('only the super admin, the operations manager, or the supervisor herself for her own chats, hands over a supervisor\'s chats');
    }
    // One live handover per pair: asking again returns it. A substitute may hold any number of supervisors.
    const live = await this.prisma.shiftHandover.findFirst({ where: { primaryStaffId, substituteStaffId, endedAt: null } });
    if (live) return (await this.toDtos([live]))[0]!;
    const row = await this.prisma.$transaction(async (tx) => {
      let created;
      try {
        created = await tx.shiftHandover.create({
          data: { organizationId: actor.organizationId, primaryStaffId, substituteStaffId, createdBy: actor.actorId },
        });
      } catch (e) {
        // The database's guard (chat.guard_shift_handover) is the rule; its message is the answer.
        const m = /ERROR:\s*(.+)$/m.exec(e instanceof Error ? e.message : '');
        throw invalid(m ? m[1].trim() : 'this handover is not allowed');
      }
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'handover.started',
        entity: 'shift_handover',
        entityId: created.id,
        after: { primaryStaffId, substituteStaffId },
        reason: 'shift handover',
      });
      return created;
    });
    return (await this.toDtos([row]))[0]!;
  }

  /** The primary takes her chats back, or the manager ends it. Idempotent. */
  async end(actorId: string, id: string): Promise<void> {
    if (!isUuid(id)) throw invalid('unknown handover');
    const actor = await this.staffActor(actorId);
    const found = await this.prisma.shiftHandover.findUnique({ where: { id } });
    if (!found || found.organizationId !== actor.organizationId) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'handover not found', 404);
    if (!(await this.mayManage(actor, found.primaryStaffId))) {
      throw denied('only the supervisor whose chats these are, her manager or the super admin ends a handover');
    }
    if (found.endedAt) return;
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.shiftHandover.updateMany({ where: { id, endedAt: null }, data: { endedAt: new Date(), endedBy: actor.actorId } });
      if (n.count === 0) return;
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'handover.ended',
        entity: 'shift_handover',
        entityId: id,
        before: { primaryStaffId: found.primaryStaffId, substituteStaffId: found.substituteStaffId },
        reason: 'shift handover ended',
      });
    });
  }
}
