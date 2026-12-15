import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type AnnouncementCampaign } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../platform/prisma.service';
import { AppConfigService } from '../../platform/app-config.service';
import { AuthorizationService } from '../../platform/authorization.service';
import { CommError, CommErrorCode } from '../../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../../platform/tokens';
import type { AuditService } from '../../platform/audit.service';
import { actorRefKey, type IdentityService } from '../../platform/identity.service';
import type { Actor } from '../../platform/types';
import type { AnnouncementReadScope, AnnouncementScope } from '../../platform/authorization.service';
import { isPrimarySupervisor, managedDepartmentKind, managedDepartmentMembers, supervisedFamilyIds } from '../../platform/supervisor-scope';
import { NotificationStatus } from '../contracts/vocab';
import { NotificationPipeline, type EmitInput } from '../notifications/notification-pipeline.service';
import {
  StoryAudienceResolver,
  type ResolvedAudience,
  type ResolvedRecipient,
  type StoryAudienceFacts,
  type AuthorReach,
} from '../stories/story-audience.resolver';
import { TEACHER_PAY_TYPES, type PayType, type TeacherPayTypes } from './pay-type.port';
import {
  LINK_KINDS,
  RECIPIENTS_PAGE_DEFAULT,
  RECIPIENTS_PAGE_MAX,
  SAVED_CAP,
  countEstimate,
  parseSegmentCreate,
  parseSegmentUpdate,
  parseTemplateCreate,
  parseTemplateUpdate,
  type AnnouncementAudience,
  parseAudience,
  parseIdempotencyKey,
  parseMessage,
  textFor,
  type AnnouncementLinkKind,
  type AnnouncementMessage,
  type EstimateCounts,
} from './announcement-rules';

const CATEGORY = 'announcement';
const EVENT = 'announcement_custom';
const PAGE_DEFAULT = 20;
const PAGE_MAX = 50;
const EMIT_BATCH = 10;
const IN_CHUNK = 5000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CampaignDto {
  id: string;
  createdAt: string;
  createdBy: { id: string; name: string };
  audience: AnnouncementAudience;
  message: { title: { ar: string; en: string }; body: { ar: string; en: string }; link?: { kind: AnnouncementLinkKind } };
  linkKind: AnnouncementLinkKind;
  status: 'sending' | 'sent';
  counts: {
    targeted: number;
    pushScheduled: number;
    pushSent: number;
    pushDelivered: number;
    pushFailed: number;
    inboxCreated: number;
    read: number;
  };
}

/** One line of the sent log: an announcement or a published story, with who sent it and how far it went. */
export interface SentLogEntry {
  kind: 'announcement' | 'story';
  id: string;
  /** announcement: created_at; story: published_at (ISO). */
  at: string;
  sender: { id: string; name: string };
  /** Audience size. `families` is null for a story (not stored; the people count is exact). */
  audience: { targeted: number; families: number | null };
  /** announcement: title/body in both languages. story: the body (one text) and the media kind; both may be empty. */
  text: {
    title: { ar: string; en: string };
    body: { ar: string; en: string };
    storyBody: string | null;
    mediaKind: string | null;
  };
  /** announcement: the same counts as the campaign. story: targeted (recipients) and read = people who viewed it. */
  counts: CampaignDto['counts'];
  /** announcement: sending | sent. story: published | expired | deleted. */
  status: string;
}

export interface SavedSegmentDto {
  id: string;
  name: string;
  /** The filter only. Never a recipient list or a count: the client loads it into the builder and calls estimate. */
  audience: AnnouncementAudience;
  /** `org`: the super admins' shared list. `own`: a supervisor's private list. */
  scope: 'org' | 'own';
  createdBy: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export interface SavedTemplateDto {
  id: string;
  name: string;
  message: { title: { ar: string; en: string }; body: { ar: string; en: string }; link: { kind: AnnouncementLinkKind } };
  linkKind: AnnouncementLinkKind;
  scope: 'org' | 'own';
  createdBy: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export interface RecipientEntry {
  id: string;
  name: string;
  /** `teacher` or `contact` (a family contact). Nothing else: no pay data, no phone, no email. */
  kind: 'teacher' | 'contact';
}

export interface RateLimitInfo {
  max: number;
  windowHours: number;
}

export interface SentLogSender {
  id: string;
  name: string;
}

const familiesOf = (rs: readonly ResolvedRecipient[]): number => new Set(rs.map((r) => r.familyId).filter(Boolean)).size;

const chunks = <T>(xs: readonly T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
};

/**
 * PD-72 Notifications center phase 1: a super admin sends an announcement to an audience.
 *
 *  - The client states an AUDIENCE FILTER and a MESSAGE; it never names a recipient or an actor. Recipients are
 *    resolved here, from the caller's own organization, by the Stories resolver (the same `segment` rules).
 *  - Every send goes through NotificationPipeline.emit with category `announcement` (catalog: announcement_custom):
 *    preferences, quiet hours and rate limits are the pipeline's, unchanged. Never `marketing`, never a URL.
 *  - One item per (campaign, recipient): dedupe key `announcement:<campaign>:<recipient>`. A repeated idempotency
 *    key returns the same campaign; a campaign still `sending` is resumed, and the dedupe keys make that safe.
 *  - Counts are derived from the items and delivery rows linked by refs.campaignId, never stored.
 */
@Injectable()
export class AnnouncementService {
  private readonly log = new Logger(AnnouncementService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly audience: StoryAudienceResolver,
    private readonly pipeline: NotificationPipeline,
    private readonly config: AppConfigService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Inject(TEACHER_PAY_TYPES) private readonly payTypes: TeacherPayTypes,
  ) {}

  // ------------------------------------------------------------------
  // Audience
  // ------------------------------------------------------------------

  async audienceFacts(
    actorId: string,
  ): Promise<StoryAudienceFacts & { scope: AnnouncementScope; rateLimit?: RateLimitInfo; payTypes?: { shift: number; hourly: number; unknown: number } }> {
    const { actor, scope } = await this.requireSender(actorId);
    if (scope === 'supervisor') {
      // Only her own scope: her families, never an organization-wide number.
      const mine = await supervisedFamilyIds(this.prisma, actor.actorId);
      return { ...(await this.audience.facts(actor.organizationId!, mine)), scope, rateLimit: await this.rateLimitInfo() };
    }
    if (scope === 'operations_manager' || scope === 'teachers_manager') {
      // A department manager sees the numbers of HIS audience only (no org-wide cross numbers, no pay-type counts).
      const only = scope === 'operations_manager' ? 'families' : 'teachers';
      return { ...(await this.audience.facts(actor.organizationId!, undefined, only)), scope };
    }
    // Super admin only (a supervisor and a manager returned above): the teachers' pay types as COUNTS. Audited like every pay-type read.
    const org = actor.organizationId!;
    const [facts, teachers, byTeacher] = await Promise.all([
      this.audience.facts(org),
      this.prisma.teacher.findMany({ where: { organizationId: org, isActive: true, leftAt: null }, select: { id: true } }),
      this.payTypes.currentByTeacher(org),
    ]);
    const payTypes = { shift: 0, hourly: 0, unknown: 0 };
    for (const t of teachers) {
      const k = byTeacher.get(t.id);
      if (k) payTypes[k] += 1;
      else payTypes.unknown += 1;
    }
    await this.auditPayTypeRead(actor, 'facts', null, teachers.length, payTypes.unknown);
    return { ...facts, scope, payTypes };
  }

  async estimate(actorId: string, body: { audience?: unknown }): Promise<EstimateCounts & { skippedRateLimited?: number; rateLimit?: RateLimitInfo }> {
    const { actor, scope } = await this.requireSender(actorId);
    const filter = parseAudience(body?.audience);
    this.assertAudienceInScope(scope, filter);
    const resolved = await this.resolveFor(actor, scope, filter, 'estimate');
    const limit = scope === 'supervisor' ? await this.applyFamilyLimit(resolved.recipients, null) : null;
    const recipients = limit ? limit.kept : resolved.recipients;
    const ids = recipients.map((r) => r.actorId);
    const [withDevice, pushOff] = await Promise.all([this.devicesOf(ids), this.pushOffOf(ids)]);
    const narrowsFamilies = filter.who === 'families';
    const mine = scope === 'supervisor' ? await supervisedFamilyIds(this.prisma, actor.actorId) : undefined;
    const counts = countEstimate({
      matchedIds: ids,
      withDevice,
      pushOff,
      families: familiesOf(recipients),
      ...(narrowsFamilies && filter.countries.length ? { unknownCountry: await this.unknownContacts(actor, 'country', mine) } : {}),
      ...(narrowsFamilies && filter.planMonths.length ? { unknownPlan: await this.unknownContacts(actor, 'plan', mine) } : {}),
      ...(filter.payType ? { unknownPayType: resolved.unknownPayType ?? 0 } : {}),
    });
    return limit ? { ...counts, skippedRateLimited: limit.skippedFamilies, rateLimit: await this.rateLimitInfo() } : counts;
  }

  // ------------------------------------------------------------------
  // Test send: ONLY the caller
  // ------------------------------------------------------------------

  async testSend(actorId: string, body: { message?: unknown }): Promise<{ sent: true; deliveries: number }> {
    const { actor } = await this.requireSender(actorId);
    const message = parseMessage(body?.message);
    const testId = randomUUID();
    const dedupeKey = `announcement_test:${testId}:${actor.actorId}`;
    const hasDevice = (await this.devicesOf([actor.actorId])).has(actor.actorId);
    const itemId = await this.pipeline.emit(this.emitInput(message, {
      dedupeKey,
      recipientId: actor.actorId,
      locale: actor.locale,
      push: hasDevice,
      refs: { testId },
      subject: { type: 'announcement_test', id: testId },
    }));
    await this.prisma.$transaction((tx) =>
      this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'announcement.test_sent',
        entity: 'announcement',
        entityId: testId,
        after: { linkKind: message.linkKind, category: CATEGORY },
        reason: 'announcement test send to the sender only',
      }),
    );
    const deliveries = itemId ? await this.prisma.notification.count({ where: { dedupeKey, recipientId: actor.actorId } }) : 0;
    return { sent: true, deliveries };
  }

  // ------------------------------------------------------------------
  // The real send
  // ------------------------------------------------------------------

  async create(
    actorId: string,
    body: { audience?: unknown; message?: unknown; idempotencyKey?: unknown },
  ): Promise<CampaignDto & { skippedRateLimited?: number }> {
    const { actor, scope } = await this.requireSender(actorId);
    const org = actor.organizationId!;
    const key = parseIdempotencyKey(body?.idempotencyKey);
    const filter = parseAudience(body?.audience);
    const message = parseMessage(body?.message);
    this.assertAudienceInScope(scope, filter);

    const existing = await this.prisma.announcementCampaign.findUnique({
      where: { organizationId_idempotencyKey: { organizationId: org, idempotencyKey: key } },
    });
    if (existing) {
      // A repeated key is only ever the CALLER's own campaign: another sender's is answered like an unknown key.
      if (scope !== 'org' && existing.createdBy !== actor.actorId) {
        throw new CommError(CommErrorCode.ANNOUNCEMENT_KEY_INVALID, 'idempotencyKey is already used; choose another', 400);
      }
      return this.resume(existing);
    }

    const resolved = await this.resolveFor(actor, scope, filter, 'create');
    if (resolved.recipients.length === 0) {
      throw new CommError(CommErrorCode.ANNOUNCEMENT_AUDIENCE_EMPTY, 'this audience reaches nobody', 400);
    }
    // A supervisor's send skips the families already at the rolling limit (not an error). All skipped: 429.
    const limit = scope === 'supervisor' ? await this.applyFamilyLimit(resolved.recipients, null) : null;
    const recipients = limit ? limit.kept : resolved.recipients;
    if (recipients.length === 0) {
      throw new CommError(
        CommErrorCode.ANNOUNCEMENT_RATE_LIMITED,
        'every family this reaches has already received its limit of announcements; try again later',
        429,
        { skippedRateLimited: limit?.skippedFamilies ?? 0 },
      );
    }

    let campaign: AnnouncementCampaign;
    try {
      campaign = await this.prisma.$transaction(async (tx) => {
        const row = await tx.announcementCampaign.create({
          data: {
            organizationId: org,
            createdBy: actor.actorId,
            audience: filter as unknown as Prisma.InputJsonValue,
            message: { title: message.title, body: message.body, link: { kind: message.linkKind } } as Prisma.InputJsonValue,
            linkKind: message.linkKind,
            idempotencyKey: key,
            targeted: recipients.length,
            families: familiesOf(recipients),
          },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'announcement.sent',
          entity: 'announcement',
          entityId: row.id,
          after: {
            audience: filter,
            linkKind: message.linkKind,
            targeted: row.targeted,
            category: CATEGORY,
            scope,
            ...(limit ? { skippedRateLimited: limit.skippedFamilies } : {}),
          },
          reason: 'announcement sent to its audience',
        });
        return row;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        // Two requests with one key at once: the other one created it.
        const other = await this.prisma.announcementCampaign.findUnique({
          where: { organizationId_idempotencyKey: { organizationId: org, idempotencyKey: key } },
        });
        if (other && (scope === 'org' || other.createdBy === actor.actorId)) return this.resume(other);
      }
      throw e;
    }

    await this.deliver(campaign, message, recipients);
    const dto = await this.dto(await this.finish(campaign));
    return limit ? { ...dto, skippedRateLimited: limit.skippedFamilies } : dto;
  }

  /**
   * A repeated key: the same campaign. One still `sending` (a crash mid-send) is finished; the dedupe keys make it safe.
   *
   * The audience is re-resolved under the CREATOR'S CURRENT scope: the super admin's is the organization; anyone else
   * is clamped to the families she supervises NOW (forced, so a supervisor who lost every learner resolves to
   * nobody). A creator who is no longer active, or no longer supervises anyone, sends nothing and the campaign
   * finishes as `sent` with whatever was delivered before. A supervisor's families at the rolling limit are skipped.
   */
  private async resume(c: AnnouncementCampaign): Promise<CampaignDto> {
    if (c.status === 'sending') {
      const filter = parseAudience(c.audience);
      const message = parseMessage(c.message);
      const creator = await this.identity.resolveActor(c.createdBy);
      if (creator && creator.organizationId === c.organizationId && creator.isActive) {
        const kind = creator.staffRole === 'super_admin' ? null : await managedDepartmentKind(this.prisma, creator.actorId);
        const scope: AnnouncementScope =
          creator.staffRole === 'super_admin' ? 'org'
          : kind === 'operations' ? 'operations_manager'
          : kind === 'teachers' ? 'teachers_manager'
          // Any other department's manager has no sending scope (nothing is sent); everyone else is clamped as a supervisor.
          : 'supervisor';
        let recipients: readonly ResolvedRecipient[] = [];
        // Re-checked under the creator's CURRENT scope: a creator whose audience is no longer allowed sends nothing more.
        const stillAllowed = kind === null || kind === 'operations' || kind === 'teachers';
        if (stillAllowed && this.audienceFitsScope(scope, filter)) {
          const resolved = await this.resolveFor(creator, scope, filter, 'resume');
          recipients = scope === 'supervisor' ? (await this.applyFamilyLimit(resolved.recipients, c.id)).kept : resolved.recipients;
        }
        await this.deliver(c, message, recipients);
        c = await this.finish(c);
      }
    }
    return this.dto(c);
  }

  private async finish(c: AnnouncementCampaign): Promise<AnnouncementCampaign> {
    return this.prisma.announcementCampaign.update({ where: { id: c.id }, data: { status: 'sent', sentAt: c.sentAt ?? new Date() } });
  }

  private async deliver(c: AnnouncementCampaign, message: AnnouncementMessage, recipients: readonly ResolvedRecipient[]): Promise<void> {
    const ids = recipients.map((r) => r.actorId);
    const withDevice = await this.devicesOf(ids);
    const resolved = await this.identity.resolveActors(recipients.map((r) => ({ actorId: r.actorId, actorKind: r.actorKind })));
    const now = new Date();
    for (const batch of chunks(recipients, EMIT_BATCH)) {
      await Promise.all(batch.map(async (r) => {
        const person = resolved.get(actorRefKey({ actorId: r.actorId, actorKind: r.actorKind }));
        // Deactivated since the audience was read: nothing, like every other producer.
        if (!person || !person.isActive) return;
        try {
          await this.pipeline.emit(this.emitInput(message, {
            dedupeKey: `announcement:${c.id}:${r.actorId}`,
            recipientId: r.actorId,
            locale: person.locale,
            // A push only where there is a device; the Center entry is for everyone.
            push: withDevice.has(r.actorId),
            familyId: r.familyId ?? null,
            refs: { campaignId: c.id },
            subject: { type: 'announcement', id: c.id },
            scheduledAt: now,
          }));
        } catch (e) {
          // One recipient's failure never stops the rest; a repeat of the request fills the gap (dedupe).
          this.log.error(`announcement ${c.id}: delivery to one recipient failed: ${(e as Error).message}`);
        }
      }));
    }
  }

  private emitInput(
    message: AnnouncementMessage,
    x: Pick<EmitInput, 'dedupeKey' | 'recipientId' | 'locale' | 'push' | 'refs' | 'subject'> & { familyId?: string | null; scheduledAt?: Date },
  ): EmitInput {
    const text = textFor(message, x.locale);
    return {
      dedupeKey: x.dedupeKey,
      ruleKey: null,
      eventType: EVENT,
      templateKey: EVENT,
      recipientId: x.recipientId,
      locale: x.locale,
      channel: 'push',
      priority: 'normal',
      respectQuietHours: true,
      push: x.push,
      familyId: x.familyId ?? null,
      subject: x.subject,
      refs: x.refs,
      variables: { title: text.title, body: text.body },
      scheduledAt: x.scheduledAt ?? new Date(),
      actionKind: LINK_KINDS[message.linkKind],
    };
  }

  // ------------------------------------------------------------------
  // Reads
  // ------------------------------------------------------------------

  async list(actorId: string, q: { limit?: unknown; cursor?: unknown }): Promise<{ campaigns: CampaignDto[]; nextCursor: string | null }> {
    const { actor, senderIds } = await this.requireReader(actorId);
    const limit = this.pageLimit(q.limit);
    const cursor = this.decodeCursor(q.cursor);
    const rows = await this.prisma.announcementCampaign.findMany({
      where: {
        organizationId: actor.organizationId!,
        ...(senderIds ? { createdBy: { in: senderIds } } : {}),
        ...(cursor
          ? { OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      campaigns: await this.dtos(page),
      nextCursor: rows.length > limit && last ? Buffer.from(`${last.createdAt.toISOString()}|${last.id}`).toString('base64url') : null,
    };
  }

  async get(actorId: string, id: string): Promise<CampaignDto> {
    const { actor, senderIds } = await this.requireReader(actorId);
    const notFound = () => new CommError(CommErrorCode.ANNOUNCEMENT_NOT_FOUND, 'announcement not found', 404);
    if (!UUID.test(id)) throw notFound();
    // The same visibility as the list: a manager cannot open another department's campaign, a supervisor only her own.
    const row = await this.prisma.announcementCampaign.findFirst({
      where: { id, organizationId: actor.organizationId!, ...(senderIds ? { createdBy: { in: senderIds } } : {}) },
    });
    if (!row) throw notFound();
    return this.dto(row);
  }

  /**
   * The sent log: announcements AND published stories, newest first, one cursor over both.
   * Visibility is the caller's read scope: the super admin every sender, a department manager the supervisors of his
   * department, a supervisor herself. `senderId` narrows it further; a sender outside the scope is a 404.
   */
  async sentLog(
    actorId: string,
    q: { limit?: unknown; cursor?: unknown; senderId?: unknown; kind?: unknown },
  ): Promise<{ scope: AnnouncementReadScope; entries: SentLogEntry[]; nextCursor: string | null }> {
    const { actor, scope, senderIds } = await this.requireReader(actorId);
    const limit = this.pageLimit(q.limit);
    const cursor = this.decodeCursor(q.cursor);
    const kind = q.kind === undefined || q.kind === '' ? null : q.kind;
    if (kind !== null && kind !== 'announcement' && kind !== 'story') {
      throw new CommError(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID, 'kind must be announcement or story', 400);
    }
    let senders: string[] | null = senderIds;
    if (q.senderId !== undefined && q.senderId !== '') {
      const one = typeof q.senderId === 'string' && UUID.test(q.senderId) ? q.senderId : null;
      if (!one || (senderIds && !senderIds.includes(one))) {
        throw new CommError(CommErrorCode.ANNOUNCEMENT_NOT_FOUND, 'sender not found', 404);
      }
      senders = [one];
    }
    const org = actor.organizationId!;
    const [campaigns, stories] = await Promise.all([
      kind === 'story'
        ? Promise.resolve([])
        : this.prisma.announcementCampaign.findMany({
            where: {
              organizationId: org,
              ...(senders ? { createdBy: { in: senders } } : {}),
              ...(cursor ? { OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] } : {}),
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: limit + 1,
          }),
      kind === 'announcement'
        ? Promise.resolve([])
        : this.prisma.story.findMany({
            where: {
              organizationId: org,
              ...(senders ? { publishedBy: { in: senders } } : { publishedBy: { not: null } }),
              ...(cursor
                ? { OR: [{ publishedAt: { lt: cursor.at } }, { publishedAt: cursor.at, id: { lt: cursor.id } }] }
                : { publishedAt: { not: null } }),
            },
            orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
            take: limit + 1,
            include: { _count: { select: { recipients: true, views: true } } },
          }),
    ]);
    const campaignDtos = await this.dtos(campaigns);
    const names = await this.namesOf([
      ...campaignDtos.map((c) => c.createdBy.id),
      ...stories.map((st) => st.publishedBy!),
    ]);
    const merged: Array<{ at: Date; id: string; entry: SentLogEntry }> = [
      ...campaigns.map((row, i) => {
        const c = campaignDtos[i]!;
        const entry: SentLogEntry = {
          kind: 'announcement',
          id: c.id,
          at: c.createdAt,
          sender: c.createdBy,
          audience: { targeted: c.counts.targeted, families: row.families },
          text: { title: c.message.title, body: c.message.body, storyBody: null, mediaKind: null },
          counts: c.counts,
          status: c.status,
        };
        return { at: row.createdAt, id: row.id, entry };
      }),
      ...stories.map((st) => {
        const entry: SentLogEntry = {
          kind: 'story',
          id: st.id,
          at: st.publishedAt!.toISOString(),
          sender: { id: st.publishedBy!, name: names.get(st.publishedBy!) ?? '' },
          audience: { targeted: st._count.recipients, families: null },
          text: { title: { ar: '', en: '' }, body: { ar: '', en: '' }, storyBody: st.body, mediaKind: st.mediaKind },
          counts: { targeted: st._count.recipients, pushScheduled: 0, pushSent: 0, pushDelivered: 0, pushFailed: 0, inboxCreated: 0, read: st._count.views },
          status: st.state,
        };
        return { at: st.publishedAt!, id: st.id, entry };
      }),
    ].sort((x, y) => y.at.getTime() - x.at.getTime() || (x.id < y.id ? 1 : x.id > y.id ? -1 : 0));
    const page = merged.slice(0, limit);
    const last = page[page.length - 1];
    return {
      scope,
      entries: page.map((m) => m.entry),
      nextCursor: merged.length > limit && last ? Buffer.from(`${last.at.toISOString()}|${last.id}`).toString('base64url') : null,
    };
  }

  /** The people whose sends the caller may read, to filter the log by: a manager's supervisors, herself, or everyone who ever sent. */
  async logSenders(actorId: string): Promise<{ scope: AnnouncementReadScope; senders: SentLogSender[] }> {
    const { actor, scope, senderIds } = await this.requireReader(actorId);
    let ids = senderIds;
    if (!ids) {
      const [c, st] = await Promise.all([
        this.prisma.announcementCampaign.findMany({ where: { organizationId: actor.organizationId! }, distinct: ['createdBy'], select: { createdBy: true } }),
        this.prisma.story.findMany({
          where: { organizationId: actor.organizationId!, publishedBy: { not: null } },
          distinct: ['publishedBy'],
          select: { publishedBy: true },
        }),
      ]);
      ids = [...new Set([...c.map((r) => r.createdBy), ...st.map((r) => r.publishedBy!)])];
    }
    const names = await this.namesOf(ids);
    const senders = ids.map((id) => ({ id, name: names.get(id) ?? '' })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return { scope, senders };
  }

  private async rateLimitInfo(): Promise<RateLimitInfo> {
    return {
      max: Number(await this.config.get('announcement.supervisor_family_max')),
      windowHours: Number(await this.config.get('announcement.supervisor_family_window_hours')),
    };
  }

  private pageLimit(raw: unknown): number {
    const asked = Number(raw);
    return Number.isInteger(asked) && asked >= 1 ? Math.min(asked, PAGE_MAX) : PAGE_DEFAULT;
  }

  private async namesOf(ids: readonly string[]): Promise<Map<string, string>> {
    const staff = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
    return new Map(staff.map((x) => [x.id, x.name]));
  }

  private decodeCursor(raw: unknown): { at: Date; id: string } | null {
    if (typeof raw !== 'string' || raw === '') return null;
    const [at, id] = Buffer.from(raw, 'base64url').toString().split('|');
    const date = new Date(at ?? '');
    if (!id || !UUID.test(id) || Number.isNaN(date.getTime())) {
      throw new CommError(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID, 'cursor is not valid', 400);
    }
    return { at: date, id };
  }

  private async dto(c: AnnouncementCampaign): Promise<CampaignDto> {
    return (await this.dtos([c]))[0]!;
  }

  private async dtos(rows: AnnouncementCampaign[]): Promise<CampaignDto[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const orgIds = [...new Set(rows.map((r) => r.organizationId))];
    const [items, deliveries, staff] = await Promise.all([
      this.prisma.$queryRaw<Array<{ cid: string; inbox: bigint; scheduled: bigint; read: bigint }>>`
        SELECT i.refs ->> 'campaignId' AS cid,
               count(*) FILTER (WHERE i.cancelled_at IS NULL) AS inbox,
               count(*) FILTER (WHERE i.push_state = 'scheduled') AS scheduled,
               count(*) FILTER (WHERE i.read_at IS NOT NULL) AS read
          FROM chat.notification_item i
         WHERE i.organization_id = ANY(${orgIds}::uuid[]) AND i.refs ->> 'campaignId' = ANY(${ids}::text[])
         GROUP BY 1`,
      this.prisma.$queryRaw<Array<{ cid: string; status: string; n: bigint }>>`
        SELECT i.refs ->> 'campaignId' AS cid, n.status, count(*) AS n
          FROM chat.notification n
          JOIN chat.notification_item i ON i.id = n.item_id
         WHERE i.organization_id = ANY(${orgIds}::uuid[]) AND i.refs ->> 'campaignId' = ANY(${ids}::text[])
           AND n.channel = 'push'
         GROUP BY 1, 2`,
      this.prisma.staff.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.createdBy))] } }, select: { id: true, name: true } }),
    ]);
    const itemBy = new Map(items.map((i) => [i.cid, i]));
    const names = new Map(staff.map((s) => [s.id, s.name]));
    const status = (cid: string, ...of: string[]) =>
      deliveries.filter((d) => d.cid === cid && of.includes(d.status)).reduce((a, d) => a + Number(d.n), 0);
    const accepted = [NotificationStatus.SENT, NotificationStatus.DELIVERED, NotificationStatus.OPENED];
    return rows.map((c) => {
      const i = itemBy.get(c.id);
      const message = c.message as { title: { ar: string; en: string }; body: { ar: string; en: string } };
      return {
        id: c.id,
        createdAt: c.createdAt.toISOString(),
        createdBy: { id: c.createdBy, name: names.get(c.createdBy) ?? '' },
        audience: c.audience as unknown as AnnouncementAudience,
        message: { title: message.title, body: message.body, link: { kind: c.linkKind as AnnouncementLinkKind } },
        linkKind: c.linkKind as AnnouncementLinkKind,
        status: c.status === 'sent' ? 'sent' : 'sending',
        counts: {
          targeted: c.targeted,
          pushScheduled: Number(i?.scheduled ?? 0),
          // Left the queue: the provider answered, either way.
          pushSent: status(c.id, ...accepted, NotificationStatus.FAILED),
          // "Delivered" is the provider accepting it (opened and tapped are phase 6).
          pushDelivered: status(c.id, ...accepted),
          pushFailed: status(c.id, NotificationStatus.FAILED),
          inboxCreated: Number(i?.inbox ?? 0),
          read: Number(i?.read ?? 0),
        },
      };
    });
  }


  // ------------------------------------------------------------------
  // Phase 2: the recipients list (super admin only)
  // ------------------------------------------------------------------

  /**
   * Who an audience reaches, by name, paged. SUPER ADMIN ONLY (a supervisor 403 ANNOUNCEMENT_SCOPE_FORBIDDEN, every other
   * caller 403 ANNOUNCEMENT_FORBIDDEN). Names and kind only: no pay type, no contact channel. Sorted by name, id.
   */
  async recipients(
    actorId: string,
    body: { audience?: unknown; limit?: unknown; cursor?: unknown },
  ): Promise<{ total: number; entries: RecipientEntry[]; nextCursor: string | null }> {
    const { actor, scope } = await this.requireSender(actorId);
    if (scope !== 'org') {
      throw new CommError(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN, 'the recipients list is for the super admin only', 403);
    }
    const filter = parseAudience(body?.audience);
    const asked = Number(body?.limit);
    const limit = Number.isInteger(asked) && asked >= 1 ? Math.min(asked, RECIPIENTS_PAGE_MAX) : RECIPIENTS_PAGE_DEFAULT;
    let offset = 0;
    if (body?.cursor !== undefined && body.cursor !== null && body.cursor !== '') {
      const n = typeof body.cursor === 'string' ? Number(Buffer.from(body.cursor, 'base64url').toString()) : NaN;
      if (!Number.isInteger(n) || n < 0) throw new CommError(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID, 'cursor is not valid', 400);
      offset = n;
    }
    const resolved = await this.resolveFor(actor, scope, filter, 'recipients');
    const org = actor.organizationId!;
    const teacherIds = resolved.recipients.filter((r) => r.actorKind === 'teacher').map((r) => r.actorId);
    const contactIds = resolved.recipients.filter((r) => r.actorKind !== 'teacher').map((r) => r.actorId);
    const named: RecipientEntry[] = [];
    for (const part of chunks(teacherIds, IN_CHUNK)) {
      const rows = await this.prisma.teacher.findMany({ where: { id: { in: part }, organizationId: org }, select: { id: true, name: true } });
      for (const r of rows) named.push({ id: r.id, name: r.name, kind: 'teacher' });
    }
    for (const part of chunks(contactIds, IN_CHUNK)) {
      const rows = await this.prisma.contact.findMany({ where: { id: { in: part }, organizationId: org }, select: { id: true, name: true } });
      for (const r of rows) named.push({ id: r.id, name: r.name, kind: 'contact' });
    }
    named.sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const entries = named.slice(offset, offset + limit);
    return {
      total: named.length,
      entries,
      nextCursor: offset + limit < named.length ? Buffer.from(String(offset + limit)).toString('base64url') : null,
    };
  }

  // ------------------------------------------------------------------
  // Phase 2: saved segments
  // ------------------------------------------------------------------

  async listSegments(actorId: string): Promise<SavedSegmentDto[]> {
    const { actor, scope } = await this.requireSender(actorId);
    const rows = await this.prisma.announcementSegment.findMany({ where: this.visible(actor, scope), orderBy: [{ name: 'asc' }, { id: 'asc' }] });
    return this.segmentDtos(rows);
  }

  async createSegment(actorId: string, body: unknown): Promise<SavedSegmentDto> {
    const { actor, scope } = await this.requireSender(actorId);
    const input = parseSegmentCreate(body);
    this.assertAudienceInScope(scope, input.audience);
    const where = this.visible(actor, scope);
    await this.assertRoom(await this.prisma.announcementSegment.count({ where }), 'segments');
    const row = await this.guardDuplicate(() =>
      this.prisma.$transaction(async (tx) => {
        const created = await tx.announcementSegment.create({
          data: { organizationId: actor.organizationId!, createdBy: actor.actorId, scope: where.scope, name: input.name, audience: input.audience as unknown as Prisma.InputJsonValue },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'announcement.segment_saved',
          entity: 'announcement_segment',
          entityId: created.id,
          after: { name: created.name, audience: input.audience, scope: created.scope },
          reason: 'announcement audience saved as a segment',
        });
        return created;
      }),
    );
    return (await this.segmentDtos([row]))[0]!;
  }

  async updateSegment(actorId: string, id: string, body: unknown): Promise<SavedSegmentDto> {
    const { actor, scope } = await this.requireSender(actorId);
    const input = parseSegmentUpdate(body);
    if (input.audience) this.assertAudienceInScope(scope, input.audience);
    const existing = await this.ownedSegment(actor, scope, id);
    const row = await this.guardDuplicate(() =>
      this.prisma.$transaction(async (tx) => {
        const updated = await tx.announcementSegment.update({
          where: { id: existing.id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.audience ? { audience: input.audience as unknown as Prisma.InputJsonValue } : {}),
            updatedAt: new Date(),
          },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'announcement.segment_updated',
          entity: 'announcement_segment',
          entityId: updated.id,
          before: { name: existing.name, audience: existing.audience },
          after: { name: updated.name, audience: updated.audience, scope: updated.scope },
          reason: 'saved announcement segment changed',
        });
        return updated;
      }),
    );
    return (await this.segmentDtos([row]))[0]!;
  }

  async deleteSegment(actorId: string, id: string): Promise<{ deleted: true }> {
    const { actor, scope } = await this.requireSender(actorId);
    const existing = await this.ownedSegment(actor, scope, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.announcementSegment.delete({ where: { id: existing.id } });
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'announcement.segment_deleted',
        entity: 'announcement_segment',
        entityId: existing.id,
        before: { name: existing.name, audience: existing.audience, scope: existing.scope },
        reason: 'saved announcement segment deleted',
      });
    });
    return { deleted: true };
  }

  // ------------------------------------------------------------------
  // Phase 2: saved templates (announcement category only)
  // ------------------------------------------------------------------

  async listTemplates(actorId: string): Promise<SavedTemplateDto[]> {
    const { actor, scope } = await this.requireSender(actorId);
    const rows = await this.prisma.announcementTemplate.findMany({ where: this.visible(actor, scope), orderBy: [{ name: 'asc' }, { id: 'asc' }] });
    return this.templateDtos(rows);
  }

  async createTemplate(actorId: string, body: unknown): Promise<SavedTemplateDto> {
    const { actor, scope } = await this.requireSender(actorId);
    const input = parseTemplateCreate(body);
    const where = this.visible(actor, scope);
    await this.assertRoom(await this.prisma.announcementTemplate.count({ where }), 'templates');
    const row = await this.guardDuplicate(() =>
      this.prisma.$transaction(async (tx) => {
        const created = await tx.announcementTemplate.create({
          data: {
            organizationId: actor.organizationId!,
            createdBy: actor.actorId,
            scope: where.scope,
            name: input.name,
            message: { title: input.message.title, body: input.message.body } as Prisma.InputJsonValue,
            linkKind: input.message.linkKind,
          },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'announcement.template_saved',
          entity: 'announcement_template',
          entityId: created.id,
          after: { name: created.name, linkKind: created.linkKind, scope: created.scope, category: CATEGORY },
          reason: 'announcement text saved as a template',
        });
        return created;
      }),
    );
    return (await this.templateDtos([row]))[0]!;
  }

  async updateTemplate(actorId: string, id: string, body: unknown): Promise<SavedTemplateDto> {
    const { actor, scope } = await this.requireSender(actorId);
    const input = parseTemplateUpdate(body);
    const existing = await this.ownedTemplate(actor, scope, id);
    const row = await this.guardDuplicate(() =>
      this.prisma.$transaction(async (tx) => {
        const updated = await tx.announcementTemplate.update({
          where: { id: existing.id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.message
              ? { message: { title: input.message.title, body: input.message.body } as Prisma.InputJsonValue, linkKind: input.message.linkKind }
              : {}),
            updatedAt: new Date(),
          },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'announcement.template_updated',
          entity: 'announcement_template',
          entityId: updated.id,
          before: { name: existing.name, linkKind: existing.linkKind },
          after: { name: updated.name, linkKind: updated.linkKind, scope: updated.scope, category: CATEGORY },
          reason: 'saved announcement template changed',
        });
        return updated;
      }),
    );
    return (await this.templateDtos([row]))[0]!;
  }

  async deleteTemplate(actorId: string, id: string): Promise<{ deleted: true }> {
    const { actor, scope } = await this.requireSender(actorId);
    const existing = await this.ownedTemplate(actor, scope, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.announcementTemplate.delete({ where: { id: existing.id } });
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'announcement.template_deleted',
        entity: 'announcement_template',
        entityId: existing.id,
        before: { name: existing.name, linkKind: existing.linkKind, scope: existing.scope },
        reason: 'saved announcement template deleted',
      });
    });
    return { deleted: true };
  }

  // ---- saved-item helpers ----

  /**
   * What the caller sees of saved segments / templates: the super admin the organization's shared (`org`) ones;
   * a supervisor only her own private (`own`) ones. Anything else is absent (404), never 403.
   */
  private visible(actor: Actor, scope: AnnouncementScope): { organizationId: string; scope: 'org' | 'own'; createdBy?: string } {
    return scope === 'org'
      ? { organizationId: actor.organizationId!, scope: 'org' }
      : { organizationId: actor.organizationId!, scope: 'own', createdBy: actor.actorId };
  }

  private savedNotFound(): CommError {
    return new CommError(CommErrorCode.ANNOUNCEMENT_SAVED_NOT_FOUND, 'saved item not found', 404);
  }

  private async ownedSegment(actor: Actor, scope: AnnouncementScope, id: string) {
    if (!UUID.test(id)) throw this.savedNotFound();
    const row = await this.prisma.announcementSegment.findFirst({ where: { id, ...this.visible(actor, scope) } });
    if (!row) throw this.savedNotFound();
    return row;
  }

  private async ownedTemplate(actor: Actor, scope: AnnouncementScope, id: string) {
    if (!UUID.test(id)) throw this.savedNotFound();
    const row = await this.prisma.announcementTemplate.findFirst({ where: { id, ...this.visible(actor, scope) } });
    if (!row) throw this.savedNotFound();
    return row;
  }

  private async assertRoom(count: number, what: string): Promise<void> {
    if (count >= SAVED_CAP) {
      throw new CommError(CommErrorCode.ANNOUNCEMENT_SAVED_LIMIT, `at most ${SAVED_CAP} saved ${what}; delete one first`, 409);
    }
  }

  /** The unique name index answers a repeated name: 409, never a 500. */
  private async guardDuplicate<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new CommError(CommErrorCode.ANNOUNCEMENT_SAVED_DUPLICATE, 'you already have one with this name', 409);
      }
      throw e;
    }
  }

  private async segmentDtos(rows: Array<{ id: string; name: string; audience: unknown; scope: string; createdBy: string; createdAt: Date; updatedAt: Date }>): Promise<SavedSegmentDto[]> {
    const names = await this.namesOf(rows.map((r) => r.createdBy));
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      audience: r.audience as AnnouncementAudience,
      scope: r.scope === 'org' ? 'org' : 'own',
      createdBy: { id: r.createdBy, name: names.get(r.createdBy) ?? '' },
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  private async templateDtos(rows: Array<{ id: string; name: string; message: unknown; linkKind: string; scope: string; createdBy: string; createdAt: Date; updatedAt: Date }>): Promise<SavedTemplateDto[]> {
    const names = await this.namesOf(rows.map((r) => r.createdBy));
    return rows.map((r) => {
      const m = r.message as { title: { ar: string; en: string }; body: { ar: string; en: string } };
      return {
        id: r.id,
        name: r.name,
        message: { title: m.title, body: m.body, link: { kind: r.linkKind as AnnouncementLinkKind } },
        linkKind: r.linkKind as AnnouncementLinkKind,
        scope: r.scope === 'org' ? 'org' : 'own',
        createdBy: { id: r.createdBy, name: names.get(r.createdBy) ?? '' },
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    });
  }

  // ------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------

  /** Who may send, and with what reach. The supervisor fact is read here, from the database, never from the client. */
  private async requireSender(actorId: string): Promise<{ actor: Actor; scope: AnnouncementScope }> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    const isStaff = actor.kind === 'staff' && actor.isActive && actor.staffRole !== 'super_admin';
    const managed = isStaff ? await managedDepartmentKind(this.prisma, actor.actorId) : null;
    const supervises = isStaff && managed === null ? await isPrimarySupervisor(this.prisma, actor.actorId) : false;
    const decision = this.authz.announcementSendScope(actor, supervises, managed);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason, 403);
    return { actor, scope: decision.scope };
  }

  /** Who may read the sent campaigns / log, and whose sends (`senderIds` null = everyone's in the organization). */
  private async requireReader(actorId: string): Promise<{ actor: Actor; scope: AnnouncementReadScope; senderIds: string[] | null }> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    const staff = actor.kind === 'staff' && actor.isActive && actor.staffRole !== 'super_admin';
    const members = staff ? await managedDepartmentMembers(this.prisma, actor.actorId) : null;
    const supervises = staff && members === null ? await isPrimarySupervisor(this.prisma, actor.actorId) : false;
    const decision = this.authz.announcementReadScope(actor, { supervises, managesDepartment: members !== null });
    if (!decision.allowed) throw new CommError(decision.code, decision.reason, 403);
    return {
      actor,
      scope: decision.scope,
      // A department manager reads his OWN sends plus his department members' (owner 2026-12-14: managers now send).
      senderIds: decision.scope === 'org' ? null : decision.scope === 'department' ? [...new Set([actor.actorId, ...members!])] : [actor.actorId],
    };
  }

  /** A supervisor sends to families only: teachers and everyone are refused (403 ANNOUNCEMENT_SCOPE_FORBIDDEN). */
  private assertAudienceInScope(scope: AnnouncementScope, filter: AnnouncementAudience): void {
    if (scope === 'org') return;
    if (!this.audienceFitsScope(scope, filter)) {
      const why: Record<Exclude<AnnouncementScope, 'org'>, string> = {
        supervisor: 'a supervisor sends to her own students\' families only (who: families)',
        operations_manager: 'the Operations manager sends to families only (who: families)',
        teachers_manager: 'the Teachers manager sends to teachers only (who: teachers)',
      };
      throw new CommError(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN, why[scope], 403);
    }
  }

  /**
   * Whether an audience filter is inside the scope. supervisor / Operations manager: who = families. Teachers manager:
   * who = teachers. The pay-type filter is the super admin's alone (it needs the audited pay read): a manager is refused.
   */
  private audienceFitsScope(scope: AnnouncementScope, filter: AnnouncementAudience): boolean {
    if (scope === 'org') return true;
    if (filter.payType) return false;
    return scope === 'teachers_manager' ? filter.who === 'teachers' : filter.who === 'families';
  }

  /**
   * Resolve the audience under the sender's scope. `supervisor` is FORCED: her families and nobody else.
   * `payType` (teachers, super admin) is applied here, after the Stories resolver (which never sees it): the teachers
   * whose CURRENT pay type is the chosen one stay; teachers with no pay terms are excluded and counted
   * (`unknownPayType`). The read is audited once per call (`announcement.paytype_read`, no pay figure exists in the port).
   */
  private async resolveFor(
    actor: Actor,
    scope: AnnouncementScope,
    filter: AnnouncementAudience,
    purpose: 'estimate' | 'recipients' | 'create' | 'resume',
  ): Promise<ResolvedAudience & { unknownPayType?: number }> {
    const { payType, ...base } = filter;
    const force: AuthorReach | null =
      scope === 'supervisor' ? 'supervisor' : scope === 'operations_manager' ? 'operations' : scope === 'teachers_manager' ? 'teachers' : null;
    const resolved = await this.audience.resolve(actor, [{ kind: 'segment', filter: base }], force ? { forceReach: force } : {});
    if (!payType) return resolved;
    // Only the super admin reaches here with who=teachers (a supervisor's teachers filter is refused before this).
    if (scope !== 'org' || filter.who !== 'teachers') {
      throw new CommError(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN, 'the pay-type filter is for the super admin only', 403);
    }
    const byTeacher = await this.payTypes.currentByTeacher(actor.organizationId!);
    let unknown = 0;
    const kept = resolved.recipients.filter((r) => {
      const k = byTeacher.get(r.actorId);
      if (!k) {
        unknown += 1;
        return false;
      }
      return k === payType;
    });
    await this.auditPayTypeRead(actor, purpose, payType, kept.length, unknown);
    return { ...resolved, recipients: kept, familyCount: 0, unknownPayType: unknown };
  }

  /** One audit row per pay-type read: who, what for, which type, how many. No identity, no pay figure. */
  private async auditPayTypeRead(actor: Actor, purpose: string, payType: PayType | null, matched: number, unknown: number): Promise<void> {
    await this.prisma.$transaction((tx) =>
      this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'announcement.paytype_read',
        entity: 'announcement_audience',
        entityId: randomUUID(),
        after: { purpose, payType, matched, unknownPayType: unknown, fields: ['salary_type'] },
        reason: 'announcement audience: teacher pay-type classification read (type only, never an amount)',
      }),
    );
  }

  /**
   * The per-family rate limit of a supervisor's send: a family that already received `max` announcements sent by
   * supervisors (anyone but the super admin) in the rolling window is skipped. Counted from the notification items
   * (refs.campaignId -> campaign -> sender), never from a stored counter. `exceptCampaign` is the campaign being
   * resumed: its own earlier items are not "already received".
   */
  private async applyFamilyLimit(
    recipients: readonly ResolvedRecipient[],
    exceptCampaign: string | null,
  ): Promise<{ kept: ResolvedRecipient[]; skippedFamilies: number }> {
    const max = Number(await this.config.get('announcement.supervisor_family_max'));
    const hours = Number(await this.config.get('announcement.supervisor_family_window_hours'));
    if (!Number.isFinite(max) || max <= 0 || recipients.length === 0) return { kept: [...recipients], skippedFamilies: 0 };
    const familyOf = new Map(recipients.map((r) => [r.actorId, r.familyId ?? null]));
    const perFamily = new Map<string, number>();
    for (const part of chunks(recipients.map((r) => r.actorId), IN_CHUNK)) {
      const rows = await this.prisma.$queryRaw<Array<{ rid: string; n: number }>>`
        SELECT i.recipient_id::text AS rid, count(DISTINCT c.id)::int AS n
          FROM chat.notification_item i
          JOIN chat.announcement_campaign c ON c.id::text = i.refs ->> 'campaignId'
          JOIN chat.staff s ON s.id = c.created_by
         WHERE i.event_type = ${EVENT}
           AND i.recipient_id = ANY(${part}::uuid[])
           AND i.created_at > now() - make_interval(hours => ${hours}::int)
           AND i.cancelled_at IS NULL
           AND s.role <> 'super_admin'
           AND NOT EXISTS (SELECT 1 FROM chat.department dm WHERE dm.manager_id = s.id)
           AND (${exceptCampaign}::text IS NULL OR c.id::text <> ${exceptCampaign}::text)
         GROUP BY 1`;
      for (const r of rows) {
        const fam = familyOf.get(r.rid);
        if (fam) perFamily.set(fam, Math.max(perFamily.get(fam) ?? 0, r.n));
      }
    }
    const saturated = new Set([...perFamily].filter(([, n]) => n >= max).map(([f]) => f));
    return {
      kept: recipients.filter((r) => !r.familyId || !saturated.has(r.familyId)),
      skippedFamilies: saturated.size,
    };
  }

  /** Who has at least one active, non-VoIP device (a VoIP token takes calls only). */
  private async devicesOf(ids: readonly string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (const part of chunks(ids, IN_CHUNK)) {
      const rows = await this.prisma.deviceToken.findMany({
        where: { actorId: { in: part }, isActive: true, isVoip: false },
        select: { actorId: true },
        distinct: ['actorId'],
      });
      for (const r of rows) out.add(r.actorId);
    }
    return out;
  }

  /** Who switched announcement push off. A locked category cannot be switched off, so it is nobody then. */
  private async pushOffOf(ids: readonly string[]): Promise<Set<string>> {
    const out = new Set<string>();
    const locked = (await this.config.get('notification.locked_categories')) as readonly string[];
    if (locked.includes(CATEGORY)) return out;
    for (const part of chunks(ids, IN_CHUNK)) {
      const rows = await this.prisma.notificationPreference.findMany({
        where: { actorId: { in: part }, category: CATEGORY, channel: 'push', enabled: false },
        select: { actorId: true },
      });
      for (const r of rows) out.add(r.actorId);
    }
    return out;
  }

  /** Active communicating contacts of families that have no country (or plan): what a country (plan) filter leaves out. */
  private async unknownContacts(actor: Actor, fact: 'country' | 'plan', onlyFamilies?: readonly string[]): Promise<number> {
    return this.prisma.contact.count({
      where: {
        organizationId: actor.organizationId!,
        isActive: true,
        canMessage: true,
        ...(onlyFamilies ? { familyId: { in: [...onlyFamilies] } } : {}),
        family: fact === 'country' ? { countryCode: null } : { subscriptionPlanMonths: null },
      },
    });
  }
}
