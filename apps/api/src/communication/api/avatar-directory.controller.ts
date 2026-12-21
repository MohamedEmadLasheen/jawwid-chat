import { Body, Controller, Post, UseFilters } from '@nestjs/common';
import { SelfService } from '../../platform/permissions/route-access';
import { AvatarService } from '../profile/avatar.service';
import { ActorId } from './actor.decorator';
import { CommErrorFilter } from './http-exception.filter';

/**
 * The generated pictures for the people and groups a list screen shows, in one call.
 *
 * A list (accounts, schedule, payroll ...) knows ids, not pictures. The client asks for the ids it is drawing and
 * gets back a signed link per subject; it holds no object key and no storage URL. Only a staff caller is answered,
 * only for their own organization and only for generated pictures; the read itself is re-decided per request
 * (AvatarService.authorizeAvatarRead, context `directory`). A parent or a teacher gets an empty answer.
 */
@Controller('avatars')
@UseFilters(CommErrorFilter)
export class AvatarDirectoryController {
  constructor(private readonly avatars: AvatarService) {}

  @SelfService()
  @Post('resolve')
  async resolve(@ActorId() actorId: string, @Body() body: { subjects?: unknown }) {
    const raw = Array.isArray(body?.subjects) ? body.subjects : [];
    const subjects = raw
      .filter((s): s is { kind: string; id: string } => !!s && typeof s.kind === 'string' && typeof s.id === 'string')
      .slice(0, 300);
    return { urls: await this.avatars.directoryUrls(actorId, subjects) };
  }
}
