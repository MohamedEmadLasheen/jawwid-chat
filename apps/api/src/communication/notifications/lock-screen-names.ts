import type { PrismaService } from '../../platform/prisma.service';
import type { AppConfigService } from '../../platform/app-config.service';

/**
 * Did this recipient turn lock-screen names on (else the academy default)?
 *
 * The ONE answer, shared by the notification pipeline (message and notice pushes) and by the call push, so a person who
 * keeps names off sees no name on any lock screen, a call included. The published privacy policy (4.12.4) promises exactly
 * this: names are off by default and the person may turn them on in the app.
 */
export async function recipientShowsNames(
  prisma: Pick<PrismaService, 'notificationSettings'>,
  config: Pick<AppConfigService, 'get'>,
  recipientId: string,
): Promise<boolean> {
  const own = await prisma.notificationSettings.findUnique({ where: { actorId: recipientId }, select: { showPreviews: true } });
  if (own?.showPreviews !== null && own?.showPreviews !== undefined) return own.showPreviews;
  return Boolean(await config.get('notification.lock_screen_names_default'));
}

/**
 * PUSH DETAILS (owner, 2026-12-17): does this recipient get the details of a push (who and what)?
 *
 * Yes unless THEY turned lock-screen names off themselves (`showPreviews = false`). The academy default
 * (`notification.lock_screen_names_default`) no longer holds details back: the owner asked every push to carry them, so a
 * person who never chose gets them, and one who chose "off" keeps the plain Arabic text. Calls are untouched: the call
 * card still follows `recipientShowsNames`. The privacy policy (4.12.4) must say so before this ships.
 */
export async function recipientAllowsDetails(
  prisma: Pick<PrismaService, 'notificationSettings'>,
  recipientId: string,
): Promise<boolean> {
  const own = await prisma.notificationSettings.findUnique({ where: { actorId: recipientId }, select: { showPreviews: true } });
  return own?.showPreviews !== false;
}
