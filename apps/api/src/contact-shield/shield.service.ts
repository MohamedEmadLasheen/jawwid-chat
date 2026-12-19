import { Inject, Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { createHmac } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { IdentityService } from '../platform/identity.service';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { NotificationPipeline } from '../communication/notifications/notification-pipeline.service';
import { OutboxService } from '../communication/outbox/outbox.service';
import { CommEvent } from '../communication/contracts/events';
import { conversationState, needsReply, type MessageDto, type ShieldViewDto } from '../communication/contracts/dto';
import { ActorKind, ConversationType, Moderation, ReceiptState, StaffRole, Visibility } from '../communication/contracts/vocab';
import {
  CHECKED_KINDS,
  CROSS_MESSAGE,
  REDACT_REJECTED_AFTER_DAYS,
  REPEATS,
  SEEDED_ALLOWLIST,
  SHIELD_FLAG_KEY,
  SHIELD_TEXT,
  ShieldMode,
  parseShieldMode,
} from './contact-shield.config';
import { Allowlist, DetectResult, Finding, allowlistPhoneCanon, detect } from './detector/detector';

export const LESSON_LINK_KEY = 'lesson_link';
export const ALLOWLIST_KEY = 'contact_shield_allowlist';
export const SHIELD_TASK_SOURCE = 'contact_shield_hold';

/** Who may decide a held message: management and supervisors, the backup supervisor included (PD-83). Not finance, technical or academic staff. */
const MANAGEMENT_ROLES: ReadonlySet<string> = new Set([StaffRole.SUPER_ADMIN, StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.COVERAGE]);
/** The chats in which a lesson link is pinned. */
const LESSON_CHAT_TYPES: ReadonlySet<string> = new Set([ConversationType.FAMILY_GROUP, ConversationType.STUDENT_GROUP, ConversationType.CLASS_GROUP]);

export interface ShieldSettings {
  mode: ShieldMode;
  allowlist: { emails: string[]; phones: string[] };
  lessonLink: string | null;
}

export type ShieldDecision = 'release' | 'reject' | 'reject_warn';
export const shieldDecisionError = () => new CommError(CommErrorCode.SHIELD_DECIDED, 'this held message was already decided', 409);

export interface ShieldAssessment {
  mode: ShieldMode;
  /** Hold this message (enforce only). */
  hold: boolean;
  reason: 'detected' | 'repeat_hold' | null;
  result: DetectResult;
  /** Detections of this sender in the window, this one included, when it is a holding one. */
  nthDetection: number;
  /** Write a detection row. */
  log: boolean;
  surface: 'message' | 'edit';
}

const NO_RESULT: DetectResult = { verdict: 'allow', findings: [], fragmentIds: [], canon: [] };
export const NOT_SHIELDED: ShieldAssessment = {
  mode: ShieldMode.OFF,
  hold: false,
  reason: null,
  result: NO_RESULT,
  nthDetection: 0,
  log: false,
  surface: 'message',
};

interface HoldRow {
  id: string;
  organization_id: string;
  conversation_id: string;
  message_id: string;
  sender_id: string;
  sender_kind: string;
  status: string;
  kinds: string[];
  findings: Finding[];
  fragment_message_ids: string[];
}

const DAY = 86_400_000;

@Injectable()
export class ShieldService {
  private readonly log = new Logger('ContactShield');
  private cache = new Map<string, { at: number; value: ShieldSettings }>();
  private warnedNoKey = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    // The pipeline is looked up when first needed, not injected: its module graph reaches back to the services that
    // inject this one, and a constructor dependency would make the provider graph circular.
    private readonly moduleRef: ModuleRef,
  ) {}

  private get pipeline(): NotificationPipeline | undefined {
    try {
      return this.moduleRef.get(NotificationPipeline, { strict: false });
    } catch {
      return undefined;
    }
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Settings
  // ------------------------------------------------------------------------------------------------------------------

  /** Undecided held messages per chat (staff lists). One query for the whole list. */
  async openHoldCounts(organizationId: string, conversationIds: readonly string[]): Promise<Map<string, number>> {
    if (conversationIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<Array<{ conversation_id: string; n: number }>>`
      SELECT conversation_id::text AS conversation_id, count(*)::int AS n
        FROM chat.shield_hold
       WHERE organization_id = ${organizationId}::uuid AND status = 'open' AND conversation_id = ANY(${[...conversationIds]}::uuid[])
       GROUP BY conversation_id`;
    return new Map(rows.map((r) => [r.conversation_id, r.n]));
  }

  async settings(organizationId: string): Promise<ShieldSettings> {
    const hit = this.cache.get(organizationId);
    if (hit && Date.now() - hit.at < 10_000) return hit.value;
    const rows = await this.prisma.$queryRaw<Array<{ key: string; value: unknown }>>`
      SELECT key, value FROM chat.org_setting
       WHERE organization_id = ${organizationId}::uuid AND key IN (${SHIELD_FLAG_KEY}, ${ALLOWLIST_KEY}, ${LESSON_LINK_KEY})`;
    const by = new Map(rows.map((r) => [r.key, r.value]));
    const al = (by.get(ALLOWLIST_KEY) ?? {}) as { emails?: unknown; phones?: unknown };
    const strings = (v: unknown, seed: readonly string[]): string[] =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [...seed];
    const link = by.get(LESSON_LINK_KEY);
    const value: ShieldSettings = {
      mode: parseShieldMode(by.get(SHIELD_FLAG_KEY)),
      allowlist: {
        emails: strings(al.emails, SEEDED_ALLOWLIST.emails).map((e) => e.toLowerCase()),
        phones: strings(al.phones, SEEDED_ALLOWLIST.phones),
      },
      lessonLink: typeof link === 'string' && link.length > 0 ? link : null,
    };
    this.cache.set(organizationId, { at: Date.now(), value });
    return value;
  }

  async saveSettings(actor: Actor, patch: { mode?: unknown; allowlist?: unknown; lessonLink?: unknown }): Promise<ShieldSettings> {
    const org = this.requireOrg(actor);
    if (actor.kind !== ActorKind.STAFF || actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new CommError(CommErrorCode.SHIELD_FORBIDDEN, 'only the super admin changes the contact shield');
    }
    const invalid = (why: string) => new CommError(CommErrorCode.VALIDATION, why, 400);
    const writes: Array<[string, unknown]> = [];
    if (patch.mode !== undefined) {
      if (patch.mode !== ShieldMode.OFF && patch.mode !== ShieldMode.MONITOR && patch.mode !== ShieldMode.ENFORCE) throw invalid('mode is off, monitor or enforce');
      writes.push([SHIELD_FLAG_KEY, patch.mode]);
    }
    if (patch.allowlist !== undefined) {
      const a = patch.allowlist as { emails?: unknown; phones?: unknown } | null;
      const emails = Array.isArray(a?.emails) ? (a!.emails as unknown[]) : null;
      const phones = Array.isArray(a?.phones) ? (a!.phones as unknown[]) : null;
      if (!emails || !phones || emails.length > 100 || phones.length > 100) throw invalid('allowlist needs emails and phones (at most 100 each)');
      const cleanEmails = emails.map((e) => String(e).trim().toLowerCase());
      if (cleanEmails.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 200)) throw invalid('an allowlisted e-mail is not valid');
      const cleanPhones = phones.map((p) => String(p).trim());
      if (cleanPhones.some((p) => allowlistPhoneCanon(p) === null)) throw invalid('an allowlisted number is not a phone number');
      writes.push([ALLOWLIST_KEY, { emails: [...new Set(cleanEmails)], phones: [...new Set(cleanPhones)] }]);
    }
    if (patch.lessonLink !== undefined) {
      const raw = patch.lessonLink === null ? '' : String(patch.lessonLink).trim();
      if (raw.length > 0 && (!/^https:\/\/[^\s]+$/i.test(raw) || raw.length > 500)) throw invalid('the lesson link must be an https link');
      writes.push([LESSON_LINK_KEY, raw.length > 0 ? raw : null]);
    }
    await this.prisma.$transaction(async (tx) => {
      for (const [key, value] of writes) {
        await tx.$executeRaw`
          INSERT INTO chat.org_setting (organization_id, key, value, updated_by, updated_at)
          VALUES (${org}::uuid, ${key}, ${JSON.stringify(value)}::jsonb, ${actor.actorId}::uuid, now())
          ON CONFLICT (organization_id, key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`;
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: `shield.setting.${key}`,
          entity: 'organization',
          entityId: org,
          // The mode and the fact of a change; never the numbers or the link.
          after: key === SHIELD_FLAG_KEY ? { mode: value } : { changed: true },
          reason: 'contact shield setting changed',
        });
      }
    });
    this.cache.delete(org);
    return this.settings(org);
  }

  /** The lesson link a conversation shows its members, or null (not a lesson chat, or none set). */
  async lessonLinkFor(conv: { id: string; organizationId: string; type: string }, hasTeacher: boolean): Promise<{ url: string; label: string; overridden: boolean } | null> {
    if (!LESSON_CHAT_TYPES.has(conv.type) && !hasTeacher) return null;
    const rows = await this.prisma.$queryRaw<Array<{ o: string | null }>>`
      SELECT lesson_link_override AS o FROM chat.conversation WHERE id = ${conv.id}::uuid`;
    const override = rows[0]?.o ?? null;
    if (override) return { url: override, label: SHIELD_TEXT.lessonLinkLabel, overridden: true };
    const s = await this.settings(conv.organizationId);
    return s.lessonLink ? { url: s.lessonLink, label: SHIELD_TEXT.lessonLinkLabel, overridden: false } : null;
  }

  /** The same, for a whole list: one read of the overrides. */
  async lessonLinksFor(convs: ReadonlyArray<{ id: string; organizationId: string; type: string; hasTeacher: boolean }>): Promise<Map<string, { url: string; label: string; overridden: boolean } | null>> {
    const out = new Map<string, { url: string; label: string; overridden: boolean } | null>();
    const lesson = convs.filter((c) => LESSON_CHAT_TYPES.has(c.type) || c.hasTeacher);
    for (const c of convs) if (!lesson.includes(c)) out.set(c.id, null);
    if (lesson.length === 0) return out;
    const rows = await this.prisma.$queryRaw<Array<{ id: string; o: string | null }>>`
      SELECT id::text AS id, lesson_link_override AS o FROM chat.conversation WHERE id = ANY(${lesson.map((c) => c.id)}::uuid[])`;
    const override = new Map(rows.map((r) => [r.id, r.o]));
    for (const c of lesson) {
      const o = override.get(c.id);
      if (o) out.set(c.id, { url: o, label: SHIELD_TEXT.lessonLinkLabel, overridden: true });
      else {
        const s = await this.settings(c.organizationId);
        out.set(c.id, s.lessonLink ? { url: s.lessonLink, label: SHIELD_TEXT.lessonLinkLabel, overridden: false } : null);
      }
    }
    return out;
  }

  async setLessonLinkOverride(actor: Actor, conversationId: string, url: unknown): Promise<{ url: string | null }> {
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { organizationId: true } });
    if (!conv || conv.organizationId !== actor.organizationId) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    if (actor.kind !== ActorKind.STAFF || !MANAGEMENT_ROLES.has(actor.staffRole ?? '')) {
      throw new CommError(CommErrorCode.SHIELD_FORBIDDEN, 'only management sets a chat lesson link');
    }
    const raw = url === null || url === undefined ? '' : String(url).trim();
    if (raw.length > 0 && (!/^https:\/\/[^\s]+$/i.test(raw) || raw.length > 500)) throw new CommError(CommErrorCode.VALIDATION, 'the lesson link must be an https link', 400);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE chat.conversation SET lesson_link_override = ${raw.length > 0 ? raw : null} WHERE id = ${conversationId}::uuid`;
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'shield.lesson_link_override',
        entity: 'conversation',
        entityId: conversationId,
        after: { overridden: raw.length > 0 },
        reason: 'lesson link of one chat changed by staff',
      });
    });
    return { url: raw.length > 0 ? raw : null };
  }

  private requireOrg(actor: Actor): string {
    if (!actor.organizationId) throw new CommError(CommErrorCode.SHIELD_FORBIDDEN, 'no organization');
    return actor.organizationId;
  }

  // ------------------------------------------------------------------------------------------------------------------
  // The decision about one text
  // ------------------------------------------------------------------------------------------------------------------

  private allowlistOf(s: ShieldSettings): Allowlist {
    return { emails: s.allowlist.emails, phones: s.allowlist.phones, links: [s.lessonLink] };
  }

  async assess(a: {
    actor: Actor;
    conv: { id: string; organizationId: string };
    members: ReadonlyArray<{ actorKind: string }>;
    body: string | null | undefined;
    visibility: string;
    mentions?: ReadonlyArray<{ start: number; length: number }>;
    now: Date;
    surface: 'message' | 'edit';
  }): Promise<ShieldAssessment> {
    if (a.visibility === Visibility.INTERNAL || a.actor.kind === ActorKind.SYSTEM) return NOT_SHIELDED;
    // A staff-only chat is not checked at all.
    if (a.members.every((m) => m.actorKind === ActorKind.STAFF)) return NOT_SHIELDED;
    const s = await this.settings(a.conv.organizationId);
    if (s.mode === ShieldMode.OFF) return NOT_SHIELDED;
    const checked = CHECKED_KINDS.has(a.actor.kind);
    const base = { body: a.body, senderKind: a.actor.kind, allowlist: this.allowlistOf(s), mentionRanges: a.mentions };
    let result = detect(base);
    // A number may arrive in pieces: look at what this sender just wrote, only when this text could be a piece.
    if (checked && a.surface === 'message' && result.verdict !== 'hold' && typeof a.body === 'string' && a.body.length > 0 && a.body.length <= 80) {
      const history = await this.recentTexts(a.conv.id, a.actor.actorId, a.now);
      if (history.length > 0) result = detect({ ...base, history });
    }

    let repeatHold = false;
    let nthDetection = 0;
    if (checked && s.mode === ShieldMode.ENFORCE) {
      const prior = await this.priorHolds(a.conv.organizationId, a.actor.actorId, a.now);
      const detected = result.verdict === 'hold';
      nthDetection = detected ? prior.length + 1 : 0;
      // The 3rd detection holds ALL of the sender's messages for 7 days (and each further one extends it).
      const last = prior[prior.length - 1];
      repeatHold = !detected && prior.length >= REPEATS.holdAllAt && last !== undefined && a.now.getTime() - last.getTime() < REPEATS.holdDays * DAY;
    }
    const detectedHold = checked && result.verdict === 'hold';
    const hold = s.mode === ShieldMode.ENFORCE && checked && (detectedHold || repeatHold);
    return {
      mode: s.mode,
      hold,
      reason: hold ? (detectedHold ? 'detected' : 'repeat_hold') : null,
      result,
      nthDetection,
      log: result.findings.length > 0,
      surface: a.surface,
    };
  }

  /** The sender's last text messages in the conversation, inside the window, oldest first. */
  private async recentTexts(conversationId: string, senderId: string, now: Date) {
    const since = new Date(now.getTime() - CROSS_MESSAGE.minutes * 60_000);
    const rows = await this.prisma.message.findMany({
      where: {
        conversationId,
        authorId: senderId,
        type: 'text',
        deletedForAll: false,
        moderation: Moderation.PUBLISHED,
        createdAt: { gte: since },
        body: { not: null },
      },
      orderBy: { seq: 'desc' },
      take: CROSS_MESSAGE.messages,
      select: { id: true, body: true },
    });
    return rows.reverse().map((r) => ({ id: r.id, body: r.body as string }));
  }

  /** When this sender was last detected in enforce mode, inside the repeat window, oldest first. */
  private async priorHolds(organizationId: string, senderId: string, now: Date): Promise<Date[]> {
    const since = new Date(now.getTime() - REPEATS.windowDays * DAY);
    const rows = await this.prisma.$queryRaw<Array<{ created_at: Date }>>`
      SELECT created_at FROM chat.shield_detection
       WHERE organization_id = ${organizationId}::uuid AND sender_id = ${senderId}::uuid
         AND mode = 'enforce' AND verdict = 'hold' AND created_at >= ${since}
       ORDER BY created_at`;
    return rows.map((r) => r.created_at);
  }

  hmacs(canon: DetectResult['canon']): string[] {
    const key = process.env.CONTACT_SHIELD_HMAC_KEY;
    if (!key) {
      if (!this.warnedNoKey) {
        this.warnedNoKey = true;
        this.log.warn('CONTACT_SHIELD_HMAC_KEY is not set: detections are logged without value hashes');
      }
      return [];
    }
    return [...new Set(canon.map((c) => createHmac('sha256', key).update(`${c.kind}:${c.value}`).digest('hex')))];
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Writes inside the send / edit transaction
  // ------------------------------------------------------------------------------------------------------------------

  /** One detection row: kinds and hashes, never a body or a value. Returns its id. */
  async recordDetection(
    tx: Prisma.TransactionClient,
    a: { organizationId: string; conversationId: string | null; messageId: string | null; actor: Actor; assessment: ShieldAssessment; holdId?: string | null; surface?: 'message' | 'edit' | 'profile' },
  ): Promise<void> {
    const r = a.assessment.result;
    const kinds = [...new Set(r.findings.map((f) => f.kind))];
    const holding = a.assessment.result.verdict === 'hold';
    await tx.$executeRaw`
      INSERT INTO chat.shield_detection (organization_id, conversation_id, message_id, sender_id, sender_kind, mode, verdict, kinds, value_hmacs, hold_id, surface)
      VALUES (${a.organizationId}::uuid, ${a.conversationId}::uuid, ${a.messageId}::uuid, ${a.actor.actorId}::uuid, ${a.actor.kind},
              ${a.assessment.mode}, ${holding ? 'hold' : 'log'}, ${kinds}::text[], ${this.hmacs(r.canon)}::text[], ${a.holdId ?? null}::uuid, ${a.surface ?? a.assessment.surface})`;
  }

  /**
   * Turns a just-created message into a held one: the hold row, the earlier fragments hidden with it, the task and the audit.
   * Runs in the send transaction, under the conversation lock.
   */
  async hold(
    tx: Prisma.TransactionClient,
    a: { organizationId: string; conversationId: string; messageId: string; actor: Actor; assessment: ShieldAssessment },
  ): Promise<{ holdId: string; assignee: string | null; recipients: string[] }> {
    const r = a.assessment.result;
    const kinds = [...new Set(r.findings.map((f) => f.kind))];
    const findings = r.findings.map((f) => ({ kind: f.kind, start: f.start, end: f.end }));
    const hidden = r.fragmentIds.length
      ? await tx.$queryRaw<Array<{ id: string }>>`
          UPDATE chat.message SET moderation = 'pending'
           WHERE id = ANY(${r.fragmentIds}::uuid[]) AND conversation_id = ${a.conversationId}::uuid
             AND author_id = ${a.actor.actorId}::uuid AND moderation = 'published'
          RETURNING id::text AS id`
      : [];
    const hiddenIds = hidden.map((h) => h.id);
    const created = await tx.$queryRaw<Array<{ id: string }>>`
      INSERT INTO chat.shield_hold (organization_id, conversation_id, message_id, sender_id, sender_kind, reason, kinds, findings, fragment_message_ids)
      VALUES (${a.organizationId}::uuid, ${a.conversationId}::uuid, ${a.messageId}::uuid, ${a.actor.actorId}::uuid, ${a.actor.kind},
              ${a.assessment.reason ?? 'detected'}, ${kinds}::text[], ${JSON.stringify(findings)}::jsonb, ${hiddenIds}::uuid[])
      RETURNING id::text AS id`;
    const holdId = created[0].id;
    await tx.$executeRaw`UPDATE chat.message SET shield_hold_id = ${holdId}::uuid WHERE id = ${a.messageId}::uuid OR id = ANY(${hiddenIds}::uuid[])`;
    if (hiddenIds.length > 0) {
      // Already delivered once: nobody counts them as unread any more, and open clients drop them.
      await tx.$executeRaw`DELETE FROM chat.message_receipt WHERE message_id = ANY(${hiddenIds}::uuid[])`;
      for (const id of hiddenIds) {
        await this.outbox.enqueue(tx, CommEvent.MESSAGE_DELETED, { conversationId: a.conversationId, messageId: id, deletedForAll: true });
      }
    }
    await this.recordDetection(tx, { ...a, conversationId: a.conversationId, messageId: a.messageId, holdId });
    // Staff lists turn the chat red now (names the chat only).
    await this.outbox.enqueue(tx, CommEvent.SHIELD_CHANGED, { conversationId: a.conversationId });
    await this.audit.audit(tx, {
      actorId: null,
      action: 'shield.hold',
      entity: 'message',
      entityId: a.messageId,
      // Who, which kinds, which hold. Never the text and never what was found.
      after: { holdId, senderId: a.actor.actorId, senderKind: a.actor.kind, kinds, reason: a.assessment.reason, fragments: hiddenIds.length },
      reason: 'contact shield held a message',
    });
    // The task: one per hold, except while a sender is held wholesale (those are decided in the chat).
    let assignee: string | null = null;
    let recipients: string[] = [];
    if (a.assessment.reason === 'detected') {
      const owner = await this.alertRecipients(tx, a.organizationId, a.actor.kind, a.assessment.nthDetection >= REPEATS.holdAllAt);
      assignee = owner.assignee;
      recipients = owner.recipients;
      if (assignee) {
        await tx.$executeRaw`
          SELECT chat.work_task_raise(${a.organizationId}::uuid, ${SHIELD_TASK_SOURCE}, ${holdId}::uuid, ${assignee}::uuid, NULL::uuid,
                                      'high', 'operational', 'generic', NULL::timestamptz)`;
      }
    }
    return { holdId, assignee, recipients };
  }

  /**
   * Who is told, and who holds the task. A teacher's hold goes to Teachers supervision, a parent's to Operations; the 3rd
   * detection of anyone to the super admin. The super admin is the fallback for every one of them.
   */
  private async alertRecipients(tx: Prisma.TransactionClient, org: string, senderKind: string, toSuperAdmin: boolean): Promise<{ assignee: string | null; recipients: string[] }> {
    const admin = await tx.$queryRaw<Array<{ id: string | null }>>`SELECT chat.work_task_super_admin(${org}::uuid)::text AS id`;
    const superAdmin = admin[0]?.id ?? null;
    if (toSuperAdmin) return { assignee: superAdmin, recipients: superAdmin ? [superAdmin] : [] };
    const kind = senderKind === ActorKind.TEACHER ? 'teachers' : 'operations';
    const dept = await tx.$queryRaw<Array<{ manager_id: string | null; members: string[] | null }>>`
      SELECT d.manager_id::text AS manager_id,
             (SELECT array_agg(m.staff_id::text) FROM chat.department_member m
                JOIN chat.staff s ON s.id = m.staff_id AND s.is_active AND s.left_at IS NULL
               WHERE m.department_id = d.id) AS members
        FROM chat.department d WHERE d.organization_id = ${org}::uuid AND d.kind = ${kind} LIMIT 1`;
    const manager = dept[0]?.manager_id ?? null;
    const liveManager = manager
      ? (await tx.$queryRaw<Array<{ ok: boolean }>>`SELECT EXISTS (SELECT 1 FROM chat.staff WHERE id = ${manager}::uuid AND is_active AND left_at IS NULL) AS ok`)[0]?.ok
      : false;
    const everyone = [...new Set([...(liveManager ? [manager as string] : []), ...(dept[0]?.members ?? [])])];
    const assignee = liveManager ? (manager as string) : (everyone[0] ?? superAdmin);
    return { assignee, recipients: [...new Set([...(assignee ? [assignee] : []), ...everyone])].slice(0, 20) };
  }

  // ------------------------------------------------------------------------------------------------------------------
  // After the transaction: notifications (a failure here never undoes the send)
  // ------------------------------------------------------------------------------------------------------------------

  async afterHold(a: { organizationId: string; conversationId: string; messageId: string; holdId: string; actor: Actor; assessment: ShieldAssessment; recipients: string[]; now: Date }): Promise<void> {
    const pipeline = this.pipeline;
    if (!pipeline) return;
    try {
      const emitStaff = (recipientId: string, ruleKey: string, dedupe: string) =>
        pipeline.emit({
          dedupeKey: `${ruleKey}:${dedupe}:${recipientId}`,
          ruleKey,
          eventType: ruleKey,
          templateKey: ruleKey,
          recipientId,
          conversationId: a.conversationId,
          subject: { type: 'conversation', id: a.conversationId },
          refs: { conversationId: a.conversationId, messageId: a.messageId },
          priority: 'normal',
          respectQuietHours: true, // 00:00-08:00 Cairo: the pipeline holds the push until the morning
          scheduledAt: a.now,
        });
      if (a.assessment.reason === 'detected') {
        for (const id of a.recipients) await emitStaff(id, a.assessment.nthDetection >= REPEATS.warnAt ? 'shield_repeat_staff' : 'shield_hold_staff', a.holdId);
        if (a.assessment.nthDetection === REPEATS.warnAt) await this.warnSender(pipeline, a);
      }
    } catch (e) {
      // Never the message, never what was found.
      this.log.error(`shield notification failed: ${(e as Error).name}`);
    }
  }

  private async warnSender(pipeline: NotificationPipeline, a: { actor: Actor; conversationId: string; holdId: string; now: Date }): Promise<void> {
    await pipeline.emit({
      dedupeKey: `shield_warning:${a.holdId}:${a.actor.actorId}`,
      ruleKey: 'shield_warning',
      eventType: 'shield_warning',
      templateKey: 'shield_warning',
      recipientId: a.actor.actorId,
      priority: 'normal',
      respectQuietHours: false,
      scheduledAt: a.now,
    });
  }

  // ------------------------------------------------------------------------------------------------------------------
  // The staff decision
  // ------------------------------------------------------------------------------------------------------------------

  /** Fail closed: management of this organization, nobody else. The same rule decides who may SEE a held message. Returns the organization. */
  assertDecider(staff: Actor): string {
    if (staff.kind !== ActorKind.STAFF || !staff.organizationId || !MANAGEMENT_ROLES.has(staff.staffRole ?? '') || !staff.isActive) {
      throw new CommError(CommErrorCode.SHIELD_FORBIDDEN, 'only management decides a held message');
    }
    return staff.organizationId;
  }

  /** The held message and its hidden fragments, for a decider. Org-scoped; a hold of another organization is a 404. */
  async holdPartsFor(staff: Actor, conversationId: string, messageId: string): Promise<{ holdId: string; partIds: string[] }> {
    const org = this.assertDecider(staff);
    const rows = await this.prisma.$queryRaw<Array<{ id: string; message_id: string; fragment_message_ids: string[] }>>`
      SELECT id::text AS id, message_id::text AS message_id, fragment_message_ids::text[] AS fragment_message_ids
        FROM chat.shield_hold
       WHERE message_id = ${messageId}::uuid AND conversation_id = ${conversationId}::uuid AND organization_id = ${org}::uuid`;
    if (rows.length === 0) throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    return { holdId: rows[0].id, partIds: [...rows[0].fragment_message_ids, rows[0].message_id] };
  }

  async decide(staff: Actor, conversationId: string, messageId: string, decision: unknown): Promise<{ status: 'released' | 'rejected' | 'rejected_warned' }> {
    if (decision !== 'release' && decision !== 'reject' && decision !== 'reject_warn') {
      throw new CommError(CommErrorCode.VALIDATION, 'decision is release, reject or reject_warn', 400);
    }
    const notFound = () => new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    const org = this.assertDecider(staff);
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      // The conversation row first (the send path's order), then the hold: two decisions at once are ordered here.
      const conv = await tx.$queryRaw<Array<{ last_seq: bigint; organization_id: string; family_id: string | null }>>`
        SELECT last_seq, organization_id::text AS organization_id, family_id::text AS family_id
          FROM chat.conversation WHERE id = ${conversationId}::uuid FOR UPDATE`;
      if (conv.length === 0 || conv[0].organization_id !== org) throw notFound();
      const rows = await tx.$queryRaw<HoldRow[]>`
        SELECT id::text AS id, organization_id::text AS organization_id, conversation_id::text AS conversation_id, message_id::text AS message_id,
               sender_id::text AS sender_id, sender_kind, status, kinds, findings, fragment_message_ids::text[] AS fragment_message_ids
          FROM chat.shield_hold WHERE message_id = ${messageId}::uuid FOR UPDATE`;
      const hold = rows[0];
      if (!hold || hold.conversation_id !== conversationId || hold.organization_id !== org) throw notFound();
      // First decision wins and closes it for everyone.
      if (hold.status !== 'open') throw shieldDecisionError();

      const parts = [...hold.fragment_message_ids, hold.message_id];
      let nextSeq = conv[0].last_seq;
      if (decision === 'release') {
        const members = await tx.conversationMember.findMany({ where: { conversationId, leftAt: null } });
        const recipients = members.filter((m) => m.actorId !== hold.sender_id);
        for (const id of parts) {
          nextSeq += BigInt(1);
          await tx.$executeRaw`UPDATE chat.message SET moderation = 'published', seq = ${nextSeq} WHERE id = ${id}::uuid AND moderation = 'pending'`;
          if (recipients.length > 0) {
            await tx.messageReceipt.createMany({
              data: recipients.map((m) => ({ messageId: id, actorId: m.actorId, state: ReceiptState.SENT })),
              skipDuplicates: true,
            });
          }
          const m = await tx.message.findUniqueOrThrow({ where: { id }, select: { id: true, type: true, authorType: true, authorId: true, visibility: true, moderation: true, createdAt: true } });
          await this.outbox.enqueue(tx, CommEvent.MESSAGE_CREATED, {
            conversationId,
            messageId: m.id,
            seq: nextSeq.toString(),
            authorKind: m.authorType,
            authorId: m.authorId,
            type: m.type,
            visibility: m.visibility,
            moderation: m.moderation,
            createdAt: m.createdAt.toISOString(),
          });
        }
        const patch: Prisma.ConversationUpdateInput = { lastSeq: nextSeq, lastActivityAt: now };
        if (hold.sender_kind === ActorKind.CONTACT) {
          patch.lastCustomerMessageAt = now;
          patch.resolvedAt = null;
        }
        const updated = await tx.conversation.update({ where: { id: conversationId }, data: patch });
        await this.outbox.enqueue(tx, CommEvent.CONVERSATION_UPDATED, {
          conversationId,
          familyId: updated.familyId,
          state: conversationState(updated),
          needsReply: needsReply(updated),
          lastActivityAt: updated.lastActivityAt.toISOString(),
          handlerId: updated.stickyHandlerId ?? null,
        });
      } else {
        await tx.$executeRaw`UPDATE chat.message SET moderation = 'rejected' WHERE id = ANY(${parts}::uuid[]) AND moderation = 'pending'`;
      }
      const status = decision === 'release' ? 'released' : decision === 'reject' ? 'rejected' : 'rejected_warned';
      await tx.$executeRaw`
        UPDATE chat.shield_hold SET status = ${status}, decided_by = ${staff.actorId}::uuid, decided_at = ${now} WHERE id = ${hold.id}::uuid`;
      // Every staff list clears the red now, whoever decided.
      await this.outbox.enqueue(tx, CommEvent.SHIELD_CHANGED, { conversationId });
      // The task closes with the first decision.
      await tx.$executeRaw`SELECT chat.work_task_settle(${org}::uuid, ${`${SHIELD_TASK_SOURCE}:${hold.id}`}, ${staff.actorId}::uuid)`;
      await this.audit.audit(tx, {
        actorId: staff.actorId,
        action: `shield.${decision === 'release' ? 'release' : decision === 'reject' ? 'reject' : 'reject_warn'}`,
        entity: 'message',
        entityId: messageId,
        after: { holdId: hold.id, senderId: hold.sender_id, kinds: hold.kinds },
        reason: 'management decided a held message',
      });
      return { status, hold, conversationId } as const;
    });

    const pipeline = this.pipeline;
    if (outcome.status !== 'released' && pipeline) {
      try {
        const rule = outcome.status === 'rejected_warned' ? 'shield_rejected_warned' : 'shield_rejected';
        await pipeline.emit({
          dedupeKey: `${rule}:${outcome.hold.id}:${outcome.hold.sender_id}`,
          ruleKey: rule,
          eventType: rule,
          templateKey: rule,
          recipientId: outcome.hold.sender_id,
          priority: 'normal',
          respectQuietHours: false,
          scheduledAt: now,
        });
      } catch (e) {
        this.log.error(`shield notification failed: ${(e as Error).name}`);
      }
    }
    return { status: outcome.status };
  }

  // ------------------------------------------------------------------------------------------------------------------
  // What a client is shown
  // ------------------------------------------------------------------------------------------------------------------

  /** Adds `shield` to the DTOs whose message belongs to a hold: to its sender and to management, to nobody else. */
  async decorate(dtos: MessageDto[], rows: ReadonlyArray<{ id: string; shieldHoldId?: string | null; authorId: string | null }>, viewer: Actor): Promise<MessageDto[]> {
    const withHold = rows.filter((r) => r.shieldHoldId);
    if (withHold.length === 0) return dtos;
    const ids = [...new Set(withHold.map((r) => r.shieldHoldId as string))];
    const holds = await this.prisma.$queryRaw<Array<{ id: string; status: string; findings: Finding[]; message_id: string }>>`
      SELECT id::text AS id, status, findings, message_id::text AS message_id FROM chat.shield_hold WHERE id = ANY(${ids}::uuid[])`;
    const byId = new Map(holds.map((h) => [h.id, h]));
    const rowById = new Map(rows.map((r) => [r.id, r]));
    const manager = viewer.kind === ActorKind.STAFF;
    return dtos.map((d) => {
      const row = rowById.get(d.id);
      const hold = row?.shieldHoldId ? byId.get(row.shieldHoldId) : undefined;
      if (!hold || hold.status === 'released') return d;
      const isSender = row!.authorId === viewer.actorId;
      if (!isSender && !manager) return d;
      const state: ShieldViewDto['state'] = hold.status === 'open' ? 'held' : (hold.status as 'rejected' | 'rejected_warned');
      const shield: ShieldViewDto = {
        state,
        notice: state === 'held' ? SHIELD_TEXT.heldNotice : state === 'rejected' ? SHIELD_TEXT.rejectedNotice : SHIELD_TEXT.rejectedWithWarning,
        ...(manager ? { holdId: hold.id, ...(hold.message_id === d.id ? { spans: hold.findings } : {}) } : {}),
      };
      return { ...d, shield };
    });
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Profile and group texts: refused with an inline error
  // ------------------------------------------------------------------------------------------------------------------

  /** The same, for a caller known only by id (a profile save). */
  async assertTextCleanFor(actorId: string, texts: ReadonlyArray<string | null | undefined>): Promise<void> {
    const actor = await this.identity.resolveActor(actorId);
    if (actor) await this.assertProfileTextClean(actor, texts);
  }

  async assertProfileTextClean(actor: Actor, texts: ReadonlyArray<string | null | undefined>): Promise<void> {
    if (!CHECKED_KINDS.has(actor.kind) || !actor.organizationId) return;
    const s = await this.settings(actor.organizationId);
    if (s.mode === ShieldMode.OFF) return;
    for (const t of texts) {
      if (typeof t !== 'string' || t.length === 0) continue;
      const result = detect({ body: t, senderKind: actor.kind, allowlist: this.allowlistOf(s) });
      if (result.verdict !== 'hold') continue;
      const assessment: ShieldAssessment = { mode: s.mode, hold: false, reason: null, result, nthDetection: 0, log: true, surface: 'message' };
      await this.prisma.$transaction((tx) =>
        this.recordDetection(tx, { organizationId: actor.organizationId!, conversationId: null, messageId: null, actor, assessment, surface: 'profile' }),
      );
      if (s.mode === ShieldMode.ENFORCE) throw new CommError(CommErrorCode.CONTENT_NOT_ALLOWED, SHIELD_TEXT.profileRejected, 400);
      return;
    }
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Sweeps
  // ------------------------------------------------------------------------------------------------------------------

  /** A rejected message keeps its text for 90 days; then the detected spans are blanked. */
  async redactRejected(now: Date = new Date()): Promise<number> {
    const before = new Date(now.getTime() - REDACT_REJECTED_AFTER_DAYS * DAY);
    const due = await this.prisma.$queryRaw<Array<{ id: string; message_id: string; findings: Finding[] }>>`
      SELECT id::text AS id, message_id::text AS message_id, findings FROM chat.shield_hold
       WHERE status IN ('rejected', 'rejected_warned') AND redacted_at IS NULL AND decided_at < ${before}
       ORDER BY decided_at LIMIT 200`;
    for (const h of due) {
      await this.prisma.$transaction(async (tx) => {
        const m = await tx.message.findUnique({ where: { id: h.message_id }, select: { body: true } });
        if (m?.body) {
          // Offsets are UTF-16 units; blank on the string, not on code points.
          let body = m.body;
          for (const f of [...h.findings].sort((x, y) => y.start - x.start)) {
            body = body.slice(0, f.start) + '█'.repeat(Math.max(1, Math.min(f.end - f.start, 40))) + body.slice(f.end);
          }
          await tx.$executeRaw`UPDATE chat.message SET body = ${body} WHERE id = ${h.message_id}::uuid AND moderation = 'rejected'`;
        }
        await tx.$executeRaw`UPDATE chat.shield_hold SET findings = '[]'::jsonb, redacted_at = ${now} WHERE id = ${h.id}::uuid`;
      });
    }
    return due.length;
  }
}
