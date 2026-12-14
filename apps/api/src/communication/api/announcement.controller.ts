import { Body, Controller, Get, Param, Post, Query, Res, UseFilters } from '@nestjs/common';
import type { Response } from 'express';
import { AnnouncementService } from '../announcements/announcement.service';
import { ActorId } from './actor.decorator';
import { CommErrorFilter } from './http-exception.filter';
import { Requires } from '../../platform/permissions/route-access';
import { RequiresLegal } from '../../legal/requires-legal.decorator';

/**
 * PD-72 announcements. The decision is made in the service on every route, never here (403 COMM.ANNOUNCEMENT_FORBIDDEN):
 *  - SEND (facts, estimate, test, create): the super admin (whole organization) or a supervisor, i.e. any staff member
 *    with at least one learner in chat.learner_supervision (her own students' families only). AuthorizationService.
 *    announcementSendScope.
 *  - READ (list, one, log, log/senders): the super admin (all), a department manager (his department's supervisors),
 *    a supervisor (her own). AuthorizationService.announcementReadScope.
 * `@Requires('stories.publish')` is only the staff permission layer in front of it (every supervisor holds it).
 *
 * What no route accepts: a RECIPIENT or an ACTOR. A caller states an audience filter and a message; the server
 * resolves the people from the caller's own organization, and the caller is always `@ActorId()` (the verified token).
 */
@Controller('announcements')
@UseFilters(CommErrorFilter)
export class AnnouncementController {
  constructor(private readonly announcements: AnnouncementService) {}

  @Requires('stories.publish')
  @Get('audience/facts')
  async facts(@ActorId() actorId: string) {
    return this.announcements.audienceFacts(actorId);
  }

  @Requires('stories.publish')
  @Post('audience/estimate')
  async estimate(@ActorId() actorId: string, @Body() body: { audience?: unknown }) {
    return this.announcements.estimate(actorId, body ?? {});
  }

  /** Sends only to the caller. */
  @Requires('stories.publish')
  @RequiresLegal()
  @Post('test')
  async test(@ActorId() actorId: string, @Body() body: { message?: unknown }) {
    return this.announcements.testSend(actorId, body ?? {});
  }

  @Requires('stories.publish')
  @RequiresLegal()
  @Post()
  async create(@ActorId() actorId: string, @Body() body: { audience?: unknown; message?: unknown; idempotencyKey?: unknown }) {
    return this.announcements.create(actorId, body ?? {});
  }

  /**
   * The sent log: announcements AND published stories, newest first. Scope derived from the caller (org / department /
   * own). Query: limit, cursor, senderId (a sender inside the scope), kind=announcement|story.
   * Body `{ scope, entries, nextCursor }`.
   */
  @Requires('stories.publish')
  @Get('log')
  async log(
    @ActorId() actorId: string,
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Query('senderId') senderId: string | undefined,
    @Query('kind') kind: string | undefined,
  ) {
    return this.announcements.sentLog(actorId, { limit, cursor, senderId, kind });
  }

  /** The filter options of the log: the senders the caller may read. Body `{ scope, senders: [{ id, name }] }`. */
  @Requires('stories.publish')
  @Get('log/senders')
  async logSenders(@ActorId() actorId: string) {
    return this.announcements.logSenders(actorId);
  }

  /** Campaign[] newest first; the next page's cursor is in the X-Next-Cursor header (the body stays the array of the contract). */
  @Requires('stories.publish')
  @Get()
  async list(
    @ActorId() actorId: string,
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const page = await this.announcements.list(actorId, { limit, cursor });
    if (page.nextCursor) {
      res.setHeader('X-Next-Cursor', page.nextCursor);
      res.setHeader('Access-Control-Expose-Headers', 'X-Next-Cursor');
    }
    return page.campaigns;
  }

  @Requires('stories.publish')
  @Get(':id')
  async one(@ActorId() actorId: string, @Param('id') id: string) {
    return this.announcements.get(actorId, id);
  }
}
