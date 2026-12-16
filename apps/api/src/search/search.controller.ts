import { Controller, Get, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { SelfService } from '../platform/permissions/route-access';
import { SearchService } from './search.service';

/**
 * GET /search?q=&types=&status=&department=&supervisor= -- the admin web's detailed search. Declared @SelfService because
 * what a caller finds depends on several page permissions at once; SearchService asks each (and each page's own rule).
 */
@Controller('search')
@UseFilters(CommErrorFilter)
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @SelfService()
  @Get()
  find(@ActorId() actorId: string, @Query() query: Record<string, unknown>) {
    return this.search.search(actorId, query);
  }
}
