import type { ConversationMember } from '@prisma/client';
import type { PrismaService } from '../../platform/prisma.service';
import type { ReceiptView } from '../contracts/dto';
import { ActorKind, ConversationType, MemberRole } from '../contracts/vocab';

/**
 * PD-37: who counts as a reader. A SEATED member -- live, not silent, not an
 * observer. Only they produce "Seen" and appear in Message info. Someone who
 * reads through PD-8 standing without a seat (a manager, the super admin)
 * never gets a receipt row at all, so they cannot produce Seen by
 * construction; this rule handles the members who DO have rows but must not
 * be shown.
 */
export function isCountableReader(
  m: Pick<ConversationMember, 'leftAt' | 'isSilent' | 'memberRole'>,
): boolean {
  return m.leftAt === null && !m.isSilent && m.memberRole !== MemberRole.OBSERVER;
}

/**
 * PD-7: a direct conversation pairing a teacher with a family contact carries
 * no signals between them -- no typing, no reactions, and no receipts. The
 * same rule as `ConversationService.isDirectTeacherParent`, over rows the
 * caller already holds.
 */
export function isDirectTeacherParent(
  conversationType: string,
  liveMembers: ReadonlyArray<Pick<ConversationMember, 'actorKind'>>,
): boolean {
  return (
    conversationType === ConversationType.DIRECT &&
    liveMembers.some((m) => m.actorKind === ActorKind.TEACHER) &&
    liveMembers.some((m) => m.actorKind === ActorKind.CONTACT)
  );
}

export type MemberRow = Pick<ConversationMember, 'conversationId' | 'actorId' | 'actorKind' | 'leftAt' | 'isSilent' | 'memberRole'>;

/**
 * Chat-basics: staff who read a conversation WITHOUT a seat (PD-8 standing: the
 * super admin, a manager, a backup) and left a receipt row. Per conversation:
 * the receipt actors that are active staff and were never members of it (a
 * member who left keeps their row but neither counts nor blocks). One query
 * for all the conversations asked about, none when nobody is a candidate.
 */
export async function standingStaffByConversation(
  prisma: PrismaService,
  receiptActors: ReadonlyMap<string, ReadonlySet<string>>,
  everMembers: ReadonlyArray<Pick<MemberRow, 'conversationId' | 'actorId'>>,
): Promise<Map<string, ReadonlySet<string>>> {
  const out = new Map<string, ReadonlySet<string>>();
  const seatedBy = new Map<string, Set<string>>();
  for (const m of everMembers) {
    const set = seatedBy.get(m.conversationId) ?? new Set<string>();
    set.add(m.actorId);
    seatedBy.set(m.conversationId, set);
  }
  const candidates = new Map<string, string[]>();
  const all = new Set<string>();
  for (const [convId, actors] of receiptActors) {
    const seated = seatedBy.get(convId);
    const ids = [...actors].filter((a) => !seated?.has(a));
    if (ids.length === 0) continue;
    candidates.set(convId, ids);
    for (const id of ids) all.add(id);
  }
  if (all.size === 0) return out;
  const staff = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id::text AS id FROM chat.staff
     WHERE id = ANY(${[...all]}::uuid[]) AND is_active AND left_at IS NULL`;
  const staffIds = new Set(staff.map((r) => r.id));
  for (const [convId, ids] of candidates) {
    const standing = ids.filter((id) => staffIds.has(id));
    if (standing.length > 0) out.set(convId, new Set(standing));
  }
  return out;
}

/** A ReceiptView over live member rows of the conversations on one page. */
export function buildReceiptView(
  viewerId: string,
  conversationTypes: ReadonlyMap<string, string>,
  liveMembers: readonly MemberRow[],
  standingStaff: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
): ReceiptView {
  const byConv = new Map<string, MemberRow[]>();
  for (const m of liveMembers) {
    if (m.leftAt !== null) continue;
    byConv.set(m.conversationId, [...(byConv.get(m.conversationId) ?? []), m]);
  }
  const countable = new Map<string, ReadonlySet<string>>();
  const staff = new Map<string, ReadonlySet<string>>();
  for (const convId of conversationTypes.keys()) {
    const members = (byConv.get(convId) ?? []).filter(isCountableReader);
    countable.set(convId, new Set(members.map((m) => m.actorId)));
    staff.set(convId, new Set(members.filter((m) => m.actorKind === ActorKind.STAFF).map((m) => m.actorId)));
  }
  // PD-7 no longer hides ticks (owner, 2026-12-18): a direct teacher<->parent chat counts like any other.
  return {
    viewerId,
    countableIn: (conversationId) => countable.get(conversationId) ?? null,
    staffIn: (conversationId) => staff.get(conversationId) ?? new Set(),
    standingStaffIn: (conversationId) => standingStaff.get(conversationId) ?? new Set(),
  };
}
