import type { PrismaService } from '../../src/platform/prisma.service';

/**
 * Push details are ON by default (owner, 2026-12-17; privacy policy 4.12.4). A spec that asserts the PLAIN push (no names, no
 * text) is testing the opt-out: this turns details OFF for these accounts, the way the person does in Settings.
 */
export async function optOutOfDetails(prisma: Pick<PrismaService, '$executeRawUnsafe'>, actorIds: string[]): Promise<void> {
  await prisma.$executeRawUnsafe(
    `INSERT INTO chat.notification_settings (actor_id, organization_id, show_previews)
     SELECT id, organization_id, false FROM (
       SELECT id, organization_id FROM chat.contact UNION ALL SELECT id, organization_id FROM chat.staff UNION ALL SELECT id, organization_id FROM chat.teacher
     ) a WHERE id = ANY($1::uuid[])
     ON CONFLICT (actor_id) DO UPDATE SET show_previews = false`,
    actorIds,
  );
}

/** The same, for every account in the test database (a spec whose whole subject is the plain push). */
export async function optEveryoneOutOfDetails(prisma: Pick<PrismaService, '$executeRawUnsafe'>): Promise<void> {
  await prisma.$executeRawUnsafe(
    `INSERT INTO chat.notification_settings (actor_id, organization_id, show_previews)
     SELECT id, organization_id, false FROM (
       SELECT id, organization_id FROM chat.contact UNION ALL SELECT id, organization_id FROM chat.staff UNION ALL SELECT id, organization_id FROM chat.teacher
     ) a
     ON CONFLICT (actor_id) DO UPDATE SET show_previews = false`,
  );
}
