import { Controller, Get, Inject, Logger, Optional, Param, Query, Req, Res } from '@nestjs/common';
import { Public } from '../../platform/auth/auth.guard';
import { MediaUrlSigner, type MediaVariant } from '../../platform/media-url';
import { AVATAR_CACHE_CONTROL, serveAuthorizedMedia, type MediaServeDeps, type RequestLike, type ResponseLike } from './media-serve';
import { PrismaService } from '../../platform/prisma.service';
import { OBJECT_STORAGE } from '../../platform/tokens';
import type { ObjectStorage } from '../attachments/object-storage';
import { MessageService } from '../messages/message.service';
import { StoryService } from '../stories/story.service';
import { AvatarService } from '../profile/avatar.service';
import { ChatThemeService } from '../themes/chat-theme.service';
import { StickerService } from '../stickers/sticker.service';
import { MessageDraftService } from '../drafts/message-draft.service';
import { CommError, CommErrorCode } from '../../platform/errors';

/**
 * RT-037 -- every attachment byte is served here, authorized at ACCESS time.
 *
 * `@Public()` to the bearer guard because an <img>, a link or a media player
 * cannot send an Authorization header; the URL carries a signature binding it
 * to one attachment, variant and actor (MediaUrlSigner). The signature is not
 * the decision. On every request, before any byte:
 *
 *   1. the signature and expiry verify (403 otherwise);
 *   2. the actor is LIVE now -- principal and login (403 otherwise);
 *   3. the actor may read that message now -- conversation scope, membership,
 *      visibility, deletion (`MessageService.authorizeAttachmentRead`; reads as
 *      404 otherwise).
 *
 * So a deactivation, a removal from the conversation or a deletion stops the
 * very next request -- a guarantee a presigned storage URL cannot give. What
 * this cannot recall: bytes already delivered, and a single response already
 * streaming when the change commits.
 */
@Public()
@Controller('media')
export class MediaController {
  private readonly log = new Logger(MediaController.name);
  private readonly signer = new MediaUrlSigner();

  constructor(
    private readonly prisma: PrismaService,
    private readonly messages: MessageService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    private readonly stories: StoryService,
    // Optional only so the positional construction the RT-037 harnesses share
    // does not shift; without it every photo link reads as absent.
    @Optional() private readonly avatars?: AvatarService,
    @Optional() private readonly themes?: ChatThemeService,
    @Optional() private readonly stickers?: StickerService,
    @Optional() private readonly drafts?: MessageDraftService,
  ) {}

  @Get('attachments/:attachmentId')
  async attachment(
    @Param('attachmentId') attachmentId: string,
    @Query('v') variant: string,
    @Query('a') actorId: string,
    @Query('e') expires: string,
    @Query('s') sig: string,
    @Req() req: RequestLike,
    @Res() res: ResponseLike,
  ): Promise<void> {
    return serveAuthorizedMedia(this.deps(), 'attachments', attachmentId, variant, actorId, expires, sig, req, res, () =>
      this.messages.authorizeAttachmentRead(attachmentId, actorId, (variant === 't' ? 't' : 'o')),
    );
  }

  /**
   * PD-90: a sticker's picture. A library sticker for anyone who has the feature, a person's own only for them; revoked or
   * removed ones are absent. A sticker SENT into a chat is read through its message attachment, never from here. The link
   * is bucketed (the same for an hour) and the bytes are cacheable privately, so a picker of hundreds opens fast.
   */
  @Get('stickers/:stickerId')
  async sticker(
    @Param('stickerId') stickerId: string,
    @Query('v') variant: string,
    @Query('a') actorId: string,
    @Query('e') expires: string,
    @Query('s') sig: string,
    @Req() req: RequestLike,
    @Res() res: ResponseLike,
  ): Promise<void> {
    return serveAuthorizedMedia(
      this.deps(),
      'stickers',
      stickerId,
      variant,
      actorId,
      expires,
      sig,
      req,
      res,
      () =>
        this.stickers
          ? this.stickers.authorizeRead(stickerId, actorId, variant as MediaVariant)
          : Promise.reject(new CommError(CommErrorCode.STICKER_NOT_FOUND, 'not available', 404)),
      'private, max-age=3600',
    );
  }

  /** PD-94: a draft's picture or recording. `id` is `<draftId>.<attachmentId>`; who may see the draft is decided again per request. */
  @Get('drafts/:id')
  async draft(
    @Param('id') id: string,
    @Query('v') variant: string,
    @Query('a') actorId: string,
    @Query('e') expires: string,
    @Query('s') sig: string,
    @Req() req: RequestLike,
    @Res() res: ResponseLike,
  ): Promise<void> {
    return serveAuthorizedMedia(this.deps(), 'drafts', id, variant, actorId, expires, sig, req, res, () =>
      this.drafts
        ? this.drafts.authorizeMediaRead(id, actorId, variant === 't' ? 't' : 'o')
        : Promise.reject(new CommError(CommErrorCode.DRAFT_NOT_FOUND, 'not available', 404)),
    );
  }

  @Get('stories/:storyId')
  async story(
    @Param('storyId') storyId: string,
    @Query('v') variant: string,
    @Query('a') actorId: string,
    @Query('e') expires: string,
    @Query('s') sig: string,
    @Req() req: RequestLike,
    @Res() res: ResponseLike,
  ): Promise<void> {
    return serveAuthorizedMedia(this.deps(), 'stories', storyId, variant, actorId, expires, sig, req, res, () =>
      this.stories.authorizeMediaRead(storyId, actorId),
    );
  }

  /**
   * A profile photo as seen in a conversation (or the viewer's own / own
   * child's). `id` is `<kind>.<id>.<context>`; who may see it is re-decided
   * here, per request -- see AvatarService.authorizeAvatarRead.
   */
  @Get('avatars/:id')
  async avatar(
    @Param('id') id: string,
    @Query('v') variant: string,
    @Query('a') actorId: string,
    @Query('e') expires: string,
    @Query('s') sig: string,
    @Req() req: RequestLike,
    @Res() res: ResponseLike,
  ): Promise<void> {
    return serveAuthorizedMedia(this.deps(), 'avatars', id, variant, actorId, expires, sig, req, res, () =>
      this.avatars
        ? this.avatars.authorizeAvatarRead(actorId, id)
        : Promise.reject(new CommError(CommErrorCode.PROFILE_PHOTO_NOT_FOUND, 'not available', 404)),
      AVATAR_CACHE_CONTROL,
    );
  }

  /**
   * A viewer's own chat wallpaper. `id` is the conversation; the signature
   * binds the viewer, and the object served is THAT viewer's wallpaper for the
   * chat, only while they can still read it -- ChatThemeService.authorizeWallpaperRead.
   */
  @Get('wallpapers/:id')
  async wallpaper(
    @Param('id') id: string,
    @Query('v') variant: string,
    @Query('a') actorId: string,
    @Query('e') expires: string,
    @Query('s') sig: string,
    @Req() req: RequestLike,
    @Res() res: ResponseLike,
  ): Promise<void> {
    return serveAuthorizedMedia(
      this.deps(),
      'wallpapers',
      id,
      variant,
      actorId,
      expires,
      sig,
      req,
      res,
      () =>
        this.themes
          ? this.themes.authorizeWallpaperRead(actorId, id)
          : Promise.reject(new CommError(CommErrorCode.CHAT_WALLPAPER_NOT_FOUND, 'not available', 404)),
      // The viewer's OWN photo, at a URL fingerprinted per object: safe for the
      // reader's private cache for an hour, so opening a chat does not
      // re-download it every time. Never a shared cache.
      'private, max-age=3600',
    );
  }

  private deps(): MediaServeDeps {
    return { signer: this.signer, prisma: this.prisma, storage: this.storage };
  }
}
