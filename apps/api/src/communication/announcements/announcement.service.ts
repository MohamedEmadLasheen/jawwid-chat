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
import { NotificationStatus } from '../contracts/vocab';
import { NotificationPipeline, type EmitInput } from '../notifications/notification-pipeline.service';
import {
  StoryAudienceResolver,
  type ResolvedRecipient,
  type StoryAudienceFacts,
  type StorySegmentFilter,
} from '../stories/story-audience.resolver';
import {
  LINK_KINDS,
  countEstimate,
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
  audience: StorySegmentFilter;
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
  ) {}

  // ------------------------------------------------------------------
  // Audience
  // ------------------------------------------------------------------

  async audienceFacts(actorId: string): Promise<StoryAudienceFacts> {
    const actor = await this.requireSender(actorId);
    return this.audience.facts(actor.organizationId!);
  }

  async estimate(actorId: string, body: { audience?: unknown }): Promise<EstimateCounts> {
    const actor = await this.requireSender(actorId);
    const filter = parseAudience(body?.audience);
    const resolved = await this.audience.resolve(actor, [{ kind: 'segment', filter }]);
    const ids = resolved.recipients.map((r) => r.actorId);
    const [withDevice, pushOff] = await Promise.all([this.devicesOf(ids), this.pushOffOf(ids)]);
    const narrowsFamilies = filter.who === 'families';
    return countEstimate({
      matchedIds: ids,
      withDevice,
      pushOff,
      families: resolved.familyCount,
      ...(narrowsFamilies && filter.countries.length ? { unknownCountry: await this.unknownContacts(actor, 'country') } : {}),
      ...(narrowsFamilies && filter.planMonths.length ? { unknownPlan: await this.unknownContacts(actor, 'plan') } : {}),
    });
  }

  // ------------------------------------------------------------------
  // Test send: ONLY the caller
  // ------------------------------------------------------------------

  async testSend(actorId: string, body: { message?: unknown }): Promise<{ sent: true; deliveries: number }> {
    const actor = await this.requireSender(actorId);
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

  async create(actorId: string, body: { audience?: unknown; message?: unknown; idempotencyKey?: unknown }): Promise<CampaignDto> {
    const actor = await this.requireSender(actorId);
    const org = actor.organizationId!;
    const key = parseIdempotencyKey(body?.idempotencyKey);
    const filter = parseAudience(body?.audience);
    const message = parseMessage(body?.message);

    const existing = await this.prisma.announcementCampaign.findUnique({
      where: { organizationId_idempotencyKey: { organizationId: org, idempotencyKey: key } },
    });
    if (existing) return this.resume(existing);

    const resolved = await this.audience.resolve(actor, [{ kind: 'segment', filter }]);
    if (resolved.recipients.length === 0) {
      throw new CommError(CommErrorCode.ANNOUNCEMENT_AUDIENCE_EMPTY, 'this audience reaches nobody', 400);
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
            targeted: resolved.recipients.length,
            families: resolved.familyCount,
          },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'announcement.sent',
          entity: 'announcement',
          entityId: row.id,
          after: { audience: filter, linkKind: message.linkKind, targeted: row.targeted, category: CATEGORY },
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
        if (other) return this.resume(other);
      }
      throw e;
    }

    await this.deliver(campaign, message, resolved.recipients);
    return this.dto(await this.finish(campaign));
  }

  /** A repeated key: the same campaign. One still `sending` (a crash mid-send) is finished; the dedupe keys make it safe. */
  private async resume(c: AnnouncementCampaign): Promise<CampaignDto> {
    if (c.status === 'sending') {
      const filter = parseAudience(c.audience);
      const message = parseMessage(c.message);
      const creator = await this.identity.resolveActor(c.createdBy);
      if (creator && creator.organizationId === c.organizationId) {
        const resolved = await this.audience.resolve(creator, [{ kind: 'segment', filter }]);
        await this.deliver(c, message, resolved.recipients);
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
    const actor = await this.requireSender(actorId);
    const asked = Number(q.limit);
    const limit = Number.isInteger(asked) && asked >= 1 ? Math.min(asked, PAGE_MAX) : PAGE_DEFAULT;
    const cursor = this.decodeCursor(q.cursor);
    const rows = await this.prisma.announcementCampaign.findMany({
      where: {
        organizationId: actor.organizationId!,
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
    const actor = await this.requireSender(actorId);
    const notFound = () => new CommError(CommErrorCode.ANNOUNCEMENT_NOT_FOUND, 'announcement not found', 404);
    if (!UUID.test(id)) throw notFound();
    const row = await this.prisma.announcementCampaign.findFirst({ where: { id, organizationId: actor.organizationId! } });
    if (!row) throw notFound();
    return this.dto(row);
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
        audience: c.audience as unknown as StorySegmentFilter,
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
  // Helpers
  // ------------------------------------------------------------------

  private async requireSender(actorId: string): Promise<Actor> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    const decision = this.authz.canSendAnnouncement(actor);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason, 403);
    return actor;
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
  private async unknownContacts(actor: Actor, fact: 'country' | 'plan'): Promise<number> {
    return this.prisma.contact.count({
      where: {
        organizationId: actor.organizationId!,
        isActive: true,
        canMessage: true,
        family: fact === 'country' ? { countryCode: null } : { subscriptionPlanMonths: null },
      },
    });
  }
}
