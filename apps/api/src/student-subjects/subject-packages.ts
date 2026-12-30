import type { PrismaService } from '../platform/prisma.service';

/** PD-97: one subject's package standing. `state` is 'none' without a standing package, 'closed' when it is used up and locked. */
export interface SubjectPackageStanding {
  included: number | null;
  used: number | null;
  left: number | null;
  state: 'open' | 'closed' | 'none';
  extrasLeft: number;
}

export function standingOf(included: number | null, balance: number | null, closed: boolean, extrasLeft: number): SubjectPackageStanding {
  if (included === null) return { included: null, used: null, left: null, state: 'none', extrasLeft };
  const bal = balance ?? included;
  return { included, used: included - bal, left: Math.max(0, bal), state: closed ? 'closed' : 'open', extrasLeft };
}

type Db = Pick<PrismaService, '$queryRaw'>;

/** The standing of each of these ADDED subjects (a subject with no package is 'none'). */
export async function subjectStandings(db: Db, subjectIds: readonly string[]): Promise<Map<string, SubjectPackageStanding>> {
  const out = new Map<string, SubjectPackageStanding>();
  if (subjectIds.length === 0) return out;
  const rows = await db.$queryRaw<Array<{ id: string; included: number | null; balance: number | null; closed: boolean; extras: number }>>`
    SELECT j.id::text AS id,
           (SELECT sum(p.lessons_included)::int FROM chat.subject_package p WHERE p.subject_id = j.id AND p.voided_at IS NULL) AS included,
           chat.subject_balance(j.id) AS balance,
           chat.subject_package_closed(j.id) AS closed,
           chat.subject_extras_left(j.id) AS extras
      FROM chat.learner_subject j WHERE j.id = ANY(${[...subjectIds]}::uuid[])`;
  for (const r of rows) out.set(r.id, standingOf(r.included, r.balance, r.closed === true, r.extras ?? 0));
  return out;
}

export interface BillingPackage {
  subjectId: string | null;
  subjectName: string;
  lessonsIncluded: number | null;
  lessonsUsed: number | null;
  lessonsLeft: number | null;
  state: 'open' | 'closed' | 'none';
}

/** The ADDED subjects' packages of these students, for `/me/billing`'s optional `packages[]` (primary row added by the caller). */
export async function addedSubjectPackages(db: Db, learnerIds: readonly string[]): Promise<Map<string, BillingPackage[]>> {
  const out = new Map<string, BillingPackage[]>();
  if (learnerIds.length === 0) return out;
  const subjects = await db.$queryRaw<Array<{ id: string; learner_id: string; name: string }>>`
    SELECT j.id::text AS id, j.learner_id::text AS learner_id, c.name
      FROM chat.learner_subject j JOIN chat.course c ON c.id = j.course_id
     WHERE j.learner_id = ANY(${[...learnerIds]}::uuid[]) AND j.ended_at IS NULL
     ORDER BY j.created_at, j.id`;
  const standings = await subjectStandings(db, subjects.map((s) => s.id));
  for (const s of subjects) {
    const st = standings.get(s.id) ?? standingOf(null, null, false, 0);
    const list = out.get(s.learner_id) ?? [];
    list.push({ subjectId: s.id, subjectName: s.name, lessonsIncluded: st.included, lessonsUsed: st.used, lessonsLeft: st.left, state: st.state });
    out.set(s.learner_id, list);
  }
  return out;
}
