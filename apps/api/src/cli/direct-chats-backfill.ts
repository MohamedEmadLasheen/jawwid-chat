import { AuthorizationService } from '../platform/authorization.service';
import { SqlCoverageService } from '../platform/coverage.service';
import { SqlStaffScope } from '../platform/staff-scope';
import { PrismaIdentityService } from '../platform/identity.service';
import { PrismaAuditService } from '../platform/audit.service';
import { PrismaRelationshipService } from '../platform/relationship.service';
import type { PrismaService } from '../platform/prisma.service';
import { ConversationService } from '../communication/conversations/conversation.service';
import { OutboxService } from '../communication/outbox/outbox.service';
import { cliPrismaClient } from './cli-prisma';

/**
 * `node dist/cli/direct-chats-backfill.js` -- opens the private chat between every family's supervisor and
 * each of its messaging parents, for families that were set up before a 1:1 was opened with the
 * relationship (owner, 2026-12-03).
 *
 *   DATABASE_URL=...   the database (a server-side role)
 *   (no flag)          DRY RUN: counts the pairs that have no 1:1, writes nothing
 *   --apply            opens them (idempotent by direct_key; a pair the policy refuses is skipped)
 *
 * The report names counts only, never a person.
 */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const unknown = argv.filter((a) => a !== '--apply');
  if (unknown.length > 0 || !process.env.DATABASE_URL) {
    process.stderr.write('direct-chats-backfill: REFUSED (unknown argument, or DATABASE_URL is not set)\n');
    process.exit(2);
  }
  const apply = argv.includes('--apply');
  const prisma = cliPrismaClient();
  try {
    const db = prisma as unknown as PrismaService;
    const coverage = new SqlCoverageService(db);
    const conversations = new ConversationService(
      db, new AuthorizationService(coverage, new SqlStaffScope(db)), new OutboxService(), new PrismaIdentityService(db),
      coverage, new PrismaAuditService(), new PrismaRelationshipService(db),
    );
    const pairs = await prisma.$queryRaw<Array<{ staff_id: string; contact_id: string }>>`
      SELECT DISTINCT ls.supervisor_id::text AS staff_id, c.id::text AS contact_id
        FROM chat.learner_supervision ls
        JOIN chat.learner l ON l.id = ls.learner_id
        JOIN chat.contact c ON c.family_id = l.family_id AND c.is_active AND c.can_message
        JOIN chat.staff s ON s.id = ls.supervisor_id AND s.is_active AND s.left_at IS NULL
       WHERE NOT EXISTS (SELECT 1 FROM chat.conversation d
                          WHERE d.direct_key = CASE WHEN ls.supervisor_id::text < c.id::text
                                                    THEN ls.supervisor_id::text || ':' || c.id::text
                                                    ELSE c.id::text || ':' || ls.supervisor_id::text END)`;
    let opened = 0;
    if (apply) for (const p of pairs) opened += await conversations.ensureDirects(p.staff_id, [p.contact_id]);
    process.stdout.write(`${JSON.stringify({ mode: apply ? 'apply' : 'dry-run', pairsWithoutDirect: pairs.length, opened }, null, 2)}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((e: unknown) => {
  process.stderr.write(`direct-chats-backfill: FAILED ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
