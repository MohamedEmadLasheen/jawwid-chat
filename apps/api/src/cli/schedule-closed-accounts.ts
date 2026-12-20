import { cliPrismaClient } from './cli-prisma';
import { endStraySeries, listHiddenLessons, listStraySeries } from '../lessons/closed-account-schedule';

/**
 * `node dist/cli/schedule-closed-accounts.js [--apply]` -- the schedule and closed accounts, one-off (owner, 2026-12-20).
 *
 *   DATABASE_URL=...   the database (a server-side role)
 *   (no flag)          DRY RUN: lists the lessons the schedule no longer draws (by child and reason) and the open weekly
 *                      times of deleted or stopped children; writes nothing
 *   --apply            ends those weekly times today, so no lesson is made from them again. Lessons are records and are
 *                      never deleted or changed: the calendar hides them on its own (migration 20261225200000).
 *
 * Children and teachers are named by id only. Exit status: 0 = done (dry run or applied); 2 = refused or failed.
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--apply');
  if (unknown.length > 0) {
    process.stderr.write(`schedule-closed-accounts: REFUSED unknown argument ${unknown[0]}\n`);
    process.exit(2);
  }
  const apply = args.includes('--apply');
  if (!process.env.DATABASE_URL) {
    process.stderr.write('schedule-closed-accounts: REFUSED DATABASE_URL is not set\n');
    process.exit(2);
  }
  const prisma = cliPrismaClient();
  try {
    const hidden = await listHiddenLessons(prisma);
    const stray = await listStraySeries(prisma);
    process.stdout.write(`${apply ? 'APPLY' : 'DRY RUN'}: ${hidden.reduce((n, h) => n + h.lessons, 0)} lesson(s) hidden from the schedule, ${stray.length} open weekly time(s) of closed accounts\n`);
    for (const h of hidden) {
      process.stdout.write(`  hidden  ${h.reason}  child ${h.learnerId}  teacher ${h.teacherId ?? '-'}  ${h.lessons} lesson(s), ${h.upcoming} upcoming, ${h.firstDay}..${h.lastDay}\n`);
    }
    for (const s of stray) process.stdout.write(`  open weekly time  ${s.reason}  child ${s.learnerId}  slot ${s.slotId}\n`);
    if (apply) {
      const ended = await endStraySeries(prisma, stray.map((s) => s.slotId));
      process.stdout.write(`ended ${ended} of ${stray.length} weekly time(s)\n`);
    } else if (stray.length > 0) {
      process.stdout.write('nothing written; run again with --apply to end the open weekly times\n');
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((e: unknown) => {
  process.stderr.write(`schedule-closed-accounts: FAILED ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(2);
});
