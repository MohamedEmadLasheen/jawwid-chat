import { Prisma } from '@prisma/client';
import type { Actor } from '../platform/types';
import type { SearchHit, SearchType } from './search-contract';
import type { ParsedSearch, SearchFilters } from './search-query';

/** What one kind of result asks of its owning module. `null` from `search` means: not for this caller. */
export interface SearchSource {
  readonly type: SearchType;
  /** The permission keys, any one of which opens this kind of result (the same as its page's route). */
  readonly keys: readonly string[];
  search(actor: Actor, q: ParsedSearch, filters: SearchFilters, limit: number): Promise<{ hits: SearchHit[]; truncated: boolean } | null>;
}

export const SEARCH_SOURCES = Symbol('SEARCH_SOURCES');

/** One way a row can match: the field it names, the text to show, and its order (1 best). `where` null = does not apply. */
export interface MatchBranch {
  field: string;
  value: Prisma.Sql;
  rank: Prisma.Sql | number;
  where: Prisma.Sql | null;
  /** Anything else the branch carries (a parent's id). */
  extra?: Prisma.Sql;
}

/**
 * The best match of one row, as a lateral sub-select: `SELECT field, value, rank [, contact_id]` of the branches
 * whose condition holds, best rank first. Rows with no branch holding are dropped by the CROSS JOIN.
 */
export function bestMatch(branches: MatchBranch[], withContact = false): Prisma.Sql {
  const live = branches.filter((b) => b.where !== null);
  if (live.length === 0) return Prisma.sql`(SELECT NULL::text AS field, NULL::text AS value, 0 AS rank, NULL::uuid AS contact_id WHERE false)`;
  const parts = live.map(
    (b) => Prisma.sql`SELECT ${b.field}::text AS field, (${b.value})::text AS value, (${typeof b.rank === 'number' ? Prisma.sql`${b.rank}::int` : b.rank})::int AS rank, ${b.extra ?? Prisma.sql`NULL::uuid`} AS contact_id WHERE ${b.where as Prisma.Sql}`,
  );
  return Prisma.sql`(SELECT field, value, rank, contact_id FROM (${Prisma.join(parts, ' UNION ALL ')}) u ORDER BY rank LIMIT 1)`;
}

/** The people filters over a learner row `l` (and, through it, a family): the status, the supervisor and the department. */
export function learnerFilters(f: SearchFilters, l: Prisma.Sql): Prisma.Sql[] {
  const out: Prisma.Sql[] = [];
  if (f.status) out.push(Prisma.sql`chat.search_learner_status(${l}) = ${f.status}::text`);
  if (f.supervisor) out.push(Prisma.sql`EXISTS (SELECT 1 FROM chat.learner_supervision s WHERE s.learner_id = ${l} AND s.supervisor_id = ${f.supervisor}::uuid)`);
  if (f.department) {
    out.push(Prisma.sql`EXISTS (SELECT 1 FROM chat.learner_supervision s JOIN chat.department_member dm ON dm.staff_id = s.supervisor_id
                                 WHERE s.learner_id = ${l} AND dm.department_id = ${f.department}::uuid)`);
  }
  return out;
}

export const whereAll = (parts: Prisma.Sql[]): Prisma.Sql => (parts.length === 0 ? Prisma.sql`TRUE` : Prisma.join(parts, ' AND '));
export const whereAny = (parts: Array<Prisma.Sql | null>): Prisma.Sql | null => {
  const live = parts.filter((p): p is Prisma.Sql => p !== null);
  return live.length === 0 ? null : Prisma.sql`(${Prisma.join(live, ' OR ')})`;
};
