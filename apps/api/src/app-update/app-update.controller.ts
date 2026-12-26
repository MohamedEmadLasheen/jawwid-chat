import { Body, Controller, Get, Param, Put, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires, SelfService } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { AppUpdateService } from './app-update.service';

/**
 * `/app-update` -- the "a new version is available" notice.
 *
 *   GET /app-update/notice?platform=ios|android   { notice: { version, type } | null }   any signed-in role (the app)
 *   GET /app-update/settings                      { ios: {version,type}, android: {...} } super admin only
 *   PUT /app-update/settings/:platform            { version, type } -> the saved setting  super admin only
 *
 * `@Requires('org.view')` is only the staff permission layer in front (as on `/finance`); AppUpdateService decides on every
 * settings route (403 COMM.APP_UPDATE_FORBIDDEN unless the caller is the super admin). The notice read is deliberately outside
 * the terms gate: a person who has to update must be able to learn it.
 */
@Controller('app-update')
@UseFilters(CommErrorFilter)
export class AppUpdateController {
  constructor(private readonly updates: AppUpdateService) {}

  @SelfService()
  @Get('notice')
  notice(@Query('platform') platform: string) {
    return this.updates.notice(platform);
  }

  @Requires('org.view')
  @Get('settings')
  settings(@ActorId() actorId: string) {
    return this.updates.settings(actorId);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Put('settings/:platform')
  save(@ActorId() actorId: string, @Param('platform') platform: string, @Body() body: unknown) {
    return this.updates.save(actorId, platform, body && typeof body === 'object' ? body : {});
  }
}
