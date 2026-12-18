import { cliPrismaClient } from './cli-prisma';
import { emptyReport, scanInto } from '../contact-shield/scan';

/**
 * `npm run shield:scan` (build first: `npm run build`) -- PD-79. READ ONLY: one read-only transaction, SELECTs only.
 * Prints counts per kind of finding and per sender kind. No message text, no value, no id is ever printed.
 *
 *   DATABASE_URL=...   the database (a server-side role)
 *   --org <uuid>       one organization (default: all)
 */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--org');
  const org = at >= 0 ? argv[at + 1] : null;
  if (argv.length > 0 && !(argv.length === 2 && at === 0 && /^[0-9a-f-]{36}$/i.test(org ?? ''))) {
    process.stderr.write('shield-scan: REFUSED usage: shield-scan [--org <uuid>]\n');
    process.exit(2);
  }
  const prisma = cliPrismaClient();
  const report = emptyReport();
  try {
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        let afterCreated: Date | null = null;
        let afterId: string | null = null;
        for (;;) {
          const rows: Array<{ id: string; created_at: Date; body: string | null; author_type: string }> = await tx.$queryRaw`
            SELECT id::text AS id, created_at, body, author_type FROM chat.message
             WHERE type = 'text' AND body IS NOT NULL AND deleted_for_all = false AND visibility = 'customer'
               AND author_type IN ('teacher', 'contact', 'staff')
               AND (${org}::uuid IS NULL OR organization_id = ${org}::uuid)
               AND (${afterCreated}::timestamptz IS NULL OR (created_at, id) > (${afterCreated}::timestamptz, ${afterId}::uuid))
             ORDER BY created_at, id LIMIT 2000`;
          if (rows.length === 0) break;
          scanInto(report, rows.map((r) => ({ body: r.body, senderKind: r.author_type })));
          const last = rows[rows.length - 1];
          afterCreated = last.created_at;
          afterId = last.id;
        }
      },
      { timeout: 3_600_000, maxWait: 60_000 },
    );
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  process.stderr.write(`shield-scan: failed (${(e as Error).name})\n`);
  process.exit(1);
});
