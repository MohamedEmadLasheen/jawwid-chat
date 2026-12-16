import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { PermissionService } from '../platform/permissions/permission.service';
import { ConversationService } from '../communication/conversations/conversation.service';
import { ActorKind } from '../communication/contracts/vocab';
import { CommError, CommErrorCode } from '../platform/errors';
import { SEARCH_PER_GROUP, SEARCH_TYPES, type SearchHit, type SearchResponse, type SearchType } from './search-contract';
import { parseSearch } from './search-query';
import { SEARCH_SOURCES, type SearchSource } from './search-source';

/**
 * Detailed search (admin web): one question, asked of each kind of person the caller may already open.
 *
 * It decides nothing about access. Each source is the module that owns its rule (Parents list, Students page, Teacher
 * Files, staff profiles) and returns only the rows that rule lets this caller open; a caller whose rule refuses a
 * kind (or who lacks that page's permission key) simply gets an empty group. Staff only: a parent or a teacher is refused.
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly permissions: PermissionService,
    @Inject(SEARCH_SOURCES) private readonly sources: SearchSource[],
  ) {}

  async search(actorId: string, raw: Record<string, unknown>): Promise<SearchResponse> {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) {
      throw new CommError(CommErrorCode.SEARCH_DENIED, 'search is for the administration', 403);
    }
    const { search, filters } = parseSearch(raw);
    const profile = await this.permissions.profileOf(actor);
    const allowed = this.sources.filter((s) => s.keys.some((k) => profile.permissions.has(k)));

    const groups = Object.fromEntries(SEARCH_TYPES.map((t) => [t, [] as SearchHit[]])) as Record<SearchType, SearchHit[]>;
    let truncated = false;
    await Promise.all(
      allowed
        .filter((s) => filters.types.includes(s.type))
        .map(async (s) => {
          const r = await s.search(actor, search, filters, SEARCH_PER_GROUP);
          if (!r) return;
          groups[s.type] = r.hits;
          truncated ||= r.truncated;
        }),
    );

    return { query: search.raw, truncated, groups, filters: allowed.length ? await this.choices(actor.organizationId) : { departments: [], supervisors: [] } };
  }

  /** The filter choices: the departments, and the staff who supervise at least one child. Names only. */
  private async choices(org: string) {
    const [departments, supervisors] = await Promise.all([
      this.prisma.department.findMany({ where: { organizationId: org }, select: { id: true, displayName: true }, orderBy: { displayName: 'asc' } }),
      this.prisma.$queryRaw<Array<{ id: string; name: string }>>`
        SELECT s.id, s.name FROM chat.staff s
         WHERE s.organization_id = ${org}::uuid AND s.is_active AND s.left_at IS NULL
           AND EXISTS (SELECT 1 FROM chat.learner_supervision ls WHERE ls.supervisor_id = s.id)
         ORDER BY s.name, s.id LIMIT 200`,
    ]);
    return { departments: departments.map((d) => ({ id: d.id, name: d.displayName })), supervisors };
  }
}
