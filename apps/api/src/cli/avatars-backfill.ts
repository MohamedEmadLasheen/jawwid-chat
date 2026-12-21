import { cliPrismaClient } from './cli-prisma';
import { AvatarSyncService } from '../avatars/avatar-sync.service';
import { selectObjectStorage } from '../communication/attachments/storage.provider';
import type { PrismaService } from '../platform/prisma.service';

/**
 * `npm run avatars:backfill -- [--apply] [--org <organization id>]` (build first: `npm run build`)
 *
 * Gives every existing account and group its generated picture and removes real photos. DRY-RUN BY DEFAULT: without --apply it
 * only counts (and needs no storage). Idempotent: a second run finds nothing to do. A custom group picture set by management is
 * never touched. The report names rows by kind and id only -- never a name.
 *
 *   DATABASE_URL=...        the database (a server-side role)
 *   STORAGE_* / S3_*        the object store the API uses (only with --apply)
 */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const apply = argv.includes('--apply');
  const orgIx = argv.indexOf('--org');
  const organizationId = orgIx >= 0 ? argv[orgIx + 1] : undefined;
  const known = new Set(['--apply', '--org', organizationId ?? '']);
  const unknown = argv.filter((a) => !known.has(a));
  if (unknown.length || (orgIx >= 0 && !organizationId)) {
    process.stderr.write(`avatars-backfill: REFUSED bad arguments: ${unknown.join(' ') || '--org needs an id'}\n`);
    process.exit(2);
  }
  if (!process.env.DATABASE_URL) {
    process.stderr.write('avatars-backfill: REFUSED DATABASE_URL is not set\n');
    process.exit(2);
  }
  const prisma = cliPrismaClient();
  try {
    const storage = apply ? selectObjectStorage().storage : ({} as never);
    const service = new AvatarSyncService(prisma as unknown as PrismaService, storage);
    const r = await service.sync({ organizationId }, apply);
    const byKind: Record<string, Record<string, number>> = {};
    for (const w of r.toWrite) {
      byKind[w.kind] ??= {};
      byKind[w.kind]![w.reason] = (byKind[w.kind]![w.reason] ?? 0) + 1;
    }
    process.stdout.write(
      `${JSON.stringify({ mode: apply ? 'APPLIED' : 'DRY-RUN (nothing written; pass --apply)', scanned: r.scanned, toWrite: r.toWrite.length, byKind, learnerPhotosToRemove: r.learnerPhotos.length, customGroupPicturesKept: r.customGroups, written: r.written, failed: r.failed }, null, 2)}\n`,
    );
    if (r.failed) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();
