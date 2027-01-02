import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma.service';
import { AppConfigService } from '../../platform/app-config.service';
import { IDENTITY_SERVICE } from '../../platform/tokens';
import type { IdentityService } from '../../platform/identity.service';
import { ActorKind } from '../contracts/vocab';
import { NotificationPipeline } from './notification-pipeline.service';

/**
 * Management app (owner, 2027-01-02): the staff notices that did not exist.
 *
 *   family_waiting_supervisor / _manager   a family waited for a reply: the supervisor (and backup) first, the manager later
 *   payroll_submitted / _approved / _returned
 *   receipt_arrived                        a parent's transfer receipt, to the family's supervisor (and backup)
 *   applicant_staff / _teacher / _final    a job application, a teacher application, a staff application ready for the owner
 *
 * Rules that hold for every one of them:
 *   - ONCE per person and event: the dedupe key carries the thing (the wait, the receipt, the submission, the application);
 *   - only to people whose rights cover it. The sites that already hold a rights service pass their own filter (`authorize`); the
 *     waiting rule uses the database's own access functions (chat.staff_conversation_access); the applicants reuse the two gates
 *     the web endpoints use (hiringGate, applicationGate; see applicant-notices.ts);
 *   - through NotificationPipeline: preferences, mute, quiet hours and the Center entry are its business, not re-done here;
 *   - FIXED generic texts (chat.notification_template, migration 20270102100000): no salary amount, no family, no applicant on
 *     a lock screen. The only variable is a count of minutes, and only in the Center (behind sign-in);
 *   - a side effect: a failure is logged and never undoes what caused it.
 */

export type ManagementNoticeKind =
  | 'family_waiting_supervisor'
  | 'family_waiting_manager'
  | 'payroll_submitted'
  | 'payroll_approved'
  | 'payroll_returned'
  | 'receipt_arrived'
  | 'applicant_staff'
  | 'applicant_teacher'
  | 'applicant_final';

export const WAITING_KINDS = ['family_waiting_supervisor', 'family_waiting_manager'] as const;

/** The pipeline's fixed priorities: a waiting family and a payroll returned are worth a normal push, none is critical. */
const PRIORITY = 'normal';

export interface TellInput {
  kind: ManagementNoticeKind;
  organizationId: string;
  /** Candidates; each is checked to be an active staff member of the organization. */
  recipients: readonly string[];
  /** What makes this notice THIS notice (a receipt id, a submission id, ...): the once-only key. */
  once: string;
  /** Extra filter: the caller's own rights service. Returns true when the person may act on it. */
  authorize?: (staffId: string) => Promise<boolean>;
  subject?: { type: string; id: string } | null;
  conversationId?: string | null;
  refs?: Record<string, string | null | undefined>;
  variables?: Record<string, unknown>;
  /** A Center entry with no push (the person muted the chat). */
  push?: boolean;
  basis?: string;
  now?: Date;
}

interface WaitingRow {
  id: string;
  organization_id: string;
  last_activity_at: Date;
  last_staff_message_at: Date | null;
  principal: string;
}

export interface WaitingSweepResult {
  supervisor: number;
  manager: number;
  cancelled: number;
}

const SWEEP_LIMIT = 500;

@Injectable()
export class ManagementNoticesService {
  private readonly log = new Logger(ManagementNoticesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pipeline: NotificationPipeline,
    private readonly config: AppConfigService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
  ) {}

  // ------------------------------------------------------------------
  // The one way out
  // ------------------------------------------------------------------

  /** Tell each eligible person once. Returns how many were emitted (a repeat emits none: the key absorbs it). */
  async tell(input: TellInput): Promise<number> {
    const now = input.now ?? new Date();
    let told = 0;
    for (const recipientId of [...new Set(input.recipients)].sort()) {
      const recipient = await this.identity.resolveActor(recipientId);
      if (!recipient || !recipient.isActive || recipient.kind !== ActorKind.STAFF) continue;
      if (input.authorize && !(await input.authorize(recipientId))) continue;
      const id = await this.pipeline.emit({
        dedupeKey: `${input.kind}:${input.once}:${recipientId}`,
        ruleKey: null,
        eventType: input.kind,
        templateKey: input.kind,
        recipientId,
        locale: recipient.locale,
        priority: PRIORITY,
        push: input.push,
        conversationId: input.conversationId ?? null,
        subject: input.subject ?? null,
        refs: input.refs,
        variables: input.variables ?? {},
        scheduledAt: now,
        respectQuietHours: true,
        basis: input.basis ?? null,
      });
      if (id) told += 1;
    }
    return told;
  }

  /** A hook site's guard: never let a notice break the action that caused it. */
  async safely(what: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.log.warn(`management notice (${what}) not sent: ${(e as Error).name}`);
    }
  }

  // ------------------------------------------------------------------
  // 1. A family has waited for a reply
  // ------------------------------------------------------------------

  /**
   * The SAME waiting rule as the chat list (`needsReply`, contracts/dto.ts; the web's `state === 'waiting_on_jawwid'`): the last
   * family message is newer than the last staff message, and the chat is neither resolved nor archived. How long it has waited is the
   * web's own clock too (`lastActivityAt`). Whoever replies (any staff message) ends it: the row no longer qualifies, and a push still
   * waiting for the end of quiet hours is withdrawn.
   *
   * Once per wait: the key carries the last staff message the wait began after, so a reply and a new wait is a new notice, and the
   * same wait is never announced twice, however often this runs. Numbers: chat.config `notification.family_waiting.*`.
   */
  async sweepFamilyWaiting(now: Date = new Date()): Promise<WaitingSweepResult> {
    const [supMin, mgrMin, maxHours] = await Promise.all([
      this.config.get('notification.family_waiting.supervisor_minutes'),
      this.config.get('notification.family_waiting.manager_minutes'),
      this.config.get('notification.family_waiting.max_age_hours'),
    ]);
    const cancelled = await this.withdrawAnswered();
    const result: WaitingSweepResult = { supervisor: 0, manager: 0, cancelled };
    for (const stage of ['supervisor', 'manager'] as const) {
      const minutes = Math.floor(Number(stage === 'supervisor' ? supMin : mgrMin));
      if (!(minutes > 0)) continue; // 0 (or junk): this stage is switched off
      const rows = await this.waiting(now, minutes, Math.max(1, Math.floor(Number(maxHours)) || 24));
      for (const row of rows) {
        try {
          result[stage] += await this.tellWaiting(stage, row, minutes, now);
        } catch (e) {
          this.log.warn(`family waiting notice for a chat not sent: ${(e as Error).name}`);
        }
      }
    }
    return result;
  }

  /** Conversations a family has waited on for at least `minutes` (and less than `maxHours`), by the chat list's rule. */
  private waiting(now: Date, minutes: number, maxHours: number): Promise<WaitingRow[]> {
    return this.prisma.$queryRaw<WaitingRow[]>`
      select c.id::text as id, c.organization_id::text as organization_id, c.last_activity_at, c.last_staff_message_at,
             chat.conversation_responsible_supervisor(c.id)::text as principal
        from chat.conversation c
       where c.archived_at is null
         and c.resolved_at is null
         and c.last_customer_message_at is not null
         and (c.last_staff_message_at is null or c.last_customer_message_at > c.last_staff_message_at)
         and c.last_activity_at <= ${now}::timestamptz - make_interval(mins => ${minutes}::int)
         and c.last_activity_at >  ${now}::timestamptz - make_interval(hours => ${maxHours}::int)
         and chat.conversation_responsible_supervisor(c.id) is not null
       order by c.last_activity_at, c.id
       limit ${SWEEP_LIMIT}`;
  }

  private async tellWaiting(stage: 'supervisor' | 'manager', row: WaitingRow, minutes: number, now: Date): Promise<number> {
    const candidates = stage === 'supervisor' ? await this.supervisorsOf(row.principal, now) : await this.managersOf(row.principal);
    if (candidates.length === 0) return 0;
    // Rights: the database's own answer to "may this person open this chat" (RLS uses the same function).
    const allowed = await this.prisma.$queryRaw<Array<{ id: string }>>`
      select s.id::text as id from chat.staff s
       where s.id = any(${candidates}::uuid[]) and s.is_active and s.left_at is null
         and s.organization_id = ${row.organization_id}::uuid
         and chat.staff_conversation_access(s.id, ${row.id}::uuid, ${now}::timestamptz) is not null`;
    const muted = new Set((await this.prisma.conversationParticipantState.findMany({
      where: { conversationId: row.id, actorId: { in: allowed.map((a) => a.id) }, mutedUntil: { gt: now } },
      select: { actorId: true },
    })).map((m) => m.actorId));
    const kind: ManagementNoticeKind = stage === 'supervisor' ? 'family_waiting_supervisor' : 'family_waiting_manager';
    const episode = row.last_staff_message_at ? String(row.last_staff_message_at.getTime()) : '0';
    let told = 0;
    for (const a of allowed) {
      told += await this.tell({
        kind,
        organizationId: row.organization_id,
        recipients: [a.id],
        once: `${row.id}:${episode}`,
        conversationId: row.id,
        subject: { type: 'conversation_wait', id: row.id },
        variables: { minutes },
        // Muted: the Center keeps the entry, the phone stays quiet.
        push: !muted.has(a.id),
        basis: stage,
        now,
      });
    }
    return told;
  }

  /** The supervisor and the backups acting for them (the database's `backup_is_active`, PD-83: all the time once linked). */
  private async supervisorsOf(principal: string, now: Date): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      select ${principal}::text as id
      union
      select b.backup_id::text from chat.supervisor_backup b
       where b.primary_id = ${principal}::uuid and chat.backup_is_active(b.primary_id, b.backup_id, ${now}::timestamptz)`;
    return rows.map((r) => r.id);
  }

  /** The manager(s) of the department(s) the supervisor belongs to: the database's own 'manager' basis (`staff_acts_for`). */
  private async managersOf(principal: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      select distinct d.manager_id::text as id
        from chat.department_member m join chat.department d on d.id = m.department_id
       where m.staff_id = ${principal}::uuid and d.manager_id is not null and d.manager_id <> ${principal}::uuid
         and chat.is_core_department_kind(d.kind)`;
    return rows.map((r) => r.id);
  }

  /**
   * Someone replied (or the chat was resolved or archived) while a waiting push was still held for the end of quiet hours:
   * withdraw it. A push already sent stays sent.
   */
  private async withdrawAnswered(): Promise<number> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      select distinct n.conversation_id::text as id from chat.notification n
       where n.status = 'scheduled' and n.event_type = any(${[...WAITING_KINDS]}::text[]) and n.conversation_id is not null
         and not exists (
           select 1 from chat.conversation c
            where c.id = n.conversation_id and c.archived_at is null and c.resolved_at is null
              and c.last_customer_message_at is not null
              and (c.last_staff_message_at is null or c.last_customer_message_at > c.last_staff_message_at))`;
    if (rows.length === 0) return 0;
    const done = await this.prisma.notification.updateMany({
      where: { status: 'scheduled', eventType: { in: [...WAITING_KINDS] }, conversationId: { in: rows.map((r) => r.id) } },
      data: { status: 'cancelled' },
    });
    return done.count;
  }

  // ------------------------------------------------------------------
  // 2. Payroll
  // ------------------------------------------------------------------

  /** The organization's active super admins (the owner of payroll). */
  async superAdmins(organizationId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      select id::text as id from chat.staff
       where organization_id = ${organizationId}::uuid and role = 'super_admin' and is_active and left_at is null`;
    return rows.map((r) => r.id);
  }

  /** The manager of one department (null when it has none, or they left). */
  async departmentManager(departmentId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      select s.id::text as id from chat.department d join chat.staff s on s.id = d.manager_id and s.is_active and s.left_at is null
       where d.id = ${departmentId}::uuid`;
    return rows.map((r) => r.id);
  }

  // ------------------------------------------------------------------
  // 3. A receipt
  // ------------------------------------------------------------------

  /** The supervisors of a family's children and the backups acting for them (the receipt's audience before the rights filter). */
  async supervisorsOfFamily(familyId: string, now: Date = new Date()): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      select distinct x.id from (
        select ls.supervisor_id::text as id
          from chat.learner_supervision ls join chat.learner l on l.id = ls.learner_id
         where l.family_id = ${familyId}::uuid
        union
        select b.backup_id::text
          from chat.learner_supervision ls join chat.learner l on l.id = ls.learner_id
          join chat.supervisor_backup b on b.primary_id = ls.supervisor_id
         where l.family_id = ${familyId}::uuid and chat.backup_is_active(b.primary_id, b.backup_id, ${now}::timestamptz)
      ) x`;
    return rows.map((r) => r.id);
  }
}
