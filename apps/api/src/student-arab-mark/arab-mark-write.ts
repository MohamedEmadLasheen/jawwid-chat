import type { Prisma } from '@prisma/client';
import type { AuditService } from '../platform/audit.service';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';

type Tx = Prisma.TransactionClient;

/**
 * The ONE writer of a student's Arab mark (chat.learner_arab_mark): the quick tick, the bulk choice, the add-student form and the assignment
 * all come here, so there is one field per student and one log. Runs inside the caller's transaction. Returns true when the mark changed.
 * Writes the same log rows as before (payroll_event 'arab_mark_set' + audit 'student.arab_mark_set'): nothing about the tier rules changes.
 */
export async function writeArabMark(
  tx: Tx,
  audit: AuditService,
  m: { orgId: string; staffId: string },
  learnerId: string,
  isArab: boolean | null,
  reason = 'Arab mark of a student',
): Promise<boolean> {
  const [before] = await tx.$queryRaw<{ is_arab: boolean }[]>`select is_arab from chat.learner_arab_mark where learner_id = ${learnerId}::uuid for update`;
  const was = before?.is_arab ?? null;
  if (was === isArab) return false;
  if (isArab === null) await tx.$executeRaw`delete from chat.learner_arab_mark where learner_id = ${learnerId}::uuid`;
  else {
    await tx.$executeRaw`
      insert into chat.learner_arab_mark (learner_id, is_arab, set_by) values (${learnerId}::uuid, ${isArab}, ${m.staffId}::uuid)
      on conflict (learner_id) do update set is_arab = excluded.is_arab, set_by = excluded.set_by, set_at = now()`;
  }
  const month = `${localDay(new Date(), ACADEMY_ZONE).slice(0, 7)}-01`;
  await tx.$executeRaw`
    insert into chat.payroll_event (organization_id, month, action, by_staff_id, detail)
    values (${m.orgId}::uuid, ${month}::date, 'arab_mark_set', ${m.staffId}::uuid, ${JSON.stringify({ learnerId, before: was, after: isArab })}::jsonb)`;
  await audit.audit(tx, { actorId: m.staffId, action: 'student.arab_mark_set', entity: 'learner', entityId: learnerId, after: { isArab }, reason });
  return true;
}
