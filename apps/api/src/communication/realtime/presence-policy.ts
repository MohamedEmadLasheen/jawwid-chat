import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { scopeCovers, TeacherScopeService } from '../../platform/teacher-scope';
import type { Actor } from '../../platform/types';
import { ActorKind, StaffRole } from '../contracts/vocab';

/** Whether one viewer may see one person's presence, and their last seen. */
export interface PresenceGrant {
  lastSeen: boolean;
}

/** Who may see one person's presence, split by whether they may see last seen. */
export interface PresenceAudience {
  withLastSeen: string[];
  withoutLastSeen: string[];
}

/**
 * Who sees whose online / last seen.
 *
 * Chat basics (owner, 2026-12-18) -- overrides PD-37's "families and teachers
 * see nobody's presence": it works like WhatsApp for every role. V may see S
 * when
 *   - staff <-> staff, inside one organization (the PD-37 rule, kept);
 *   - staff -> teacher: the super admin and the Teachers department, narrowed
 *     by PD-35's teacher scope (kept);
 *   - they SHARE A LIVE CONVERSATION: both seated in one, or one seated and
 *     the other a staff member who reaches it by standing (`staff_conversation_access`:
 *     the super admin in a teacher's supervision chat, a manager, a backup).
 *     Any role, either direction.
 * `hideLastSeen` is WhatsApp's reciprocity and is kept: a staff member who
 * hides it shows no last seen to anyone, and sees none; "online" is never hidden.
 * Inactive people, on either side, see and are seen by nobody. One rule answers
 * both directions (who may see S; whom may V see), so the announcement and the
 * read cannot disagree.
 */
@Injectable()
export class PresencePolicy {
  constructor(
    private readonly prisma: PrismaService,
    private readonly teacherScope: TeacherScopeService,
  ) {}

  /** The people who may see `subject`'s presence (the subject is never included). */
  async audienceOf(subject: Actor): Promise<PresenceAudience> {
    const none: PresenceAudience = { withLastSeen: [], withoutLastSeen: [] };
    if (!subject.isActive || !subject.organizationId) return none;
    const org = subject.organizationId;
    const me = subject.actorId;

    // Everyone seated in a conversation the subject is seated in...
    const viewers = new Set<string>(
      (
        await this.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT DISTINCT o.actor_id::text AS id
            FROM chat.conversation_member s
            JOIN chat.conversation_member o ON o.conversation_id = s.conversation_id
                 AND o.left_at IS NULL AND o.actor_id <> s.actor_id
           WHERE s.actor_id = ${me}::uuid AND s.left_at IS NULL`
      ).map((r) => r.id),
    );
    // ...and staff who reach one of those conversations by standing.
    if (subject.kind !== ActorKind.STAFF) {
      const standing = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT DISTINCT st.id::text AS id
          FROM chat.staff st
          JOIN chat.conversation_member s ON s.actor_id = ${me}::uuid AND s.left_at IS NULL
         WHERE st.organization_id = ${org}::uuid AND st.is_active AND st.left_at IS NULL
           AND chat.staff_conversation_access(st.id, s.conversation_id, now()) IS NOT NULL`;
      for (const r of standing) viewers.add(r.id);
    } else {
      // A staff subject (e.g. the super admin) is seen by the teachers and families of every conversation they reach.
      const reached = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT DISTINCT m.actor_id::text AS id
          FROM chat.conversation_member m
         WHERE m.left_at IS NULL AND m.actor_kind IN ('teacher', 'contact')
           AND m.conversation_id IN (SELECT id FROM chat.staff_visible_conversation_ids(${me}::uuid, now()) AS id)`;
      for (const r of reached) viewers.add(r.id);
      // PD-37: every colleague in the organization.
      const colleagues = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id::text AS id FROM chat.staff
         WHERE organization_id = ${org}::uuid AND is_active AND left_at IS NULL`;
      for (const r of colleagues) viewers.add(r.id);
    }
    // PD-37: a teacher is also seen by the super admin and the Teachers department.
    if (subject.kind === ActorKind.TEACHER) {
      const supervisors = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT s.id::text AS id
          FROM chat.staff s
         WHERE s.organization_id = ${org}::uuid
           AND s.is_active AND s.left_at IS NULL
           AND (s.role = ${StaffRole.SUPER_ADMIN} OR ${teachersDepartmentSql('s.id', org)})`;
      for (const r of supervisors) viewers.add(r.id);
    }
    viewers.delete(me);
    if (viewers.size === 0) return none;

    const hides = await this.prisma.$queryRaw<Array<{ id: string; hide: boolean }>>`
      SELECT id::text AS id, hide_last_seen AS hide FROM chat.staff
       WHERE id = ANY(${[...viewers, me]}::uuid[])`;
    const hideOf = new Map(hides.map((h) => [h.id, h.hide]));
    const subjectHides = hideOf.get(me) === true;
    const out: PresenceAudience = { withLastSeen: [], withoutLastSeen: [] };
    for (const id of viewers) (!subjectHides && hideOf.get(id) !== true ? out.withLastSeen : out.withoutLastSeen).push(id);
    return out;
  }

  /**
   * Of these people, the ones `viewer` may see, with whether last seen shows.
   * Anyone absent from the answer is not to be shown at all -- not even as
   * "offline", which would itself say something.
   */
  async visibleTo(
    viewer: Actor,
    subjects: { staffIds: readonly string[]; teacherIds: readonly string[]; contactIds?: readonly string[] },
  ): Promise<Map<string, PresenceGrant>> {
    const out = new Map<string, PresenceGrant>();
    if (!viewer.isActive || !viewer.organizationId) return out;
    const org = viewer.organizationId;
    const isStaff = viewer.kind === ActorKind.STAFF;

    let me: { hide: boolean; teachers: boolean } | undefined;
    if (isStaff) {
      [me] = await this.prisma.$queryRaw<Array<{ hide: boolean; teachers: boolean }>>`
        SELECT s.hide_last_seen AS hide,
               (s.role = ${StaffRole.SUPER_ADMIN} OR ${teachersDepartmentSql('s.id', org)}) AS teachers
          FROM chat.staff s
         WHERE s.id = ${viewer.actorId}::uuid AND s.is_active AND s.left_at IS NULL`;
      if (!me) return out;

      if (subjects.staffIds.length > 0) {
        const staff = await this.prisma.$queryRaw<Array<{ id: string; hide: boolean }>>`
          SELECT id::text AS id, hide_last_seen AS hide
            FROM chat.staff
           WHERE id = ANY(${[...subjects.staffIds]}::uuid[])
             AND organization_id = ${org}::uuid AND is_active AND left_at IS NULL`;
        for (const s of staff) out.set(s.id, { lastSeen: s.id === viewer.actorId || (!me.hide && !s.hide) });
      }

      if (subjects.teacherIds.length > 0 && me.teachers) {
        const teachers = await this.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT id::text AS id
            FROM chat.teacher
           WHERE id = ANY(${[...subjects.teacherIds]}::uuid[])
             AND organization_id = ${org}::uuid AND is_active AND left_at IS NULL`;
        const scope = await this.teacherScope.scopeOf(viewer);
        for (const t of teachers) if (scopeCovers(scope, t.id)) out.set(t.id, { lastSeen: !me.hide });
      }
    }

    // Everyone asked about who is not already granted: the people the viewer shares a live conversation with.
    const rest = [...new Set([...subjects.staffIds, ...subjects.teacherIds, ...(subjects.contactIds ?? [])])].filter(
      (id) => !out.has(id) && id !== viewer.actorId,
    );
    if (rest.length > 0) {
      const sharing = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT s.id::text AS id
          FROM unnest(${rest}::uuid[]) AS s(id)
         WHERE (
                 EXISTS (SELECT 1 FROM chat.staff x WHERE x.id = s.id AND x.is_active AND x.left_at IS NULL)
              OR EXISTS (SELECT 1 FROM chat.teacher x WHERE x.id = s.id AND x.is_active AND x.left_at IS NULL)
              OR EXISTS (SELECT 1 FROM chat.contact x WHERE x.id = s.id AND x.is_active)
               )
           AND (
                 EXISTS (SELECT 1
                           FROM chat.conversation_member sm
                           JOIN chat.conversation_member vm ON vm.conversation_id = sm.conversation_id
                                AND vm.actor_id = ${viewer.actorId}::uuid AND vm.left_at IS NULL
                          WHERE sm.actor_id = s.id AND sm.left_at IS NULL)
              OR EXISTS (SELECT 1
                           FROM chat.conversation_member vm
                           JOIN chat.staff st ON st.id = s.id AND st.is_active AND st.left_at IS NULL
                          WHERE vm.actor_id = ${viewer.actorId}::uuid AND vm.left_at IS NULL
                            AND chat.staff_conversation_access(st.id, vm.conversation_id, now()) IS NOT NULL)
              OR (${isStaff}::boolean AND EXISTS (SELECT 1
                           FROM chat.conversation_member sm
                          WHERE sm.actor_id = s.id AND sm.left_at IS NULL
                            AND chat.staff_conversation_access(${viewer.actorId}::uuid, sm.conversation_id, now()) IS NOT NULL))
               )`;
      const ids = sharing.map((r) => r.id);
      const hides = new Map(
        (
          await this.prisma.$queryRaw<Array<{ id: string; hide: boolean }>>`
            SELECT id::text AS id, hide_last_seen AS hide FROM chat.staff WHERE id = ANY(${ids}::uuid[])`
        ).map((h) => [h.id, h.hide]),
      );
      const viewerHides = me?.hide === true;
      for (const id of ids) out.set(id, { lastSeen: !viewerHides && hides.get(id) !== true });
    }
    return out;
  }
}

function split<T extends { id: string }>(rows: T[], lastSeen: (row: T) => boolean): PresenceAudience {
  const out: PresenceAudience = { withLastSeen: [], withoutLastSeen: [] };
  for (const r of rows) (lastSeen(r) ? out.withLastSeen : out.withoutLastSeen).push(r.id);
  return out;
}

/**
 * The staff member manages or belongs to the organization's Teachers
 * department -- the same test as LessonService.inDepartment(actor, 'teachers').
 */
function teachersDepartmentSql(staffIdColumn: 's.id', organizationId: string) {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM chat.department d
     WHERE d.organization_id = ${organizationId}::uuid AND d.kind = 'teachers'
       AND (d.manager_id = ${Prisma.raw(staffIdColumn)}
            OR EXISTS (SELECT 1 FROM chat.department_member m
                        WHERE m.department_id = d.id AND m.staff_id = ${Prisma.raw(staffIdColumn)})))`;
}
