import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { TaskService } from '../tasks/task.service';
import { OrgStructureService, mapStructureRefusal } from './org-structure.service';

/** The most colleagues one book is handed to (the owner's rule: "one substitute or split across two"). */
const MAX_TARGETS = 2;
const REASON_MAX = 500;

type Mode = 'admin' | 'manager' | 'self';

interface BookRow {
  learner_id: string;
  name: string;
  family_id: string;
  family_name: string | null;
}

interface HandoverRow {
  id: string;
  from_staff_id: string;
  from_name: string;
  kind: 'temporary' | 'permanent';
  status: 'active' | 'taken_back';
  started_by: string;
  started_by_name: string;
  started_at: Date;
  return_on: Date | null;
  reason: string;
  ended_at: Date | null;
  tasks_to_staff_id: string | null;
  moved_task_ids: string[];
}

export interface HandoverPartInput {
  toStaffId: string;
  /** Children to hand to this colleague. Omitted on one part = "the rest"; omitted on two = split the rest evenly. */
  learnerIds?: string[];
}

/**
 * The manager phase (owner, 2026-12-02): a supervisor's book -- children with their groups, family chats, billing and
 * the manual tasks given to them -- handed to one or two colleagues, for a while or for good, and taken back.
 *
 * WHO. The super admin; the manager of the department the supervisor belongs to; and a supervisor handing over their
 * OWN book (night shift, leave) to colleagues of their own department. Never across departments.
 *
 * HOW. The moves are the PD-24 transfer (OrgStructureService.transferLearners) that already carries groups, family
 * chats, the billing supervisor and the family owner, audited per child. This service decides who may hand what to
 * whom, keeps every group whole (children who share a family group go to one colleague), and remembers the handover
 * (chat.book_handover) so it can be shown ("covering for ...") and taken back.
 *
 * Operations only: that is the department that supervises children. The Teachers department assigns its teachers one
 * by one (POST /org/teachers/:teacherId/supervisor).
 */
@Injectable()
export class BookHandoverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly orgs: OrgStructureService,
    private readonly tasks: TaskService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------
  // Reading
  // ------------------------------------------------------------------

  /** The screen's facts for one supervisor: their book, who could take it, what is already handed. */
  async book(actorId: string, supervisorId: unknown) {
    const actor = await this.conversations.requireActor(actorId);
    const org = requireOrg(actor);
    const primaryId = requireUuid('supervisorId', supervisorId);
    const { mode, primary } = await this.authorize(actor, org, primaryId);
    const book = await this.bookOf(this.prisma, primaryId);
    const components = await this.componentsOf(this.prisma, book);
    const [tasks] = await this.prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM chat.work_task
       WHERE assignee_staff_id = ${primaryId}::uuid AND kind = 'manual' AND state IN ('open', 'awaiting_decision')`;
    const targets = await this.targetsOf(this.prisma, primary.departmentId, primaryId);
    const open = await this.handovers(this.prisma, org, { fromStaffId: primaryId, activeOnly: true });
    return {
      mode,
      supervisor: { id: primaryId, name: primary.name },
      department: { id: primary.departmentId, kind: primary.kind },
      targets,
      children: book.map((b) => ({
        id: b.learner_id,
        name: b.name,
        familyId: b.family_id,
        familyName: b.family_name,
        unit: components.get(b.learner_id)!,
      })),
      counts: { children: book.length, families: new Set(book.map((b) => b.family_id)).size, openTasks: tasks?.n ?? 0 },
      openHandovers: await this.views(open),
      maxTargets: MAX_TARGETS,
    };
  }

  /** Handovers the actor may see: the super admin's all, a manager's their department's, a supervisor's their own. */
  async list(actorId: string, query: { active?: unknown }) {
    const actor = await this.conversations.requireActor(actorId);
    const org = requireOrg(actor);
    const activeOnly = query.active === 'true' || query.active === true;
    if (actor.kind !== ActorKind.STAFF) throw denied('handovers are the staff\'s');
    let scope: { departmentOf?: string; involving?: string } = {};
    if (actor.staffRole === StaffRole.MANAGER) scope = { departmentOf: actor.actorId };
    else if (actor.staffRole !== StaffRole.SUPER_ADMIN) scope = { involving: actor.actorId };
    return { handovers: await this.views(await this.handovers(this.prisma, org, { activeOnly, ...scope })) };
  }

  /** The signed-in supervisor's own state: what they handed over, and whose book they are covering. */
  async mine(actorId: string) {
    const actor = await this.conversations.requireActor(actorId);
    const org = requireOrg(actor);
    if (actor.kind !== ActorKind.STAFF) return { handedOver: [], covering: [] };
    const rows = await this.views(await this.handovers(this.prisma, org, { activeOnly: true, involving: actor.actorId }));
    return {
      handedOver: rows.filter((h) => h.fromStaffId === actor.actorId),
      covering: rows.filter((h) => h.items.some((i) => i.toStaffId === actor.actorId) && h.fromStaffId !== actor.actorId),
    };
  }

  // ------------------------------------------------------------------
  // Writing
  // ------------------------------------------------------------------

  /**
   * { fromStaffId, kind: 'temporary' | 'permanent', returnOn?: 'YYYY-MM-DD', reason, parts: [{ toStaffId, learnerIds? }],
   *   tasksTo?: staffId }
   */
  async start(actorId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const org = requireOrg(actor);
    const fromId = requireUuid('fromStaffId', body.fromStaffId);
    const kind = body.kind === 'temporary' || body.kind === 'permanent' ? body.kind : null;
    if (!kind) throw invalid('kind', 'temporary or permanent');
    const reason = requireText('reason', body.reason, REASON_MAX);
    const returnOn = kind === 'temporary' ? optionalDate('returnOn', body.returnOn) : null;
    if (kind === 'permanent' && body.returnOn != null) throw invalid('returnOn', 'a permanent handover has no return date');
    const partsIn = parseParts(body.parts);
    const tasksTo = body.tasksTo == null ? null : requireUuid('tasksTo', body.tasksTo);

    const { mode, primary } = await this.authorize(actor, org, fromId);
    if (tasksTo && mode === 'self') throw denied('a supervisor hands over their children; tasks are handed over by the manager');
    const targets = await this.targetsOf(this.prisma, primary.departmentId, fromId);
    const targetIds = new Set(targets.map((t) => t.id));
    for (const p of partsIn) {
      if (!targetIds.has(p.toStaffId)) {
        throw new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, 'a book is handed to a live supervisor or substitute of the same department', 409);
      }
    }
    if (tasksTo && !partsIn.some((p) => p.toStaffId === tasksTo)) throw invalid('tasksTo', 'must be one of the colleagues receiving the book');

    const book = await this.bookOf(this.prisma, fromId);
    if (book.length === 0 && !tasksTo) throw new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, 'this supervisor has no children to hand over', 409);
    const components = await this.componentsOf(this.prisma, book);
    const allocation = allocate(book, components, partsIn);

    // Move. Every part is one PD-24 transfer (groups whole, family chats, billing, owner). A part that fails after
    // another succeeded leaves a true record of what moved, and says so.
    const done: Array<{ learnerId: string; toStaffId: string }> = [];
    let failure: unknown = null;
    for (const part of allocation) {
      try {
        const res = await this.orgs.transferLearners(actor, part.learnerIds, { supervisorId: part.toStaffId, reason }, { authorised: true, skipOwner: mode === 'self' });
        const moved = new Set(res.learners.map((l) => l.id));
        if (res.changed) for (const id of part.learnerIds) if (moved.has(id)) done.push({ learnerId: id, toStaffId: part.toStaffId });
      } catch (e) {
        failure = e;
        break;
      }
    }

    let movedTasks: string[] = [];
    if (!failure && tasksTo) movedTasks = await this.moveTasks(actor, fromId, tasksTo, reason);

    if (done.length === 0 && movedTasks.length === 0) throw mapStructureRefusal(failure) as Error;
    const id = await this.record(actor, org, { fromId, kind, returnOn, reason, done, tasksTo, movedTasks });
    if (failure) {
      throw new CommError(
        CommErrorCode.ORG_STRUCTURE_INVALID,
        `handed ${done.length} of ${book.length} children (handover ${id}); the rest stayed: ${(mapStructureRefusal(failure) as Error).message}`,
        409,
      );
    }
    const view = (await this.views(await this.handovers(this.prisma, org, { id })))[0]!;
    return { handover: view, moved: done.length, tasksMoved: movedTasks.length };
  }

  /** Give the book back: every child still with the colleague it was handed to returns; the tasks follow. */
  async takeBack(actorId: string, handoverId: string, body: { reason?: unknown }) {
    const actor = await this.conversations.requireActor(actorId);
    const org = requireOrg(actor);
    if (!isUuid(handoverId)) throw notFound();
    const reason = requireText('reason', body?.reason, REASON_MAX);
    const [row] = await this.handovers(this.prisma, org, { id: handoverId });
    if (!row) throw notFound();
    if (row.kind !== 'temporary') throw new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, 'a permanent handover is not taken back; hand the children over again', 409);
    if (row.status !== 'active') throw new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, 'this handover is already taken back', 409);
    const { mode } = await this.authorize(actor, org, row.from_staff_id);

    const items = await this.itemsOf(this.prisma, handoverId);
    // Only a child still with the colleague it was handed to comes back; one moved on since stays where it is.
    const current = await this.prisma.$queryRaw<Array<{ learner_id: string; supervisor_id: string }>>`
      SELECT learner_id::text AS learner_id, supervisor_id::text AS supervisor_id FROM chat.learner_supervision
       WHERE learner_id = ANY(${items.map((i) => i.learnerId)}::uuid[])`;
    const now = new Map(current.map((c) => [c.learner_id, c.supervisor_id]));
    const back = items.filter((i) => now.get(i.learnerId) === i.toStaffId).map((i) => i.learnerId);
    const left = items.length - back.length;
    if (back.length > 0) {
      await this.orgs.transferLearners(actor, back, { supervisorId: row.from_staff_id, reason }, { authorised: true, skipOwner: mode === 'self' });
    }
    let tasksBack = 0;
    if (mode !== 'self' && row.tasks_to_staff_id && row.moved_task_ids.length > 0) {
      tasksBack = await this.returnTasks(actor, row, reason);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        UPDATE chat.book_handover SET status = 'taken_back', ended_by = ${actor.actorId}::uuid, ended_at = now()
         WHERE id = ${handoverId}::uuid AND status = 'active'`;
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'book.handover_taken_back',
        entity: 'staff',
        entityId: row.from_staff_id,
        before: { handoverId },
        after: { returned: back.length, stayed: left, tasksReturned: tasksBack },
        reason,
      });
    });
    return { handoverId, returned: back.length, stayedElsewhere: left, tasksReturned: tasksBack };
  }

  // ------------------------------------------------------------------
  // Authority and facts
  // ------------------------------------------------------------------

  private async authorize(actor: Actor, org: string, primaryId: string) {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive) throw denied('only staff hand a book over');
    const [p] = await this.prisma.$queryRaw<Array<{ name: string; role: string; department_id: string | null; kind: string | null; manager_id: string | null; live: boolean }>>`
      SELECT s.name, s.role, d.id::text AS department_id, d.kind, d.manager_id::text AS manager_id,
             (s.is_active AND s.left_at IS NULL) AS live
        FROM chat.staff s
        LEFT JOIN chat.department_member m ON m.staff_id = s.id
        LEFT JOIN chat.department d ON d.id = m.department_id
       WHERE s.id = ${primaryId}::uuid AND s.organization_id = ${org}::uuid`;
    if (!p || !p.live) throw notFound();
    if (p.role !== StaffRole.ADMIN && p.role !== StaffRole.COVERAGE) throw new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, 'only a supervisor or substitute has a book', 409);
    if (!p.department_id) throw new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, 'this supervisor belongs to no department', 409);
    if (p.kind !== 'operations') {
      throw new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, 'books are handed over in Operations; Teachers assign their teachers one by one', 409);
    }
    let mode: Mode;
    if (actor.staffRole === StaffRole.SUPER_ADMIN) mode = 'admin';
    else if (actor.staffRole === StaffRole.MANAGER && p.manager_id === actor.actorId) mode = 'manager';
    else if (actor.actorId === primaryId && (actor.staffRole === StaffRole.ADMIN || actor.staffRole === StaffRole.COVERAGE)) mode = 'self';
    else throw denied('a book is handed over by the department\'s manager, the super admin, or its supervisor themself');
    return { mode, primary: { name: p.name, departmentId: p.department_id, kind: p.kind } };
  }

  private async targetsOf(db: Db, departmentId: string, exceptId: string) {
    const rows = await db.$queryRaw<Array<{ id: string; name: string; position: string; covering: number }>>`
      SELECT s.id::text AS id, s.name, m.position,
             (SELECT count(DISTINCT h.id)::int FROM chat.book_handover_item i JOIN chat.book_handover h ON h.id = i.handover_id AND h.status = 'active'
               WHERE i.to_staff_id = s.id) AS covering
        FROM chat.department_member m
        JOIN chat.staff s ON s.id = m.staff_id AND s.is_active AND s.left_at IS NULL AND s.role IN ('admin', 'coverage')
       WHERE m.department_id = ${departmentId}::uuid AND s.id <> ${exceptId}::uuid
       ORDER BY s.name`;
    return rows.map((r) => ({ id: r.id, name: r.name, position: r.position, coveringNow: r.covering }));
  }

  private async bookOf(db: Db, primaryId: string): Promise<BookRow[]> {
    return db.$queryRaw<BookRow[]>`
      SELECT l.id::text AS learner_id, l.name, l.family_id::text AS family_id, f.display_name AS family_name
        FROM chat.learner_supervision ls
        JOIN chat.learner l ON l.id = ls.learner_id
        JOIN chat.family f ON f.id = l.family_id
       WHERE ls.supervisor_id = ${primaryId}::uuid
       ORDER BY f.display_name NULLS LAST, l.name`;
  }

  /** Children who share a live group stay together: their learnerId -> a unit number. */
  private async componentsOf(db: Db, book: BookRow[]): Promise<Map<string, number>> {
    const ids = book.map((b) => b.learner_id);
    const parent = new Map(ids.map((i) => [i, i]));
    const find = (x: string): string => {
      let r = x;
      while (parent.get(r) !== r) r = parent.get(r)!;
      return r;
    };
    if (ids.length > 0) {
      const links = await db.$queryRaw<Array<{ conversation_id: string; learner_id: string }>>`
        SELECT cl.conversation_id::text AS conversation_id, cl.learner_id::text AS learner_id
          FROM chat.conversation_learner cl
          JOIN chat.conversation c ON c.id = cl.conversation_id AND c.archived_at IS NULL
         WHERE cl.conversation_id IN (
           SELECT cl2.conversation_id FROM chat.conversation_learner cl2 WHERE cl2.learner_id = ANY(${ids}::uuid[]))`;
      const first = new Map<string, string>();
      for (const l of links) {
        if (!parent.has(l.learner_id)) continue;
        const seen = first.get(l.conversation_id);
        if (seen === undefined) first.set(l.conversation_id, l.learner_id);
        else parent.set(find(l.learner_id), find(seen));
      }
    }
    const number = new Map<string, number>();
    const out = new Map<string, number>();
    for (const id of ids) {
      const root = find(id);
      if (!number.has(root)) number.set(root, number.size + 1);
      out.set(id, number.get(root)!);
    }
    return out;
  }

  private async moveTasks(actor: Actor, fromId: string, toId: string, reason: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id::text AS id FROM chat.work_task
       WHERE assignee_staff_id = ${fromId}::uuid AND kind = 'manual' AND state IN ('open', 'awaiting_decision')`;
    const moved: string[] = [];
    for (const t of rows) {
      try {
        await this.tasks.reassign(actor.actorId, t.id, { to: { kind: 'staff', id: toId }, instructions: reason.slice(0, 1000) });
        moved.push(t.id);
      } catch {
        // A task the actor may not move stays where it is; the screen reports how many moved.
      }
    }
    return moved;
  }

  private async returnTasks(actor: Actor, row: HandoverRow, reason: string): Promise<number> {
    const still = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id::text AS id FROM chat.work_task
       WHERE id = ANY(${row.moved_task_ids}::uuid[]) AND assignee_staff_id = ${row.tasks_to_staff_id}::uuid AND state IN ('open', 'awaiting_decision')`;
    let n = 0;
    for (const t of still) {
      try {
        await this.tasks.reassign(actor.actorId, t.id, { to: { kind: 'staff', id: row.from_staff_id }, instructions: reason.slice(0, 1000) });
        n += 1;
      } catch {
        // as above
      }
    }
    return n;
  }

  private async record(
    actor: Actor,
    org: string,
    h: { fromId: string; kind: 'temporary' | 'permanent'; returnOn: string | null; reason: string; done: Array<{ learnerId: string; toStaffId: string }>; tasksTo: string | null; movedTasks: string[] },
  ): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      const [{ id }] = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO chat.book_handover (organization_id, from_staff_id, kind, started_by, return_on, reason, tasks_to_staff_id, moved_task_ids)
        VALUES (${org}::uuid, ${h.fromId}::uuid, ${h.kind}, ${actor.actorId}::uuid, ${h.returnOn}::date, ${h.reason},
                ${h.tasksTo}::uuid, ${h.movedTasks}::uuid[])
        RETURNING id::text AS id`;
      for (const d of h.done) {
        await tx.$executeRaw`
          INSERT INTO chat.book_handover_item (handover_id, learner_id, to_staff_id)
          VALUES (${id}::uuid, ${d.learnerId}::uuid, ${d.toStaffId}::uuid)`;
      }
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'book.handed_over',
        entity: 'staff',
        entityId: h.fromId,
        after: { handoverId: id, kind: h.kind, returnOn: h.returnOn, children: h.done.length, tasks: h.movedTasks.length, to: [...new Set(h.done.map((d) => d.toStaffId))] },
        reason: h.reason,
      });
      return id;
    });
  }

  private async handovers(
    db: Db,
    org: string,
    f: { id?: string; fromStaffId?: string; activeOnly?: boolean; departmentOf?: string; involving?: string },
  ): Promise<HandoverRow[]> {
    return db.$queryRaw<HandoverRow[]>`
      SELECT h.id::text AS id, h.from_staff_id::text AS from_staff_id, fs.name AS from_name, h.kind, h.status,
             h.started_by::text AS started_by, bs.name AS started_by_name, h.started_at, h.return_on, h.reason, h.ended_at,
             h.tasks_to_staff_id::text AS tasks_to_staff_id, h.moved_task_ids::text[] AS moved_task_ids
        FROM chat.book_handover h
        JOIN chat.staff fs ON fs.id = h.from_staff_id
        JOIN chat.staff bs ON bs.id = h.started_by
       WHERE h.organization_id = ${org}::uuid
         AND (${f.id ?? null}::uuid IS NULL OR h.id = ${f.id ?? null}::uuid)
         AND (${f.fromStaffId ?? null}::uuid IS NULL OR h.from_staff_id = ${f.fromStaffId ?? null}::uuid)
         AND (NOT ${f.activeOnly ?? false}::boolean OR (h.status = 'active' AND h.kind = 'temporary'))
         AND (${f.departmentOf ?? null}::uuid IS NULL OR EXISTS (
               SELECT 1 FROM chat.department_member m JOIN chat.department d ON d.id = m.department_id
                WHERE m.staff_id = h.from_staff_id AND d.manager_id = ${f.departmentOf ?? null}::uuid))
         AND (${f.involving ?? null}::uuid IS NULL OR h.from_staff_id = ${f.involving ?? null}::uuid OR EXISTS (
               SELECT 1 FROM chat.book_handover_item i WHERE i.handover_id = h.id AND i.to_staff_id = ${f.involving ?? null}::uuid))
       ORDER BY h.started_at DESC
       LIMIT 200`;
  }

  private async itemsOf(db: Db, handoverId: string) {
    const rows = await db.$queryRaw<Array<{ learner_id: string; to_staff_id: string; to_name: string; learner_name: string }>>`
      SELECT i.learner_id::text AS learner_id, i.to_staff_id::text AS to_staff_id, s.name AS to_name, l.name AS learner_name
        FROM chat.book_handover_item i JOIN chat.staff s ON s.id = i.to_staff_id JOIN chat.learner l ON l.id = i.learner_id
       WHERE i.handover_id = ${handoverId}::uuid ORDER BY l.name`;
    return rows.map((r) => ({ learnerId: r.learner_id, toStaffId: r.to_staff_id, toName: r.to_name, learnerName: r.learner_name }));
  }

  private async views(rows: HandoverRow[]) {
    const out = [];
    for (const h of rows) {
      const items = await this.itemsOf(this.prisma, h.id);
      const byTarget = new Map<string, { toStaffId: string; toName: string; children: number }>();
      for (const i of items) {
        const t = byTarget.get(i.toStaffId) ?? { toStaffId: i.toStaffId, toName: i.toName, children: 0 };
        t.children += 1;
        byTarget.set(i.toStaffId, t);
      }
      out.push({
        id: h.id,
        fromStaffId: h.from_staff_id,
        fromName: h.from_name,
        kind: h.kind,
        status: h.status,
        startedBy: h.started_by_name,
        startedAt: h.started_at.toISOString(),
        returnOn: h.return_on ? h.return_on.toISOString().slice(0, 10) : null,
        endedAt: h.ended_at?.toISOString() ?? null,
        reason: h.reason,
        children: items.length,
        tasks: h.moved_task_ids.length,
        to: [...byTarget.values()],
        items,
      });
    }
    return out;
  }
}

type Db = Prisma.TransactionClient | PrismaService;

/** Parts -> { toStaffId, learnerIds } with every unit whole; the "rest" parts take what is not named. */
export function allocate(
  book: ReadonlyArray<{ learner_id: string }>,
  components: ReadonlyMap<string, number>,
  parts: readonly HandoverPartInput[],
): Array<{ toStaffId: string; learnerIds: string[] }> {
  const inBook = new Set(book.map((b) => b.learner_id));
  const unitOwner = new Map<number, string>();
  const named = new Map<string, Set<string>>(parts.map((p) => [p.toStaffId, new Set<string>()]));
  for (const p of parts) {
    for (const id of p.learnerIds ?? []) {
      if (!inBook.has(id)) throw new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, 'a child named is not in this supervisor\'s book', 409);
      const unit = components.get(id)!;
      const owner = unitOwner.get(unit);
      if (owner !== undefined && owner !== p.toStaffId) {
        throw new CommError(CommErrorCode.ORG_STRUCTURE_INVALID, 'children who share a family group go to one colleague; they cannot be split', 409);
      }
      unitOwner.set(unit, p.toStaffId);
    }
  }
  // Pull in every unit-mate of a named child so a group is never split.
  for (const [unit, owner] of unitOwner) {
    for (const b of book) if (components.get(b.learner_id) === unit) named.get(owner)!.add(b.learner_id);
  }
  const open = parts.filter((p) => p.learnerIds === undefined);
  const rest = book.filter((b) => !unitOwner.has(components.get(b.learner_id)!));
  if (open.length > 0) {
    const units = new Map<number, string[]>();
    for (const b of rest) units.set(components.get(b.learner_id)!, [...(units.get(components.get(b.learner_id)!) ?? []), b.learner_id]);
    const sorted = [...units.values()].sort((a, b) => b.length - a.length);
    for (const u of sorted) {
      const target = open.reduce((lo, p) => (named.get(p.toStaffId)!.size < named.get(lo.toStaffId)!.size ? p : lo), open[0]!);
      for (const id of u) named.get(target.toStaffId)!.add(id);
    }
  }
  const out = parts.map((p) => ({ toStaffId: p.toStaffId, learnerIds: [...named.get(p.toStaffId)!] }));
  return out.filter((o) => o.learnerIds.length > 0);
}

function parseParts(v: unknown): HandoverPartInput[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_TARGETS) throw invalid('parts', `one or two colleagues (at most ${MAX_TARGETS})`);
  const seen = new Set<string>();
  return v.map((p, i) => {
    if (!p || typeof p !== 'object') throw invalid(`parts[${i}]`, 'must be an object');
    const o = p as Record<string, unknown>;
    const toStaffId = requireUuid(`parts[${i}].toStaffId`, o.toStaffId);
    if (seen.has(toStaffId)) throw invalid('parts', 'a colleague is named once');
    seen.add(toStaffId);
    if (o.learnerIds === undefined || o.learnerIds === null) return { toStaffId };
    if (!Array.isArray(o.learnerIds)) throw invalid(`parts[${i}].learnerIds`, 'must be a list');
    return { toStaffId, learnerIds: o.learnerIds.map((x) => requireUuid(`parts[${i}].learnerIds`, x)) };
  });
}

const invalid = (field: string, why: string) => new CommError(CommErrorCode.VALIDATION, `${field}: ${why}`, 400);
const denied = (why: string) => new CommError(CommErrorCode.ORG_STRUCTURE_DENIED, why);
const notFound = () => new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'handover not found', 404);

function requireOrg(actor: Actor): string {
  if (!actor.organizationId) throw new CommError(CommErrorCode.ORG_STRUCTURE_DENIED, 'no organization');
  return actor.organizationId;
}
function requireUuid(field: string, value: unknown): string {
  if (!isUuid(value)) throw invalid(field, 'must be a uuid');
  return value.toLowerCase();
}
function requireText(field: string, value: unknown, max: number): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw invalid(field, 'is required');
  if (value.trim().length > max) throw invalid(field, `must be at most ${max} characters`);
  return value.trim();
}
function optionalDate(field: string, value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw invalid(field, 'YYYY-MM-DD');
  return value;
}
