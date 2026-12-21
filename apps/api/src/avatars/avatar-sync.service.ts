import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { OBJECT_STORAGE } from '../platform/tokens';
import type { ObjectStorage } from '../communication/attachments/object-storage';
import { renderAvatarPng } from './avatar-renderer';
import { specFor, generatedKey, isGeneratedKey, type AvatarSubject } from './avatar-subjects';

export interface SyncScope {
  organizationId?: string;
  staffIds?: string[];
  teacherIds?: string[];
  contactIds?: string[];
  conversationIds?: string[];
}

export interface SyncReport {
  scanned: number;
  /** subjects whose stored picture is missing or out of date */
  toWrite: Array<{ kind: string; id: string; reason: 'missing' | 'outdated' | 'replaces_upload' }>;
  /** learner photos that exist (every real photo goes) */
  learnerPhotos: string[];
  /** custom group pictures left alone */
  customGroups: number;
  written: number;
  failed: number;
}

const ONLY = (ids: string[] | undefined) => (ids ? { id: { in: ids } } : {});

/**
 * Keeps every avatar the system generates in step with the facts it is drawn from (name, role, colour, primary supervisor).
 *
 * It compares each subject's STORED key with the key its spec hashes to (avatar-subjects.generatedKey): equal means up to date,
 * different means draw and store. That one comparison is what makes "regenerate when the name / the group's primary supervisor /
 * her colour changes" automatic, and idempotent. Called right after those changes (`syncSoon`), by the worker every minute (so a
 * creation path that never heard of avatars is covered), and by the backfill CLI (dry-run unless asked).
 *
 * A group picture a manager set (an uploaded key, not a generated one) is never replaced here; resetting it clears the key and
 * this draws the generated one. Learners get no picture: every real photo is removed.
 */
@Injectable()
export class AvatarSyncService {
  private readonly logger = new Logger(AvatarSyncService.name);
  private running: Promise<unknown> | null = null;
  private again = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  /** Fire and forget a full pass for one organization (coalesced); never throws into the caller's request. */
  syncSoon(organizationId?: string): void {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.sync({ organizationId }, true)
      .catch((e) => this.logger.warn(`avatar sync failed: ${(e as Error).message}`))
      .finally(() => {
        this.running = null;
        if (this.again) {
          this.again = false;
          this.syncSoon(organizationId);
        }
      });
  }

  async subjects(scope: SyncScope): Promise<AvatarSubject[]> {
    const org = scope.organizationId ? { organizationId: scope.organizationId } : {};
    const out: AvatarSubject[] = [];

    const colours = await this.prisma.$queryRaw<Array<{ staff_id: string; color_key: string }>>`
      SELECT staff_id::text AS staff_id, color_key FROM chat.staff_calendar_color`;
    const colourOf = new Map(colours.map((c) => [c.staff_id, c.color_key]));

    const targeted = !!(scope.staffIds || scope.teacherIds || scope.contactIds || scope.conversationIds);
    const wants = (ids: string[] | undefined) => !targeted || !!ids;

    const staff = wants(scope.staffIds)
      ? await this.prisma.staff.findMany({ where: { ...org, ...ONLY(scope.staffIds) }, select: { id: true, name: true, isOfficialAcademy: true } })
      : [];
    for (const s of staff) out.push({ kind: 'staff', id: s.id, name: s.name, isOfficialAcademy: s.isOfficialAcademy, colourKey: colourOf.get(s.id) ?? null });

    if (wants(scope.teacherIds)) {
      for (const t of await this.prisma.teacher.findMany({ where: { ...org, ...ONLY(scope.teacherIds) }, select: { id: true, name: true } })) {
        out.push({ kind: 'teacher', id: t.id, name: t.name });
      }
    }
    if (wants(scope.contactIds)) {
      for (const c of await this.prisma.contact.findMany({ where: { ...org, ...ONLY(scope.contactIds) }, select: { id: true, name: true } })) {
        out.push({ kind: 'contact', id: c.id, name: c.name });
      }
    }

    const convs = !wants(scope.conversationIds) ? [] : await this.prisma.conversation.findMany({
      where: { ...org, ...ONLY(scope.conversationIds), type: { not: 'direct' } },
      select: { id: true, type: true, title: true, learnerId: true },
    });
    if (convs.length) {
      const links = await this.prisma.conversationLearner.findMany({
        where: { conversationId: { in: convs.map((c) => c.id) } },
        select: { conversationId: true, learnerId: true },
        orderBy: [{ addedAt: 'asc' }, { learnerId: 'asc' }],
      });
      const firstLearner = new Map<string, string>();
      const linkCount = new Map<string, number>();
      for (const l of links) {
        if (!firstLearner.has(l.conversationId)) firstLearner.set(l.conversationId, l.learnerId);
        linkCount.set(l.conversationId, (linkCount.get(l.conversationId) ?? 0) + 1);
      }
      const learnerIds = [...new Set(convs.map((c) => c.learnerId ?? firstLearner.get(c.id)).filter((x): x is string => !!x))];
      const learners = learnerIds.length ? await this.prisma.learner.findMany({ where: { id: { in: learnerIds } }, select: { id: true, name: true } }) : [];
      const nameOf = new Map(learners.map((l) => [l.id, l.name]));
      const sup = learnerIds.length ? await this.prisma.learnerSupervision.findMany({ where: { learnerId: { in: learnerIds } }, select: { learnerId: true, supervisorId: true } }) : [];
      const supOf = new Map(sup.map((x) => [x.learnerId, x.supervisorId]));
      for (const c of convs) {
        const learnerId = c.learnerId ?? firstLearner.get(c.id) ?? null;
        const several = !c.learnerId && (linkCount.get(c.id) ?? 0) > 1;
        const supervisorId = learnerId ? supOf.get(learnerId) : undefined;
        out.push({
          kind: 'conversation',
          id: c.id,
          type: c.type,
          title: c.title,
          // several children: the family emblem (no name, no letters)
          childName: !several && learnerId ? (nameOf.get(learnerId) ?? null) : null,
          severalChildren: several,
          supervisorColourKey: supervisorId ? (colourOf.get(supervisorId) ?? null) : null,
        });
      }
    }
    return out;
  }

  /** Compare every subject's stored key with its expected key; draw and store what differs when `apply`. */
  async sync(scope: SyncScope, apply: boolean): Promise<SyncReport> {
    const subjects = await this.subjects(scope);
    const stored = await this.storedKeys(subjects);
    const report: SyncReport = { scanned: subjects.length, toWrite: [], learnerPhotos: [], customGroups: 0, written: 0, failed: 0 };

    for (const s of subjects) {
      const spec = specFor(s);
      const want = generatedKey(s.kind, s.id, spec);
      const have = stored.get(`${s.kind}:${s.id}`) ?? null;
      if (have === want) continue;
      if (s.kind === 'conversation' && have && !isGeneratedKey(have)) {
        report.customGroups++;
        continue;
      }
      report.toWrite.push({ kind: s.kind, id: s.id, reason: !have ? 'missing' : isGeneratedKey(have) ? 'outdated' : 'replaces_upload' });
      if (!apply) continue;
      try {
        await this.store(s.kind, s.id, want, renderAvatarPng(spec, 'small'), have);
        report.written++;
      } catch (e) {
        report.failed++;
        this.logger.warn(`avatar for ${s.kind} ${s.id} not written: ${(e as Error).message}`);
      }
    }

    // Children get no picture of their own: every real photo goes (only on a whole-organization pass).
    if (!scope.staffIds && !scope.teacherIds && !scope.contactIds && !scope.conversationIds) {
      const photos = await this.prisma.learner.findMany({
        where: { ...(scope.organizationId ? { organizationId: scope.organizationId } : {}), avatarObjectKey: { not: null } },
        select: { id: true, avatarObjectKey: true },
      });
      for (const l of photos) {
        report.learnerPhotos.push(l.id);
        if (!apply) continue;
        await this.prisma.learner.update({ where: { id: l.id }, data: { avatarObjectKey: null } });
        await this.storage.delete(l.avatarObjectKey as string).catch(() => undefined);
      }
    }
    return report;
  }

  private async storedKeys(subjects: AvatarSubject[]): Promise<Map<string, string | null>> {
    const by = (k: AvatarSubject['kind']) => subjects.filter((s) => s.kind === k).map((s) => s.id);
    const sel = { id: true, avatarObjectKey: true } as const;
    const [st, te, co, cv] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: by('staff') } }, select: sel }),
      this.prisma.teacher.findMany({ where: { id: { in: by('teacher') } }, select: sel }),
      this.prisma.contact.findMany({ where: { id: { in: by('contact') } }, select: sel }),
      this.prisma.conversation.findMany({ where: { id: { in: by('conversation') } }, select: sel }),
    ]);
    const m = new Map<string, string | null>();
    for (const [kind, rows] of [['staff', st], ['teacher', te], ['contact', co], ['conversation', cv]] as const) {
      for (const r of rows) m.set(`${kind}:${r.id}`, r.avatarObjectKey);
    }
    return m;
  }

  /** Put the PNG, point the row at it, then delete what it replaced. */
  private async store(kind: AvatarSubject['kind'], id: string, key: string, png: Buffer, previous: string | null): Promise<void> {
    if (!this.storage.put) throw new Error('this object store cannot hold generated avatars (no put)');
    await this.storage.put(key, 'image/png', png);
    const data = { avatarObjectKey: key };
    if (kind === 'staff') await this.prisma.$executeRaw`UPDATE chat.staff SET avatar_object_key = ${key} WHERE id = ${id}::uuid`;
    else if (kind === 'teacher') await this.prisma.teacher.update({ where: { id }, data });
    else if (kind === 'contact') await this.prisma.contact.update({ where: { id }, data });
    else await this.prisma.conversation.update({ where: { id }, data });
    if (previous && previous !== key) await this.storage.delete(previous).catch(() => undefined);
  }
}
