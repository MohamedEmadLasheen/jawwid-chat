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
 * The same switch as `recipientShowsNames`: the person's own choice when they made one (an explicit OFF is kept), else the
 * academy default, which is now ON. Privacy policy 4.12.4.
 */
export async function recipientAllowsDetails(
  prisma: Pick<PrismaService, 'notificationSettings'>,
  config: Pick<AppConfigService, 'get'>,
  recipientId: string,
): Promise<boolean> {
  return recipientShowsNames(prisma, config, recipientId);
}
