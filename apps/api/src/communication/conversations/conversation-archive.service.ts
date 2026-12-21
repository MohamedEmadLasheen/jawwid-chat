import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { AuthorizationService } from '../../platform/authorization.service';
import { CommError, CommErrorCode } from '../../platform/errors';
import { ActorKind } from '../contracts/vocab';
import { AUDIT_SERVICE, OBJECT_STORAGE } from '../../platform/tokens';
import type { AuditService } from '../../platform/audit.service';
import type { ObjectStorage } from '../attachments/object-storage';
import { ConversationService } from './conversation.service';
import { archiveKinds, mayDeleteArchived, type ArchiveKind } from './conversation-archive';

/**
 * Records about the academy that point AT a conversation or one of its messages. A chat holding any of them is not deleted: the
 * record would lose its evidence (a certificate, a leave request, a lesson report, a supervision entry, a content report, an
 * enrolment). The owner removes those through their own screens first.
 */
const RECORD_BLOCKERS: ReadonlyArray<{ table: string; hit: (id: string) => Prisma.Sql }> = [
  { table: 'appreciation_certificate', hit: (id) => Prisma.sql`SELECT 1 FROM chat.appreciation_certificate x WHERE x.conversation_id = ${id}::uuid OR x.request_message_id IN (SELECT id FROM chat.message WHERE conversation_id = ${id}::uuid) OR x.sent_message_id IN (SELECT id FROM chat.message WHERE conversation_id = ${id}::uuid)` },
  { table: 'certificate_story_consent', hit: (id) => Prisma.sql`SELECT 1 FROM chat.certificate_story_consent x WHERE x.evidence_message_id IN (SELECT id FROM chat.message WHERE conversation_id = ${id}::uuid)` },
  { table: 'content_report', hit: (id) => Prisma.sql`SELECT 1 FROM chat.content_report x WHERE x.conversation_id = ${id}::uuid OR x.message_id IN (SELECT id FROM chat.message WHERE conversation_id = ${id}::uuid)` },
  { table: 'lesson_report', hit: (id) => Prisma.sql`SELECT 1 FROM chat.lesson_report x WHERE x.message_id IN (SELECT id FROM chat.message WHERE conversation_id = ${id}::uuid)` },
  { table: 'student_enrolment', hit: (id) => Prisma.sql`SELECT 1 FROM chat.student_enrolment x WHERE x.group_conversation_id = ${id}::uuid` },
  { table: 'teacher_leave_request', hit: (id) => Prisma.sql`SELECT 1 FROM chat.teacher_leave_request x WHERE x.request_message_id IN (SELECT id FROM chat.message WHERE conversation_id = ${id}::uuid)` },
  { table: 'teacher_supervision_entry', hit: (id) => Prisma.sql`SELECT 1 FROM chat.teacher_supervision_entry x WHERE x.conversation_id = ${id}::uuid OR x.source_message_id IN (SELECT id FROM chat.message WHERE conversation_id = ${id}::uuid)` },
];

export interface ArchiveDeleteResult {
  deleted: true;
  conversationId: string;
  kind: ArchiveKind;
  messages: number;
  media: number;
}

/**
 * Permanent deletion of an ARCHIVED conversation (owner, 2026-12-21). Only the super admin and the department managers, only a
 * conversation the archive rule currently holds (dead or idle), only one they can already reach. Never a chat in the main list.
 * The rule is re-read under a row lock inside the transaction, so a message that arrives meanwhile (an idle chat coming back)
 * stops the deletion. Removes the conversation with its messages, members and media; keeps an audit row without any text.
 */
@Injectable()
export class ConversationArchiveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly conversations: ConversationService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async deletePermanently(actorId: string, conversationId: string, confirm: unknown): Promise<ArchiveDeleteResult> {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !mayDeleteArchived(actor.staffRole)) {
      throw new CommError(CommErrorCode.ARCHIVE_DELETE_FORBIDDEN, 'only the super admin and department managers may delete an archived conversation', 403);
    }
    if (confirm !== true) throw new CommError(CommErrorCode.VALIDATION, 'confirmation is required: this cannot be undone', 400);
    const conv = await this.conversations.requireConversation(conversationId);
    // Reach: the conversation must be one this person can already see. Otherwise it does not exist for them.
    const reachable = await this.authz.visibleConversationIds(actor, new Date());
    if (conv.organizationId !== actor.organizationId || !reachable.includes(conv.id)) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 403);
    }

    const keys: string[] = [];
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM chat.conversation WHERE id = ${conv.id}::uuid FOR UPDATE`;
      const kind = (await archiveKinds(tx, [conv.id])).get(conv.id);
      if (!kind) throw new CommError(CommErrorCode.CONVERSATION_NOT_ARCHIVED, 'only an archived conversation can be deleted', 409);

      for (const b of RECORD_BLOCKERS) {
        const hit = await tx.$queryRaw<unknown[]>(Prisma.sql`${b.hit(conv.id)} LIMIT 1`);
        if (hit.length > 0) {
          throw new CommError(CommErrorCode.ARCHIVE_DELETE_BLOCKED, `this conversation holds a record (${b.table}) that must be handled first`, 409);
        }
      }

      const media = await tx.$queryRaw<Array<{ object_key: string; thumbnail_object_key: string | null }>>`
        SELECT a.object_key, a.thumbnail_object_key FROM chat.message_attachment a
          JOIN chat.message m ON m.id = a.message_id WHERE m.conversation_id = ${conv.id}::uuid`;
      for (const a of media) {
        keys.push(a.object_key);
        if (a.thumbnail_object_key) keys.push(a.thumbnail_object_key);
      }
      if (conv.avatarObjectKey) keys.push(conv.avatarObjectKey);
      const messages = await tx.message.count({ where: { conversationId: conv.id } });

      // Chat-only rows that point at the conversation or its messages and carry nothing the academy keeps.
      await tx.$executeRaw`DELETE FROM chat.message_mention WHERE conversation_id = ${conv.id}::uuid`;
      await tx.$executeRaw`DELETE FROM chat.scheduled_call WHERE conversation_id = ${conv.id}::uuid`;
      await tx.$executeRaw`DELETE FROM chat.scheduled_message WHERE conversation_id = ${conv.id}::uuid`;
      await tx.$executeRaw`DELETE FROM chat.message_card WHERE message_id IN (SELECT id FROM chat.message WHERE conversation_id = ${conv.id}::uuid)`;
      await tx.$executeRaw`DELETE FROM chat.conversation_seat WHERE member_id IN (SELECT id FROM chat.conversation_member WHERE conversation_id = ${conv.id}::uuid)`;
      await tx.conversation.delete({ where: { id: conv.id } });

      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'conversation.deleted_from_archive',
        entity: 'conversation',
        entityId: conv.id,
        before: { type: conv.type, archive: kind, messages, media: media.length },
        reason: 'deleted permanently from the archive',
      });
      return { deleted: true as const, conversationId: conv.id, kind, messages, media: media.length };
    });

    // After the commit: a stored file that fails to go is retried by the storage sweep, never a reason to undo the deletion.
    for (const key of keys) await this.storage.delete(key).catch(() => undefined);
    return result;
  }
}
