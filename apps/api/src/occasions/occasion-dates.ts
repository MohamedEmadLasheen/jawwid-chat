import { Prisma } from '@prisma/client';
import { CommError, CommErrorCode } from '../platform/errors';
import { PrismaAuditService, type Tx } from '../platform/audit.service';
import { ACADEMY_ZONE, localDay, parseJoinedOn, type OccasionKind } from './occasion-rules';

/**
 * The two optional dates a person form carries: `birthDate` and `joinedOn`, both `YYYY-MM-DD` (owner, 2026-12-17: they are
 * typed on the add-person and edit forms of every kind of person). Undefined = not sent, null = clear.
 * Birth is kept as day + month + year in chat.person_occasion (a student's own lives in the enrolment, see the intake).
 */
export interface OccasionDates {
  birth?: { month: number; day: number; year: number } | null;
  joinedOn?: string | null;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const bad = (msg: string) => new CommError(CommErrorCode.OCCASION_INVALID, msg, 400);
const audit = new PrismaAuditService();

/** A real calendar day from 1900, not after `today`. */
export function parseBirthDate(raw: unknown, today: string): { month: number; day: number; year: number } | null {
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string') throw bad('birthDate must be YYYY-MM-DD or null');
  const m = DATE_RE.exec(raw);
  if (!m) throw bad('birthDate must be YYYY-MM-DD or null');
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(y, mo - 1, d));
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== d) throw bad('birthDate is not a real day');
  if (y < 1900) throw bad('birthDate is before 1900');
  if (raw > today) throw bad('birthDate is in the future');
  return { month: mo, day: d, year: y };
}

/** Read `birthDate` and `joinedOn` out of a request body (either may be absent). */
export function parseOccasionDates(body: Record<string, unknown>, now: Date = new Date()): OccasionDates {
  const today = localDay(now, ACADEMY_ZONE);
  const out: OccasionDates = {};
  if (body.birthDate !== undefined) out.birth = parseBirthDate(body.birthDate, today);
  if (body.joinedOn !== undefined) out.joinedOn = body.joinedOn === '' ? null : parseJoinedOn(body.joinedOn, today);
  return out;
}

export const hasOccasionDates = (d: OccasionDates): boolean => d.birth !== undefined || d.joinedOn !== undefined;

const fkOf = (kind: OccasionKind, id: string) =>
  kind === 'staff' ? { staffId: id } : kind === 'teacher' ? { teacherId: id } : kind === 'contact' ? { contactId: id } : { learnerId: id };

/**
 * Record the dates inside the caller's transaction, with one audit line. The caller has already decided that the actor may
 * create or edit this person; reading the dates back stays with the super admin and managers (PD-74). Never touches the
 * greeting opt-out. Dates that are not sent are left as they are.
 */
export async function writeOccasionDates(
  tx: Tx,
  a: { organizationId: string; kind: OccasionKind; id: string; actorId: string; dates: OccasionDates; reason: string },
): Promise<void> {
  if (!hasOccasionDates(a.dates)) return;
  const fk = fkOf(a.kind, a.id);
  const before = await tx.personOccasion.findUnique({ where: fk as Prisma.PersonOccasionWhereUniqueInput });
  const data: Prisma.PersonOccasionUncheckedUpdateInput = { updatedBy: a.actorId, updatedAt: new Date() };
  if (a.dates.birth !== undefined) {
    Object.assign(data, a.dates.birth
      ? { birthMonth: a.dates.birth.month, birthDay: a.dates.birth.day, birthYear: a.dates.birth.year }
      : { birthMonth: null, birthDay: null, birthYear: null });
  }
  if (a.dates.joinedOn !== undefined) {
    Object.assign(data, { joinedOn: a.dates.joinedOn ? new Date(`${a.dates.joinedOn}T00:00:00Z`) : null, joinedSource: 'admin' });
  }
  await tx.personOccasion.upsert({
    where: fk as Prisma.PersonOccasionWhereUniqueInput,
    update: data,
    create: { organizationId: a.organizationId, ...fk, joinedSource: 'admin', ...(data as Prisma.PersonOccasionUncheckedCreateInput) },
  });
  const shape = (r: { birthMonth: number | null; birthDay: number | null; birthYear: number | null; joinedOn: Date | null } | null) => ({
    birth: r?.birthMonth ? { month: r.birthMonth, day: r.birthDay, year: r.birthYear } : null,
    joinedOn: r?.joinedOn ? r.joinedOn.toISOString().slice(0, 10) : null,
  });
  await audit.audit(tx, {
    actorId: a.actorId,
    action: 'occasion.person_updated',
    entity: `occasion_${a.kind}`,
    entityId: a.id,
    before: shape(before),
    after: {
      ...(a.dates.birth !== undefined ? { birth: a.dates.birth } : {}),
      ...(a.dates.joinedOn !== undefined ? { joinedOn: a.dates.joinedOn } : {}),
    },
    reason: a.reason,
  });
}

/** Dates already parsed to `YYYY-MM-DD` strings (null = none entered) as the dates to write; nothing entered writes nothing. */
export function occasionDatesOf(p: { birthDate: string | null; joinedOn: string | null }): OccasionDates {
  const out: OccasionDates = {};
  if (p.birthDate) out.birth = { year: Number(p.birthDate.slice(0, 4)), month: Number(p.birthDate.slice(5, 7)), day: Number(p.birthDate.slice(8, 10)) };
  if (p.joinedOn) out.joinedOn = p.joinedOn;
  return out;
}
