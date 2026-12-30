import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { isUuid } from '../communication/conversations/conversation.service';
import { TeacherFileService } from './teacher-file.service';

/**
 * PD-94: the teacher's hourly rate for ONE lesson group (chat.lesson_group_pay, append-only: a change is a new row).
 * Only the teacher-file finance gate may read or write it (Teachers department manager and super admin, key teacher_files.finance).
 * Operations and Sales get 403 and never receive the rate in any response; the lesson-groups module does not read this table.
 */
@Injectable()
export class LessonGroupRateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: TeacherFileService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  async read(actorId: string, groupId: string) {
    const { actor } = await this.files.gate(actorId, (a) => a.canViewFinance);
    await this.requireGroup(actor.organizationId as string, groupId);
    return this.view(groupId);
  }

  async set(actorId: string, groupId: string, body: Record<string, unknown>) {
    const { actor } = await this.files.gate(actorId, (a) => a.canViewFinance);
    const org = actor.organizationId as string;
    await this.requireGroup(org, groupId);
    const rate = requireRate(body.hourlyRate);
    const currency = requireCurrency(body.currency);
    const effectiveFrom = requireDay(body.effectiveFrom);
    // PD-94 (courses): a rate may be for ONE teacher of the group (a subject's teacher, a substitute); none = the whole group's rate.
    let teacherId: string | null = null;
    if (body.teacherId !== undefined && body.teacherId !== null) {
      if (typeof body.teacherId !== 'string' || !isUuid(body.teacherId)) throw invalid('teacherId', 'must be a uuid');
      teacherId = body.teacherId.toLowerCase();
      const [t] = await this.prisma.$queryRaw<{ id: string }[]>`select id::text from chat.teacher where id = ${teacherId}::uuid and organization_id = ${org}::uuid`;
      if (!t) throw new CommError(CommErrorCode.TEACHER_FILE_NOT_FOUND, 'teacher not found');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        insert into chat.lesson_group_pay (organization_id, group_id, hourly_rate, currency, effective_from, teacher_id, created_by)
        values (${org}::uuid, ${groupId}::uuid, ${rate}::numeric, ${currency}, ${effectiveFrom}::date, ${teacherId}::uuid, ${actor.actorId}::uuid)`;
      // The audit row names what changed, never the amount (the audit trail is read more widely than pay is).
      await this.audit.audit(tx, { actorId: actor.actorId, action: 'lesson_group.teacher_rate_set', entity: 'lesson_group', entityId: groupId, after: { currency, effectiveFrom, teacherId }, reason: 'group teacher rate' });
    });
    return this.view(groupId);
  }

  private async view(groupId: string) {
    const rows = await this.prisma.$queryRaw<{ id: string; hourly_rate: string; currency: string; effective_from: string; created_at: Date; teacher_id: string | null }[]>`
      select id::text, hourly_rate::text, currency, to_char(effective_from, 'YYYY-MM-DD') as effective_from, created_at, teacher_id::text
        from chat.lesson_group_pay where group_id = ${groupId}::uuid order by effective_from desc, created_at desc`;
    const today = new Date().toISOString().slice(0, 10);
    const dto = (r: (typeof rows)[number]) => ({ id: r.id, hourlyRate: r.hourly_rate, currency: r.currency, effectiveFrom: r.effective_from, createdAt: r.created_at });
    const scope = (list: typeof rows) => {
      const current = list.find((r) => r.effective_from <= today) ?? null;
      return { current: current ? dto(current) : null, history: list.map(dto) };
    };
    // The whole-group rate (as before), plus one entry per teacher who has a rate of their own in this group.
    const wide = scope(rows.filter((r) => r.teacher_id === null));
    const ids = [...new Set(rows.flatMap((r) => (r.teacher_id ? [r.teacher_id] : [])))];
    const names = ids.length === 0 ? [] : await this.prisma.$queryRaw<{ id: string; name: string }[]>`select id::text, name from chat.teacher where id = any(${ids}::uuid[])`;
    const byTeacher = ids.map((id) => ({ teacherId: id, name: names.find((n) => n.id === id)?.name ?? '', ...scope(rows.filter((r) => r.teacher_id === id)) }));
    // Who the group's teachers are (the first subject's and every extra subject's), so the rate screen can list one rate each.
    const people = await this.prisma.$queryRaw<{ id: string; name: string; subject: string; first: boolean }[]>`
      select g.teacher_id::text as id, t.name, g.subject, true as first from chat.lesson_group g join chat.teacher t on t.id = g.teacher_id where g.id = ${groupId}::uuid
      union all
      select x.teacher_id::text, t.name, x.subject, false from chat.lesson_group_subject x join chat.teacher t on t.id = x.teacher_id
       where x.group_id = ${groupId}::uuid and x.removed_at is null`;
    // One entry per teacher: the same teacher may teach several subjects (their subjects are joined) and has one rate in the group.
    const byId = new Map<string, { teacherId: string; name: string; subject: string; first: boolean }>();
    const firstTeacher = people.find((p) => p.first)?.id;
    for (const p of people) {
      const cur = byId.get(p.id);
      if (cur) cur.subject = `${cur.subject}، ${p.subject}`;
      else byId.set(p.id, { teacherId: p.id, name: p.name, subject: p.subject, first: p.id === firstTeacher });
    }
    const teachers = [...byId.values()];
    return { groupId, current: wide.current, history: wide.history, byTeacher, teachers };
  }

  private async requireGroup(org: string, groupId: string) {
    if (!isUuid(groupId)) throw new CommError(CommErrorCode.VALIDATION, 'groupId: must be a uuid', 400);
    const [g] = await this.prisma.$queryRaw<{ id: string }[]>`select id::text from chat.lesson_group where id = ${groupId}::uuid and organization_id = ${org}::uuid`;
    if (!g) throw new CommError(CommErrorCode.TEACHER_FILE_NOT_FOUND, 'group not found');
  }
}

const invalid = (field: string, why: string) => new CommError(CommErrorCode.VALIDATION, `${field}: ${why}`, 400);
function requireRate(v: unknown): string {
  const text = typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(text)) throw invalid('hourlyRate', 'must be an amount with at most two decimals');
  return text;
}
function requireCurrency(v: unknown): string {
  const c = typeof v === 'string' ? v.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(c)) throw invalid('currency', 'must be a 3-letter ISO 4217 code, e.g. EGP');
  return c;
}
function requireDay(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
    throw invalid('effectiveFrom', 'must be a date, YYYY-MM-DD');
  }
  return v;
}
