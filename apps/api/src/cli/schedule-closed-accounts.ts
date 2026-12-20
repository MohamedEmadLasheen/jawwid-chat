import { cliPrismaClient } from './cli-prisma';
import { countDeletedAccountLessons, deleteDeletedAccountLessons, listHiddenLessons } from '../lessons/closed-account-schedule';

/**
 * `node dist/cli/schedule-closed-accounts.js [--apply]` -- the schedule and closed accounts, one-off (owner, 2026-12-20).
 *
 *   DATABASE_URL=...   the database (a server-side role)
 *   (no flag)          DRY RUN: lists the lessons the schedule no longer draws (by child and reason) and counts what deleting
 *                      the lessons and weekly times of already-deleted accounts would remove; writes nothing
 *   --apply            DELETES every lesson and weekly time of the deleted children and families, with the report, rulings,
 *                      corrections and requests that hang on them (owner decision, 2026-12-20: all test data). One
 *                      transaction, one audit line. Stopped and locked children's lessons are NOT deleted.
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
    process.stdout.write(`${apply ? 'APPLY' : 'DRY RUN'}: ${hidden.reduce((n, h) => n + h.lessons, 0)} lesson(s) hidden from the schedule\n`);
    for (const h of hidden) {
      process.stdout.write(`  hidden  ${h.reason}  child ${h.learnerId}  teacher ${h.teacherId ?? '-'}  ${h.lessons} lesson(s), ${h.upcoming} upcoming, ${h.firstDay}..${h.lastDay}\n`);
    }
    const before = await countDeletedAccountLessons(prisma);
    process.stdout.write(`deleted accounts: ${before.rows} row(s) to delete  ${JSON.stringify(before.tables)}\n`);
    if (apply) {
      const done = await deleteDeletedAccountLessons(prisma);
      const after = await countDeletedAccountLessons(prisma);
      process.stdout.write(`deleted ${done.rows} row(s)  ${JSON.stringify(done.tables)}; left to delete: ${after.rows}\n`);
    } else if (before.rows > 0) {
      process.stdout.write('nothing written; run again with --apply to delete them\n');
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((e: unknown) => {
  process.stderr.write(`schedule-closed-accounts: FAILED ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(2);
});
