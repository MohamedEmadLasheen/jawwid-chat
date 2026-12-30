import type { Prisma } from '@prisma/client';

/**
 * PD-97 (registration): a subject registered with the student's OWN teacher shares the student's chat (case B). At registration
 * that chat usually does not exist yet (the family group is opened later by the supervisor), so the subject is saved with no
 * chat and is joined to it the moment the student's group is created or the student joins one. Only a subject with no chat
 * and the student's own teacher is ever linked; a subject that has its own chat (case A) is never touched.
 */
export async function linkPendingSharedSubjects(
  db: Pick<Prisma.TransactionClient, '$executeRaw'>,
  learnerIds: readonly string[],
  conversationId: string,
): Promise<number> {
  if (learnerIds.length === 0) return 0;
  return db.$executeRaw`
    UPDATE chat.learner_subject j
       SET conversation_id = ${conversationId}::uuid
      FROM chat.learner l
     WHERE j.learner_id = l.id AND j.learner_id = ANY(${[...learnerIds]}::uuid[])
       AND j.conversation_id IS NULL AND j.ended_at IS NULL AND j.teacher_id = l.teacher_id`;
}
