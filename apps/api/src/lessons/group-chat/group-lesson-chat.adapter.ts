import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Prisma } from '@prisma/client';
import type { Actor } from '../../platform/types';
import type { CardLanguage } from '../lesson-card';
import type { GroupLessonChat, GroupLessonRef } from '../group-lesson-chat';
import { LessonGroupChatService } from './lesson-group-chat.service';

/**
 * Binds the lesson service's GROUP_LESSON_CHAT seam to the class_group chat. The chat service itself needs the lesson service
 * (to post cards), so it is resolved lazily on first use instead of injected: no circular dependency.
 */
@Injectable()
export class ClassGroupLessonChat implements GroupLessonChat {
  constructor(private readonly moduleRef: ModuleRef) {}

  private get chat(): LessonGroupChatService {
    return this.moduleRef.get(LessonGroupChatService, { strict: false });
  }

  postReport(tx: Prisma.TransactionClient, lesson: GroupLessonRef, recorder: Actor | null, payload: Record<string, unknown>, lang: CardLanguage): Promise<string | null> {
    return this.chat.postReport(tx, { id: lesson.id, groupId: lesson.groupId }, { recorder, payload, lang });
  }

  postCard(tx: Prisma.TransactionClient, lesson: GroupLessonRef, recorder: Actor | null, kind: string, payload: Record<string, unknown>, lang: CardLanguage, idempotencyKey?: string): Promise<string | null> {
    return this.chat.postCard(tx, { id: lesson.id, groupId: lesson.groupId }, kind, { recorder, payload, lang, ...(idempotencyKey ? { idempotencyKey } : {}) });
  }
}
