import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { NotificationService } from '../communication/notifications/notification.service';
import { NotificationPipeline } from '../communication/notifications/notification-pipeline.service';

/** How many children a lock-screen push (names on) names; the rest are a count. */
const NAMED_LIMIT = 3;

export type DigestDue = {
  teacher_id: string;
  organization_id: string;
  local_day: string;
  missing: number;
  names: string[];
  oldest: Date;
};

/**
 * PD-67 (lesson management, stage 6): each teacher is sent ONE list a day of the reports she has not sent, at
 * `lessons.report_digest_hour` of her own local day.
 *
 * Who is due is one SQL function (chat.report_digest_due: the teacher's own zone, a lesson that ended with no outcome, no
 * digest yet for that local day), so the rule lives in one place. The digest row is written in the same statement-order as the
 * notification; the notification's dedupe key carries the teacher and the local day, so a restart, a second worker or a re-run
 * cannot send a day twice. A teacher with nothing missing is never written to.
 */
@Injectable()
export class ReportDigestService {
  private readonly log = new Logger(ReportDigestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    @Optional() private readonly pipeline?: NotificationPipeline,
  ) {}

  /** Teachers due now, as the database reads it. Exposed for the tests and for a supervisor's view. */
  async due(now: Date = new Date()): Promise<DigestDue[]> {
    const rows = await this.prisma.$queryRaw<Array<{ teacher_id: string; organization_id: string; local_day: Date | string; missing: number; names: string[]; oldest: Date }>>`
      SELECT teacher_id::text AS teacher_id, organization_id::text AS organization_id, local_day, missing, names, oldest
        FROM chat.report_digest_due(${now}::timestamptz)`;
    return rows.map((r) => ({
      ...r,
      local_day: typeof r.local_day === 'string' ? r.local_day.slice(0, 10) : r.local_day.toISOString().slice(0, 10),
      missing: Number(r.missing),
    }));
  }

  /** Send every digest now due. Returns how many were sent. */
  async sweep(now: Date = new Date()): Promise<number> {
    let sent = 0;
    for (const d of await this.due(now)) {
      try {
        if (await this.send(d, now)) sent += 1;
      } catch (e) {
        // One teacher's failure never holds back the others; the next pass retries (no row was written).
        this.log.warn(`report digest not sent for a teacher: ${(e as Error).name}`);
      }
    }
    return sent;
  }

  private async send(d: DigestDue, now: Date): Promise<boolean> {
    const named = this.pipeline ? await this.pipeline.showsNames(d.teacher_id).catch(() => false) : false;
    const children = [...new Set(d.names.filter((n) => n))];
    const label = children.slice(0, NAMED_LIMIT).join('، ') + (children.length > NAMED_LIMIT ? ` +${children.length - NAMED_LIMIT}` : '');
    // The row first: a unique (teacher, local day) is what makes the day once. A conflict means another pass already sent it.
    const claimed = await this.prisma.$executeRaw`
      INSERT INTO chat.report_digest (organization_id, teacher_id, local_day, missing_count)
      VALUES (${d.organization_id}::uuid, ${d.teacher_id}::uuid, ${d.local_day}::date, ${d.missing})
      ON CONFLICT (teacher_id, local_day) DO NOTHING`;
    if (claimed === 0) return false;
    try {
      const id = await this.notifications.schedule({
        dedupeKey: `report_digest:${d.teacher_id}:${d.local_day}`,
        templateKey: named && label ? 'report_digest_named' : 'report_digest',
        eventType: 'report_digest',
        recipientId: d.teacher_id,
        locale: 'ar',
        priority: 'normal',
        variables: { count: d.missing, child: label },
        scheduledAt: now,
        respectQuietHours: false,
      });
      if (id === null) throw new Error('not scheduled');
    } catch (e) {
      // Not delivered: give the day back so the next pass tries again.
      await this.prisma.$executeRaw`DELETE FROM chat.report_digest WHERE teacher_id = ${d.teacher_id}::uuid AND local_day = ${d.local_day}::date`;
      throw e;
    }
    return true;
  }
}
