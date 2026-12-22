import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { CommError, CommErrorCode } from '../../platform/errors';
import { isConversationStaff, type Actor } from '../../platform/types';
import { ConversationService, isUuid } from '../conversations/conversation.service';

export interface LabelDto {
  id: string;
  name: string;
  /** '1'..'8': a palette tone. */
  color: string;
  /** The supervisor the label belongs to (the tab it is shown under). Shared with whoever covers her. */
  ownerId?: string;
  /** Whether the viewer may rename, delete or apply it (her own, or one of a supervisor she covers). */
  canEdit?: boolean;
}

export interface SupervisorTabDto {
  id: string;
  name: string;
  /** The viewer may change this supervisor's labels (her own tab, or one she covers). The super admin (all) and a department manager (her department's) edit them too. */
  canLabel?: boolean;
}

export interface QuickReplyDto {
  id: string;
  shortcut: string;
  body: string;
  /** 'team': the organization's library; 'mine': the caller's own. */
  scope: 'team' | 'mine';
  updatedAt: string;
}

const COLORS: ReadonlySet<string> = new Set(['1', '2', '3', '4', '5', '6', '7', '8']);
const SHORTCUT = /^[\p{L}\p{N}_-]{1,24}$/u;

const denied = () =>
  new CommError(CommErrorCode.STAFF_TOOLS_DENIED, 'labels and quick replies are for Jawwid staff', 403);
const notFound = () => new CommError(CommErrorCode.STAFF_TOOL_NOT_FOUND, 'not found', 404);
const invalid = (message: string) => new CommError(CommErrorCode.STAFF_TOOL_INVALID, message, 400);

/**
 * Staff tools (Chat UI group B, owner decisions 2026-10-19).
 *
 * LABELS belong to ONE staff member and are never shown to a family, a teacher or an unrelated colleague. Owner
 * decision 2026-12-22: a supervisor's labels are SHARED with whoever covers her (a standing backup link or a live shift
 * handover) with full parity -- the cover sees them, applies and removes them, creates, renames and deletes them in the
 * supervisor's name -- and are EDITED the same way by the super admin (all supervisors) and by the manager of her department.
 * Anyone else's label reads as absent (404), never as forbidden.
 *
 * QUICK REPLIES: one TEAM library per organization -- any staff member may add,
 * edit or delete in it -- plus each staff member's PERSONAL replies, which only
 * their owner sees or changes.
 */
@Injectable()
export class StaffToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
  ) {}

  private async requireStaff(actorId: string): Promise<Actor & { organizationId: string }> {
    const actor = await this.conversations.requireActor(actorId);
    if (!isConversationStaff(actor) || !actor.isActive || !actor.organizationId) throw denied();
    return actor as Actor & { organizationId: string };
  }

  // ------------------------------------------------------------- labels

  async labels(actorId: string): Promise<{ labels: Array<LabelDto & { conversationCount: number }> }> {
    const staff = await this.requireStaff(actorId);
    const { read, write } = await this.labelScope(staff);
    const rows = await this.prisma.staffLabel.findMany({
      where: { ownerStaffId: { in: read } },
      orderBy: { name: 'asc' },
      include: { _count: { select: { conversations: true } } },
    });
    return {
      labels: rows.map((r) => ({
        id: r.id,
        name: r.name,
        color: r.color,
        ownerId: r.ownerStaffId,
        canEdit: write.includes(r.ownerStaffId),
        conversationCount: r._count.conversations,
      })),
    };
  }

  /**
   * Whose labels this person may read and write. WRITE = her own plus every supervisor she covers right now (a standing
   * backup link or a live handover: the same questions the chat access asks), plus, for the super admin, every
   * supervisor of the organization and, for a department manager, the supervisors of her department. READ = WRITE.
   */
  async labelScope(staff: Actor & { organizationId: string }): Promise<{ read: string[]; write: string[] }> {
    const covered = await this.coveredNow(staff.actorId);
    const watched = await this.watchedSupervisors(staff);
    // Owner, 2026-12-22: the super admin (all supervisors) and a department manager (her department's) edit the labels too.
    const write = [...new Set([staff.actorId, ...covered, ...watched.map((w) => w.id)])];
    return { write, read: write };
  }

  /** Primary supervisors this person stands in for right now. */
  async coveredNow(staffId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT b.primary_id::text AS id FROM chat.supervisor_backup b
       WHERE b.backup_id = ${staffId}::uuid AND chat.backup_is_active(b.primary_id, b.backup_id, now())
      UNION
      SELECT h.primary_staff_id::text FROM chat.shift_handover h
        JOIN chat.staff s ON s.id = h.substitute_staff_id AND s.is_active AND s.left_at IS NULL AND s.role IN ('admin', 'coverage')
       WHERE h.substitute_staff_id = ${staffId}::uuid AND h.ended_at IS NULL`;
    return rows.map((r) => r.id);
  }

  /** The supervisors a super admin (all) or a department manager (her department's) oversees. Nobody else oversees any. */
  private async watchedSupervisors(staff: Actor & { organizationId: string }): Promise<SupervisorTabDto[]> {
    if (staff.staffRole !== 'super_admin' && staff.staffRole !== 'manager') return [];
    return this.prisma.$queryRaw<SupervisorTabDto[]>`
      SELECT s.id::text AS id, s.name
        FROM chat.department_member dm
        JOIN chat.staff s ON s.id = dm.staff_id AND s.is_active AND s.left_at IS NULL
       WHERE dm.position = 'supervisor' AND dm.organization_id = ${staff.organizationId}::uuid
         AND (${staff.staffRole === 'super_admin'}::boolean
              OR EXISTS (SELECT 1 FROM chat.department d WHERE d.id = dm.department_id AND d.manager_id = ${staff.actorId}::uuid))`;
  }

  /**
   * The supervisor tabs at the top of the chat list (owner, 2026-12-22): the super admin sees one per primary supervisor,
   * a department manager one per supervisor of her department, a primary supervisor ONLY her own, and a backup one for
   * every primary she covers -- a tab that stays with her for good: a handover that ended keeps its tab (the chats it
   * opens are the access's business, not the tab's). Ordered by name.
   */
  async supervisorTabs(actorId: string): Promise<{ tabs: SupervisorTabDto[] }> {
    const staff = await this.requireStaff(actorId);
    const watched = await this.watchedSupervisors(staff);
    const own = await this.prisma.$queryRaw<SupervisorTabDto[]>`
      SELECT s.id::text AS id, s.name FROM chat.staff s
        JOIN chat.department_member dm ON dm.staff_id = s.id AND dm.position = 'supervisor'
       WHERE s.id = ${staff.actorId}::uuid AND s.is_active AND s.left_at IS NULL`;
    const covered = await this.prisma.$queryRaw<SupervisorTabDto[]>`
      SELECT s.id::text AS id, s.name FROM chat.staff s
       WHERE s.is_active AND s.left_at IS NULL AND s.id IN (
         SELECT b.primary_id FROM chat.supervisor_backup b
          WHERE b.backup_id = ${staff.actorId}::uuid AND chat.backup_is_active(b.primary_id, b.backup_id, now())
         UNION
         SELECT h.primary_staff_id FROM chat.shift_handover h WHERE h.substitute_staff_id = ${staff.actorId}::uuid)`;
    const byId = new Map<string, SupervisorTabDto>();
    for (const t of [...watched, ...own, ...covered]) byId.set(t.id, t);
    const writable = new Set((await this.labelScope(staff)).write);
    return {
      tabs: [...byId.values()]
        .map((t) => ({ id: t.id, name: t.name, canLabel: writable.has(t.id) }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    };
  }

  /** `ownerId`: create it for a supervisor the caller covers (it is hers, shared both ways). Default: the caller's own. */
  async createLabel(actorId: string, input: { name?: unknown; color?: unknown }, ownerId?: unknown): Promise<LabelDto> {
    const staff = await this.requireStaff(actorId);
    const owner = await this.writableOwner(staff, ownerId);
    const { name, color } = this.labelFields(input, true);
    try {
      const row = await this.prisma.staffLabel.create({
        data: { organizationId: staff.organizationId, ownerStaffId: owner, name: name!, color: color! },
      });
      return { id: row.id, name: row.name, color: row.color, ownerId: row.ownerStaffId, canEdit: true };
    } catch (error) {
      throw this.conflictOr(error, 'you already have a label with that name');
    }
  }

  async updateLabel(actorId: string, labelId: string, input: { name?: unknown; color?: unknown }): Promise<LabelDto> {
    const staff = await this.requireStaff(actorId);
    const own = await this.ownLabel(staff, labelId);
    const { name, color } = this.labelFields(input, false);
    try {
      const row = await this.prisma.staffLabel.update({
        where: { id: own.id },
        data: { ...(name !== undefined ? { name } : {}), ...(color !== undefined ? { color } : {}) },
      });
      return { id: row.id, name: row.name, color: row.color, ownerId: row.ownerStaffId, canEdit: true };
    } catch (error) {
      throw this.conflictOr(error, 'you already have a label with that name');
    }
  }

  async deleteLabel(actorId: string, labelId: string): Promise<void> {
    const staff = await this.requireStaff(actorId);
    const own = await this.ownLabel(staff, labelId);
    await this.prisma.staffLabel.delete({ where: { id: own.id } }); // its taggings cascade
  }

  /**
   * Set which of ONE supervisor's labels tag a conversation: the caller's own (default) or those of a supervisor she
   * covers. Only that owner's labels are touched; another owner's tagging of the same chat stays as it is.
   */
  async setConversationLabels(actorId: string, conversationId: string, labelIds: unknown, ownerId?: unknown): Promise<{ labels: LabelDto[] }> {
    const staff = await this.requireStaff(actorId);
    const owner = await this.writableOwner(staff, ownerId);
    const ids = [...new Set(Array.isArray(labelIds) ? labelIds.filter((x): x is string => typeof x === 'string') : [])];
    if (!ids.every(isUuid)) throw notFound();
    const conv = await this.conversations.requireConversation(conversationId);
    const membership = await this.conversations.membershipOf(conv.id, staff.actorId);
    const decision = await this.conversations.canReadResolved(staff, conv, membership);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);

    const mine = await this.prisma.staffLabel.findMany({ where: { ownerStaffId: owner }, select: { id: true } });
    const mineIds = new Set(mine.map((l) => l.id));
    if (!ids.every((id) => mineIds.has(id))) throw notFound();

    await this.prisma.$transaction([
      this.prisma.conversationLabel.deleteMany({ where: { conversationId: conv.id, labelId: { in: [...mineIds] } } }),
      this.prisma.conversationLabel.createMany({ data: ids.map((labelId) => ({ labelId, conversationId: conv.id })) }),
    ]);
    return { labels: (await this.labelsFor(staff.actorId, [conv.id])).get(conv.id) ?? [] };
  }

  /** The owner a label write is for: the caller, or a supervisor she covers. Anyone else's reads as absent. */
  private async writableOwner(staff: Actor & { organizationId: string }, ownerId: unknown): Promise<string> {
    if (ownerId === undefined || ownerId === null || ownerId === staff.actorId) return staff.actorId;
    if (typeof ownerId !== 'string' || !isUuid(ownerId)) throw notFound();
    if (!(await this.labelScope(staff)).write.includes(ownerId)) throw notFound();
    return ownerId;
  }

  /**
   * The labels the VIEWER sees on each conversation -- for the chat list and header. Each label names its owner so a
   * client files it under the right supervisor tab.
   */
  async labelsFor(staffId: string, conversationIds: readonly string[]): Promise<Map<string, LabelDto[]>> {
    const out = new Map<string, LabelDto[]>();
    if (conversationIds.length === 0) return out;
    const staff = await this.requireStaff(staffId);
    const { read, write } = await this.labelScope(staff);
    const rows = await this.prisma.conversationLabel.findMany({
      where: { conversationId: { in: [...conversationIds] }, label: { ownerStaffId: { in: read } } },
      include: { label: true },
      orderBy: { label: { name: 'asc' } },
    });
    for (const r of rows) {
      out.set(r.conversationId, [
        ...(out.get(r.conversationId) ?? []),
        { id: r.label.id, name: r.label.name, color: r.label.color, ownerId: r.label.ownerStaffId, canEdit: write.includes(r.label.ownerStaffId) },
      ]);
    }
    return out;
  }

  /** A label the caller may change: her own, or one of a supervisor she covers. */
  private async ownLabel(staff: Actor, labelId: string) {
    if (!isUuid(labelId)) throw notFound();
    const { write } = await this.labelScope(staff as Actor & { organizationId: string });
    const row = await this.prisma.staffLabel.findFirst({ where: { id: labelId, ownerStaffId: { in: write } } });
    if (!row) throw notFound();
    return row;
  }

  private labelFields(input: { name?: unknown; color?: unknown }, required: boolean) {
    const name = input.name === undefined ? undefined : typeof input.name === 'string' ? input.name.trim() : null;
    const color = input.color === undefined ? undefined : typeof input.color === 'string' ? input.color : null;
    if (required && (name === undefined || color === undefined)) throw invalid('a label needs a name and a colour');
    if (name !== undefined && (name === null || name.length < 1 || name.length > 40)) {
      throw invalid('a label name is 1 to 40 characters');
    }
    if (color !== undefined && (color === null || !COLORS.has(color))) throw invalid('choose one of the eight label colours');
    return { name: name ?? undefined, color: color ?? undefined };
  }

  // ------------------------------------------------------- quick replies

  async quickReplies(actorId: string): Promise<{ team: QuickReplyDto[]; mine: QuickReplyDto[] }> {
    const staff = await this.requireStaff(actorId);
    const rows = await this.prisma.quickReply.findMany({
      where: {
        organizationId: staff.organizationId,
        OR: [{ ownerStaffId: null }, { ownerStaffId: staff.actorId }],
      },
      orderBy: { shortcut: 'asc' },
    });
    const dto = (r: (typeof rows)[number]): QuickReplyDto => ({
      id: r.id,
      shortcut: r.shortcut,
      body: r.body,
      scope: r.ownerStaffId ? 'mine' : 'team',
      updatedAt: r.updatedAt.toISOString(),
    });
    return { team: rows.filter((r) => !r.ownerStaffId).map(dto), mine: rows.filter((r) => r.ownerStaffId).map(dto) };
  }

  async createQuickReply(actorId: string, input: { shortcut?: unknown; body?: unknown; scope?: unknown }): Promise<QuickReplyDto> {
    const staff = await this.requireStaff(actorId);
    const { shortcut, body } = this.replyFields(input, true);
    if (input.scope !== 'team' && input.scope !== 'mine') throw invalid("scope is 'team' or 'mine'");
    try {
      const row = await this.prisma.quickReply.create({
        data: {
          organizationId: staff.organizationId,
          ownerStaffId: input.scope === 'mine' ? staff.actorId : null,
          shortcut: shortcut!,
          body: body!,
          createdBy: staff.actorId,
          updatedBy: staff.actorId,
        },
      });
      return { id: row.id, shortcut: row.shortcut, body: row.body, scope: input.scope, updatedAt: row.updatedAt.toISOString() };
    } catch (error) {
      throw this.conflictOr(error, 'that shortcut is already used in this library');
    }
  }

  async updateQuickReply(actorId: string, id: string, input: { shortcut?: unknown; body?: unknown }): Promise<QuickReplyDto> {
    const staff = await this.requireStaff(actorId);
    const row = await this.editableReply(staff, id);
    const { shortcut, body } = this.replyFields(input, false);
    try {
      const updated = await this.prisma.quickReply.update({
        where: { id: row.id },
        data: { ...(shortcut !== undefined ? { shortcut } : {}), ...(body !== undefined ? { body } : {}), updatedBy: staff.actorId },
      });
      return {
        id: updated.id,
        shortcut: updated.shortcut,
        body: updated.body,
        scope: updated.ownerStaffId ? 'mine' : 'team',
        updatedAt: updated.updatedAt.toISOString(),
      };
    } catch (error) {
      throw this.conflictOr(error, 'that shortcut is already used in this library');
    }
  }

  async deleteQuickReply(actorId: string, id: string): Promise<void> {
    const staff = await this.requireStaff(actorId);
    const row = await this.editableReply(staff, id);
    await this.prisma.quickReply.delete({ where: { id: row.id } });
  }

  /** A team reply of the caller's organization, or the caller's own personal one. */
  private async editableReply(staff: Actor & { organizationId: string }, id: string) {
    if (!isUuid(id)) throw notFound();
    const row = await this.prisma.quickReply.findFirst({
      where: { id, organizationId: staff.organizationId, OR: [{ ownerStaffId: null }, { ownerStaffId: staff.actorId }] },
    });
    if (!row) throw notFound();
    return row;
  }

  private replyFields(input: { shortcut?: unknown; body?: unknown }, required: boolean) {
    const raw = input.shortcut;
    const shortcut = raw === undefined ? undefined : typeof raw === 'string' ? raw.trim().replace(/^\//, '') : null;
    const body = input.body === undefined ? undefined : typeof input.body === 'string' ? input.body.trim() : null;
    if (required && (shortcut === undefined || body === undefined)) throw invalid('a quick reply needs a shortcut and a text');
    if (shortcut !== undefined && (shortcut === null || !SHORTCUT.test(shortcut))) {
      throw invalid('a shortcut is 1 to 24 letters, digits, _ or -');
    }
    if (body !== undefined && (body === null || body.length < 1 || body.length > 2000)) {
      throw invalid('a quick reply is 1 to 2000 characters');
    }
    return { shortcut: shortcut ?? undefined, body: body ?? undefined };
  }

  private conflictOr(error: unknown, message: string): unknown {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return new CommError(CommErrorCode.STAFF_TOOL_CONFLICT, message, 409);
    }
    return error;
  }
}
