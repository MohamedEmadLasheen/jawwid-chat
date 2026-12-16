import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import type { Actor } from '../platform/types';
import { CommError } from '../platform/errors';
import { TeacherFileService } from './teacher-file.service';
import type { SearchHit, SearchStatus } from '../search/search-contract';
import { emailMatch, idMatch, nameMatch, nameRank, phoneMatch, type ParsedSearch, type SearchFilters } from '../search/search-query';
import { bestMatch, whereAll, type SearchSource } from '../search/search-source';

/**
 * Detailed search, teachers: exactly the teachers the Teacher Files list shows this caller (TeacherFileService.gate and
 * the teacher scope of PD-35). Lives here because chat.teacher_file (phone, e-mail) is named only in src/teacher-file.
 * A teacher is `active` or `ended`; a trial or paused filter finds no teacher. A supervisor or department filter keeps the
 * teachers who teach a child that supervisor (or someone of that department) supervises.
 */
@Injectable()
export class TeacherSearchSource implements SearchSource {
  readonly type = 'teacher' as const;
  readonly keys = ['teacher_files.view'] as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: TeacherFileService,
  ) {}

  async search(actor: Actor, q: ParsedSearch, f: SearchFilters, limit: number) {
    let gate;
    try {
      gate = await this.files.gate(actor.actorId, (a) => a.canView);
    } catch (e) {
      if (e instanceof CommError) return null;
      throw e;
    }
    const org = (gate.actor.organizationId ?? actor.organizationId) as string;
    if (f.status === 'trial' || f.status === 'paused') return { hits: [], truncated: false };
    const scope = await this.files.teacherScope.scopeOf(gate.actor);
    const ids = scope.all ? null : [...scope.teacherIds];
    if (ids !== null && ids.length === 0) return { hits: [], truncated: false };

    const m = bestMatch([
      { field: 'id', value: Prisma.sql`left(t.id::text, 8)`, rank: 1, where: idMatch(Prisma.sql`t.id`, q) },
      { field: 'phone', value: Prisma.sql`'…' || right(chat.phone_digits(tf.phone), 4)`, rank: 2, where: phoneMatch(Prisma.sql`tf.phone`, q) },
      { field: 'email', value: Prisma.sql`tf.email`, rank: 3, where: emailMatch(Prisma.sql`tf.email`, q) },
      { field: 'name', value: Prisma.sql`t.name`, rank: Prisma.sql`3 + ${nameRank(Prisma.sql`t.name`, q)}`, where: nameMatch(Prisma.sql`t.name`, q) },
    ]);
    const filters: Prisma.Sql[] = [];
    if (f.status) filters.push(f.status === 'active' ? Prisma.sql`(t.is_active AND t.left_at IS NULL)` : Prisma.sql`NOT (t.is_active AND t.left_at IS NULL)`);
    if (f.supervisor) {
      filters.push(Prisma.sql`EXISTS (SELECT 1 FROM chat.learner l JOIN chat.learner_supervision ls ON ls.learner_id = l.id
                                       WHERE l.teacher_id = t.id AND ls.supervisor_id = ${f.supervisor}::uuid)`);
    }
    if (f.department) {
      filters.push(Prisma.sql`EXISTS (SELECT 1 FROM chat.learner l JOIN chat.learner_supervision ls ON ls.learner_id = l.id
                                       JOIN chat.department_member dm ON dm.staff_id = ls.supervisor_id
                                      WHERE l.teacher_id = t.id AND dm.department_id = ${f.department}::uuid)`);
    }
    const rows = await this.prisma.$queryRaw<Array<{ id: string; name: string; active: boolean; students: number; field: string; value: string }>>`
      SELECT t.id, t.name, (t.is_active AND t.left_at IS NULL) AS active,
             (SELECT count(*)::int FROM chat.learner l WHERE l.teacher_id = t.id AND l.purged_at IS NULL) AS students,
             m.field, m.value
        FROM chat.teacher t
        LEFT JOIN chat.teacher_file tf ON tf.teacher_id = t.id
        CROSS JOIN LATERAL ${m} m
       WHERE t.organization_id = ${org}::uuid
         AND (${ids === null} OR t.id = ANY(${ids ?? []}::uuid[]))
         AND ${whereAll(filters)}
       ORDER BY m.rank, t.name, t.id
       LIMIT ${limit + 1}`;
    const hits: SearchHit[] = rows.slice(0, limit).map((r) => ({
      type: 'teacher',
      id: r.id,
      title: r.name,
      subtitle: null,
      status: (r.active ? 'active' : 'ended') as SearchStatus,
      matched: { field: r.field as 'id' | 'phone' | 'email' | 'name', value: r.value },
      path: `/teachers/files/${r.id}`,
    }));
    return { hits, truncated: rows.length > limit };
  }
}
