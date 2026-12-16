import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { AuthorizationService } from '../platform/authorization.service';
import type { Actor } from '../platform/types';
import { ActorKind } from '../communication/contracts/vocab';
import type { SearchHit } from '../search/search-contract';
import { idMatch, nameMatch, nameRank, type ParsedSearch, type SearchFilters } from '../search/search-query';
import { bestMatch, type SearchSource } from '../search/search-source';

/**
 * Detailed search, staff: the staff profiles this caller may open (AuthorizationService.staffProfileAccess: yourself, your
 * team, or everyone for the super admin). Matched by name or id; a department filter keeps the members of that department.
 * A trial or paused filter, or a supervisor filter that names somebody else, finds no staff member.
 */
@Injectable()
export class StaffSearchSource implements SearchSource {
  readonly type = 'staff' as const;
  readonly keys = ['staff_profiles.team', 'staff_profiles.organization'] as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
  ) {}

  async search(actor: Actor, q: ParsedSearch, f: SearchFilters, limit: number) {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return null;
    if (f.status === 'trial' || f.status === 'paused') return { hits: [], truncated: false };
    if (f.supervisor) return { hits: [], truncated: false };
    const org = actor.organizationId;

    const m = bestMatch([
      { field: 'id', value: Prisma.sql`left(s.id::text, 8)`, rank: 1, where: idMatch(Prisma.sql`s.id`, q) },
      { field: 'name', value: Prisma.sql`s.name`, rank: Prisma.sql`1 + ${nameRank(Prisma.sql`s.name`, q)}`, where: nameMatch(Prisma.sql`s.name`, q) },
      { field: 'department', value: Prisma.sql`d.display_name`, rank: 6, where: nameMatch(Prisma.sql`d.display_name`, q) },
    ]);
    const filters: Prisma.Sql[] = [];
    if (f.status) filters.push(f.status === 'active' ? Prisma.sql`(s.is_active AND s.left_at IS NULL)` : Prisma.sql`NOT (s.is_active AND s.left_at IS NULL)`);
    if (f.department) filters.push(Prisma.sql`dm.department_id = ${f.department}::uuid`);
    // Scope is decided per row below (staffProfileAccess); read more candidates than the page so a hidden row cannot starve it.
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; name: string; role: string; active: boolean; reports_to: string | null; department: string | null; job_title: string | null; field: string; value: string }>
    >`
      SELECT s.id, s.name, s.role, (s.is_active AND s.left_at IS NULL) AS active, rl.manager_id AS reports_to,
             d.display_name AS department, sp.job_title, m.field, m.value
        FROM chat.staff s
        LEFT JOIN chat.staff_reporting_line rl ON rl.staff_id = s.id
        LEFT JOIN chat.staff_profile sp ON sp.staff_id = s.id
        LEFT JOIN chat.department_member dm ON dm.staff_id = s.id
        LEFT JOIN chat.department d ON d.id = dm.department_id
        CROSS JOIN LATERAL ${m} m
       WHERE s.organization_id = ${org}::uuid
         ${filters.length ? Prisma.sql`AND ${Prisma.join(filters, ' AND ')}` : Prisma.empty}
       ORDER BY m.rank, s.name, s.id
       LIMIT ${limit * 8 + 1}`;
    const visible = rows.filter(
      (r) =>
        this.authz.staffProfileAccess(actor, { staffId: r.id, role: r.role, organizationId: org, isActive: r.active, reportsToActor: r.reports_to === actor.actorId }).canView,
    );
    const hits: SearchHit[] = visible.slice(0, limit).map((r) => ({
      type: 'staff',
      id: r.id,
      title: r.name,
      subtitle: [r.job_title, r.department].filter(Boolean).join(' · ') || null,
      status: r.active ? 'active' : 'ended',
      matched: { field: r.field as 'id' | 'name' | 'department', value: r.value },
      path: `/profile/${r.id}`,
    }));
    return { hits, truncated: visible.length > limit || rows.length > limit * 8 };
  }
}
