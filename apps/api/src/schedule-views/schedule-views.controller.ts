import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Res, UseFilters } from '@nestjs/common';
import type { Response } from 'express';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { SelfService } from '../platform/permissions/route-access';
import { ScheduleViewsService } from './schedule-views.service';

/**
 * PD-38 `/me/schedule-views`: the caller's own saved schedule filters. SelfService is the staff layer in front; the service
 * decides (a non-staff caller and another person's id are both a 404). Contract: docs/product/schedule-saved-views.md.
 */
@Controller('me/schedule-views')
@UseFilters(CommErrorFilter)
export class ScheduleViewsController {
  constructor(private readonly service: ScheduleViewsService) {}

  @SelfService()
  @Get()
  list(@ActorId() actorId: string) {
    return this.service.mine(actorId);
  }

  /** The move-up of a browser's own list. Declared before `:id` routes. */
  @SelfService()
  @Post('import')
  @HttpCode(200)
  importViews(@ActorId() actorId: string, @Body() body: unknown) {
    return this.service.importViews(actorId, body);
  }

  /** 201 for a new view; 200 with the existing one when the same `clientKey` was already saved. */
  @SelfService()
  @Post()
  async create(@ActorId() actorId: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { view, created } = await this.service.create(actorId, body);
    res.status(created ? 201 : 200);
    return { view };
  }

  @SelfService()
  @Patch(':id')
  async rename(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return { view: await this.service.rename(actorId, id, body) };
  }

  @SelfService()
  @Delete(':id')
  @HttpCode(204)
  async remove(@ActorId() actorId: string, @Param('id') id: string): Promise<void> {
    await this.service.remove(actorId, id);
  }
}
