import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { StoryService, type StoryAudienceSyncReport } from '../communication/stories/story.service';
import { PrismaService } from '../platform/prisma.service';

/**
 * `npm run stories:audience-sync -- [--apply] [--org <organization id>]` (build first: `npm run build`)
 *
 * The one-off form of the worker's story audience pass: every LIVE story (published, not deleted, not expired, not a
 * certificate story) gets the people its audience covers who are missing, and loses the people a broad clause (everyone,
 * families, teachers, a segment) no longer covers. Judged on the audience as it was set at publish, never on the
 * publisher's current permissions. DRY-RUN BY DEFAULT: without --apply it only counts and writes nothing. Idempotent, and it
 * sends no notification. The report carries story ids and counts only, never a person.
 *
 * The worker runs the same pass every few minutes, so this is only needed to see the numbers first or to run it at once.
 */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const apply = argv.includes('--apply');
  const orgIx = argv.indexOf('--org');
  const only = orgIx >= 0 ? argv[orgIx + 1] : undefined;
  const known = new Set(['--apply', '--org', only ?? '']);
  const unknown = argv.filter((a) => !known.has(a));
  if (unknown.length || (orgIx >= 0 && !only)) {
    process.stderr.write(`stories-audience-sync: REFUSED bad arguments: ${unknown.join(' ') || '--org needs an id'}\n`);
    process.exit(2);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const stories = app.get(StoryService);
    const prisma = app.get(PrismaService);
    const orgs = only ? [{ id: only }] : await prisma.organization.findMany({ select: { id: true } });
    const report: StoryAudienceSyncReport[] = [];
    let added = 0;
    for (const o of orgs) added += await stories.topUpLiveAudiences(o.id, { dryRun: !apply, report });
    process.stdout.write(
      `${JSON.stringify({ mode: apply ? 'APPLIED' : 'DRY-RUN (nothing written; pass --apply)', stories: report, rowsAdded: apply ? added : 0 }, null, 2)}\n`,
    );
  } finally {
    await app.close();
  }
}

void main();
