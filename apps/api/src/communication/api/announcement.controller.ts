import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res, UseFilters } from '@nestjs/common';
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
  async estimate(@ActorId() actorId: string, @Body() body: { audience?: unknown; schedule?: unknown }) {
    return this.announcements.estimate(actorId, body ?? {});
  }

  /** Super admin only: who the audience reaches, by name, paged. Body `{ audience, limit?, cursor? }`. */
  @Requires('stories.publish')
  @Post('audience/recipients')
  async recipients(@ActorId() actorId: string, @Body() body: { audience?: unknown; limit?: unknown; cursor?: unknown }) {
    return this.announcements.recipients(actorId, body ?? {});
  }

  // ---- Phase 2: saved segments (a filter, never recipients) ----
  @Requires('stories.publish')
  @Get('segments')
  async listSegments(@ActorId() actorId: string) {
    return this.announcements.listSegments(actorId);
  }

  @Requires('stories.publish')
  @Post('segments')
  async createSegment(@ActorId() actorId: string, @Body() body: unknown) {
    return this.announcements.createSegment(actorId, body);
  }

  @Requires('stories.publish')
  @Patch('segments/:id')
  async updateSegment(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.announcements.updateSegment(actorId, id, body);
  }

  @Requires('stories.publish')
  @Delete('segments/:id')
  async deleteSegment(@ActorId() actorId: string, @Param('id') id: string) {
    return this.announcements.deleteSegment(actorId, id);
  }

  // ---- Phase 2: saved templates (announcement category only) ----
  @Requires('stories.publish')
  @Get('templates')
  async listTemplates(@ActorId() actorId: string) {
    return this.announcements.listTemplates(actorId);
  }

  @Requires('stories.publish')
  @Post('templates')
  async createTemplate(@ActorId() actorId: string, @Body() body: unknown) {
    return this.announcements.createTemplate(actorId, body);
  }

  @Requires('stories.publish')
  @Patch('templates/:id')
  async updateTemplate(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.announcements.updateTemplate(actorId, id, body);
  }

  @Requires('stories.publish')
  @Delete('templates/:id')
  async deleteTemplate(@ActorId() actorId: string, @Param('id') id: string) {
    return this.announcements.deleteTemplate(actorId, id);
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
  async create(
    @ActorId() actorId: string,
    @Body() body: { audience?: unknown; message?: unknown; idempotencyKey?: unknown; schedule?: unknown },
  ) {
    return this.announcements.create(actorId, body ?? {});
  }

  /**
   * Phase 4: change a campaign that is still `scheduled` (its creator only). Body `{ message?, audience?, schedule? }`.
   * Gated like create (it changes what will be delivered). 409 COMM.ANNOUNCEMENT_NOT_SCHEDULED once it went out.
   */
  @Requires('stories.publish')
  @RequiresLegal()
  @Patch(':id')
  async update(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.announcements.update(actorId, id, body);
  }

  /** Phase 4: cancel a scheduled campaign (its creator, or the super admin). Nothing is sent. Not legal-gated: it only stops a delivery. */
  @Requires('stories.publish')
  @Post(':id/cancel')
  async cancel(@ActorId() actorId: string, @Param('id') id: string) {
    return this.announcements.cancel(actorId, id);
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
    @Query('status') status: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const page = await this.announcements.list(actorId, { limit, cursor, status });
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
