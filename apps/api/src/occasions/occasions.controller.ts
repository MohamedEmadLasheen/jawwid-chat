import { Body, Controller, Get, Param, Patch, Put, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { OccasionsService } from './occasions.service';
import { OccasionSettingsService } from './occasion-settings.service';

/**
 * PD-74 `/occasions` -- birth and join dates and the greeting off switches.
 *
 * The decision is made in OccasionsService on every route (403 COMM.OCCASION_FORBIDDEN unless the caller is the super admin
 * or a manager). `@Requires('stories.publish')` is only the staff permission layer in front of it, as on `/announcements`.
 * No route accepts an organization or an actor: the caller is `@ActorId()` (the verified token), the target is the path.
 */
@Controller('occasions')
@UseFilters(CommErrorFilter)
export class OccasionsController {
  constructor(
    private readonly occasions: OccasionsService,
    private readonly settings: OccasionSettingsService,
  ) {}

  @Requires('stories.publish')
  @Get('people')
  list(@ActorId() actorId: string, @Query() q: Record<string, unknown>) {
    return this.occasions.list(actorId, q ?? {});
  }

  @Requires('stories.publish')
  @Get('people/:kind/:id')
  one(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string) {
    return this.occasions.get(actorId, kind, id);
  }

  @Requires('stories.publish')
  @RequiresLegal() // PD-58: a staff write about other people.
  @Patch('people/:kind/:id')
  update(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.occasions.update(actorId, kind, id, body && typeof body === 'object' ? body : {});
  }

  @Requires('stories.publish')
  @RequiresLegal() // PD-58: a staff write about other people.
  @Patch('families/:familyId')
  family(@ActorId() actorId: string, @Param('familyId') familyId: string, @Body() body: Record<string, unknown>) {
    return this.occasions.setFamilyOptOut(actorId, familyId, body && typeof body === 'object' ? body : {});
  }

  // ---- Phase 2: the greeting switch and the wording ----
  /** The switch, and the four texts (birthday and anniversary, Arabic and English). Managers read; only the super admin edits. */
  @Requires('stories.publish')
  @Get('settings')
  getSettings(@ActorId() actorId: string) {
    return this.settings.get(actorId);
  }

  @Requires('stories.publish')
  @RequiresLegal() // PD-58: a staff write that sends messages to others.
  @Patch('settings')
  setSwitch(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    return this.settings.setEnabled(actorId, body && typeof body === 'object' ? body : {});
  }

  @Requires('stories.publish')
  @RequiresLegal() // PD-58: a staff write that is sent to others.
  @Put('templates/:key/:locale')
  saveTemplate(@ActorId() actorId: string, @Param('key') key: string, @Param('locale') locale: string, @Body() body: Record<string, unknown>) {
    return this.settings.saveTemplate(actorId, key, locale, body && typeof body === 'object' ? body : {});
  }
}
