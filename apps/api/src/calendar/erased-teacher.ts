import { Prisma } from '@prisma/client';

/**
 * A teacher whose account was deleted ("Deleted user", chat.erase_account: the login's subject becomes `erased:<id>`) is not on the
 * schedule at all: no row, no hours, no count, no picker entry (owner, 2026-12-21). Their lessons and records stay in the database
 * (nothing is deleted here); what is still attached is listed in the pull request for a supervisor to reassign.
 *
 * `chat.calendar_capacity` lists a teacher who LEFT today for the rest of that day (`left_at > start of window`), which is why
 * a teacher deleted in the morning still showed all day. The rule lives here, once, and every schedule read uses it.
 */
const ERASED_PREFIX = 'erased:';

/** SQL: true for a teacher id (column expression) whose login was deleted. */
export function teacherIsErased(teacherId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`EXISTS (SELECT 1 FROM chat.teacher et JOIN chat.account ea ON ea.id = et.account_id
                             WHERE et.id = ${teacherId} AND ea.subject LIKE ${ERASED_PREFIX + '%'})`;
}

/** Prisma `where` fragment for chat.teacher: not a deleted account. A teacher with no login at all stays. */
export const teacherNotErased = { NOT: { account: { is: { subject: { startsWith: ERASED_PREFIX } } } } } as const;
