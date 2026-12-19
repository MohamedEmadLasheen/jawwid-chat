import { Body, Controller, Get, Put, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { NotForStaff } from '../platform/permissions/route-access';
import { MeOccasionsService } from './me-occasions.service';

/**
 * PD-74 in the app. The caller is `@ActorId()` (the verified token); no route takes a person, an organization or an actor.
 *
 *   GET /me/occasion-today   { day, occasions: [{ id, occasion, subject, years, title, body }] } -- empty unless the greeting switch is on
 *   GET /me/birth-date       { birthDate | null, editable }
 *   PUT /me/birth-date       { birthDate: 'YYYY-MM-DD' | null } -> the same view; a teacher only, their own
 */
@Controller('me')
@UseFilters(CommErrorFilter)
export class MeOccasionsController {
  constructor(private readonly me: MeOccasionsService) {}

  @NotForStaff()
  @Get('occasion-today')
  today(@ActorId() actorId: string) {
    return this.me.today(actorId);
  }

  @NotForStaff()
  @Get('birth-date')
  read(@ActorId() actorId: string) {
    return this.me.birthDate(actorId);
  }

  @NotForStaff()
  @Put('birth-date')
  save(@ActorId() actorId: string, @Body() body: unknown) {
    return this.me.setBirthDate(actorId, body);
  }
}
