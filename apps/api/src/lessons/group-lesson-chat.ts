import type { Prisma } from '@prisma/client';
import type { Actor } from '../platform/types';
import type { CardLanguage } from './lesson-card';

/** What a group's chat needs to know about a group lesson (never a student). */
export interface GroupLessonRef {
  id: string;
  groupId: string;
  organizationId: string;
  teacherId: string;
}

/**
 * PD-94: where the cards of a group lesson go -- the group's own chat (conversation type class_group). The chat itself is
 * another part of the feature; this is the seam. Until it is wired, NoGroupLessonChat posts nothing (the record stands and
 * every screen reads it from the lesson). TODO(lead): bind GROUP_LESSON_CHAT to the class_group chat service.
 */
export interface GroupLessonChat {
  /** The ONE report card of the lesson, to all the group's parents. Never carries prices, absences or private notes. */
  postReport(tx: Prisma.TransactionClient, lesson: GroupLessonRef, recorder: Actor | null, payload: Record<string, unknown>, lang: CardLanguage): Promise<string | null>;
  /** Any other lesson card (postponed, cancelled, substitute...). */
  postCard(tx: Prisma.TransactionClient, lesson: GroupLessonRef, recorder: Actor | null, kind: string, payload: Record<string, unknown>, lang: CardLanguage, idempotencyKey?: string): Promise<string | null>;
}

export const GROUP_LESSON_CHAT = Symbol('GROUP_LESSON_CHAT');

export class NoGroupLessonChat implements GroupLessonChat {
  async postReport(): Promise<string | null> {
    return null;
  }
  async postCard(): Promise<string | null> {
    return null;
  }
}
