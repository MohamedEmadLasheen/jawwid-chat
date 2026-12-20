import { Injectable, Inject } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import { closed, parseMinor, parseText, parseUuid } from '../finance/finance-rules';
import { PayrollEngineService } from './payroll-engine.service';
import { type ItemKind, isOwner, parseItemCurrency, parseItemKind } from './payroll-rules';

export interface PayrollItemView {
  id: string;
  name: string;
  kind: ItemKind;
  amountMinor: number;
  currency: string;
  updatedAt: Date;
  updatedByName: string | null;
}

interface DepartmentRow { id: string; name: string; kind: string }

/**
 * PD-87 department items: each department has its OWN list (empty until its manager adds to it; Operations starts with three editable examples
 * seeded by the migration). The manager of a department keeps its items; the owner may keep any department's; nobody else sees them.
 * A department never reads another's items: every query is by organization AND department. A removed item stays for history but no longer counts.
 * While the department is submitted to the owner the manager cannot change an item (the owner can): the numbers the owner reads must not move.
 */
@Injectable()
export class PayrollItemsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    private readonly engine: PayrollEngineService,
  ) {}

  /** The department whose items this viewer may keep: the owner any department of the organization with a payroll; a manager their own. A Teachers member: none. */
  private async department(actorId: string, rawId: unknown) {
    const w = await this.engine.gate(actorId);
    const id = parseUuid(rawId, 'departmentId');
    const [d] = await this.prisma.$queryRaw<DepartmentRow[]>`
      select id::text, display_name as name, kind from chat.department
       where id = ${id}::uuid and organization_id = ${w.orgId}::uuid and kind in ('operations', 'sales', 'teachers')`;
    if (!d || !(isOwner(w.viewer) || w.managed.some((m) => m.id === d.id))) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    return { w, d };
  }

  private async submitted(departmentId: string): Promise<boolean> {
    const [r] = await this.prisma.$queryRaw<{ one: number }[]>`select 1 as one from chat.payroll_submission where department_id = ${departmentId}::uuid and status = 'submitted' limit 1`;
    return r !== undefined;
  }

  private async assertEditable(w: { viewer: Parameters<typeof isOwner>[0] }, departmentId: string) {
    if (!isOwner(w.viewer) && (await this.submitted(departmentId))) throw closed('this department was submitted to the owner: take it back to change its items');
  }

  async list(actorId: string, rawDepartmentId: unknown) {
    const { w, d } = await this.department(actorId, rawDepartmentId);
    const items = await this.prisma.$queryRaw<{ id: string; name: string; kind: ItemKind; amount_minor: bigint; currency: string; updated_at: Date; by_name: string | null }[]>`
      select i.id::text, i.name, i.kind, i.amount_minor, i.currency, i.updated_at, s.name as by_name
        from chat.payroll_item i left join chat.staff s on s.id = coalesce(i.updated_by, i.created_by)
       where i.department_id = ${d.id}::uuid and i.organization_id = ${w.orgId}::uuid and i.removed_at is null order by i.created_at, i.seed_key, i.id`;
    return {
      department: d,
      canEdit: isOwner(w.viewer) || !(await this.submitted(d.id)),
      items: items.map((i): PayrollItemView => ({ id: i.id, name: i.name, kind: i.kind, amountMinor: Number(i.amount_minor), currency: i.currency, updatedAt: i.updated_at, updatedByName: i.by_name })),
    };
  }

  private fields(body: Record<string, unknown>, partial: boolean) {
    const out: { name?: string; kind?: ItemKind; amountMinor?: bigint; currency?: string } = {};
    if (!partial || body.name !== undefined) out.name = parseText(body.name, 'name', 80);
    if (!partial || body.kind !== undefined) out.kind = parseItemKind(body.kind);
    if (!partial || body.amount !== undefined) out.amountMinor = parseMinor(body.amount);
    if (!partial || body.currency !== undefined) out.currency = parseItemCurrency(body.currency);
    return out;
  }

  private mapUnique(e: unknown): never {
    if (e instanceof Error && /payroll_item_name_live|lower\(btrim\(name\)\)/.test(e.message)) throw closed('this department already has an item with that name');
    throw e;
  }

  async create(actorId: string, body: Record<string, unknown>) {
    const { w, d } = await this.department(actorId, body.departmentId);
    await this.assertEditable(w, d.id);
    const f = this.fields(body, false);
    try {
      await this.prisma.$transaction(async (tx) => {
        const [r] = await tx.$queryRaw<{ id: string }[]>`
          insert into chat.payroll_item (organization_id, department_id, name, kind, amount_minor, currency, created_by, updated_by)
          values (${w.orgId}::uuid, ${d.id}::uuid, ${f.name}, ${f.kind}, ${f.amountMinor}, ${f.currency}, ${w.staffId}::uuid, ${w.staffId}::uuid) returning id::text`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.item_added', entity: 'payroll_item', entityId: r.id, after: { department: d.name, name: f.name, kind: f.kind }, reason: 'department payroll item' });
        await this.engine.logEvent(tx, w, { payeeRowId: null, departmentId: d.id, first: this.thisMonth(), action: 'item_added', detail: { name: f.name, kind: f.kind, amountMinor: Number(f.amountMinor), currency: f.currency } });
      });
    } catch (e) {
      this.mapUnique(e);
    }
    return this.list(actorId, d.id);
  }

  private async load(actorId: string, rawId: unknown) {
    const w = await this.engine.gate(actorId);
    const id = parseUuid(rawId, 'id');
    const [i] = await this.prisma.$queryRaw<{ id: string; department_id: string; name: string; kind: string; amount_minor: bigint; currency: string }[]>`
      select id::text, department_id::text, name, kind, amount_minor, currency from chat.payroll_item where id = ${id}::uuid and organization_id = ${w.orgId}::uuid and removed_at is null`;
    if (!i) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    const { d } = await this.department(actorId, i.department_id);
    await this.assertEditable(w, d.id);
    return { w, d, i };
  }

  async update(actorId: string, rawId: unknown, body: Record<string, unknown>) {
    const { w, d, i } = await this.load(actorId, rawId);
    const f = this.fields(body, true);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          update chat.payroll_item set name = coalesce(${f.name ?? null}::text, name), kind = coalesce(${f.kind ?? null}::text, kind), amount_minor = coalesce(${f.amountMinor ?? null}::bigint, amount_minor),
                 currency = coalesce(${f.currency ?? null}::text, currency), updated_by = ${w.staffId}::uuid, updated_at = now() where id = ${i.id}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.item_changed', entity: 'payroll_item', entityId: i.id, after: { department: d.name, name: f.name ?? i.name }, reason: 'department payroll item' });
        await this.engine.logEvent(tx, w, {
          payeeRowId: null, departmentId: d.id, first: this.thisMonth(), action: 'item_changed',
          detail: { name: i.name, newName: f.name ?? i.name, kind: f.kind ?? i.kind, amountMinor: Number(f.amountMinor ?? i.amount_minor), currency: f.currency ?? i.currency },
        });
      });
    } catch (e) {
      this.mapUnique(e);
    }
    return this.list(actorId, d.id);
  }

  async remove(actorId: string, rawId: unknown) {
    const { w, d, i } = await this.load(actorId, rawId);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`update chat.payroll_item set removed_at = now(), updated_by = ${w.staffId}::uuid, updated_at = now() where id = ${i.id}::uuid`;
      await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.item_removed', entity: 'payroll_item', entityId: i.id, after: { department: d.name, name: i.name }, reason: 'department payroll item removed' });
      await this.engine.logEvent(tx, w, { payeeRowId: null, departmentId: d.id, first: this.thisMonth(), action: 'item_removed', detail: { name: i.name } });
    });
    return this.list(actorId, d.id);
  }

  private thisMonth() {
    return `${localDay(new Date(), ACADEMY_ZONE).slice(0, 7)}-01`;
  }
}
