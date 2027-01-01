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

export interface ChatSubjectRow {
  id: string;
  type: string;
  learnerId: string | null;
  subjectId?: string | null;
}

/**
 * The subject name shown on a student's group chat in the chat list. Only a chat of a student that has added subjects gets one,
 * and the PRIMARY subject's chat gets it too (its own course, plus the added subjects that share that chat, case B), so the chats
 * of one student can be told apart. A student with one subject: no tag, the payload is unchanged.
 */
export function chatSubjectTag(
  tags: SubjectTags,
  row: ChatSubjectRow,
  sharedNames: ReadonlyArray<string> = [],
): SubjectTag | null {
  if (row.type !== 'student_group') return null;
  const own = subjectPart(tags, row.learnerId, row.subjectId ?? null).subject;
  if (!own) return null;
  if (row.subjectId || sharedNames.length === 0) return own;
  return { id: null, name: [own.name, ...sharedNames].filter((n) => n).join(' · ') };
}

/** One query for the tags of a page of chats; chats of students with a single subject are absent from the result. */
export async function loadChatSubjectTags(
  db: Pick<PrismaService, '$queryRaw'>,
  rows: ReadonlyArray<ChatSubjectRow>,
): Promise<Map<string, SubjectTag>> {
  const out = new Map<string, SubjectTag>();
  const groups = rows.filter((r) => r.type === 'student_group' && r.learnerId);
  if (groups.length === 0) return out;
  const tags = await loadSubjectTags(db, groups.map((r) => r.learnerId));
  if (tags.primary.size === 0) return out;
  const ids = groups.filter((r) => !r.subjectId && tags.primary.has(r.learnerId as string)).map((r) => r.id);
  const shared = new Map<string, string[]>();
  if (ids.length > 0) {
    const rowsShared = await db.$queryRaw<Array<{ conversation_id: string; name: string }>>`
      SELECT j.conversation_id::text AS conversation_id, c.name AS name
        FROM chat.learner_subject j
        JOIN chat.course c ON c.id = j.course_id
       WHERE j.conversation_id = ANY(${ids}::uuid[])
       ORDER BY j.created_at`;
    for (const r of rowsShared) shared.set(r.conversation_id, [...(shared.get(r.conversation_id) ?? []), r.name]);
  }
  for (const r of groups) {
    const tag = chatSubjectTag(tags, r, shared.get(r.id) ?? []);
    if (tag) out.set(r.id, tag);
  }
  return out;
}
