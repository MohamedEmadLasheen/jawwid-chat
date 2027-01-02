import type { PrismaService } from '../../platform/prisma.service';
import type { AppConfigService } from '../../platform/app-config.service';
import { StaffRole } from '../contracts/vocab';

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

/**
 * PD-104: the staff whose phone may show a PARENT's name on a locked screen while a call rings: the organization owner,
 * the department managers and the supervisors (main and backup; owner, 2027-01-02). Finance, technical and academic staff
 * keep the rule that a family member's name never goes to a staff phone's lock screen; parents' and teachers' phones are
 * not staff at all.
 */
export const LOCK_SCREEN_PARENT_NAME_ROLES: ReadonlySet<string> = new Set([StaffRole.SUPER_ADMIN, StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.COVERAGE]);

export async function recipientSeesParentNames(
  prisma: Pick<PrismaService, 'staff'>,
  recipientId: string,
): Promise<boolean> {
  const staff = await prisma.staff.findUnique({ where: { id: recipientId }, select: { role: true, isActive: true } });
  return Boolean(staff && staff.isActive !== false && LOCK_SCREEN_PARENT_NAME_ROLES.has(staff.role));
}

/**
 * The big line of a call from a parent on a management phone: «ولي أمر فلان». The name only -- never a phone number, a
 * child's name or anything else about the family. Blank when the parent has no usable name.
 */
export function parentCallerLine(name: string | null | undefined): string | null {
  const clean = (name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return clean ? `ولي أمر ${clean}` : null;
}

/** PD-104: the accounts whose call card reads «جَوِّد» on its academy line: the owner, the department managers and the supervisors (main and backup). */
export const CARD_BRAND_ROLES: ReadonlySet<string> = new Set([StaffRole.SUPER_ADMIN, StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.COVERAGE]);

export async function recipientGetsCardBrand(prisma: Pick<PrismaService, 'staff'>, recipientId: string): Promise<boolean> {
  const staff = await prisma.staff.findUnique({ where: { id: recipientId }, select: { role: true, isActive: true } });
  return Boolean(staff && staff.isActive !== false && CARD_BRAND_ROLES.has(staff.role));
}
