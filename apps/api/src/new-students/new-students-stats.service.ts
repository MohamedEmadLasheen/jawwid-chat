import { Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { ActorKind } from '../communication/contracts/vocab';
import { SchedulingService } from '../lessons/scheduling.service';
import {
  addMonths,
  countIn,
  dayCount,
  familiesIn,
  isDay,
  monthOf,
  monthRange,
  monthlySeries,
  previousRange,
  unknownCounts,
  type JoinRow,
  type JoinSource,
} from './new-students-stats';

const MAX_RANGE_DAYS = 3660;
const MAX_MONTHS = 36;
const DEFAULT_MONTHS = 12;
/** The "join day unknown" list shows this many students (the count is always whole). */
const UNKNOWN_LIST_LIMIT = 100;

interface Row {
  learner_id: string;
  name: string;
  family_id: string;
  family_name: string;
  supervisor_id: string | null;
  supervisor_name: string | null;
  joined_on: string | null;
  source: JoinSource;
}

/**
 * New-student statistics for the New Students page: how many families and
 * students joined this month, in a range against the period before it, and
 * month by month -- all for one supervisor when asked.
 *
 * WHO SEES WHAT is the page's own rule and nothing wider: a family is in the
 * numbers only when `chat.staff_owns_family(viewer, family)` holds (the super
 * admin, the Operations and Sales managers, the children's supervisor or the
 * one standing in for them, the family's Sales owner). Nothing here returns a
 * phone, an e-mail or a sign-up code.
 *
 * WHEN A STUDENT JOINED is decided in `new-students-stats.ts` (the rule is
 * written there) and found here, never from the day a row was entered.
 */
@Injectable()
export class NewStudentStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly scheduling: SchedulingService,
  ) {}

  async stats(actorId: string, q: { from?: unknown; to?: unknown; supervisorId?: unknown; months?: unknown }) {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) {
      throw new CommError(CommErrorCode.LESSON_DENIED, 'the New Students numbers belong to Operations and Sales');
    }
    const org = actor.organizationId;
    const [{ today }] = await this.prisma.$queryRaw<Array<{ today: string }>>`
      SELECT to_char((now() AT TIME ZONE coalesce((SELECT c.value #>> '{}' FROM chat.config c WHERE c.key = 'schedule.timezone'), 'Africa/Cairo'))::date, 'YYYY-MM-DD') AS today`;

    const thisMonth = monthRange(monthOf(today));
    const from = q.from === undefined || q.from === '' ? thisMonth.from : q.from;
    const to = q.to === undefined || q.to === '' ? thisMonth.to : q.to;
    if (!isDay(from) || !isDay(to)) throw invalid('from and to: a day, YYYY-MM-DD');
    if (from > to) throw invalid('from is after to');
    const range = { from, to };
    if (dayCount(range) > MAX_RANGE_DAYS) throw invalid('the range is longer than ten years');
    const months = q.months === undefined || q.months === '' ? DEFAULT_MONTHS : Number(q.months);
    if (!Number.isInteger(months) || months < 1 || months > MAX_MONTHS) throw invalid(`months: 1 to ${MAX_MONTHS}`);
    const wanted = q.supervisorId === undefined || q.supervisorId === '' ? null : q.supervisorId;
    if (wanted !== null && (typeof wanted !== 'string' || !isUuid(wanted))) throw invalid('supervisorId: a supervisor id');

    const all = await this.rows(actor.actorId, org);
    // The supervisor choices come from the families the viewer may see, so a name outside them is never offered.
    const supervisors = new Map<string, string>();
    for (const r of all) if (r.supervisorId && r.supervisorName) supervisors.set(r.supervisorId, r.supervisorName);
    if (wanted !== null && !supervisors.has(wanted)) throw invalid('supervisorId: not a supervisor of a family you may see');
    const rows = wanted === null ? all : all.filter((r) => r.supervisorId === wanted);

    const previous = previousRange(range);
    const lastMonth = monthOf(today);
    const unknownRows = rows.filter((r) => r.joinedOn === null).sort((a, b) => a.familyName.localeCompare(b.familyName) || a.name.localeCompare(b.name));
    const shownUnknown = unknownRows.slice(0, UNKNOWN_LIST_LIMIT);
    const canSet = new Map<string, boolean>();
    for (const r of shownUnknown) canSet.set(r.learnerId, await this.maySetJoinDay(actor, r.learnerId));

    return {
      today,
      range,
      previousRange: previous,
      current: countIn(rows, range),
      previous: countIn(rows, previous),
      thisMonth: countIn(rows, thisMonth),
      lastMonth: countIn(rows, monthRange(addMonths(monthOf(today), -1))),
      months: monthlySeries(rows, addMonths(lastMonth, -(months - 1)), lastMonth),
      families: familiesIn(rows, range),
      unknown: {
        ...unknownCounts(rows),
        list: shownUnknown.map((r) => ({
          learnerId: r.learnerId,
          name: r.name,
          familyId: r.familyId,
          familyName: r.familyName,
          supervisorName: r.supervisorName,
          canSetJoinDate: canSet.get(r.learnerId) === true,
        })),
        truncated: unknownRows.length > shownUnknown.length,
      },
      supervisors: [...supervisors].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** The same gate as typing the join day (POST /learners/:id/enrollment): a refusal is "no", never an error here. */
  private async maySetJoinDay(actor: Awaited<ReturnType<ConversationService['requireActor']>>, learnerId: string): Promise<boolean> {
    try {
      await this.scheduling.learnerFor(actor, learnerId, 'manage_enrollment');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * One row per learner of a family the viewer may see, with the day the learner joined and where it came from.
   * `typed` (set by staff, never a backfilled day) wins; else the first subscription of ALL kinds, when it is a paid one; else unknown.
   */
  private async rows(staffId: string, org: string): Promise<JoinRow[]> {
    const rows = await this.prisma.$queryRaw<Row[]>`
      WITH tz AS (
        SELECT coalesce((SELECT c.value #>> '{}' FROM chat.config c WHERE c.key = 'schedule.timezone'), 'Africa/Cairo') AS name
      )
      SELECT l.id::text AS learner_id, l.name, l.family_id::text AS family_id, f.display_name AS family_name,
             sup.supervisor_id::text AS supervisor_id, sp.name AS supervisor_name,
             CASE
               WHEN po.joined_on IS NOT NULL AND po.joined_source = 'admin' THEN to_char(po.joined_on, 'YYYY-MM-DD')
               WHEN first_sub.source IN ('payment_request', 'instalment_plan', 'payment')
                 THEN to_char((first_sub.created_at AT TIME ZONE (SELECT name FROM tz))::date, 'YYYY-MM-DD')
             END AS joined_on,
             CASE
               WHEN po.joined_on IS NOT NULL AND po.joined_source = 'admin' THEN 'typed'
               WHEN first_sub.source IN ('payment_request', 'instalment_plan', 'payment') THEN 'first_payment'
               ELSE 'unknown'
             END AS source
        FROM chat.learner l
        JOIN chat.family f ON f.id = l.family_id
        LEFT JOIN chat.learner_supervision sup ON sup.learner_id = l.id
        LEFT JOIN chat.staff sp ON sp.id = sup.supervisor_id
        LEFT JOIN chat.person_occasion po ON po.learner_id = l.id
        LEFT JOIN LATERAL (
          SELECT s.source, s.created_at
            FROM chat.learner_subscription s
           WHERE s.learner_id = l.id AND s.voided_at IS NULL
           ORDER BY s.created_at, s.id
           LIMIT 1
        ) first_sub ON true
       WHERE l.organization_id = ${org}::uuid AND l.purged_at IS NULL AND f.purged_at IS NULL
         AND chat.staff_owns_family(${staffId}::uuid, l.family_id)`;
    return rows.map((r) => ({
      learnerId: r.learner_id,
      name: r.name,
      familyId: r.family_id,
      familyName: r.family_name,
      supervisorId: r.supervisor_id,
      supervisorName: r.supervisor_name,
      joinedOn: r.joined_on,
      source: r.source,
    }));
  }
}

function invalid(reason: string) {
  return new CommError(CommErrorCode.VALIDATION, reason, 400);
}
