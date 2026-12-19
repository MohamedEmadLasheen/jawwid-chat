import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { AppConfigService } from '../platform/app-config.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import type { Actor } from '../platform/types';
import { zonesOf } from '../platform/time-zone.service';
import { ActorKind } from '../communication/contracts/vocab';
import { TemplateService } from '../communication/notifications/template.service';
import { ACADEMY_ZONE, SENDER_NAMES, durationText, localDay, occasionsOn, type GreetingLocale } from './occasion-rules';
import { parseBirthDate, writeOccasionDates } from './occasion-dates';

export interface OccasionTodayItem {
  /** Stable for one occasion of one person in one year: the app remembers it was shown. */
  id: string;
  occasion: 'birthday' | 'anniversary';
  /** Whose occasion it is: the signed-in teacher, or (a parent's account) one of the family's children. */
  subject: { kind: 'teacher' | 'learner'; name: string; isSelf: boolean };
  /** Full years, an anniversary only. */
  years: number | null;
  /** The approved greeting text of the academy's templates (`inbox.occasion_*`), in the account's language. */
  title: string;
  body: string;
}

export interface OccasionTodayDto {
  /** The account's own calendar day, `YYYY-MM-DD`. */
  day: string;
  occasions: OccasionTodayItem[];
}

export interface MyBirthDateDto {
  /** `YYYY-MM-DD`, or null when none is recorded. */
  birthDate: string | null;
  /** Whether this account may edit it in the app (a teacher: their own). */
  editable: boolean;
}

interface SubjectRow {
  kind: 'teacher' | 'learner';
  id: string;
  name: string;
  birth_month: number | null;
  birth_day: number | null;
  joined_on: string | null;
  opted_out: boolean;
  family_opted_out: boolean;
}

/**
 * PD-74 in the app (owner, 2026-12-19): the signed-in person's own birthday and join anniversary, celebrated inside the app,
 * and a teacher's own edit of their birth date.
 *
 *  - WHOSE. Nothing here takes a person id: the caller is the token. A teacher's subject is the caller's own teacher row.
 *    The system has no student login (a child uses the parent's device), so a parent's account is shown the occasions of the
 *    family's own children -- the same people, and the same text, the greeting job already sends to the family.
 *  - ONLY WHEN ON. The celebration follows the greeting switch (`occasions.greetings_enabled`, ships off) and the same
 *    per-person and per-family off switches; with the switch off, nothing is returned.
 *  - The text is the academy's own approved wording (`inbox.occasion_birthday` / `inbox.occasion_anniversary`, edited only by the super admin);
 *    the app invents none. Staff are not served (`@NotForStaff()` and again here).
 *  - The birth date of a teacher is written with the existing helpers and one audit line; no other kind is writable from here.
 */
@Injectable()
export class MeOccasionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  private async actorOf(actorId: string): Promise<Actor> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    if (!actor.isActive || (actor.kind !== ActorKind.TEACHER && actor.kind !== ActorKind.CONTACT)) {
      throw new CommError(CommErrorCode.OCCASION_FORBIDDEN, 'occasions in the app are for teachers and families', 403);
    }
    return actor;
  }

  async today(actorId: string, now: Date = new Date()): Promise<OccasionTodayDto> {
    const actor = await this.actorOf(actorId);
    const zone = (await zonesOf(this.prisma, [actorId])).get(actorId) ?? ACADEMY_ZONE;
    const day = localDay(now, zone);
    this.config.invalidate();
    if ((await this.config.get('occasions.greetings_enabled')) !== true) return { day, occasions: [] };

    const locale: GreetingLocale = actor.locale === 'en' ? 'en' : 'ar';
    const subjects = actor.kind === ActorKind.TEACHER ? await this.teacher(actorId) : await this.children(actor.familyId);
    const year = day.slice(0, 4);
    const templates = await this.templates(locale);
    const out: OccasionTodayItem[] = [];
    for (const s of subjects) {
      if (s.opted_out || s.family_opted_out) continue;
      for (const due of occasionsOn({ birthMonth: s.birth_month, birthDay: s.birth_day, joinedOn: s.joined_on }, day)) {
        const tpl = templates.get(due.occasion === 'birthday' ? 'occasion_birthday' : 'occasion_anniversary');
        if (!tpl) continue;
        const vars = {
          name: s.name,
          sender: SENDER_NAMES.academy[locale],
          ...(due.years !== null ? { years: due.years, duration: durationText(due.years, locale) } : {}),
        };
        out.push({
          id: `${due.occasion}:${s.kind}:${s.id}:${year}`,
          occasion: due.occasion,
          subject: { kind: s.kind, name: s.name, isSelf: s.kind === 'teacher' },
          years: due.years,
          title: TemplateService.interpolate(tpl.title, vars),
          body: TemplateService.interpolate(tpl.body, vars),
        });
      }
    }
    return { day, occasions: out };
  }

  async birthDate(actorId: string): Promise<MyBirthDateDto> {
    const actor = await this.actorOf(actorId);
    if (actor.kind !== ActorKind.TEACHER) return { birthDate: null, editable: false };
    const row = await this.prisma.personOccasion.findUnique({ where: { teacherId: actorId } });
    return { birthDate: birthString(row), editable: true };
  }

  /** A teacher sets (or clears) their OWN birth date. A real day from 1900, not in the future. */
  async setBirthDate(actorId: string, body: unknown, now: Date = new Date()): Promise<MyBirthDateDto> {
    const actor = await this.actorOf(actorId);
    if (actor.kind !== ActorKind.TEACHER || !actor.organizationId) {
      throw new CommError(CommErrorCode.OCCASION_FORBIDDEN, 'only a teacher edits their own birth date in the app', 403);
    }
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>).birthDate : undefined;
    if (raw === undefined) throw new CommError(CommErrorCode.OCCASION_INVALID, 'birthDate is required (YYYY-MM-DD, or null to clear)', 400);
    const birth = parseBirthDate(raw, localDay(now, ACADEMY_ZONE));
    await this.prisma.$transaction((tx) =>
      writeOccasionDates(tx, {
        organizationId: actor.organizationId!,
        kind: 'teacher',
        id: actorId,
        actorId,
        dates: { birth },
        reason: 'own birth date edited by the person in the app',
      }),
    );
    return this.birthDate(actorId);
  }

  private async templates(locale: GreetingLocale): Promise<Map<string, { title: string; body: string }>> {
    const rows = await this.prisma.notificationTemplate.findMany({
      where: { key: { in: ['inbox.occasion_birthday', 'inbox.occasion_anniversary'] }, locale, isActive: true },
      orderBy: { version: 'desc' },
    });
    const out = new Map<string, { title: string; body: string }>();
    for (const r of rows) {
      const key = r.key.slice('inbox.'.length);
      if (!out.has(key)) out.set(key, { title: r.title, body: r.body });
    }
    return out;
  }

  private teacher(id: string): Promise<SubjectRow[]> {
    return this.prisma.$queryRaw<SubjectRow[]>`
      SELECT 'teacher'::text AS kind, t.id::text AS id, t.name,
             o.birth_month::int AS birth_month, o.birth_day::int AS birth_day,
             to_char(o.joined_on, 'YYYY-MM-DD') AS joined_on,
             coalesce(o.opted_out, false) AS opted_out, false AS family_opted_out
        FROM chat.teacher t LEFT JOIN chat.person_occasion o ON o.teacher_id = t.id
       WHERE t.id = ${id}::uuid AND t.is_active AND t.left_at IS NULL`;
  }

  /** The family's children, as the greeting job reads them: the enrolment's birth date wins over the one an administrator gave. */
  private children(familyId: string | undefined): Promise<SubjectRow[]> {
    if (!familyId) return Promise.resolve([]);
    return this.prisma.$queryRaw<SubjectRow[]>`
      SELECT 'learner'::text AS kind, l.id::text AS id, l.name,
             CASE WHEN e.birth_date IS NOT NULL THEN extract(month FROM e.birth_date)::int ELSE o.birth_month::int END AS birth_month,
             CASE WHEN e.birth_date IS NOT NULL THEN extract(day FROM e.birth_date)::int ELSE o.birth_day::int END AS birth_day,
             to_char(o.joined_on, 'YYYY-MM-DD') AS joined_on,
             coalesce(o.opted_out, false) AS opted_out, coalesce(fs.opted_out, false) AS family_opted_out
        FROM chat.learner l
        LEFT JOIN chat.person_occasion o ON o.learner_id = l.id
        LEFT JOIN chat.learner_enrollment e ON e.learner_id = l.id
        LEFT JOIN chat.family_occasion_setting fs ON fs.family_id = l.family_id
       WHERE l.family_id = ${familyId}::uuid AND l.purged_at IS NULL
       ORDER BY l.name`;
  }
}

function birthString(r: { birthMonth: number | null; birthDay: number | null; birthYear: number | null } | null): string | null {
  if (!r?.birthMonth || !r.birthDay || !r.birthYear) return null;
  const p = (n: number, w: number) => String(n).padStart(w, '0');
  return `${p(r.birthYear, 4)}-${p(r.birthMonth, 2)}-${p(r.birthDay, 2)}`;
}
