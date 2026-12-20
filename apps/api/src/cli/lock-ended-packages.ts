import { cliPrismaClient } from './cli-prisma';
import { listEndedPackages, lockEndedPackages } from '../lessons/package-lock-backfill';

/**
 * `node dist/cli/lock-ended-packages.js [--apply]` -- group package lock, one-off (owner, 2026-12-20).
 *
 *   DATABASE_URL=...   the database (a server-side role)
 *   (no flag)          DRY RUN: lists the children whose package is over but whose group is still running; writes nothing
 *   --apply            locks them (the same database function the report of a last lesson uses); the worker then posts the
 *                      card in each group and sends the parent's and the teacher's push
 *
 * Children are named by id only. Exit status: 0 = done (dry run or applied); 2 = refused or failed.
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--apply');
  if (unknown.length > 0) {
    process.stderr.write(`lock-ended-packages: REFUSED unknown argument ${unknown[0]}\n`);
    process.exit(2);
  }
  const apply = args.includes('--apply');
  if (!process.env.DATABASE_URL) {
    process.stderr.write('lock-ended-packages: REFUSED DATABASE_URL is not set\n');
    process.exit(2);
  }
  const prisma = cliPrismaClient();
  try {
    const ended = await listEndedPackages(prisma);
    process.stdout.write(`${apply ? 'APPLY' : 'DRY RUN'}: ${ended.length} group(s) running with an ended package\n`);
    for (const e of ended) process.stdout.write(`  ${e.learnerId}  balance ${e.balance}  of ${e.lessonsIncluded ?? '?'}\n`);
    if (apply) {
      const locked = await lockEndedPackages(prisma, ended.map((e) => e.learnerId));
      process.stdout.write(`locked ${locked} of ${ended.length}\n`);
    } else if (ended.length > 0) {
      process.stdout.write('nothing written; run again with --apply to lock them\n');
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((e: unknown) => {
  process.stderr.write(`lock-ended-packages: FAILED ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(2);
});
