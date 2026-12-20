import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * PD-30: is a child's group locked for payment?
 *
 * The STATE is the database's (chat.learner_access, kept by
 * chat.refresh_learner_access in every writer's transaction). This reader only
 * answers the two questions enforcement asks -- "is this conversation locked,
 * and for which children?" and "is this child locked?" -- and says whether
 * enforcement is on at all.
 *
 * SUBSCRIPTION_LOCK_ENFORCED switches enforcement, not the state: with it off
 * the ledger, the balance and the state are still computed and shown to staff
 * and parents, and nothing is refused. Owner decision 2026-10-26: on in
 * staging, off in production until the owner turns it on.
 */
export interface LockedChild {
  learnerId: string;
  learnerName: string;
  /** 'balance' and / or 'overdue'. */
  reasons: string[];
  /** The overdue instalment's label and due day, when 'overdue' is a reason. */
  instalmentLabel: string | null;
  overdueDueOn: string | null;
}

export interface SubscriptionLockReader {
  /** SUBSCRIPTION_LOCK_ENFORCED, read on every call so a test may flip it. The PD-30 payment lock only. */
  readonly enforced: boolean;
  /**
   * The group package lock (owner, 2026-12-20): ON unless PACKAGE_LOCK_ENFORCED is set to false (a kill switch). Independent of
   * the payment lock: a finished package locks its group even while SUBSCRIPTION_LOCK_ENFORCED is off, as in production.
   */
  readonly packageEnforced: boolean;
  /** Exceptional lessons still to teach for this child (0 when none). */
  extrasLeft(learnerId: string): Promise<number>;
  /** Chat.can_grant_extra_lessons: the child's supervisor, her standing backup, the department manager, the super admin. */
  canGrantExtraLessons(staffId: string, learnerId: string): Promise<boolean>;
  /** The children of a group with exceptional lessons running (left > 0); [] otherwise. */
  extraChildren(conversationId: string): Promise<Array<{ learnerId: string; learnerName: string; left: number }>>;
  /** The locked children a family or student group is about; [] when it is not locked or not a group. */
  lockedChildren(conversationId: string): Promise<LockedChild[]>;
  /** Whether one child is locked (state, whatever the switch says). */
  isLocked(learnerId: string): Promise<boolean>;
  /**
   * PD-30 <-> PD-31 interface (department head, 2026-10-26): chat.learner_lesson_lock --
   * null when open (grace included), else why: 'balance' | 'overdue' ('overdue' wins).
   * The state, whatever the switch says; check `enforced` before refusing.
   */
  lockOf(learnerId: string): Promise<'balance' | 'overdue' | null>;
  /**
   * PD-63 stage 4: has this child's package run out (0 counted lessons left, no balance exception)? The state, whatever
   * the switch says; check `enforced` before refusing.
   */
  packageClosedFor(learnerId: string): Promise<boolean>;
  /** PD-63 stage 4: is this family or student group closed -- every child in it that has a package is out of lessons? */
  packageClosedIn(conversationId: string): Promise<boolean>;
  /** PD-63 stage 4: the closed children of a group, with what their package covered; [] when it is not closed. */
  closedChildren(conversationId: string): Promise<ClosedChild[]>;
}

export interface ClosedChild {
  learnerId: string;
  learnerName: string;
  lessonsIncluded: number | null;
  /** The package's first day, and its last day when it has a plan length (YYYY-MM-DD). */
  startsOn: string;
  endsOn: string | null;
}

/** 'true' / '1' / 'yes' / 'on', any case: enforced. Anything else, or unset: off. */
export function subscriptionLockEnforced(): boolean {
  return ['true', '1', 'yes', 'on'].includes((process.env.SUBSCRIPTION_LOCK_ENFORCED ?? '').trim().toLowerCase());
}

/** The package lock is on unless PACKAGE_LOCK_ENFORCED is 'false' / '0' / 'no' / 'off'. */
export function packageLockEnforced(): boolean {
  return !['false', '0', 'no', 'off'].includes((process.env.PACKAGE_LOCK_ENFORCED ?? '').trim().toLowerCase());
}

/** No locks at all: what a construction without the reader gets (unit harnesses). */
export const NO_SUBSCRIPTION_LOCK: SubscriptionLockReader = Object.freeze({
  enforced: false,
  packageEnforced: false,
  extrasLeft: async () => 0,
  extraChildren: async () => [],
  canGrantExtraLessons: async () => false,
  lockedChildren: async () => [],
  isLocked: async () => false,
  lockOf: async () => null,
  packageClosedFor: async () => false,
  packageClosedIn: async () => false,
  closedChildren: async () => [],
});

@Injectable()
export class SqlSubscriptionLock implements SubscriptionLockReader {
  constructor(private readonly prisma: PrismaService) {}

  get enforced(): boolean {
    return subscriptionLockEnforced();
  }

  get packageEnforced(): boolean {
    return packageLockEnforced();
  }

  async extrasLeft(learnerId: string): Promise<number> {
    const rows = await this.prisma.$queryRaw<Array<{ n: number }>>`SELECT chat.package_extras_left(${learnerId}::uuid) AS n`;
    return rows[0]?.n ?? 0;
  }

  async lockedChildren(conversationId: string): Promise<LockedChild[]> {
    // Computed now (chat.compute_learner_access, as chat.learner_lesson_lock
    // does), never read from a possibly stale state row. The children a group
    // is about: its chat.conversation_learner rows, its student; a group with
    // neither falls back to every child of its family (fail closed).
    const rows = await this.prisma.$queryRaw<
      Array<{ learner_id: string; name: string; reasons: string[]; label: string | null; due: string | null }>
    >`
      WITH conv AS (
        SELECT c.id, c.type, c.family_id, c.learner_id FROM chat.conversation c
         WHERE c.id = ${conversationId}::uuid AND c.type IN ('family_group', 'student_group')
      ), named AS (
        SELECT cl.learner_id FROM chat.conversation_learner cl JOIN conv ON conv.id = cl.conversation_id
        UNION
        SELECT conv.learner_id FROM conv WHERE conv.learner_id IS NOT NULL
      ), children AS (
        SELECT learner_id FROM named
        UNION
        SELECT l.id FROM chat.learner l JOIN conv ON conv.family_id = l.family_id
         WHERE NOT EXISTS (SELECT 1 FROM named)
      )
      SELECT l.id::text AS learner_id, l.name, c.reasons, i.label, to_char(c.overdue_due_on, 'YYYY-MM-DD') AS due
        FROM children ch
        JOIN chat.learner l ON l.id = ch.learner_id
        CROSS JOIN LATERAL chat.compute_learner_access(l.id) c
        LEFT JOIN chat.family_instalment i ON i.id = c.overdue_instalment_id
       WHERE c.state = 'locked'
       ORDER BY l.name, l.id`;
    return rows.map((r) => ({
      learnerId: r.learner_id,
      learnerName: r.name,
      reasons: r.reasons,
      instalmentLabel: r.label,
      overdueDueOn: r.due,
    }));
  }

  async canGrantExtraLessons(staffId: string, learnerId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`SELECT chat.can_grant_extra_lessons(${staffId}::uuid, ${learnerId}::uuid) AS ok`;
    return rows[0]?.ok === true;
  }

  async extraChildren(conversationId: string): Promise<Array<{ learnerId: string; learnerName: string; left: number }>> {
    const rows = await this.prisma.$queryRaw<Array<{ learner_id: string; name: string; left: number }>>`
      WITH conv AS (
        SELECT c.id, c.family_id, c.learner_id FROM chat.conversation c
         WHERE c.id = ${conversationId}::uuid AND c.type IN ('family_group', 'student_group')
      ), named AS (
        SELECT cl.learner_id FROM chat.conversation_learner cl JOIN conv ON conv.id = cl.conversation_id
        UNION SELECT conv.learner_id FROM conv WHERE conv.learner_id IS NOT NULL
      ), children AS (
        SELECT learner_id FROM named
        UNION SELECT l.id FROM chat.learner l JOIN conv ON conv.family_id = l.family_id WHERE NOT EXISTS (SELECT 1 FROM named)
      )
      SELECT l.id::text AS learner_id, l.name, chat.package_extras_left(l.id) AS "left"
        FROM children ch JOIN chat.learner l ON l.id = ch.learner_id
       WHERE chat.package_extras_left(l.id) > 0
       ORDER BY l.name, l.id`;
    return rows.map((r) => ({ learnerId: r.learner_id, learnerName: r.name, left: r.left }));
  }

  async packageClosedFor(learnerId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<Array<{ closed: boolean }>>`SELECT chat.learner_package_closed(${learnerId}::uuid) AS closed`;
    return rows[0]?.closed === true;
  }

  async packageClosedIn(conversationId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<Array<{ closed: boolean }>>`SELECT chat.conversation_package_closed(${conversationId}::uuid) AS closed`;
    return rows[0]?.closed === true;
  }

  async closedChildren(conversationId: string): Promise<ClosedChild[]> {
    if (!(await this.packageClosedIn(conversationId))) return [];
    const rows = await this.prisma.$queryRaw<
      Array<{ learner_id: string; name: string; included: number | null; starts_on: string; ends_on: string | null }>
    >`
      WITH conv AS (
        SELECT c.id, c.family_id, c.learner_id FROM chat.conversation c WHERE c.id = ${conversationId}::uuid
      ), named AS (
        SELECT cl.learner_id FROM chat.conversation_learner cl JOIN conv ON conv.id = cl.conversation_id
        UNION SELECT conv.learner_id FROM conv WHERE conv.learner_id IS NOT NULL
      ), children AS (
        SELECT learner_id FROM named
        UNION SELECT l.id FROM chat.learner l JOIN conv ON conv.family_id = l.family_id WHERE NOT EXISTS (SELECT 1 FROM named)
      )
      SELECT l.id::text AS learner_id, l.name,
             (SELECT sum(s.lessons_included)::int FROM chat.learner_subscription s WHERE s.learner_id = l.id AND s.voided_at IS NULL) AS included,
             to_char((SELECT min(s.starts_on) FROM chat.learner_subscription s WHERE s.learner_id = l.id AND s.voided_at IS NULL), 'YYYY-MM-DD') AS starts_on,
             to_char((SELECT max((s.starts_on + make_interval(months => s.plan_months::int))::date - 1) FROM chat.learner_subscription s
                       WHERE s.learner_id = l.id AND s.voided_at IS NULL AND s.plan_months IS NOT NULL), 'YYYY-MM-DD') AS ends_on
        FROM children ch JOIN chat.learner l ON l.id = ch.learner_id
       WHERE chat.learner_package_closed(l.id)
       ORDER BY l.name, l.id`;
    return rows.map((r) => ({ learnerId: r.learner_id, learnerName: r.name, lessonsIncluded: r.included, startsOn: r.starts_on, endsOn: r.ends_on }));
  }

  async isLocked(learnerId: string): Promise<boolean> {
    return (await this.lockOf(learnerId)) !== null;
  }

  /** chat.learner_lesson_lock: null when open (grace included), else 'balance' | 'overdue' ('overdue' wins). */
  async lockOf(learnerId: string): Promise<'balance' | 'overdue' | null> {
    const rows = await this.prisma.$queryRaw<Array<{ lock: 'balance' | 'overdue' | null }>>`
      SELECT chat.learner_lesson_lock(${learnerId}::uuid) AS lock`;
    return rows[0]?.lock ?? null;
  }
}
