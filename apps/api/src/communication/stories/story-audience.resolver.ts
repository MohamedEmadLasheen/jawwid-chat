import { Injectable } from '@nestjs/common';
import { familyPlans } from './family-plan';
import { PrismaService } from '../../platform/prisma.service';
import { CommError, CommErrorCode } from '../../platform/errors';
import type { Actor } from '../../platform/types';
import { isPrimarySupervisor, managedDepartmentKind, supervisedFamilyIds } from '../../platform/supervisor-scope';
import {
  ActorKind,
  ConversationType,
  StaffRole,
  StoryAudienceKind,
  SUBSCRIPTION_PLAN_MONTHS,
  UNSCOPED_STORY_AUDIENCE_KINDS,
} from '../contracts/vocab';

/** One clause of an authored audience. */
export interface AudienceClause {
  kind: string;
  refId?: string | null;
  /** kind = segment only. Parsed by `parseSegmentFilter`, never trusted as typed. */
  filter?: unknown;
}

/**
 * A `segment` clause: who, and -- for families -- which of them.
 *
 * Every dimension is a set of accepted values, ANDed with the others; an empty
 * or absent set accepts everyone. The family dimensions are only meaningful
 * when `who` is `families`: a teacher has no plan, no children and no country
 * in this schema, so a filter that named one for "everyone" would silently
 * drop every teacher -- refused instead.
 */
export interface StorySegmentFilter {
  who: 'everyone' | 'families' | 'teachers';
  /** Subscription PLAN length in months: 1, 3, 6, 12. */
  planMonths: number[];
  /** Number of children: 1, 2, 3, or 4 meaning "four or more". */
  children: number[];
  /** ISO 3166-1 alpha-2. */
  countries: string[];
}

export const CHILDREN_FOUR_OR_MORE = 4;

/** Validate a client-supplied segment filter. Throws STORY_AUDIENCE_INVALID. */
export function parseSegmentFilter(raw: unknown): StorySegmentFilter {
  const bad = (why: string) =>
    new CommError(CommErrorCode.STORY_AUDIENCE_INVALID, `segment: ${why}`, 400);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw bad('a filter object is required');
  const o = raw as Record<string, unknown>;
  const known = new Set(['who', 'planMonths', 'children', 'countries']);
  for (const k of Object.keys(o)) if (!known.has(k)) throw bad(`unknown field "${k}"`);

  if (o.who !== 'everyone' && o.who !== 'families' && o.who !== 'teachers') {
    throw bad('"who" must be everyone, families or teachers');
  }
  const list = (key: string, ok: (v: unknown) => boolean, max: number): unknown[] => {
    const v = o[key];
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > max || !v.every(ok)) throw bad(`"${key}" is not a valid list`);
    return [...new Set(v)];
  };
  const plans: readonly number[] = SUBSCRIPTION_PLAN_MONTHS;
  const filter: StorySegmentFilter = {
    who: o.who,
    planMonths: list('planMonths', (v) => typeof v === 'number' && plans.includes(v), 4) as number[],
    children: list(
      'children',
      (v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= CHILDREN_FOUR_OR_MORE,
      4,
    ) as number[],
    countries: list('countries', (v) => typeof v === 'string' && /^[A-Z]{2}$/.test(v), 250) as string[],
  };
  const narrowed = filter.planMonths.length + filter.children.length + filter.countries.length > 0;
  if (narrowed && filter.who !== 'families') {
    throw bad('plan, children and country narrow families only; choose "families" to use them');
  }
  return filter;
}

/** True when a family with these facts is inside the filter. */
export function familyMatchesSegment(
  f: StorySegmentFilter,
  // `planMonths`: the family's current plan(s) from its children's subscriptions (family-plan.ts). Without it the plan typed on the family.
  family: { countryCode: string | null; subscriptionPlanMonths: number | null; childCount: number; planMonths?: readonly number[] },
): boolean {
  if (f.countries.length && (!family.countryCode || !f.countries.includes(family.countryCode))) return false;
  if (f.planMonths.length) {
    const plans = family.planMonths ?? (family.subscriptionPlanMonths === null ? [] : [family.subscriptionPlanMonths]);
    if (!plans.some((p) => f.planMonths.includes(p))) return false;
  }
  if (f.children.length) {
    const bucket = Math.min(family.childCount, CHILDREN_FOUR_OR_MORE);
    if (family.childCount === 0 || !f.children.includes(bucket)) return false;
  }
  return true;
}

/** The shape of the organization's families, for the targeting controls. Counts only. */
export interface StoryAudienceFacts {
  families: number;
  contacts: number;
  teachers: number;
  countries: Array<{ code: string; families: number }>;
  plans: Array<{ months: number; families: number }>;
  /** Bucket 4 means four or more. */
  children: Array<{ bucket: number; families: number }>;
  unknownCountry: number;
  unknownPlan: number;
  noChildren: number;
}

/**
 * How far an author's audience may reach (owner decisions 2026-12-14, PD-72).
 *  - `org`: the super admin, and every actor this rule does not narrow (a manager of another department such as sales,
 *    which keeps today's behaviour; non-staff never publish).
 *  - `supervisor`: her own students' families only.
 *  - `operations`: the Operations department manager: families only (never teachers), whole organization.
 *  - `teachers`: the Teachers department manager: teachers only (never families), whole organization.
 *  - `targeted`: any other staff member with no learners: NO broadcast clause (all_families, all_teachers, segment);
 *    the targeted clauses within her reach (family, contact, conversation, teacher) stay.
 */
export type AuthorReach = 'org' | 'supervisor' | 'operations' | 'teachers' | 'targeted';

/**
 * How a story's audience is re-judged AFTER publish. `snapshot` judges the audience clauses as they were set when the
 * story went out: the clause says who matches (everyone / families / teachers / a segment), and the publisher's CURRENT
 * permissions are not asked (a publisher who has since lost a role, a learner or left must not hide a live story from
 * the people it was addressed to). Without `snapshot` the publisher's still-current scope applies, as at publish (a
 * supervisor's "all families" stays her own families). `onlyActorId` narrows the judgement to one person (the reader
 * opening the app).
 */
export type AudienceJudgement = { snapshot?: boolean; onlyActorId?: string };

export interface ResolvedRecipient {
  actorId: string;
  actorKind: string;
  /** Which clause first matched. Reporting only, never an authorization input. */
  matchedKind: string;
  /** A contact's family. Used to honour the message-the-publisher reach rule. */
  familyId?: string | null;
}

export interface ResolvedAudience {
  recipients: ResolvedRecipient[];
  /** Distinct families reached, for the publisher's confirmation screen. */
  familyCount: number;
}

/**
 * Turns an authored audience into people.
 *
 * ## The two rules this file exists to hold
 *
 * 1. A CLIENT NEVER NAMES A RECIPIENT. Every route takes clauses ("all
 *    families", "this class group") and never actor ids. There is no field
 *    anywhere on the story API that a caller could use to add somebody to an
 *    audience directly, so "can a publisher push a story at an arbitrary
 *    person?" is not a check that can be forgotten -- it is unrepresentable.
 *
 * 2. EVERY CLAUSE IS VALIDATED UNDER THE AUTHOR'S OWN SCOPE. Holding the
 *    publisher role is necessary and not sufficient. A clause naming a family,
 *    teacher, contact or conversation outside the author's organization is
 *    refused, so a forged or copied id reaches nobody. A clause that singles
 *    out ONE family -- the family, one of its contacts, or its student group --
 *    must also be a family the author reaches as staff (chat.staff_reaches_family:
 *    the super admin every family, others their own, backup and cover ones;
 *    ADMIN-003), so no publisher can single out another supervisor's family.
 *    The broadcast clauses (all families, a segment) are unchanged.
 *
 * ## Why refusal is loud
 *
 * An out-of-scope clause raises STORY_AUDIENCE_INVALID rather than silently
 * resolving to zero people. Silence would mean an operator who fat-fingers a
 * group id publishes to a smaller audience than they believe they did, and only
 * finds out from the delivery count -- which is the kind of near-miss that reads
 * as "stories are unreliable". It leaks nothing: cross-tenant ids are refused
 * identically to nonexistent ones, because both fail the same organization
 * filter.
 *
 * ## Who can be a recipient
 *
 * Family contacts who are ACTIVE and hold `can_message`, and teachers who are
 * ACTIVE and have not left. `can_message` is reused deliberately rather than
 * invented: it is already what this authorization model means by "a family
 * contact who may communicate" (chat.teacher_parent_authorized,
 * 20260923120000), and a story is communication addressed at them. Staff are
 * never recipients -- a publisher reads the organization's stories through the
 * publisher surface, not through a feed addressed to them.
 */
@Injectable()
export class StoryAudienceResolver {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Validate clauses and resolve them to people.
   *
   * Called twice per story and that is deliberate: once at CREATE so the author
   * is told immediately that a clause is unusable, and again at PUBLISH so the
   * snapshot reflects who exists at the moment it goes out rather than who
   * existed while it was being drafted.
   */
  async resolve(
    author: Actor,
    clauses: AudienceClause[],
    opts: { forceSupervisorScope?: boolean; forceReach?: AuthorReach; certificateStory?: boolean; judge?: AudienceJudgement } = {},
  ): Promise<ResolvedAudience> {
    if (clauses.length === 0) {
      throw new CommError(
        CommErrorCode.STORY_AUDIENCE_EMPTY,
        'a story needs at least one audience clause',
        400,
      );
    }

    for (const clause of clauses) {
      this.assertWellFormed(clause);
    }

    // Deduplicated here as well as by the primary key. The key makes a duplicate
    // row impossible; this makes the RESOLVED COUNT the publisher is shown the
    // number of people rather than the number of matches.
    const byActor = new Map<string, ResolvedRecipient>();
    const familyIds = new Set<string>();

    // A supervisor addresses only her own students' families (owner 2026-12-14): see `supervisorScopeOf`.
    let reach: AuthorReach | 'snapshot' = opts.judge?.snapshot
      ? 'snapshot'
      : (opts.forceReach ?? (opts.forceSupervisorScope ? 'supervisor' : await this.reachOf(author)));
    // A certificate Story (server-set, never from a request) keeps its category-fixed audience for every publisher the
    // new broadcast rule would narrow (a no-learner admin, a department manager); a supervisor stays clamped.
    if (opts.certificateStory && (reach === 'targeted' || reach === 'operations' || reach === 'teachers')) reach = 'org';
    const mine = reach === 'supervisor' ? await this.supervisorScopeOf(author, true) : null;

    for (const clause of clauses) {
      const matched = await this.resolveClause(author, clause, mine, reach, opts.judge?.onlyActorId);
      for (const r of matched.recipients) {
        if (opts.judge?.onlyActorId && r.actorId !== opts.judge.onlyActorId) continue;
        if (!byActor.has(r.actorId)) byActor.set(r.actorId, r);
      }
      for (const f of matched.familyIds) familyIds.add(f);
    }

    return { recipients: [...byActor.values()], familyCount: familyIds.size };
  }

  /**
   * The reach of an author's stories. Precedence: super admin, then a department manager (Operations / Teachers), then a
   * supervisor, then everyone else (targeted clauses only). A manager is never a department member, and only a primary
   * supervisor of the Operations department can hold learners, so the manager-and-supervisor overlap does not occur in
   * practice; the manager scope wins if it ever did. Non-staff and the super admin: `org` (unchanged).
   */
  async reachOf(author: Actor): Promise<AuthorReach> {
    if (author.kind !== ActorKind.STAFF || author.staffRole === 'super_admin') return 'org';
    const dept = await managedDepartmentKind(this.prisma, author.actorId);
    if (dept === 'operations') return 'operations';
    if (dept === 'teachers') return 'teachers';
    // A manager of any other department (sales): today's behaviour, unchanged (flagged for the owner).
    if (dept !== null) return 'org';
    return (await isPrimarySupervisor(this.prisma, author.actorId)) ? 'supervisor' : 'targeted';
  }

  /**
   * The supervisor scope of an author: the set of family ids she may address, or null when she is not clamped.
   *
   * Clamped = a staff author who is not the super admin and supervises at least one learner (a primary
   * supervisor, chat.learner_supervision), or whenever the caller forces it (an announcement send, whose scope was
   * decided by AuthorizationService.announcementSendScope; a supervisor who lost every learner then gets the EMPTY
   * set, never the whole organization). The super admin and every non-supervisor keep their existing behaviour.
   * Deliberately not chat.staff_reaches_family: that also admits a backup and the department manager.
   */
  async supervisorScopeOf(author: Actor, force = false): Promise<Set<string> | null> {
    if (author.kind !== ActorKind.STAFF) return null;
    if (author.staffRole === 'super_admin') return null;
    if (!force && (await this.reachOf(author)) !== 'supervisor') return null;
    return new Set(await supervisedFamilyIds(this.prisma, author.actorId));
  }

  /**
   * The shape of one organization's audience for the targeting controls: counts only (Stories and Announcements).
   * `onlyFamilies` narrows it to those families (a supervisor's own): no teachers, no other family's numbers.
   */
  async facts(org: string, onlyFamilies?: readonly string[], audience: 'all' | 'families' | 'teachers' = 'all'): Promise<StoryAudienceFacts> {
    // A department manager sees the numbers of HIS audience only: the Operations manager no teacher count, the Teachers
    // manager no family number at all.
    if (audience === 'teachers') {
      return {
        families: 0, contacts: 0,
        teachers: await this.prisma.teacher.count({ where: { organizationId: org, isActive: true, leftAt: null } }),
        countries: [], plans: SUBSCRIPTION_PLAN_MONTHS.map((months) => ({ months, families: 0 })),
        children: [1, 2, 3, CHILDREN_FOUR_OR_MORE].map((bucket) => ({ bucket, families: 0 })),
        unknownCountry: 0, unknownPlan: 0, noChildren: 0,
      };
    }
    const famWhere = { purgedAt: null, ...(onlyFamilies ? { id: { in: [...onlyFamilies] } } : {}) };
    const planOf = await familyPlans(this.prisma, org, onlyFamilies ?? null);
    const [families, contacts, teachers] = await Promise.all([
      this.prisma.family.findMany({
        where: { organizationId: org, ...famWhere },
        select: { id: true, countryCode: true, _count: { select: { learners: true } } },
      }),
      this.prisma.contact.count({
        where: { organizationId: org, isActive: true, canMessage: true, ...(onlyFamilies ? { familyId: { in: [...onlyFamilies] } } : {}) },
      }),
      onlyFamilies || audience === 'families' ? Promise.resolve(0) : this.prisma.teacher.count({ where: { organizationId: org, isActive: true, leftAt: null } }),
    ]);

    const countries = new Map<string, number>();
    const plans = new Map<number, number>();
    const children = new Map<number, number>();
    let unknownCountry = 0;
    let unknownPlan = 0;
    let noChildren = 0;
    for (const f of families) {
      if (f.countryCode) countries.set(f.countryCode, (countries.get(f.countryCode) ?? 0) + 1);
      else unknownCountry += 1;
      const familyPlansList = planOf.get(f.id) ?? [];
      for (const months of familyPlansList) plans.set(months, (plans.get(months) ?? 0) + 1);
      if (familyPlansList.length === 0) unknownPlan += 1;
      const n = f._count.learners;
      if (n === 0) noChildren += 1;
      else {
        const bucket = Math.min(n, CHILDREN_FOUR_OR_MORE);
        children.set(bucket, (children.get(bucket) ?? 0) + 1);
      }
    }
    return {
      families: families.length,
      contacts,
      teachers,
      countries: [...countries.entries()]
        .map(([code, n]) => ({ code, families: n }))
        .sort((a, b) => b.families - a.families || a.code.localeCompare(b.code)),
      plans: SUBSCRIPTION_PLAN_MONTHS.map((months) => ({ months, families: plans.get(months) ?? 0 })),
      children: [1, 2, 3, CHILDREN_FOUR_OR_MORE].map((bucket) => ({ bucket, families: children.get(bucket) ?? 0 })),
      unknownCountry,
      unknownPlan,
      noChildren,
    };
  }

  private assertWellFormed(clause: AudienceClause): void {
    const kinds: readonly string[] = Object.values(StoryAudienceKind);
    if (!kinds.includes(clause.kind)) {
      throw new CommError(
        CommErrorCode.STORY_AUDIENCE_INVALID,
        `unknown audience kind "${clause.kind}"`,
        400,
      );
    }
    if (clause.kind === StoryAudienceKind.SEGMENT) {
      parseSegmentFilter(clause.filter);
    } else if (clause.filter !== undefined && clause.filter !== null) {
      throw new CommError(
        CommErrorCode.STORY_AUDIENCE_INVALID,
        `audience kind "${clause.kind}" takes no filter`,
        400,
      );
    }
    const unscoped = UNSCOPED_STORY_AUDIENCE_KINDS.has(clause.kind);
    if (unscoped && clause.refId) {
      throw new CommError(
        CommErrorCode.STORY_AUDIENCE_INVALID,
        `audience kind "${clause.kind}" names no particular record and takes no refId`,
        400,
      );
    }
    if (!unscoped && !clause.refId) {
      throw new CommError(
        CommErrorCode.STORY_AUDIENCE_INVALID,
        `audience kind "${clause.kind}" requires a refId`,
        400,
      );
    }
  }

  private async resolveClause(
    author: Actor,
    clause: AudienceClause,
    mine: Set<string> | null,
    reach: AuthorReach | 'snapshot' = 'org',
    onlyActorId?: string,
  ): Promise<{ recipients: ResolvedRecipient[]; familyIds: string[] }> {
    if (reach !== 'snapshot') this.assertClauseInReach(clause, reach);
    // Every query below is filtered by the author's own organization. It is the
    // outermost scope and is applied even for the clauses that look global:
    // `all_families` means every family in THIS academy.
    const org = author.organizationId;

    switch (clause.kind) {
      case StoryAudienceKind.ALL_FAMILIES:
        // A supervisor's "all families" is HER families.
        return this.contactsWhere(
          { ...(org ? { organizationId: org } : {}), ...(mine ? { familyId: { in: [...mine] } } : {}) },
          clause.kind,
        );

      case StoryAudienceKind.ALL_TEACHERS:
        if (mine) throw this.scopeRefusal('teachers');
        return this.teachersWhere({ ...(org ? { organizationId: org } : {}) }, clause.kind);

      case StoryAudienceKind.ASSIGNED_FAMILIES: {
        // The families this staff member supervises: chat.learner_supervision.supervisor_id, the PD-8 fact
        // (NOT chat.family.owner_id, which is the legacy owner, and NOT chat.learner.teacher_id).
        const families = mine ? [...mine] : await supervisedFamilyIds(this.prisma, author.actorId);
        if (families.length === 0) return { recipients: [], familyIds: [] };
        return this.contactsWhere(
          { familyId: { in: families }, ...(org ? { organizationId: org } : {}) },
          clause.kind,
        );
      }

      case StoryAudienceKind.SEGMENT: {
        const filter = parseSegmentFilter(clause.filter);
        const orgWhere = org ? { organizationId: org } : {};
        if (mine && filter.who !== 'families') throw this.scopeRefusal(filter.who);
        if (filter.who === 'teachers') return this.teachersWhere(orgWhere, clause.kind);
        const families = await this.contactsWhere(
          { ...orgWhere, ...(await this.segmentFamilyWhere(filter, org, mine ?? (await this.onlyFamilyOf(onlyActorId)))) },
          clause.kind,
        );
        if (filter.who === 'families') return families;
        const teachers = await this.teachersWhere(orgWhere, clause.kind);
        return {
          recipients: [...families.recipients, ...teachers.recipients],
          familyIds: families.familyIds,
        };
      }

      case StoryAudienceKind.FAMILY: {
        const family = await this.prisma.family.findFirst({
          where: { id: clause.refId!, ...(org ? { organizationId: org } : {}) },
          select: { id: true },
        });
        if (!family || !(await this.mayAddressFamily(author, family.id, mine, reach))) throw this.outOfScope('family', clause.refId!);
        return this.contactsWhere(
          { familyId: family.id, ...(org ? { organizationId: org } : {}) },
          clause.kind,
        );
      }

      case StoryAudienceKind.TEACHER: {
        if (mine) throw this.scopeRefusal('teachers');
        const teacher = await this.prisma.teacher.findFirst({
          where: {
            id: clause.refId!,
            isActive: true,
            leftAt: null,
            ...(org ? { organizationId: org } : {}),
          },
          select: { id: true },
        });
        if (!teacher) throw this.outOfScope('teacher', clause.refId!);
        return {
          recipients: [
            { actorId: teacher.id, actorKind: ActorKind.TEACHER, matchedKind: clause.kind },
          ],
          familyIds: [],
        };
      }

      case StoryAudienceKind.CONTACT: {
        const contact = await this.prisma.contact.findFirst({
          where: {
            id: clause.refId!,
            isActive: true,
            canMessage: true,
            ...(org ? { organizationId: org } : {}),
          },
          select: { id: true, familyId: true },
        });
        if (!contact || !(await this.mayAddressFamily(author, contact.familyId, mine, reach))) throw this.outOfScope('contact', clause.refId!);
        return {
          recipients: [
            {
              actorId: contact.id,
              actorKind: ActorKind.CONTACT,
              matchedKind: clause.kind,
              familyId: contact.familyId,
            },
          ],
          familyIds: [contact.familyId],
        };
      }

      case StoryAudienceKind.CONVERSATION: {
        // A "group" on this schema IS a conversation. Only the group types are
        // addressable: publishing to a `direct` conversation would be a story
        // aimed at one pair, which is a message, and to an `official` thread
        // would duplicate broadcast.
        const conversation = await this.prisma.conversation.findFirst({
          where: {
            id: clause.refId!,
            type: { in: [ConversationType.STUDENT_GROUP, ConversationType.CLASS_GROUP] },
            archivedAt: null,
            ...(org ? { organizationId: org } : {}),
          },
          select: { id: true, familyId: true },
        });
        // A student group is one family's; a class group names none and is unchanged.
        if (
          !conversation ||
          (conversation.familyId && !(await this.mayAddressFamily(author, conversation.familyId, mine, reach))) ||
          // A supervisor addresses one of her students' families: a class group (no family) is not hers.
          (mine && !conversation.familyId) ||
          // The Operations manager addresses families only: a class group (teachers inside) is not his.
          (reach === 'operations' && !conversation.familyId)
        ) {
          throw this.outOfScope('conversation', clause.refId!);
        }

        const members = await this.prisma.conversationMember.findMany({
          where: {
            conversationId: conversation.id,
            leftAt: null,
            // Staff sit in groups to moderate them; a story is not addressed to
            // the moderators.
            // A supervisor's story reaches the families only, never the teachers sitting in the group.
            actorKind: { in: mine || reach === 'operations' ? [ActorKind.CONTACT] : [ActorKind.CONTACT, ActorKind.TEACHER] },
          },
          select: { actorId: true, actorKind: true },
        });

        // Membership alone is not enough: a member who has since been
        // deactivated must not be handed a new publication. Re-checked against
        // the live rows rather than trusted from the membership table.
        const live = await this.filterLiveActors(members, org);
        return {
          recipients: live.map((m) => ({ ...m, matchedKind: clause.kind })),
          familyIds: conversation.familyId ? [conversation.familyId] : [],
        };
      }

      default:
        throw new CommError(
          CommErrorCode.STORY_AUDIENCE_INVALID,
          `unknown audience kind "${clause.kind}"`,
          400,
        );
    }
  }

  /**
   * ADMIN-003: whether the author reaches this family as staff, at this moment.
   * Out of reach reads exactly as nonexistent (the same refusal): it tells the
   * author nothing about another supervisor's families.
   */
  /**
   * May this author single out this family? A supervisor (`mine` set): only a family that has a learner assigned to
   * her. Everyone else: the ADMIN-003 staff reach.
   */
  private async mayAddressFamily(author: Actor, familyId: string, mine: Set<string> | null, reach: AuthorReach | 'snapshot' = 'org'): Promise<boolean> {
    // A snapshot judgement asks what the clause said, not what the publisher may reach today.
    if (reach === 'snapshot') return true;
    if (mine) return mine.has(familyId);
    // The Operations manager addresses every family of his organization (the family was already found in it).
    if (reach === 'operations') return true;
    return this.reaches(author, familyId);
  }

  /**
   * The owner's audience rules for department managers and for staff with no learners (see AuthorReach). Refused loudly
   * (400 STORY_AUDIENCE_INVALID), before anything is resolved.
   */
  private assertClauseInReach(clause: AudienceClause, reach: AuthorReach): void {
    const bad = (why: string) => new CommError(CommErrorCode.STORY_AUDIENCE_INVALID, why, 400);
    const k = clause.kind;
    const filterWho = k === StoryAudienceKind.SEGMENT ? parseSegmentFilter(clause.filter).who : null;
    if (reach === 'targeted') {
      if (k === StoryAudienceKind.ALL_FAMILIES || k === StoryAudienceKind.ALL_TEACHERS || k === StoryAudienceKind.SEGMENT) {
        throw bad('only the super admin, the Operations manager, the Teachers manager or a supervisor may address everyone; name a family, contact or group instead');
      }
    } else if (reach === 'operations') {
      if (k === StoryAudienceKind.ALL_TEACHERS || k === StoryAudienceKind.TEACHER || (filterWho !== null && filterWho !== 'families')) {
        throw bad('the Operations manager addresses families only, not teachers');
      }
    } else if (reach === 'teachers') {
      const teachersOnly =
        k === StoryAudienceKind.ALL_TEACHERS || k === StoryAudienceKind.TEACHER || (filterWho === 'teachers');
      if (!teachersOnly) throw bad('the Teachers manager addresses teachers only, not families');
    }
  }

  private scopeRefusal(what: string): CommError {
    return new CommError(
      CommErrorCode.STORY_AUDIENCE_INVALID,
      `a supervisor addresses her own students' families only, not ${what}`,
      400,
    );
  }

  private async reaches(author: Actor, familyId: string): Promise<boolean> {
    const [row] = await this.prisma.$queryRaw<Array<{ reach: string | null }>>`
      SELECT chat.staff_reaches_family(${author.actorId}::uuid, ${familyId}::uuid, now()) AS reach`;
    return row?.reach !== null && row?.reach !== undefined;
  }

  /**
   * The family half of a segment, as a contact WHERE.
   *
   * Country and plan are columns, so they filter in SQL. Number of children is
   * derived -- a count of chat.learner, never a stored number that could go
   * stale -- so the families are counted here and the matching ids handed back.
   * With no family dimension at all this is "every family", the same as
   * all_families.
   */
  private async segmentFamilyWhere(
    filter: StorySegmentFilter,
    org: string | undefined,
    mine: Set<string> | null = null,
  ): Promise<Record<string, unknown>> {
    if (filter.who !== 'families' || (!filter.countries.length && !filter.planMonths.length && !filter.children.length)) {
      return mine ? { familyId: { in: [...mine] } } : {};
    }
    const families = await this.prisma.family.findMany({
      where: {
        ...(org ? { organizationId: org } : {}),
        purgedAt: null,
        ...(mine ? { id: { in: [...mine] } } : {}),
        ...(filter.countries.length ? { countryCode: { in: filter.countries } } : {}),
      },
      select: { id: true, countryCode: true, subscriptionPlanMonths: true, _count: { select: { learners: true } } },
    });
    // The plan is the one the student page shows (family-plan.ts), not the family's typed field.
    const planOf = filter.planMonths.length ? await familyPlans(this.prisma, org, families.map((f) => f.id)) : null;
    const ids = families
      .filter((f) =>
        familyMatchesSegment(filter, {
          countryCode: f.countryCode,
          subscriptionPlanMonths: f.subscriptionPlanMonths,
          ...(planOf ? { planMonths: planOf.get(f.id) ?? [] } : {}),
          childCount: f._count.learners,
        }),
      )
      .map((f) => f.id);
    return { familyId: { in: ids } };
  }

  /**
   * For a one-person judgement: the family of that person when they are a family contact, as a restriction on the
   * (counted) family scan. Never an authorization input. Null = no restriction (the whole organization, or a teacher
   * whom a families-only clause cannot match anyway).
   */
  private async onlyFamilyOf(actorId: string | undefined): Promise<Set<string> | null> {
    if (!actorId) return null;
    const c = await this.prisma.contact.findFirst({ where: { id: actorId }, select: { familyId: true } });
    return new Set(c ? [c.familyId] : []);
  }

  private async contactsWhere(
    where: Record<string, unknown>,
    matchedKind: string,
  ): Promise<{ recipients: ResolvedRecipient[]; familyIds: string[] }> {
    const contacts = await this.prisma.contact.findMany({
      where: { ...where, isActive: true, canMessage: true },
      select: { id: true, familyId: true },
    });
    return {
      recipients: contacts.map((c) => ({
        actorId: c.id,
        actorKind: ActorKind.CONTACT,
        matchedKind,
        familyId: c.familyId,
      })),
      familyIds: contacts.map((c) => c.familyId),
    };
  }

  private async teachersWhere(
    where: Record<string, unknown>,
    matchedKind: string,
  ): Promise<{ recipients: ResolvedRecipient[]; familyIds: string[] }> {
    const teachers = await this.prisma.teacher.findMany({
      where: { ...where, isActive: true, leftAt: null },
      select: { id: true },
    });
    return {
      recipients: teachers.map((t) => ({
        actorId: t.id,
        actorKind: ActorKind.TEACHER,
        matchedKind,
      })),
      familyIds: [],
    };
  }

  /** Keep only the members who are still active on their own table. */
  private async filterLiveActors(
    members: Array<{ actorId: string; actorKind: string }>,
    org: string | undefined,
  ): Promise<Array<{ actorId: string; actorKind: string; familyId?: string | null }>> {
    const contactIds = members.filter((m) => m.actorKind === ActorKind.CONTACT).map((m) => m.actorId);
    const teacherIds = members.filter((m) => m.actorKind === ActorKind.TEACHER).map((m) => m.actorId);

    const [contacts, teachers] = await Promise.all([
      contactIds.length
        ? this.prisma.contact.findMany({
            where: {
              id: { in: contactIds },
              isActive: true,
              canMessage: true,
              ...(org ? { organizationId: org } : {}),
            },
            select: { id: true, familyId: true },
          })
        : Promise.resolve([]),
      teacherIds.length
        ? this.prisma.teacher.findMany({
            where: {
              id: { in: teacherIds },
              isActive: true,
              leftAt: null,
              ...(org ? { organizationId: org } : {}),
            },
            select: { id: true },
          })
        : Promise.resolve([]),
    ]);

    const liveContacts = new Map(contacts.map((c) => [c.id, c.familyId]));
    const liveTeachers = new Set(teachers.map((t) => t.id));
    return members
      .filter((m) =>
        m.actorKind === ActorKind.CONTACT ? liveContacts.has(m.actorId) : liveTeachers.has(m.actorId),
      )
      .map((m) =>
        m.actorKind === ActorKind.CONTACT ? { ...m, familyId: liveContacts.get(m.actorId) ?? null } : m,
      );
  }

  /**
   * One message shape for "does not exist", "belongs to another academy" and
   * "is no longer active". Distinguishing them would let a publisher probe for
   * the existence of another tenant's records.
   */
  private outOfScope(kind: string, refId: string): CommError {
    return new CommError(
      CommErrorCode.STORY_AUDIENCE_INVALID,
      `${kind} ${refId} is not an audience you may address`,
      400,
    );
  }
}
