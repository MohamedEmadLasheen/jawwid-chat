import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { MediaUrlSigner } from '../../platform/media-url';
import { PrismaService } from '../../platform/prisma.service';
import { AuthorizationService } from '../../platform/authorization.service';
import { CommError, CommErrorCode } from '../../platform/errors';
import { OBJECT_STORAGE } from '../../platform/tokens';
import type { ObjectStorage, UploadAuthorization } from './object-storage';
import { ConversationService } from '../conversations/conversation.service';
import {
  assertObjectKeyBelongsToConversation,
  buildObjectKey,
  conversationPrefix,
  objectKeyBelongsToConversation,
} from './object-key';
import { Visibility } from '../contracts/vocab';

/** Configurable limits. Read from env so ops can tune without a deploy. */
const MAX_BYTES: Record<string, number> = {
  image: Number(process.env.ATTACHMENT_MAX_BYTES_IMAGE ?? 10 * 1024 * 1024),
  video: Number(process.env.ATTACHMENT_MAX_BYTES_VIDEO ?? 100 * 1024 * 1024),
  voice: Number(process.env.ATTACHMENT_MAX_BYTES_VOICE ?? 16 * 1024 * 1024),
  file: Number(process.env.ATTACHMENT_MAX_BYTES_FILE ?? 25 * 1024 * 1024),
};

/**
 * Voice notes are the one kind whose duration is meaningful to the UI: it is
 * rendered before a byte is fetched. It is also entirely client-asserted, so it
 * is bounded here rather than trusted.
 */
const MAX_VOICE_DURATION_MS = Number(process.env.ATTACHMENT_MAX_VOICE_DURATION_MS ?? 10 * 60 * 1000);

const ALLOWED_MIME: Record<string, RegExp> = {
  image: /^image\/(jpeg|png|webp|heic|gif)$/,
  video: /^video\/(mp4|quicktime|webm)$/,
  voice: /^audio\/(mpeg|mp4|aac|ogg|webm|wav)$/,
  file: /^application\/(pdf|zip|msword|vnd\..+)$|^text\/plain$/,
};

@Injectable()
export class AttachmentService {
  private readonly logger = new Logger(AttachmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly conversations: ConversationService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    // RT-037. Optional so the many direct constructions in tests stay valid;
    // the default derives its key from JWT_ACCESS_SECRET.
    @Optional() private readonly mediaUrls: MediaUrlSigner = new MediaUrlSigner(),
  ) {}

  /**
   * Upload authorization is granted only to an actor who may write to the
   * thread, so an object key can never be minted for a conversation the caller
   * has no access to.
   *
   * SEND AUTHORITY, NOT READ AUTHORITY. This gate used to be `canRead`, which
   * admits anyone who may *open* the thread -- a member of an archived
   * conversation, a silenced member, a contact whose can_message is false. Those
   * actors cannot post the resulting message, but with a working
   * `PUT /storage/:objectKey` they could still write bytes into storage, over
   * and over, for a message that would never exist. The gate is the same
   * `canSend` the send path uses, evaluated over the same facts, so there is one
   * source of truth for who may write to a conversation rather than a second
   * authorization model owned by attachments.
   *
   * `MessageService.send` still re-runs `canSend` with the real visibility and
   * re-validates every attachment, so this is a gate on spending storage, never
   * a substitute for the decision made at send time.
   */
  async authorizeUpload(params: {
    conversationId: string;
    actorId: string;
    kind: string;
    mimeType: string;
    byteSize: number;
    /** The visibility the attachment is destined for. Staff may write internal
     *  notes off duty, so an upload for one must be judged as an internal send.
     *  A contact or teacher asking for INTERNAL is denied by canSend, exactly as
     *  their message would be. */
    visibility?: string;
  }): Promise<UploadAuthorization> {
    const conv = await this.assertMaySend(params.conversationId, params.actorId, params.visibility);

    this.validate(params.kind, params.mimeType, params.byteSize);

    return this.storage.authorizeUpload({
      prefix: conversationPrefix(conv.id),
      mimeType: params.mimeType,
      byteSize: params.byteSize,
    });
  }

  /** The send gate of `authorizeUpload`, on its own: may this actor post in this conversation now? Returns the conversation. */
  async assertMaySend(conversationId: string, actorId: string, visibility?: string) {
    const params = { conversationId, actorId, visibility };
    const now = new Date();
    const actor = await this.conversations.requireActor(params.actorId);
    const conv = await this.conversations.requireConversation(params.conversationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);

    // The same inputs MessageService.send gathers. canSend derives owner and
    // coverage from these; none of them is taken from the request.
    const family = conv.familyId
      ? await this.prisma.family.findUnique({
          where: { id: conv.familyId },
          select: { ownerId: true },
        })
      : null;
    const members = await this.prisma.conversationMember.findMany({
      where: { conversationId: conv.id, leftAt: null },
    });

    const decision = await this.authz.canSend(
      actor,
      conv,
      membership,
      { visibility: params.visibility ?? Visibility.CUSTOMER },
      now,
      family?.ownerId ?? null,
      members.map((m) => m.actorKind),
      await this.conversations.liveMembersOf(conv.id),
    );
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);
    return conv;
  }

  validate(kind: string, mimeType: string, byteSize: number, durationMs?: number | null): void {
    // A missing, NaN or non-integer size would slip past `<= 0 || > max` (both false) and lift the cap.
    if (typeof byteSize !== 'number' || !Number.isInteger(byteSize)) {
      throw new CommError(CommErrorCode.VALIDATION, 'byteSize must be a whole number of bytes', 400);
    }
    const key = kind as string;
    const max = MAX_BYTES[key];
    const allowed = ALLOWED_MIME[key];
    if (!max || !allowed) {
      throw new CommError(
        CommErrorCode.ATTACHMENT_TYPE_NOT_ALLOWED,
        `${kind} cannot carry an attachment`,
        400,
      );
    }
    if (!allowed.test(mimeType)) {
      throw new CommError(
        CommErrorCode.ATTACHMENT_TYPE_NOT_ALLOWED,
        `mime type ${mimeType} is not allowed for ${kind}`,
        400,
      );
    }
    if (byteSize <= 0 || byteSize > max) {
      throw new CommError(
        CommErrorCode.ATTACHMENT_TOO_LARGE,
        `attachment exceeds the ${max} byte limit for ${kind}`,
        400,
      );
    }
    this.validateDuration(kind, durationMs);
  }

  /**
   * A duration is a display value the client asserts, and the server never
   * decodes the audio to check it. Bounding it stops a sender from writing a
   * negative, non-finite or absurd length that every recipient's player then
   * has to render.
   */
  private validateDuration(kind: string, durationMs?: number | null): void {
    if (durationMs === undefined || durationMs === null) return;
    const invalid =
      !Number.isFinite(durationMs) ||
      !Number.isInteger(durationMs) ||
      durationMs < 0 ||
      (kind === 'voice' && durationMs > MAX_VOICE_DURATION_MS);
    if (invalid) {
      throw new CommError(
        CommErrorCode.ATTACHMENT_TYPE_NOT_ALLOWED,
        `durationMs ${durationMs} is not a valid duration for ${kind}`,
        400,
      );
    }
  }

  /** Signed URLs are minted per read and expire; they are never stored. */
  /**
   * Mint short-lived read URLs for the attachments of [messageIds].
   *
   * ## This is the access-control decision, not a formatting step
   *
   * The bucket is private, so the signed URL IS the capability to read the
   * object. Callers have already decided that the actor may see these
   * MESSAGES -- `visibilityFilter` for the list path, `canRead` for a single
   * message, `messages.moderate` for the approval queue. What none of them
   * established is that each attachment's object key belongs to the
   * conversation the message is in, because the key arrives from the client on
   * send and is stored verbatim.
   *
   * Without the check below, that gap is an authorization bypass: a member of
   * conversation B sends a message in B carrying conversation A's object key,
   * is trivially authorized to read their own message, and receives a signed
   * URL for A's object. `object_key` is `unique` in the schema, which blocks
   * re-using a key that is ALREADY attached somewhere -- but that is a
   * collision constraint, not an access-control one, it surfaces as a 500, and
   * `thumbnail_object_key` has no constraint at all, so the same attack goes
   * straight through the thumbnail field.
   *
   * So the conversation id is read from the message row -- server state, never
   * the request -- and any key outside its namespace is not signed. A key that
   * cannot be attributed to its own conversation yields no URL rather than an
   * error, because this path is also the READ path for perfectly ordinary
   * messages: one bad row must not make a conversation unreadable.
   */
  async signUrlsForMessages(
    messageIds: string[],
    // RT-037: the URL is bound to the actor who is being shown it, and the
    // media route re-checks that actor's access on every request.
    actorId: string,
  ): Promise<Map<string, { url: string; thumbnailUrl: string | null }>> {
    const out = new Map<string, { url: string; thumbnailUrl: string | null }>();
    if (messageIds.length === 0) return out;

    const attachments = await this.prisma.messageAttachment.findMany({
      where: { messageId: { in: messageIds } },
      // The authoritative relationship: attachment -> message -> conversation.
      include: { message: { select: { conversationId: true } } },
    });

    const ttl = Number(process.env.STORAGE_SIGNED_URL_TTL_SECONDS ?? 300);

    for (const a of attachments) {
      const conversationId = a.message?.conversationId ?? '';

      if (!objectKeyBelongsToConversation(conversationId, a.objectKey)) {
        this.logger.warn(
          `refusing to sign attachment ${a.id}: its object key is outside ` +
            `conversation ${conversationId || '(none)'}`,
        );
        continue;
      }

      const thumbnail = a.thumbnailObjectKey;
      // Checked separately and to the same standard. It is the unconstrained
      // half of the row, so it is the half an attacker reaches for.
      const thumbnailAllowed =
        thumbnail !== null &&
        thumbnail !== undefined &&
        objectKeyBelongsToConversation(conversationId, thumbnail);

      if (thumbnail && !thumbnailAllowed) {
        this.logger.warn(
          `refusing to sign the thumbnail of attachment ${a.id}: its object ` +
            `key is outside conversation ${conversationId || '(none)'}`,
        );
      }

      // RT-037: links to the media route, never presigned storage URLs.
      out.set(a.id, {
        url: this.mediaUrls.url('attachments', a.id, 'o', actorId, ttl),
        thumbnailUrl: thumbnailAllowed ? this.mediaUrls.url('attachments', a.id, 't', actorId, ttl) : null,
      });
    }
    return out;
  }

  /**
   * Refuse attachments that do not belong to the conversation being posted to.
   *
   * Defence in depth ahead of the signing check above, and the reason a caller
   * gets a clean 403 rather than a unique-constraint 500: a foreign key never
   * reaches the database at all.
   */
  assertAttachmentsBelongTo(
    conversationId: string,
    attachments: ReadonlyArray<{ objectKey: string; thumbnailObjectKey?: string | null }>,
  ): void {
    for (const a of attachments) {
      assertObjectKeyBelongsToConversation(conversationId, a.objectKey);
      if (a.thumbnailObjectKey) {
        assertObjectKeyBelongsToConversation(conversationId, a.thumbnailObjectKey);
      }
    }
  }

  /**
   * PARENT-023: every attachment's object is in storage, at the size and type
   * the sender declares -- the ones its upload was authorized for (the signed
   * PUT binds both, so a mismatch is a different object, or none). Called on
   * the send path after the key is known to belong to the conversation, so a
   * message can never point at an object that was never uploaded.
   *
   * One small ranged read per attachment (1 byte); a thumbnail must exist too.
   */
  async assertUploaded(
    attachments: ReadonlyArray<{ objectKey: string; mimeType: string; byteSize: number; thumbnailObjectKey?: string | null }>,
  ): Promise<void> {
    for (const a of attachments) {
      const stored = await this.storage.readHead(a.objectKey, 1);
      if (!stored) throw notUploaded('the attachment was not uploaded; upload it, then send');
      if (stored.byteSize !== a.byteSize) {
        throw notUploaded(`the uploaded attachment is ${stored.byteSize} bytes, not the ${a.byteSize} declared`);
      }
      const storedType = stored.contentType?.split(';')[0].trim().toLowerCase() ?? null;
      if (storedType && storedType !== a.mimeType.toLowerCase()) {
        throw notUploaded(`the uploaded attachment is ${storedType}, not the ${a.mimeType} declared`);
      }
      if (a.thumbnailObjectKey && !(await this.storage.readHead(a.thumbnailObjectKey, 1))) {
        throw notUploaded('the attachment\'s thumbnail was not uploaded');
      }
    }
  }

  /**
   * Forwarding media: COPY each stored object into the destination
   * conversation's namespace (`conversations/<target>/<uuid>`), so the copy is
   * governed by the destination's own access rules and the source keeps its
   * own. Never shares a key across conversations. Returns the attachment
   * inputs for the new message; on any failure the copies made so far are
   * removed. A store that cannot copy refuses media forwards outright.
   */
  async copyForForward(
    rows: ReadonlyArray<{
      kind: string;
      objectKey: string;
      mimeType: string;
      byteSize: number;
      checksumSha256: string | null;
      originalName: string | null;
      durationMs: number | null;
      width: number | null;
      height: number | null;
    }>,
    targetConversationId: string,
  ): Promise<Array<{
    kind: string;
    objectKey: string;
    mimeType: string;
    byteSize: number;
    checksumSha256: string | null;
    originalName: string | null;
    durationMs: number | null;
    width: number | null;
    height: number | null;
  }>> {
    if (rows.length === 0) return [];
    if (!this.storage.copy) {
      throw new CommError(CommErrorCode.MESSAGE_NOT_FORWARDABLE, 'this deployment cannot forward media', 403);
    }
    const made: string[] = [];
    try {
      const out = [];
      for (const r of rows) {
        const key = buildObjectKey(conversationPrefix(targetConversationId));
        if (!(await this.storage.copy(r.objectKey, key))) {
          throw new CommError(CommErrorCode.MESSAGE_NOT_FORWARDABLE, 'an attachment of that message is no longer stored', 403);
        }
        made.push(key);
        out.push({ ...r, objectKey: key });
      }
      return out;
    } catch (error) {
      await this.discardCopies(made);
      throw error;
    }
  }

  /** Remove objects copied for a forward that did not go through. */
  async discardCopies(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.storage.delete(key);
      } catch {
        /* best effort: an unreferenced object is swept, never served */
      }
    }
  }
}

function notUploaded(message: string): CommError {
  return new CommError(CommErrorCode.ATTACHMENT_NOT_UPLOADED, message, 409);
}
