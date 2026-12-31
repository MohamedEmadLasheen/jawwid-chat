import { Body, Controller, Get, Post, Put, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires, SelfService } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { HiringStageBarService } from './hiring-stage-bar.service';

/**
 * `/hiring-stage` -- the stage bar and celebration at the top of the app.
 *
 *   GET  /hiring-stage/me                      { bar, celebration }   the caller's OWN answer, any signed-in role (nobody else's: no id is taken)
 *   POST /hiring-stage/me/celebration-seen     { ok }                 the caller pressed the celebration's button
 *   GET  /hiring-stage/settings                { settings, defaults } super admin only
 *   PUT  /hiring-stage/settings                { settings, defaults } super admin only; the whole document
 *
 * Like `/app-update`, `@Requires('org.view')` is only the staff permission layer in front; the service decides on every settings
 * route (403 COMM.HIRING_STAGE_FORBIDDEN unless the caller is the super admin). The two `/me` routes are outside the terms gate:
 * a bar that only reads one's own stage must not wait behind it.
 */
@Controller('hiring-stage')
@UseFilters(CommErrorFilter)
export class HiringStageBarController {
  constructor(private readonly bar: HiringStageBarService) {}

  @SelfService()
  @Get('me')
  me(@ActorId() actorId: string) {
    return this.bar.forMe(actorId);
  }

  @SelfService()
  @Post('me/celebration-seen')
  seen(@ActorId() actorId: string) {
    return this.bar.celebrationSeen(actorId);
  }

  @Requires('org.view')
  @Get('settings')
  settings(@ActorId() actorId: string) {
    return this.bar.settings(actorId);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Put('settings')
  save(@ActorId() actorId: string, @Body() body: unknown) {
    return this.bar.save(actorId, body);
  }
}
