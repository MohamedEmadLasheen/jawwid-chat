import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { AppConfigService } from '../platform/app-config.service';
import { IDENTITY_SERVICE } from '../platform/tokens';
import { actorRefKey, type IdentityService } from '../platform/identity.service';
import { zonesOf } from '../platform/time-zone.service';
import { NotificationPipeline } from '../communication/notifications/notification-pipeline.service';
import {
  ACADEMY_ZONE,
  SENDER_NAMES,
  durationText,
  localParts,
  occasionsOn,
  type GreetingLocale,
  type OccasionKind,
} from './occasion-rules';

/** After this local hour a day's greeting is no longer sent late (a worker that was down all day does not greet at night). */
const LATEST_LOCAL_HOUR = 20;

interface Subject {
  kind: OccasionKind;
  id: string;
  name: string;
  family_id: string | null;
  birth_month: number | null;
  birth_day: number | null;
  joined_on: string | null;
  opted_out: boolean;
  family_opted_out: boolean;
}

/**
 * PD-74 phase 2: the daily birthday and join-anniversary greeting.
 *
 *  - OFF unless chat.config `occasions.greetings_enabled` is true (the super admin's switch; it ships false).
 *  - Each greeting goes at the RECIPIENT's local `occasions.greeting_hour` (their actor_time_zone, else Africa/Cairo), never
 *    later than 20:00 their time, and through NotificationPipeline.emit (their quiet hours, preferences and rate limits).
 *  - One greeting per (occasion, person, year, recipient): the pipeline's dedupe key, so a restart, a second worker or a re-run
 *    sends nothing twice.
 *  - A student is greeted through the parents of the family (active contacts with a login); every other person is greeted
 *    themself. Staff are greeted from the management, everyone else from the academy (the sender text of the greeting).
 *  - Skipped: an inactive person, a person or a family that switched greetings off, a day that is not theirs. 29 February
 *    counts as 28 February in a year without it.
 */
@Injectable()
export class OccasionGreetingService {
  private readonly log = new Logger(OccasionGreetingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly pipeline: NotificationPipeline,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
  ) {}

  /** Send every greeting now due. Returns how many were handed to the pipeline (a repeat is a no-op there). */
  async sweep(now: Date = new Date()): Promise<number> {
    if ((await this.config.get('occasions.greetings_enabled')) !== true) return 0;
    const hourRaw = Number(await this.config.get('occasions.greeting_hour'));
    const hour = Number.isInteger(hourRaw) && hourRaw >= 0 && hourRaw <= LATEST_LOCAL_HOUR ? hourRaw : 9;

    const subjects = await this.subjects();
    const recipientsOf = await this.recipientsOf(subjects);
    const allRecipients = [...new Set([...recipientsOf.values()].flat().map((r) => r.id))];
    const zones = await zonesOf(this.prisma, allRecipients);
    const people = await this.identity.resolveActors(
      [...new Map([...recipientsOf.values()].flat().map((r) => [r.id, { actorId: r.id, actorKind: r.kind }])).values()],
    );
    const withDevice = await this.devicesOf(allRecipients);

    let handed = 0;
    for (const s of subjects) {
      if (s.opted_out || s.family_opted_out) continue;
      for (const r of recipientsOf.get(`${s.kind}:${s.id}`) ?? []) {
        const person = people.get(actorRefKey({ actorId: r.id, actorKind: r.kind }));
        if (!person || !person.isActive) continue;
        const local = localParts(now, zones.get(r.id) ?? ACADEMY_ZONE);
        if (local.hour < hour || local.hour > LATEST_LOCAL_HOUR) continue;
        for (const due of occasionsOn({ birthMonth: s.birth_month, birthDay: s.birth_day, joinedOn: s.joined_on }, local.day)) {
          const locale: GreetingLocale = person.locale === 'en' ? 'en' : 'ar';
          const from = s.kind === 'staff' ? 'management' : 'academy';
          const eventType = due.occasion === 'birthday' ? 'occasion_birthday' : 'occasion_anniversary';
          try {
            await this.pipeline.emit({
              dedupeKey: `occasion:${due.occasion}:${s.kind}:${s.id}:${local.day.slice(0, 4)}:${r.id}`,
              ruleKey: null,
              eventType,
              templateKey: eventType,
              recipientId: r.id,
              locale,
              channel: 'push',
              priority: 'normal',
              respectQuietHours: true,
              push: withDevice.has(r.id),
              familyId: r.familyId,
              subject: { type: eventType, id: s.id },
              refs: { occasion: due.occasion, subjectKind: s.kind, from },
              variables: {
                name: s.name,
                sender: SENDER_NAMES[from][locale],
                ...(due.years !== null ? { years: due.years, duration: durationText(due.years, locale) } : {}),
              },
              scheduledAt: now,
            });
            handed += 1;
          } catch (e) {
            // One person's failure never stops the rest; the next pass tries again (the dedupe key makes that safe).
            this.log.warn(`occasion greeting not sent for one recipient: ${(e as Error).name}`);
          }
        }
      }
    }
    return handed;
  }

  /** Every active person with a date to celebrate. A student's birth date is the enrolment's when it has one. */
  private subjects(): Promise<Subject[]> {
    return this.prisma.$queryRaw<Subject[]>`
      SELECT 'staff'::text AS kind, s.id::text AS id, s.name, NULL::text AS family_id,
             o.birth_month::int AS birth_month, o.birth_day::int AS birth_day,
             to_char(coalesce(o.joined_on, (s.created_at AT TIME ZONE 'Africa/Cairo')::date), 'YYYY-MM-DD') AS joined_on,
             coalesce(o.opted_out, false) AS opted_out, false AS family_opted_out
        FROM chat.staff s LEFT JOIN chat.person_occasion o ON o.staff_id = s.id
       WHERE s.is_active AND s.left_at IS NULL
      UNION ALL
      SELECT 'teacher', t.id::text, t.name, NULL,
             o.birth_month::int, o.birth_day::int,
             to_char(coalesce(o.joined_on, (t.created_at AT TIME ZONE 'Africa/Cairo')::date), 'YYYY-MM-DD'),
             coalesce(o.opted_out, false), false
        FROM chat.teacher t LEFT JOIN chat.person_occasion o ON o.teacher_id = t.id
       WHERE t.is_active AND t.left_at IS NULL
      UNION ALL
      SELECT 'contact', c.id::text, c.name, c.family_id::text,
             o.birth_month::int, o.birth_day::int,
             to_char(coalesce(o.joined_on, (c.created_at AT TIME ZONE 'Africa/Cairo')::date), 'YYYY-MM-DD'),
             coalesce(o.opted_out, false), coalesce(fs.opted_out, false)
        FROM chat.contact c
        LEFT JOIN chat.person_occasion o ON o.contact_id = c.id
        LEFT JOIN chat.family_occasion_setting fs ON fs.family_id = c.family_id
       WHERE c.is_active
      UNION ALL
      SELECT 'learner', l.id::text, l.name, l.family_id::text,
             CASE WHEN e.birth_date IS NOT NULL THEN extract(month FROM e.birth_date)::int ELSE o.birth_month::int END,
             CASE WHEN e.birth_date IS NOT NULL THEN extract(day FROM e.birth_date)::int ELSE o.birth_day::int END,
             to_char(coalesce(o.joined_on, (l.created_at AT TIME ZONE 'Africa/Cairo')::date), 'YYYY-MM-DD'),
             coalesce(o.opted_out, false), coalesce(fs.opted_out, false)
        FROM chat.learner l
        LEFT JOIN chat.person_occasion o ON o.learner_id = l.id
        LEFT JOIN chat.learner_enrollment e ON e.learner_id = l.id
        LEFT JOIN chat.family_occasion_setting fs ON fs.family_id = l.family_id`;
  }

  /** Who is told about each subject: themself, or (a student) the active parents with a login in the family. */
  private async recipientsOf(subjects: readonly Subject[]): Promise<Map<string, Array<{ id: string; kind: 'staff' | 'teacher' | 'contact'; familyId: string | null }>>> {
    const out = new Map<string, Array<{ id: string; kind: 'staff' | 'teacher' | 'contact'; familyId: string | null }>>();
    const familyIds = [...new Set(subjects.filter((s) => s.kind === 'learner' && s.family_id).map((s) => s.family_id!))];
    const parents = familyIds.length
      ? await this.prisma.contact.findMany({
          where: { familyId: { in: familyIds }, isActive: true, accountId: { not: null } },
          select: { id: true, familyId: true },
        })
      : [];
    const byFamily = new Map<string, Array<{ id: string; kind: 'contact'; familyId: string }>>();
    for (const p of parents) byFamily.set(p.familyId, [...(byFamily.get(p.familyId) ?? []), { id: p.id, kind: 'contact', familyId: p.familyId }]);
    for (const s of subjects) {
      const key = `${s.kind}:${s.id}`;
      if (s.kind === 'learner') out.set(key, s.family_id ? (byFamily.get(s.family_id) ?? []) : []);
      else out.set(key, [{ id: s.id, kind: s.kind, familyId: s.family_id }]);
    }
    return out;
  }

  /** Who has at least one active, non-VoIP device (a VoIP token takes calls only). */
  private async devicesOf(ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.deviceToken.findMany({
      where: { actorId: { in: [...ids] }, isActive: true, isVoip: false },
      select: { actorId: true },
      distinct: ['actorId'],
    });
    return new Set(rows.map((r) => r.actorId));
  }
}
