import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { StaffRole } from '../communication/contracts/vocab';

export interface GroupSubstitutionDto {
  id: string;
  conversationId: string;
  conversationTitle: string | null;
  mainStaffId: string;
  mainName: string;
  substituteStaffId: string;
  substituteName: string;
  startsAt: string;
  endsAt: string;
  reason: string;
  state: 'scheduled' | 'active' | 'ended' | 'expired';
  createdAt: string;
  endedAt: string | null;
}

const invalid = (msg: string) => new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, msg, 409);
const denied = (msg: string) => new CommError(CommErrorCode.ORG_STRUCTURE_DENIED, msg, 403);

/**
 * PD-61: an admin chooses, per parent group and date range, that a substitute supervisor writes as the covered
 * supervisor. The row is the only configuration: no names are known to the code. What the substitute may then
 * do, and what parents see, is decided by the database (chat.active_substitution) and the message projection.
 * Who may configure it: the super admin, or a manager over a group of their department (PD-8 'manager' basis).
 */
@Injectable()
export class GroupSubstitutionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  /**
   * 'admin': the super admin or the group's manager (any substitution of the group). 'self': the supervisor who runs
   * this group (PD-8 `responsible`/`member`), for THEIR OWN shift in THIS group only.
   */
  private async authority(actorId: string, conversationId: string): Promise<{ actor: Actor; organizationId: string; scope: 'admin' | 'self' }> {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== 'staff' || !actor.organizationId) throw denied('only staff set up a substitution');
    if (!isUuid(conversationId)) throw invalid('choose a group');
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { organizationId: true, type: true } });
    if (!conv || conv.organizationId !== actor.organizationId) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'group not found', 404);
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return { actor, organizationId: actor.organizationId, scope: 'admin' };
    const rows = await this.prisma.$queryRaw<Array<{ basis: string | null }>>`
      SELECT chat.staff_conversation_access(${actor.actorId}::uuid, ${conversationId}::uuid, now()) AS basis`;
    const basis = rows[0]?.basis;
    if (actor.staffRole === StaffRole.MANAGER && basis === 'manager') return { actor, organizationId: actor.organizationId, scope: 'admin' };
    // The covered supervisor: the one who runs this group, not a substitute, backup or seat holder.
    if (actor.staffRole === StaffRole.ADMIN && (basis === 'responsible' || basis === 'member')) {
      return { actor, organizationId: actor.organizationId, scope: 'self' };
    }
    throw denied('only the super admin, the manager of this group\'s department, or the supervisor of this group sets up a substitution');
  }

  private async names(ids: string[]): Promise<Map<string, string>> {
    const staff = await this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    return new Map(staff.map((s) => [s.id, s.name]));
  }

  private async toDtos(rows: Array<{ id: string; conversationId: string; mainStaffId: string; substituteStaffId: string; startsAt: Date; endsAt: Date; reason: string; createdAt: Date; endedAt: Date | null }>): Promise<GroupSubstitutionDto[]> {
    const names = await this.names([...new Set(rows.flatMap((r) => [r.mainStaffId, r.substituteStaffId]))]);
    const convs = await this.prisma.conversation.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.conversationId))] } }, select: { id: true, title: true } });
    const titles = new Map(convs.map((c) => [c.id, c.title]));
    const now = Date.now();
    return rows.map((r) => ({
      id: r.id,
      conversationId: r.conversationId,
      conversationTitle: titles.get(r.conversationId) ?? null,
      mainStaffId: r.mainStaffId,
      mainName: names.get(r.mainStaffId) ?? '',
      substituteStaffId: r.substituteStaffId,
      substituteName: names.get(r.substituteStaffId) ?? '',
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
      reason: r.reason,
      state: r.endedAt ? 'ended' : now < r.startsAt.getTime() ? 'scheduled' : now < r.endsAt.getTime() ? 'active' : 'expired',
      createdAt: r.createdAt.toISOString(),
      endedAt: r.endedAt?.toISOString() ?? null,
    }));
  }

  async list(actorId: string, q: { conversationId?: string }): Promise<GroupSubstitutionDto[]> {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== 'staff' || !actor.organizationId) throw denied('only staff see substitutions');
    let own = false;
    if (q.conversationId) own = (await this.authority(actorId, q.conversationId)).scope === 'self';
    else if (actor.staffRole !== StaffRole.SUPER_ADMIN) throw denied('choose a group');
    const rows = await this.prisma.groupSubstitution.findMany({
      where: {
        organizationId: actor.organizationId,
        ...(q.conversationId ? { conversationId: q.conversationId } : {}),
        ...(own ? { mainStaffId: actor.actorId } : {}),
      },
      orderBy: { startsAt: 'desc' },
      take: 200,
    });
    return this.toDtos(rows);
  }

  /** Who can stand in, and who a group's supervisor is: the dialog's two pickers. */
  async candidates(actorId: string, conversationId: string): Promise<{ supervisors: Array<{ id: string; name: string }>; substitutes: Array<{ id: string; name: string }> }> {
    const { organizationId, scope, actor } = await this.authority(actorId, conversationId);
    const staff = await this.prisma.staff.findMany({
      where: { organizationId, isActive: true, leftAt: null, role: { in: ['admin', 'coverage'] } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const runs = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT s.id::text AS id FROM chat.staff s
       WHERE s.organization_id = ${organizationId}::uuid AND s.is_active AND s.left_at IS NULL
         AND chat.staff_conversation_access(s.id, ${conversationId}::uuid, now()) IN ('responsible', 'member')`;
    const runIds = new Set(runs.map((r) => r.id));
    // The covered supervisor offers only herself; she may name any colleague as the substitute.
    const supervisors = staff.filter((s) => runIds.has(s.id) && (scope === 'admin' || s.id === actor.actorId));
    return { supervisors, substitutes: staff.filter((s) => s.id !== actor.actorId || scope === 'admin') };
  }

  async start(actorId: string, body: Record<string, unknown>): Promise<GroupSubstitutionDto> {
    const conversationId = String(body.conversationId ?? '');
    const { actor, organizationId, scope } = await this.authority(actorId, conversationId);
    const mainStaffId = String(body.mainStaffId ?? '');
    // Her own shift only: a supervisor cannot hand over somebody else's.
    if (scope === 'self' && mainStaffId !== actor.actorId) throw denied('you can hand over your own shift only');
    const substituteStaffId = String(body.substituteStaffId ?? '');
    const startsAt = new Date(String(body.startsAt ?? ''));
    const endsAt = new Date(String(body.endsAt ?? ''));
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!isUuid(mainStaffId) || !isUuid(substituteStaffId)) throw invalid('choose both people');
    if (mainStaffId === substituteStaffId) throw invalid('a person cannot substitute for themselves');
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) throw invalid('the end must be after the start');
    if (endsAt.getTime() <= Date.now()) throw invalid('the end is already past');
    if (endsAt.getTime() - startsAt.getTime() > 366 * 86_400_000) throw invalid('a substitution lasts at most a year; renew it');
    if (!reason || reason.length > 500) throw invalid('say why (up to 500 characters)');
    const overlap = await this.prisma.groupSubstitution.findFirst({
      where: { conversationId, substituteStaffId, endedAt: null, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      select: { id: true },
    });
    if (overlap) throw invalid('this person already substitutes in this group for part of that time');
    const row = await this.prisma.$transaction(async (tx) => {
      let created;
      try {
        created = await tx.groupSubstitution.create({
          data: { organizationId, conversationId, mainStaffId, substituteStaffId, startsAt, endsAt, reason, createdBy: actor.actorId },
        });
      } catch (e) {
        // The database's guard (chat.guard_group_substitution) is the rule; its message is the answer.
        const msg = e instanceof Error ? e.message : '';
        const m = /ERROR:\s*(.+)$/m.exec(msg);
        throw invalid(m ? m[1].trim() : 'this substitution is not allowed');
      }
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'substitution.started',
        entity: 'group_substitution',
        entityId: created.id,
        after: { conversationId, mainStaffId, substituteStaffId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
        reason,
      });
      return created;
    });
    return (await this.toDtos([row]))[0]!;
  }

  async end(actorId: string, id: string): Promise<GroupSubstitutionDto> {
    if (!isUuid(id)) throw invalid('unknown substitution');
    const found = await this.prisma.groupSubstitution.findUnique({ where: { id } });
    if (!found) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'substitution not found', 404);
    const { actor, scope } = await this.authority(actorId, found.conversationId);
    if (scope === 'self' && found.mainStaffId !== actor.actorId) throw denied('you can end your own substitution only');
    if (found.endedAt) return (await this.toDtos([found]))[0]!;
    const row = await this.prisma.$transaction(async (tx) => {
      const ended = await tx.groupSubstitution.update({ where: { id }, data: { endedAt: new Date(), endedBy: actor.actorId } });
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'substitution.ended',
        entity: 'group_substitution',
        entityId: id,
        before: { endsAt: found.endsAt.toISOString() },
        reason: 'PD-61: ended by an admin',
      });
      return ended;
    });
    return (await this.toDtos([row]))[0]!;
  }
}
