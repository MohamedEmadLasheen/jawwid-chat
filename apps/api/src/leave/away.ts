import type { Prisma } from '@prisma/client';

/**
 * PD-26: a suspended teacher is not given new students (a transfer, a
 * subscription form naming them). Null when they may be; else the reason,
 * naming the day they are back. Leave and a plain day off never refuse
 * (owner, 2026-12-15: leave is a visible marker, never a block); the Admin
 * Web shows a note instead (chat.teacher_away still reports it).
 */
export async function awayRefusal(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  teacher: { id: string; name: string },
): Promise<string | null> {
  const [away] = await db.$queryRaw<Array<{ kind: string; until: Date }>>`
    SELECT kind, until FROM chat.teacher_away(${teacher.id}::uuid, chat.academy_today())`;
  if (!away || away.kind !== 'suspended') return null;
  const until = away.until.toISOString().slice(0, 10);
  return `${teacher.name} is suspended until ${until}; choose another teacher`;
}

