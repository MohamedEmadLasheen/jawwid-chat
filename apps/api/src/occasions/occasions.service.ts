import { Inject, Injectable } from '@nestjs/common';
import { anyMatch, idMatch, nameMatch } from '../search/search-query';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import type { Actor } from '../platform/types';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { parseBirthDate } from './occasion-dates';
import {
  ACADEMY_ZONE,
  localDay,
  parseBirthPatch,
  parseJoinedOn,
  parseKind,
  parseOptedOut,
  type OccasionKind,
} from './occasion-rules';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_DEFAULT = 50;
const PAGE_MAX = 100;

export interface OccasionPersonDto {
  kind: OccasionKind;
  id: string;
  name: string;
  familyId: string | null;
  isActive: boolean;
  /** The day they joined Jawwid, `YYYY-MM-DD`, as entered by a person; null = not entered (no anniversary greeting). */
  joinedOn: string | null;
  /** 'admin' when joinedOn is set; never a default from the account's creation day. */
  joinedSource: 'admin' | null;
  /** Day and month always; the year only when given. null = no birth date known. */
  birth: { month: number; day: number; year: number | null; source: 'profile' | 'enrolment' } | null;
  optedOut: boolean;
  familyOptedOut: boolean;
}

interface Row {
  kind: OccasionKind;
  id: string;
  name: string;
  family_id: string | null;
  is_active: boolean;
  joined_on: string | null;
  joined_source: string;
  has_row: boolean;
  birth_month: number | null;
  birth_day: number | null;
  birth_year: number | null;
  enrol_birth: string | null;
  opted_out: boolean | null;
  family_opted_out: boolean | null;
}

/**
 * PD-74 phase 1: birthdays and join anniversaries -- the data and the off switches.
 *
 *  - Who: the super admin and department managers (`manager`). A birth date is visible to them and to the person themself
 *    (the person's own edit waits for the next app build). Every route decides here, never in the controller.
 *  - A student's birth date is read from chat.learner_enrollment.birth_date (the only place it is recorded); this service is
 *    the one reader of it for occasions. When the enrolment has none, an administrator may give day and month here.
 *  - `joined_on` is the day a person entered (an administrator, or the child's supervisor on the student page); empty means
 *    no anniversary greeting. It never falls back to the account's creation day.
 *  - Every change is one transaction with one audit line.
 */
@Injectable()
export class OccasionsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  private async requireManager(actorId: string): Promise<Actor> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    if (
      !actor.isActive ||
      actor.kind !== ActorKind.STAFF ||
      (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.MANAGER)
    ) {
      throw new CommError(CommErrorCode.OCCASION_FORBIDDEN, 'only the super admin and managers may see birth and join dates', 403);
    }
    return actor;
  }

  private notFound() {
    return new CommError(CommErrorCode.OCCASION_NOT_FOUND, 'person not found', 404);
  }

  /** The people, one page. `q` matches the name; `kind` narrows; inactive people are left out. */
  async list(
    actorId: string,
    q: { kind?: unknown; q?: unknown; limit?: unknown; offset?: unknown; optedOut?: unknown },
  ): Promise<{ people: OccasionPersonDto[]; nextOffset: number | null }> {
    const actor = await this.requireManager(actorId);
    const kind = q.kind === undefined || q.kind === '' ? null : parseKind(q.kind);
    const text = typeof q.q === 'string' ? q.q.trim().slice(0, 80) : '';
    const asked = Number(q.limit);
    const limit = Number.isInteger(asked) && asked >= 1 ? Math.min(asked, PAGE_MAX) : PAGE_DEFAULT;
    const offsetAsked = Number(q.offset);
    const offset = Number.isInteger(offsetAsked) && offsetAsked >= 0 ? offsetAsked : 0;
    const onlyOff = q.optedOut === 'true' || q.optedOut === true;
    const rows = await this.query(actor.organizationId!, {
      kind,
      text,
      onlyOff,
      limit: limit + 1,
      offset,
    });
    return {
      people: rows.slice(0, limit).map((r) => this.dto(r)),
      nextOffset: rows.length > limit ? offset + limit : null,
    };
  }

  async get(actorId: string, kindRaw: unknown, id: string): Promise<OccasionPersonDto> {
    const actor = await this.requireManager(actorId);
    const kind = parseKind(kindRaw);
    if (!UUID.test(id)) throw this.notFound();
    const [row] = await this.query(actor.organizationId!, { kind, id, limit: 1, offset: 0 });
    if (!row) throw this.notFound();
    return this.dto(row);
  }

  /** Only the fields sent change. Birth day + month go together; null clears. */
  async update(actorId: string, kindRaw: unknown, id: string, body: Record<string, unknown>): Promise<OccasionPersonDto> {
    const actor = await this.requireManager(actorId);
    const kind = parseKind(kindRaw);
    if (!UUID.test(id)) throw this.notFound();
    const org = actor.organizationId!;
    const [current] = await this.query(org, { kind, id, limit: 1, offset: 0 });
    if (!current) throw this.notFound();

    // Owner 2026-12-17: the person forms send one `birthDate` (YYYY-MM-DD, null clears); it is the same as month + day + year.
    if ('birthDate' in body) {
      const d = parseBirthDate(body.birthDate, localDay(new Date(), ACADEMY_ZONE));
      const { birthDate: _drop, ...rest } = body;
      body = { ...rest, birthMonth: d?.month ?? null, birthDay: d?.day ?? null, birthYear: d?.year ?? null };
    }
    const touchesBirth = ['birthMonth', 'birthDay', 'birthYear'].some((k) => k in body);
    if (touchesBirth && kind === 'learner' && current.enrol_birth) {
      throw new CommError(CommErrorCode.OCCASION_BIRTH_IN_ENROLMENT, "this student's birth date is in the student's details; edit it there", 409);
    }
    const birth = parseBirthPatch(body, { month: current.birth_month, day: current.birth_day, year: current.birth_year });
    const joinedOn = 'joinedOn' in body ? parseJoinedOn(body.joinedOn, localDay(new Date(), ACADEMY_ZONE)) : undefined;
    const optedOut = 'optedOut' in body ? parseOptedOut(body.optedOut) : undefined;
    if (birth === null && joinedOn === undefined && optedOut === undefined) {
      throw new CommError(CommErrorCode.OCCASION_INVALID, 'nothing to change', 400);
    }
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 200) : 'occasion details edited by an administrator';

    const fk: { staffId: string } | { teacherId: string } | { contactId: string } | { learnerId: string } =
      kind === 'staff' ? { staffId: id } : kind === 'teacher' ? { teacherId: id } : kind === 'contact' ? { contactId: id } : { learnerId: id };
    const data: Prisma.PersonOccasionUncheckedUpdateInput = { updatedBy: actor.actorId, updatedAt: new Date() };
    if (birth) Object.assign(data, { birthMonth: birth.month, birthDay: birth.day, birthYear: birth.year });
    // null clears the day: no anniversary greeting until one is entered.
    if (joinedOn !== undefined) Object.assign(data, { joinedOn: joinedOn ? new Date(`${joinedOn}T00:00:00Z`) : null, joinedSource: 'admin' });
    if (optedOut !== undefined) data.optedOut = optedOut;

    await this.prisma.$transaction(async (tx) => {
      await tx.personOccasion.upsert({
        where: fk,
        update: data,
        create: {
          organizationId: org,
          ...fk,
          joinedSource: 'admin',
          ...(data as Prisma.PersonOccasionUncheckedCreateInput),
        },
      });
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'occasion.person_updated',
        entity: `occasion_${kind}`,
        entityId: id,
        before: this.auditShape(current),
        after: {
          ...(birth ? { birth: birth.month === null ? null : { month: birth.month, day: birth.day, year: birth.year } } : {}),
          ...(joinedOn !== undefined ? { joinedOn } : {}),
          ...(optedOut !== undefined ? { optedOut } : {}),
        },
        reason,
      });
    });
    return this.get(actorId, kind, id);
  }

  /** A family's off switch. */
  async setFamilyOptOut(actorId: string, familyId: string, body: Record<string, unknown>): Promise<{ familyId: string; optedOut: boolean }> {
    const actor = await this.requireManager(actorId);
    if (!UUID.test(familyId)) throw this.notFound();
    const optedOut = parseOptedOut(body.optedOut);
    const org = actor.organizationId!;
    const family = await this.prisma.family.findFirst({ where: { id: familyId, organizationId: org }, select: { id: true } });
    if (!family) throw this.notFound();
    const before = await this.prisma.familyOccasionSetting.findUnique({ where: { familyId } });
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 200) : 'family occasion switch changed by an administrator';
    await this.prisma.$transaction(async (tx) => {
      await tx.familyOccasionSetting.upsert({
        where: { familyId },
        update: { optedOut, updatedBy: actor.actorId, updatedAt: new Date() },
        create: { organizationId: org, familyId, optedOut, updatedBy: actor.actorId },
      });
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'occasion.family_switch',
        entity: 'occasion_family',
        entityId: familyId,
        before: { optedOut: before?.optedOut ?? false },
        after: { optedOut },
        reason,
      });
    });
    return { familyId, optedOut };
  }

  // ------------------------------------------------------------------

  private auditShape(r: Row) {
    return {
      birth: r.birth_month === null ? null : { month: r.birth_month, day: r.birth_day, year: r.birth_year },
      joinedOn: r.joined_on,
      optedOut: r.opted_out ?? false,
    };
  }

  private dto(r: Row): OccasionPersonDto {
    const enrol = r.enrol_birth ? { month: Number(r.enrol_birth.slice(5, 7)), day: Number(r.enrol_birth.slice(8, 10)), year: Number(r.enrol_birth.slice(0, 4)) } : null;
    return {
      kind: r.kind,
      id: r.id,
      name: r.name,
      familyId: r.family_id,
      isActive: r.is_active,
      joinedOn: r.joined_on,
      joinedSource: r.joined_on ? 'admin' : null,
      birth: enrol
        ? { ...enrol, source: 'enrolment' }
        : r.birth_month !== null && r.birth_day !== null
          ? { month: r.birth_month, day: r.birth_day, year: r.birth_year, source: 'profile' }
          : null,
      optedOut: r.opted_out ?? false,
      familyOptedOut: r.family_opted_out ?? false,
    };
  }

  /** One union over the four kinds, so a person is read the same way everywhere. */
  private query(
    org: string,
    f: { kind?: OccasionKind | null; id?: string; text?: string; onlyOff?: boolean; limit: number; offset: number },
  ): Promise<Row[]> {
    return this.prisma.$queryRaw<Row[]>(Prisma.sql`
      WITH people AS (
        SELECT 'staff'::text AS kind, s.id, s.name, NULL::uuid AS family_id, s.is_active,
               to_char(o.joined_on, 'YYYY-MM-DD') AS joined_on,
               coalesce(o.joined_source, 'default') AS joined_source, (o.id IS NOT NULL) AS has_row,
               o.birth_month::int, o.birth_day::int, o.birth_year::int, NULL::text AS enrol_birth, o.opted_out, NULL::boolean AS family_opted_out
          FROM chat.staff s LEFT JOIN chat.person_occasion o ON o.staff_id = s.id
         WHERE s.organization_id = ${org}::uuid
        UNION ALL
        SELECT 'teacher', t.id, t.name, NULL, t.is_active,
               to_char(o.joined_on, 'YYYY-MM-DD'),
               coalesce(o.joined_source, 'default'), (o.id IS NOT NULL),
               o.birth_month::int, o.birth_day::int, o.birth_year::int, NULL, o.opted_out, NULL
          FROM chat.teacher t LEFT JOIN chat.person_occasion o ON o.teacher_id = t.id
         WHERE t.organization_id = ${org}::uuid
        UNION ALL
        SELECT 'contact', c.id, c.name, c.family_id, c.is_active,
               to_char(o.joined_on, 'YYYY-MM-DD'),
               coalesce(o.joined_source, 'default'), (o.id IS NOT NULL),
               o.birth_month::int, o.birth_day::int, o.birth_year::int, NULL, o.opted_out, fs.opted_out
          FROM chat.contact c LEFT JOIN chat.person_occasion o ON o.contact_id = c.id LEFT JOIN chat.family_occasion_setting fs ON fs.family_id = c.family_id
         WHERE c.organization_id = ${org}::uuid
        UNION ALL
        SELECT 'learner', l.id, l.name, l.family_id, true,
               to_char(o.joined_on, 'YYYY-MM-DD'),
               coalesce(o.joined_source, 'default'), (o.id IS NOT NULL),
               o.birth_month::int, o.birth_day::int, o.birth_year::int, to_char(e.birth_date, 'YYYY-MM-DD'), o.opted_out, fs.opted_out
          FROM chat.learner l LEFT JOIN chat.person_occasion o ON o.learner_id = l.id
          LEFT JOIN chat.learner_enrollment e ON e.learner_id = l.id LEFT JOIN chat.family_occasion_setting fs ON fs.family_id = l.family_id
         WHERE l.organization_id = ${org}::uuid AND l.purged_at IS NULL
      )
      SELECT kind, id::text AS id, name, family_id::text AS family_id, is_active, joined_on, joined_source, has_row,
             birth_month, birth_day, birth_year, enrol_birth, opted_out, family_opted_out
        FROM people
       WHERE is_active
         ${f.kind ? Prisma.sql`AND kind = ${f.kind}` : Prisma.empty}
         ${f.id ? Prisma.sql`AND id = ${f.id}::uuid` : Prisma.empty}
         AND ${anyMatch(f.text ?? '', (m) => [nameMatch(Prisma.sql`name`, m), idMatch(Prisma.sql`id`, m)])}
         ${f.onlyOff ? Prisma.sql`AND (coalesce(opted_out, false) OR coalesce(family_opted_out, false))` : Prisma.empty}
       ORDER BY kind, name, id
       LIMIT ${f.limit} OFFSET ${f.offset}`);
  }
}
