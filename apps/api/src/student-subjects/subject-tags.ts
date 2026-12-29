import type { PrismaService } from '../platform/prisma.service';

/**
 * PD-97: which subject a lesson / time / report belongs to, shown ONLY for a student who has added subjects (so every payload of
 * a student with one subject is byte-identical to before). The primary subject has `id: null` and the name of the student's own
 * course; an added subject has its id and its course's name.
 */
export interface SubjectTag {
  id: string | null;
  name: string;
}

export interface SubjectTags {
  /** The primary subject's tag, per student that has at least one added subject. */
  primary: Map<string, SubjectTag>;
  /** An added subject's tag by its id. */
  added: Map<string, SubjectTag>;
}

type Db = Pick<PrismaService, '$queryRaw'>;

/** The tags of these students; empty maps for a student with no added subject. */
export async function loadSubjectTags(db: Db, learnerIds: ReadonlyArray<string | null | undefined>): Promise<SubjectTags> {
  const ids = [...new Set(learnerIds.filter((x): x is string => typeof x === 'string'))];
  const out: SubjectTags = { primary: new Map(), added: new Map() };
  if (ids.length === 0) return out;
  const rows = await db.$queryRaw<Array<{ learner_id: string; subject_id: string; name: string; primary_name: string | null }>>`
    SELECT j.learner_id::text AS learner_id, j.id::text AS subject_id, c.name AS name, pc.name AS primary_name
      FROM chat.learner_subject j
      JOIN chat.course c ON c.id = j.course_id
      LEFT JOIN chat.learner_enrollment e ON e.learner_id = j.learner_id
      LEFT JOIN chat.course pc ON pc.id = e.course_id
     WHERE j.learner_id = ANY(${ids}::uuid[])`;
  for (const r of rows) {
    out.added.set(r.subject_id, { id: r.subject_id, name: r.name });
    out.primary.set(r.learner_id, { id: null, name: r.primary_name ?? '' });
  }
  return out;
}

/** `{ subject }` for a row of a student with added subjects, else `{}` (nothing is added to an old student's payload). */
export function subjectPart(tags: SubjectTags, learnerId: string | null | undefined, subjectId: string | null | undefined): { subject?: SubjectTag } {
  if (!learnerId || !tags.primary.has(learnerId)) return {};
  if (subjectId) {
    const t = tags.added.get(subjectId);
    return t ? { subject: t } : {};
  }
  return { subject: tags.primary.get(learnerId) as SubjectTag };
}
