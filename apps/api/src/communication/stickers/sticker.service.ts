import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MediaUrlSigner } from '../../platform/media-url';
import { PrismaService } from '../../platform/prisma.service';
import { CommError, CommErrorCode } from '../../platform/errors';
import { OBJECT_STORAGE } from '../../platform/tokens';
import type { ObjectStorage } from '../attachments/object-storage';
import { buildObjectKey, conversationPrefix } from '../attachments/object-key';
import { assertSafeObjectKey } from '../attachments/object-key';
import { isMoneySticker, libraryStickerAllowed, type StickerRole } from './sticker-roles';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMp4, StickerVideoProcessor, VIDEO_MAX_BYTES, VIDEO_MIME } from './sticker-video';

/** PD-90 limits. A sticker a person makes is a 512x512 transparent WebP of at most 100 KB; its words at most 120 characters. */
export const STICKER_MAX_BYTES = 100 * 1024;
/** A library file (the animated ones are larger) may be up to 500 KB. Only the importer uses it; made stickers stay at STICKER_MAX_BYTES. */
export const STICKER_LIBRARY_MAX_BYTES = 500 * 1024;
export const STICKER_MAX_EDGE = 1024;
export const STICKER_MAX_TEXT = 120;
const MOST_USED_LIMIT = 30;
const FAVOURITES_LIMIT = 200;
const MINE_LIMIT = 300;
const STICKER_URL_BUCKET_SECONDS = 3600;

export interface StickerItemDto {
  id: string;
  kind: 'library' | 'user';
  /** Library only: the id without its boy/girl suffix, so the two versions sit side by side. */
  group: string | null;
  version: 'boy' | 'girl' | 'both' | null;
  text: string | null;
  /** A small preview (the thumbnail when there is one), at a link that stays the same for an hour so the app's cache holds it. */
  thumbUrl: string;
  /** The full 512 picture. */
  url: string;
  width: number | null;
  height: number | null;
  favourite: boolean;
  /** PD-90 PR 4: a made sticker may carry a short recording; it is silent until tapped. Null for the library. */
  sound: { durationMs: number | null } | null;
  /**
   * PD-90 PR 5: a made sticker may be a short clip (MP4, at most 6 s, square). `url` stays its still picture (the poster), so a
   * client that does not know clips shows a still sticker. The clip plays by itself, looping and MUTED; the sound is a tap away,
   * and only when `hasAudio`. Null for stills and the library.
   */
  video: { url: string; durationMs: number; hasAudio: boolean; byteSize: number } | null;
}

export interface StickerHomeDto {
  enabled: boolean;
  favourites: StickerItemDto[];
  mostUsed: StickerItemDto[];
  mine: StickerItemDto[];
  sections: Array<{ id: string; slug: string; nameAr: string; count: number }>;
  /** Ready shapes for words-only stickers. Empty until the artwork is imported; the app then uses its two plain ones. */
  shapes: StickerShapeDto[];
}

export interface StickerShapeDto {
  id: string;
  key: string;
  nameAr: string | null;
  url: string;
  /** Where the words go, as fractions of the picture. */
  textArea: { x: number; y: number; w: number; h: number };
  textColor: string;
}

/** What the send path holds while it works, so a refused send leaves nothing behind. */
export interface StickerScratch {
  /** Copies made into the conversation's namespace for this send. */
  copies: string[];
  /** A sticker row (and its object) made for this send by create-your-own. */
  created: { id: string; objectKey: string; soundObjectKey: string | null; videoObjectKey: string | null; videoHasAudio: boolean | null } | null;
  /** The message was committed: nothing here may be removed any more. */
  done: boolean;
}

export const newScratch = (): StickerScratch => ({ copies: [], created: null, done: false });

type StickerRow = {
  id: string;
  kind: string;
  libraryKey: string | null;
  version: string | null;
  text: string | null;
  objectKey: string;
  thumbObjectKey: string | null;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  soundObjectKey: string | null;
  soundMimeType: string | null;
  soundByteSize: number | null;
  soundDurationMs: number | null;
  videoObjectKey: string | null;
  videoMimeType: string | null;
  videoByteSize: number | null;
  videoDurationMs: number | null;
  videoHasAudio: boolean | null;
};

/**
 * `18-f` and `18-b` are the girl and boy versions of `18`. An animated one adds `-a` (`18-a`, `18-b-a`, `18-f-a`) and pairs the
 * same way, in its own group (`18-a`): still and animated never merge into one group.
 */
export function stickerGroup(libraryKey: string | null): string | null {
  if (!libraryKey) return null;
  if (libraryKey.endsWith('-a')) return `${libraryKey.slice(0, -2).replace(/-(b|f)$/, '')}-a`;
  return libraryKey.replace(/-(b|f)$/, '');
}

/** WebP is a RIFF container: "RIFF" size "WEBP". Nothing else is a sticker, whatever its declared type. */
export function isWebp(head: Buffer): boolean {
  return head.length >= 12 && head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP';
}

@Injectable()
export class StickerService {
  private readonly log = new Logger(StickerService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Optional() private readonly urls: MediaUrlSigner = new MediaUrlSigner(),
    @Optional() private readonly video: StickerVideoProcessor = new StickerVideoProcessor(),
  ) {}

  // ---- the flag ----------------------------------------------------------

  /**
   * `chat.config feature.stickers` = {"actors": [ids]} or {"all": true}. `all: true` opens it to every signed-in account, today's
   * and any created later (the app checks this per request, so a new account needs nothing). Otherwise it is on for the listed
   * actors only; everyone else still SEES stickers others send. Absent or any other value: off.
   */
  async enabled(actorId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<Array<{ on: boolean }>>`
      SELECT (coalesce((value -> 'all') = 'true'::jsonb, false) OR coalesce((value -> 'actors') ? ${actorId}, false)) AS "on" FROM chat.config WHERE key = 'feature.stickers'`;
    return rows[0]?.on === true;
  }

  async assertEnabled(actorId: string): Promise<void> {
    if (!(await this.enabled(actorId))) {
      throw new CommError(CommErrorCode.STICKER_NOT_ENABLED, 'stickers are not available for this account', 403);
    }
  }

  // ---- lists -------------------------------------------------------------

  async home(actorId: string): Promise<StickerHomeDto> {
    if (!(await this.enabled(actorId))) return { enabled: false, favourites: [], mostUsed: [], mine: [], sections: [], shapes: [] };
    const favRows = await this.prisma.stickerFavourite.findMany({ where: { actorId }, orderBy: { createdAt: 'desc' }, take: FAVOURITES_LIMIT });
    const favIds = new Set(favRows.map((f) => f.stickerId));
    const usedRows = await this.prisma.stickerUsage.findMany({
      where: { actorId },
      orderBy: [{ useCount: 'desc' }, { lastUsedAt: 'desc' }],
      take: MOST_USED_LIMIT * 2,
    });
    const mineRows = await this.prisma.sticker.findMany({
      where: { kind: 'user', ownerId: actorId, removedAt: null, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      take: MINE_LIMIT,
    });
    const usable = async (ids: string[]) => {
      if (ids.length === 0) return new Map<string, StickerRow>();
      const rows = await this.prisma.sticker.findMany({
        where: {
          id: { in: ids },
          revokedAt: null,
          OR: [{ kind: 'library', active: true }, { kind: 'user', ownerId: actorId, removedAt: null }],
        },
      });
      // A library sticker this kind of account may not use is not shown, even if it was a favourite or most used before.
      const money = await this.moneyCopies(role, rows);
      return new Map(rows.filter((r) => (r.kind !== 'library' || libraryStickerAllowed(role, r.libraryKey)) && !money.has(r.id)).map((r) => [r.id, r]));
    };
    const role = await this.roleOf(actorId);
    const byId = await usable([...new Set([...favRows.map((f) => f.stickerId), ...usedRows.map((u) => u.stickerId)])]);
    const item = (r: StickerRow) => this.toItem(r, actorId, favIds.has(r.id));
    const mineMoney = await this.moneyCopies(role, mineRows);
    const sections = await this.prisma.stickerSection.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } });
    const libraryRows = await this.prisma.sticker.findMany({
      where: { kind: 'library', active: true, revokedAt: null, sectionId: { in: sections.map((s) => s.id) } },
      select: { sectionId: true, libraryKey: true },
    });
    const countOf = new Map<string | null, number>();
    for (const r of libraryRows) if (libraryStickerAllowed(role, r.libraryKey)) countOf.set(r.sectionId, (countOf.get(r.sectionId) ?? 0) + 1);
    return {
      enabled: true,
      favourites: favRows.map((f) => byId.get(f.stickerId)).filter((r): r is StickerRow => !!r).map(item),
      mostUsed: usedRows.map((u) => byId.get(u.stickerId)).filter((r): r is StickerRow => !!r).slice(0, MOST_USED_LIMIT).map(item),
      mine: mineRows.filter((r) => !mineMoney.has(r.id)).map(item),
      // A section with nothing this account may use is hidden.
      sections: sections.filter((s) => (countOf.get(s.id) ?? 0) > 0).map((s) => ({ id: s.id, slug: s.slug, nameAr: s.nameAr, count: countOf.get(s.id) ?? 0 })),
      shapes: (await this.prisma.stickerShape.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } })).map((h) => ({
        id: h.id,
        key: h.shapeKey,
        nameAr: h.nameAr,
        url: this.urls.urlBucketed('stickers', h.id, 'o', actorId, STICKER_URL_BUCKET_SECONDS),
        textArea: { x: Number(h.textX), y: Number(h.textY), w: Number(h.textW), h: Number(h.textH) },
        textColor: h.textColor,
      })),
    };
  }

  /** One section's stickers in their order. Loaded when its tab is opened, so a library of hundreds opens fast. */
  async section(actorId: string, sectionId: string): Promise<{ id: string; nameAr: string; stickers: StickerItemDto[] }> {
    await this.assertEnabled(actorId);
    const section = isUuid(sectionId) ? await this.prisma.stickerSection.findUnique({ where: { id: sectionId } }) : null;
    if (!section || !section.active) throw notFound();
    const role = await this.roleOf(actorId);
    const rows = (
      await this.prisma.sticker.findMany({
        where: { kind: 'library', sectionId, active: true, revokedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { libraryKey: 'asc' }],
      })
    ).filter((r) => libraryStickerAllowed(role, r.libraryKey));
    if (rows.length === 0 && role !== 'staff') throw notFound();
    const fav = new Set(
      (await this.prisma.stickerFavourite.findMany({ where: { actorId, stickerId: { in: rows.map((r) => r.id) } } })).map((f) => f.stickerId),
    );
    return { id: section.id, nameAr: section.nameAr, stickers: rows.map((r) => this.toItem(r, actorId, fav.has(r.id))) };
  }

  // ---- favourites, removal ------------------------------------------------

  async favourite(actorId: string, stickerId: string, on: boolean): Promise<void> {
    await this.assertEnabled(actorId);
    const s = await this.usableFor(actorId, stickerId);
    if (on) {
      await this.prisma.stickerFavourite.upsert({
        where: { actorId_stickerId: { actorId, stickerId: s.id } },
        create: { actorId, stickerId: s.id },
        update: {},
      });
    } else {
      await this.prisma.stickerFavourite.deleteMany({ where: { actorId, stickerId: s.id } });
    }
  }

  /** Remove from My stickers. Messages already sent keep their picture: they hold their own copy. */
  async removeMine(actorId: string, stickerId: string): Promise<void> {
    await this.assertEnabled(actorId);
    const s = isUuid(stickerId) ? await this.prisma.sticker.findUnique({ where: { id: stickerId } }) : null;
    if (!s || s.kind !== 'user' || s.ownerId !== actorId || s.removedAt) throw notFound();
    await this.prisma.sticker.update({ where: { id: s.id }, data: { removedAt: new Date(), updatedAt: new Date() } });
    await this.prisma.stickerFavourite.deleteMany({ where: { stickerId: s.id } });
  }

  // ---- sending -----------------------------------------------------------

  /**
   * Send an existing sticker: validated, then its picture COPIED into the conversation's own namespace, so the sent message
   * is governed by that chat's access rules and by delete like any picture. Returns the attachment for the message and the
   * words on it, which become the message body (and so pass the contact shield, every time).
   */
  async prepareSend(actorId: string, stickerId: string, conversationId: string, scratch: StickerScratch) {
    await this.assertEnabled(actorId);
    const s = await this.usableFor(actorId, stickerId);
    if (!this.storage.copy) throw new CommError(CommErrorCode.STICKER_INVALID, 'this deployment cannot send stickers', 503);
    const key = buildObjectKey(conversationPrefix(conversationId));
    if (!(await this.storage.copy(s.objectKey, key))) throw notFound();
    scratch.copies.push(key);
    const attachments = [
      {
        kind: 'image',
        objectKey: key,
        mimeType: s.mimeType,
        byteSize: s.byteSize,
        checksumSha256: null as string | null,
        originalName: null as string | null,
        durationMs: null as number | null,
        width: s.width,
        height: s.height,
        hasAudio: undefined as boolean | undefined,
      },
    ];
    // Saving keeps the sound, and so does sending it: the recording is copied into this chat beside the picture.
    if (s.soundObjectKey && s.soundMimeType && s.soundByteSize) {
      const soundKey = buildObjectKey(conversationPrefix(conversationId));
      if (!(await this.storage.copy(s.soundObjectKey, soundKey))) throw notFound();
      scratch.copies.push(soundKey);
      attachments.push({ kind: 'voice', objectKey: soundKey, mimeType: s.soundMimeType, byteSize: s.soundByteSize, checksumSha256: null, originalName: null, durationMs: s.soundDurationMs, width: null, height: null, hasAudio: undefined });
    }
    // A clip is copied the same way: into this chat, beside its still picture (which stays the message's picture).
    if (s.videoObjectKey && s.videoMimeType && s.videoByteSize) {
      const videoKey = buildObjectKey(conversationPrefix(conversationId));
      if (!(await this.storage.copy(s.videoObjectKey, videoKey))) throw notFound();
      scratch.copies.push(videoKey);
      attachments.push({ kind: 'video', objectKey: videoKey, mimeType: s.videoMimeType, byteSize: s.videoByteSize, checksumSha256: null, originalName: null, durationMs: s.videoDurationMs, width: 480, height: 480, hasAudio: s.videoHasAudio === true });
    }
    return { stickerId: s.id, body: s.text ?? null, attachments };
  }

  /**
   * Create-your-own: the picture was uploaded like any photo (so it is in this conversation's namespace). Checked as a
   * sticker -- WebP by its bytes, 100 KB, its words short -- then saved to the maker's My stickers as an own copy, and
   * the sticker row is what the message points at.
   */
  async prepareCreate(
    actorId: string,
    conversationId: string,
    attachments: ReadonlyArray<{ kind: string; objectKey: string; mimeType: string; byteSize: number; durationMs?: number | null; width?: number | null; height?: number | null }>,
    text: string | null | undefined,
    scratch: StickerScratch,
  ): Promise<string> {
    await this.assertEnabled(actorId);
    // The picture, and at most one recording (voice-note limits apply: the send path already validated each attachment).
    const pictures = attachments.filter((a) => a.kind === 'image');
    const sounds = attachments.filter((a) => a.kind === 'voice');
    const clips = attachments.filter((a) => a.kind === 'video');
    if (pictures.length !== 1 || sounds.length > 1 || clips.length > 1 || pictures.length + sounds.length + clips.length !== attachments.length) {
      throw invalid('a new sticker is one picture and at most one recording or one clip');
    }
    if (sounds.length + clips.length > 1) throw invalid('a clip carries its own sound: no separate recording');
    const attachment = pictures[0]!;
    const sound = sounds[0] ?? null;
    const clip = clips[0] ?? null;
    // A clip is checked by what it REALLY is (its bytes, probed), not by what the client says: an MP4 of H.264 (+ AAC), 6 s at most,
    // 480 px at most, no metadata, small. The conversion endpoint writes exactly that; anything else is refused.
    let clipHasAudio: boolean | null = null;
    let clipDurationMs: number | null = null;
    if (clip) {
      if (clip.mimeType.toLowerCase() !== VIDEO_MIME) throw invalid('a sticker clip is an MP4 file');
      if (clip.byteSize > VIDEO_MAX_BYTES) throw invalid(`a sticker clip is at most ${Math.round(VIDEO_MAX_BYTES / 1024)} KB`);
      const probe = await this.probeStored(clip.objectKey, clip.byteSize);
      const why = probe.problem ?? this.video.verifyConverted(probe.info!, clip.byteSize);
      if (why) throw invalid(why);
      clipHasAudio = probe.info!.audioCodec !== null;
      clipDurationMs = probe.info!.durationMs;
    }
    if (attachment.mimeType.toLowerCase() !== 'image/webp') throw invalid('a sticker is a WebP picture');
    if (attachment.byteSize > STICKER_MAX_BYTES) throw invalid(`a sticker is at most ${STICKER_MAX_BYTES / 1024} KB`);
    for (const edge of [attachment.width, attachment.height]) {
      if (edge !== undefined && edge !== null && (!Number.isInteger(edge) || edge < 1 || edge > STICKER_MAX_EDGE)) throw invalid('the sticker size is not valid');
    }
    const words = (text ?? '').trim();
    if ([...words].length > STICKER_MAX_TEXT) throw invalid(`the words on a sticker are at most ${STICKER_MAX_TEXT} characters`);
    const head = await this.storage.readHead(attachment.objectKey, 16);
    if (!head || !isWebp(head.head)) throw invalid('the picture is not a WebP file');
    if (!this.storage.copy) throw new CommError(CommErrorCode.STICKER_INVALID, 'this deployment cannot save stickers', 503);
    const id = randomUUID();
    const key = `stickers/user/${actorId}/${randomUUID()}`;
    if (!(await this.storage.copy(attachment.objectKey, key))) throw invalid('the picture was not uploaded');
    scratch.created = { id, objectKey: key, soundObjectKey: null, videoObjectKey: null, videoHasAudio: null };
    let soundKey: string | null = null;
    let videoKey: string | null = null;
    if (clip) {
      videoKey = `stickers/user/${actorId}/${randomUUID()}`;
      if (!(await this.storage.copy(clip.objectKey, videoKey))) throw invalid('the clip was not uploaded');
      scratch.created.videoObjectKey = videoKey;
      scratch.created.videoHasAudio = clipHasAudio;
    }
    if (sound) {
      soundKey = `stickers/user/${actorId}/${randomUUID()}`;
      if (!(await this.storage.copy(sound.objectKey, soundKey))) throw invalid('the recording was not uploaded');
      scratch.created.soundObjectKey = soundKey;
    }
    await this.prisma.sticker.create({
      data: {
        id,
        kind: 'user',
        ownerId: actorId,
        rootId: id,
        text: words || null,
        objectKey: key,
        mimeType: 'image/webp',
        byteSize: attachment.byteSize,
        width: attachment.width ?? 512,
        height: attachment.height ?? 512,
        ...(sound && soundKey ? { soundObjectKey: soundKey, soundMimeType: sound.mimeType, soundByteSize: sound.byteSize, soundDurationMs: sound.durationMs ?? null } : {}),
        ...(clip && videoKey ? { videoObjectKey: videoKey, videoMimeType: VIDEO_MIME, videoByteSize: clip.byteSize, videoDurationMs: clipDurationMs, videoHasAudio: clipHasAudio } : {}),
      },
    });
    return id;
  }

  /** The send went through: count the use (most used first). Never fails a send. */
  async recordUse(actorId: string, stickerId: string): Promise<void> {
    try {
      await this.prisma.stickerUsage.upsert({
        where: { actorId_stickerId: { actorId, stickerId } },
        create: { actorId, stickerId, useCount: 1 },
        update: { useCount: { increment: 1 }, lastUsedAt: new Date() },
      });
    } catch (e) {
      this.log.warn(`sticker use not recorded: ${(e as Error).message}`);
    }
  }

  /** The send was refused: take away what this attempt made. */
  async discard(scratch: StickerScratch): Promise<void> {
    if (scratch.done) return;
    const copies = scratch.copies.splice(0);
    for (const key of copies) await this.storage.delete(key).catch(() => undefined);
    const created = scratch.created;
    scratch.created = null;
    if (created) {
      await this.prisma.sticker.deleteMany({ where: { id: created.id } }).catch(() => undefined);
      await this.storage.delete(created.objectKey).catch(() => undefined);
      if (created.soundObjectKey) await this.storage.delete(created.soundObjectKey).catch(() => undefined);
      if (created.videoObjectKey) await this.storage.delete(created.videoObjectKey).catch(() => undefined);
    }
  }

  // ---- saving a received sticker -------------------------------------------

  /**
   * "حفظ الستيكر": a copy in the saver's My stickers, with its words (which are checked again on every send). Saving twice
   * returns the same one; one the person removed comes back.
   */
  async saveReceived(
    actorId: string,
    source: {
      stickerId: string;
      objectKey: string;
      byteSize: number;
      width: number | null;
      height: number | null;
      text: string | null;
      /** The recording of the received sticker, if it has one: saving keeps the sound. */
      sound?: { objectKey: string; mimeType: string; byteSize: number; durationMs: number | null } | null;
      /** The clip of a received video sticker: saving keeps the clip (and its sound track, which is inside it). */
      video?: { objectKey: string; mimeType: string; byteSize: number; durationMs: number | null; hasAudio: boolean } | null;
    },
  ): Promise<StickerItemDto> {
    await this.assertEnabled(actorId);
    const origin = await this.prisma.sticker.findUnique({ where: { id: source.stickerId } });
    if (!origin || origin.revokedAt) throw notFound();
    // A payment sticker received from management can be seen in the chat, never saved (teacher, parent, student).
    if ((await this.moneyCopies(await this.roleOf(actorId), [origin])).has(origin.id) || (origin.kind === 'library' && isMoneySticker(origin.libraryKey) && (await this.roleOf(actorId)) !== 'staff')) throw notFound();
    const root = origin.rootId ?? origin.id;
    const have = await this.prisma.sticker.findFirst({ where: { kind: 'user', ownerId: actorId, rootId: root } });
    if (have && !have.revokedAt) {
      const row = have.removedAt ? await this.prisma.sticker.update({ where: { id: have.id }, data: { removedAt: null, createdAt: new Date(), updatedAt: new Date() } }) : have;
      return this.toItem(row, actorId, false);
    }
    if (!this.storage.copy) throw new CommError(CommErrorCode.STICKER_INVALID, 'this deployment cannot save stickers', 503);
    const key = `stickers/user/${actorId}/${randomUUID()}`;
    if (!(await this.storage.copy(source.objectKey, key))) throw notFound();
    let soundKey: string | null = null;
    if (source.sound) {
      soundKey = `stickers/user/${actorId}/${randomUUID()}`;
      if (!(await this.storage.copy(source.sound.objectKey, soundKey))) {
        await this.storage.delete(key).catch(() => undefined);
        throw notFound();
      }
    }
    let videoKey: string | null = null;
    if (source.video) {
      videoKey = `stickers/user/${actorId}/${randomUUID()}`;
      if (!(await this.storage.copy(source.video.objectKey, videoKey))) {
        await this.storage.delete(key).catch(() => undefined);
        if (soundKey) await this.storage.delete(soundKey).catch(() => undefined);
        throw notFound();
      }
    }
    try {
      const row = await this.prisma.sticker.create({
        data: {
          kind: 'user',
          ownerId: actorId,
          rootId: root,
          text: origin.text ?? source.text ?? null,
          objectKey: key,
          mimeType: 'image/webp',
          byteSize: source.byteSize,
          width: source.width,
          height: source.height,
          ...(source.sound && soundKey ? { soundObjectKey: soundKey, soundMimeType: source.sound.mimeType, soundByteSize: source.sound.byteSize, soundDurationMs: source.sound.durationMs } : {}),
          ...(source.video && videoKey ? { videoObjectKey: videoKey, videoMimeType: source.video.mimeType, videoByteSize: source.video.byteSize, videoDurationMs: source.video.durationMs, videoHasAudio: source.video.hasAudio } : {}),
        },
      });
      return this.toItem(row, actorId, false);
    } catch (e) {
      await this.storage.delete(key).catch(() => undefined);
      if (soundKey) await this.storage.delete(soundKey).catch(() => undefined);
      if (videoKey) await this.storage.delete(videoKey).catch(() => undefined);
      throw e;
    }
  }

  // ---- moderation ----------------------------------------------------------

  /**
   * Staff deleted a sticker from a chat: every saved copy of it (same lineage) stops working and leaves every list, and the
   * copies' bytes go. Sent messages elsewhere are theirs to moderate. Called inside the delete's transaction.
   */
  async revokeLineage(tx: Pick<PrismaService, 'sticker' | '$queryRaw'>, stickerId: string): Promise<string[]> {
    const origin = await tx.sticker.findUnique({ where: { id: stickerId }, select: { id: true, kind: true, rootId: true } });
    if (!origin || origin.kind !== 'user') return [];
    const root = origin.rootId ?? origin.id;
    const rows = await tx.sticker.findMany({ where: { kind: 'user', revokedAt: null, OR: [{ id: root }, { rootId: root }] }, select: { id: true, objectKey: true, soundObjectKey: true, videoObjectKey: true } });
    if (rows.length === 0) return [];
    await tx.sticker.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { revokedAt: new Date(), updatedAt: new Date() } });
    return rows.flatMap((r) => [r.objectKey, ...(r.soundObjectKey ? [r.soundObjectKey] : []), ...(r.videoObjectKey ? [r.videoObjectKey] : [])]);
  }

  /** After the delete committed: the revoked copies' bytes. */
  async deleteObjects(keys: readonly string[]): Promise<void> {
    for (const key of keys) await this.storage.delete(key).catch(() => undefined);
  }

  // ---- reading the bytes ---------------------------------------------------

  /** The media route's decision: a library sticker for anyone who has the feature, a person's own only for them. */
  async authorizeRead(stickerId: string, actorId: string, variant: 'o' | 't' | 'v'): Promise<{ objectKey: string }> {
    if (!isUuid(stickerId)) throw notFound();
    if (!(await this.enabled(actorId))) throw notFound();
    const shape = await this.prisma.stickerShape.findUnique({ where: { id: stickerId } });
    if (shape) {
      if (!shape.active) throw notFound();
      return { objectKey: assertSafeObjectKey(shape.objectKey) };
    }
    const s = await this.prisma.sticker.findUnique({ where: { id: stickerId } });
    if (!s || s.revokedAt) throw notFound();
    const allowed = s.kind === 'library' ? s.active && libraryStickerAllowed(await this.roleOf(actorId), s.libraryKey) : s.ownerId === actorId && !s.removedAt;
    if (!allowed) throw notFound();
    if ((await this.moneyCopies(await this.roleOf(actorId), [s])).size > 0) throw notFound();
    if (variant === 'v') {
      if (!s.videoObjectKey) throw notFound();
      return { objectKey: assertSafeObjectKey(s.videoObjectKey) };
    }
    const objectKey = variant === 't' && s.thumbObjectKey ? s.thumbObjectKey : s.objectKey;
    return { objectKey: assertSafeObjectKey(objectKey) };
  }

  // ---- helpers -------------------------------------------------------------

  /** Read a stored clip (at most the clip cap, never more) into a temp file and ask ffprobe what it is. */
  private async probeStored(objectKey: string, declaredBytes: number) {
    const head = await this.storage.readHead(objectKey, 16);
    if (!head || !isMp4(head.head)) return { problem: 'the clip is not an MP4 file', info: null };
    if (head.byteSize !== declaredBytes || head.byteSize > VIDEO_MAX_BYTES) return { problem: 'the clip size is not valid', info: null };
    const stored = await this.storage.read(objectKey);
    if (!stored || stored === 'unsatisfiable') return { problem: 'the clip was not uploaded', info: null };
    const chunks: Buffer[] = [];
    if (Buffer.isBuffer(stored.body)) chunks.push(stored.body);
    else for await (const c of stored.body) chunks.push(Buffer.from(c));
    const dir = await mkdtemp(join(tmpdir(), 'jawwid-clip-'));
    try {
      const file = join(dir, 'clip.mp4');
      await writeFile(file, Buffer.concat(chunks));
      return { problem: null, info: await this.video.probe(file) };
    } catch {
      return { problem: 'the clip could not be read', info: null };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async usableFor(actorId: string, stickerId: string) {
    const s = isUuid(stickerId) ? await this.prisma.sticker.findUnique({ where: { id: stickerId } }) : null;
    if (!s || s.revokedAt) throw notFound();
    const ok = s.kind === 'library' ? s.active && libraryStickerAllowed(await this.roleOf(actorId), s.libraryKey) : s.ownerId === actorId && !s.removedAt;
    if (!ok) throw notFound();
    if ((await this.moneyCopies(await this.roleOf(actorId), [s])).size > 0) throw notFound();
    return s;
  }

  /**
   * The ids, among `rows`, of MONEY stickers this account may not keep: a saved copy (a user sticker) whose library original is a
   * money sticker. Staff keep everything. Library rows themselves are already handled by the role lists.
   */
  private async moneyCopies(role: StickerRole, rows: ReadonlyArray<{ id: string; kind: string; rootId?: string | null; libraryKey?: string | null }>): Promise<Set<string>> {
    const out = new Set<string>();
    if (role === 'staff') return out;
    const copies = rows.filter((r) => r.kind === 'user' && r.rootId);
    if (copies.length === 0) return out;
    const roots = await this.prisma.sticker.findMany({ where: { id: { in: [...new Set(copies.map((r) => r.rootId!))] } }, select: { id: true, libraryKey: true } });
    const money = new Set(roots.filter((r) => isMoneySticker(r.libraryKey)).map((r) => r.id));
    for (const r of copies) if (money.has(r.rootId!)) out.add(r.id);
    return out;
  }

  /**
   * Which ready stickers this account may use: staff (any staff account) the whole library, a teacher most of it, a parent or
   * student only the family list (sticker-roles.ts). Anyone who cannot be placed gets the smallest list.
   */
  private async roleOf(actorId: string): Promise<StickerRole> {
    if (!isUuid(actorId)) return 'family';
    const rows = await this.prisma.$queryRaw<Array<{ kind: string }>>`
      SELECT 'staff' AS kind FROM chat.staff WHERE id = ${actorId}::uuid
      UNION ALL SELECT 'teacher' FROM chat.teacher WHERE id = ${actorId}::uuid
      UNION ALL SELECT 'contact' FROM chat.contact WHERE id = ${actorId}::uuid`;
    const kinds = new Set(rows.map((r) => r.kind));
    return kinds.has('staff') ? 'staff' : kinds.has('teacher') ? 'teacher' : 'family';
  }

  private toItem(r: StickerRow, actorId: string, favourite: boolean): StickerItemDto {
    return {
      id: r.id,
      kind: r.kind as 'library' | 'user',
      group: stickerGroup(r.libraryKey),
      version: (r.version as StickerItemDto['version']) ?? null,
      text: r.text,
      thumbUrl: this.urls.urlBucketed('stickers', r.id, 't', actorId, STICKER_URL_BUCKET_SECONDS),
      url: this.urls.urlBucketed('stickers', r.id, 'o', actorId, STICKER_URL_BUCKET_SECONDS),
      width: r.width,
      height: r.height,
      favourite,
      sound: r.soundObjectKey ? { durationMs: r.soundDurationMs } : null,
      video: r.videoObjectKey
        ? {
            url: this.urls.urlBucketed('stickers', r.id, 'v', actorId, STICKER_URL_BUCKET_SECONDS),
            durationMs: r.videoDurationMs ?? 0,
            hasAudio: r.videoHasAudio === true,
            byteSize: r.videoByteSize ?? 0,
          }
        : null,
    };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const notFound = () => new CommError(CommErrorCode.STICKER_NOT_FOUND, 'sticker not found', 404);
const invalid = (m: string) => new CommError(CommErrorCode.STICKER_INVALID, m, 400);
