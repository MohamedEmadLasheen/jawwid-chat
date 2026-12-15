import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { AppConfigService } from '../platform/app-config.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import type { Actor } from '../platform/types';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import {
  GREETING_LOCALES,
  GREETING_TEMPLATE_KEYS,
  TEMPLATE_PLACEHOLDERS,
  parseOptedOut,
  parseTemplateText,
  type GreetingLocale,
  type GreetingTemplateKey,
} from './occasion-rules';

const SWITCH = 'occasions.greetings_enabled';

export interface GreetingTemplateDto {
  key: GreetingTemplateKey;
  locale: GreetingLocale;
  title: string;
  body: string;
  version: number;
  placeholders: readonly string[];
}

export interface GreetingSettingsDto {
  enabled: boolean;
  /** Only the super admin changes the switch and the wording; a manager reads them. */
  canEdit: boolean;
  templates: GreetingTemplateDto[];
}

/**
 * PD-74 phase 2 admin: the switch that turns automatic greetings on (ships OFF) and the editable wording.
 * The super admin edits; managers read. A template save adds a new version of BOTH rows the greeting uses (the push text
 * `<key>` and the Center text `inbox.<key>`), so they never drift apart, and is one audit line.
 */
@Injectable()
export class OccasionSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  private async require(actorId: string, edit: boolean): Promise<Actor> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    const isSuper = actor.staffRole === StaffRole.SUPER_ADMIN;
    const isManager = actor.staffRole === StaffRole.MANAGER;
    if (!actor.isActive || actor.kind !== ActorKind.STAFF || !(isSuper || (!edit && isManager))) {
      throw new CommError(
        CommErrorCode.OCCASION_FORBIDDEN,
        edit ? 'only the super admin may change the greeting switch and wording' : 'only the super admin and managers may see the greeting settings',
        403,
      );
    }
    return actor;
  }

  async get(actorId: string): Promise<GreetingSettingsDto> {
    const actor = await this.require(actorId, false);
    this.config.invalidate();
    return {
      enabled: (await this.config.get(SWITCH)) === true,
      canEdit: actor.staffRole === StaffRole.SUPER_ADMIN,
      templates: await this.templates(),
    };
  }

  async setEnabled(actorId: string, body: Record<string, unknown>): Promise<{ enabled: boolean }> {
    const actor = await this.require(actorId, true);
    const enabled = parseOptedOut(body.enabled);
    const before = (await this.config.get(SWITCH)) === true;
    await this.prisma.$transaction(async (tx) => {
      await tx.config.upsert({
        where: { key: SWITCH },
        update: { value: enabled, updatedAt: new Date() },
        create: { key: SWITCH, value: enabled, scope: 'global' },
      });
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'occasion.greetings_switch',
        entity: 'occasion_settings',
        entityId: actor.actorId,
        before: { enabled: before },
        after: { enabled },
        reason: enabled ? 'automatic occasion greetings turned on' : 'automatic occasion greetings turned off',
      });
    });
    this.config.invalidate();
    return { enabled };
  }

  async saveTemplate(actorId: string, keyRaw: string, localeRaw: string, body: Record<string, unknown>): Promise<GreetingTemplateDto> {
    const actor = await this.require(actorId, true);
    const key = (GREETING_TEMPLATE_KEYS as readonly string[]).includes(keyRaw) ? (keyRaw as GreetingTemplateKey) : null;
    const locale = (GREETING_LOCALES as readonly string[]).includes(localeRaw) ? (localeRaw as GreetingLocale) : null;
    if (!key || !locale) throw new CommError(CommErrorCode.OCCASION_NOT_FOUND, 'no such greeting template', 404);
    const text = parseTemplateText(key, locale, body);
    const before = (await this.templates()).find((t) => t.key === key && t.locale === locale);
    if (before && before.title === text.title && before.body === text.body) return before;
    await this.prisma.$transaction(async (tx) => {
      for (const k of [key, `inbox.${key}`]) {
        const last = await tx.notificationTemplate.findFirst({ where: { key: k, locale }, orderBy: { version: 'desc' }, select: { version: true } });
        await tx.notificationTemplate.create({ data: { key: k, locale, version: (last?.version ?? 0) + 1, title: text.title, body: text.body, isActive: true } });
      }
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'occasion.template_saved',
        entity: 'occasion_template',
        entityId: actor.actorId,
        before: before ? { key, locale, title: before.title, body: before.body, version: before.version } : null,
        after: { key, locale, title: text.title, body: text.body },
        reason: 'greeting wording edited by the super admin',
      });
    });
    return (await this.templates()).find((t) => t.key === key && t.locale === locale)!;
  }

  private async templates(): Promise<GreetingTemplateDto[]> {
    const rows = await this.prisma.notificationTemplate.findMany({
      where: { key: { in: [...GREETING_TEMPLATE_KEYS] }, isActive: true },
      orderBy: { version: 'desc' },
    });
    const out: GreetingTemplateDto[] = [];
    for (const key of GREETING_TEMPLATE_KEYS) {
      for (const locale of GREETING_LOCALES) {
        const r = rows.find((x) => x.key === key && x.locale === locale);
        if (r) out.push({ key, locale, title: r.title, body: r.body, version: r.version, placeholders: TEMPLATE_PLACEHOLDERS[key] });
      }
    }
    return out;
  }
}
