import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import type { Actor } from '../platform/types';
import { CommError } from '../platform/errors';
import { StudentDirectoryService } from './student-directory.service';
import type { SearchHit, SearchStatus } from '../search/search-contract';
import { idMatch, nameMatch, nameRank, type ParsedSearch, type SearchFilters } from '../search/search-query';
import { bestMatch, learnerFilters, whereAll, type SearchSource } from '../search/search-source';

/** The accessible set is read as ids once; past this many the scan stops (the Schedules roster reads 5000). */
const SCAN = 20_000;

/**
 * Detailed search, students: exactly the children the Students page lists for this caller (StudentDirectoryService.accessOf),
 * matched by their name, id, teacher or supervisor. Parent contact is never read here (it is the Parent Profile's).
 */
@Injectable()
export class StudentSearchSource implements SearchSource {
  readonly type = 'student' as const;
  readonly keys = ['students.view'] as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: StudentDirectoryService,
  ) {}

  async search(actor: Actor, q: ParsedSearch, f: SearchFilters, limit: number) {
    let scope;
    try {
      scope = await this.directory.accessOf(actor.actorId);
    } catch (e) {
      if (e instanceof CommError) return null;
      throw e;
    }
    const { org, accessible } = scope;
    const everyone = (accessible.OR as Prisma.LearnerWhereInput[]).some((o) => Object.keys(o).length === 0);
    const ids = everyone ? null : (await this.prisma.learner.findMany({ where: accessible, select: { id: true }, take: SCAN })).map((r) => r.id);
    if (ids !== null && ids.length === 0) return { hits: [], truncated: false };

    const m = bestMatch([
      { field: 'id', value: Prisma.sql`left(l.id::text, 8)`, rank: 1, where: idMatch(Prisma.sql`l.id`, q) },
      { field: 'name', value: Prisma.sql`l.name`, rank: Prisma.sql`1 + ${nameRank(Prisma.sql`l.name`, q)}`, where: nameMatch(Prisma.sql`l.name`, q) },
      { field: 'teacher', value: Prisma.sql`t.name`, rank: 6, where: nameMatch(Prisma.sql`t.name`, q) },
      { field: 'supervisor', value: Prisma.sql`sup.name`, rank: 7, where: nameMatch(Prisma.sql`sup.name`, q) },
    ]);
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; name: string; family_id: string; family_name: string; contact_id: string | null; teacher_name: string | null; supervisor_name: string | null; status: string; field: string; value: string }>
    >`
      SELECT l.id, l.name, f.id AS family_id, f.display_name AS family_name,
             (SELECT c.id FROM chat.contact c WHERE c.family_id = f.id AND c.is_active AND c.purged_at IS NULL ORDER BY c.created_at, c.id LIMIT 1) AS contact_id,
             t.name AS teacher_name, sup.name AS supervisor_name,
             chat.search_learner_status(l.id) AS status, m.field, m.value
        FROM chat.learner l
        JOIN chat.family f ON f.id = l.family_id AND f.purged_at IS NULL
        LEFT JOIN chat.teacher t ON t.id = l.teacher_id
        LEFT JOIN chat.learner_supervision ls ON ls.learner_id = l.id
        LEFT JOIN chat.staff sup ON sup.id = ls.supervisor_id
        CROSS JOIN LATERAL ${m} m
       WHERE l.organization_id = ${org}::uuid AND l.purged_at IS NULL
         AND (${ids === null} OR l.id = ANY(${ids ?? []}::uuid[]))
         AND ${whereAll(learnerFilters(f, Prisma.sql`l.id`))}
       ORDER BY m.rank, l.name, l.id
       LIMIT ${limit + 1}`;
    const hits: SearchHit[] = rows.slice(0, limit).map((r) => ({
      type: 'student',
      id: r.id,
      title: r.name,
      subtitle: [r.family_name, r.teacher_name].filter(Boolean).join(' · ') || null,
      status: r.status as SearchStatus,
      matched: { field: r.field as 'id' | 'name' | 'teacher' | 'supervisor', value: r.value },
      path: `/students/${r.id}`,
      ...(r.contact_id ? { family: { id: r.family_id, name: r.family_name, path: `/parents/${r.contact_id}` } } : {}),
    }));
    return { hits, truncated: rows.length > limit };
  }
}
