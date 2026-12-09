/**
 * PD-63: an explicit deny on calls.use still removes the call button. The button is drawn from
 * GET /conversations/:id/call-capability, whose only key is calls.use; a staff account that holds it (every tier, since
 * the finance/technical/academic bundle gained it) but is denied it is refused at the route, so no capability answer
 * and no button. Asked against the REAL controller routes, so a rename or a changed key shows here.
 */
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CommError, CommErrorCode } from '@platform/errors';
import { PermissionGuard } from '@platform/permissions/permission.guard';
import type { AccessProfile, PermissionService } from '@platform/permissions/permission.service';
import type { Actor } from '@platform/types';
import { ConversationController } from '../../../src/communication/api/conversation.controller';
import { CallController } from '../../../src/communication/api/call.controller';
import { admin, manager } from '../../support/fixtures';

const ctx = (actor: Actor, controller: typeof ConversationController | typeof CallController, handler: string): ExecutionContext =>
  ({
    getType: () => 'http',
    getHandler: () => (controller.prototype as unknown as Record<string, () => void>)[handler],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ actor, method: 'GET', route: { path: `/t/${handler}` } }) }),
  }) as unknown as ExecutionContext;

const guardFor = (profile: Partial<AccessProfile>) =>
  new PermissionGuard(new Reflector(), {
    profileOf: async () => ({ tier: 'supervisor', departmentKind: 'none', placement: 'member', permissions: new Set(['calls.use']), denied: new Set<string>(), ...profile }),
  } as unknown as PermissionService);

async function outcome(p: Promise<boolean>): Promise<string> {
  try {
    await p;
    return 'allowed';
  } catch (e) {
    return e instanceof CommError ? e.code : String(e);
  }
}

describe('calls.use: the route the call button reads, and the routes that start and answer a call', () => {
  it.each([
    [ConversationController, 'callCapability'],
    [CallController, 'start'],
    [CallController, 'accept'],
  ] as const)('%p.%s is open with calls.use and refused when calls.use is denied', async (controller, handler) => {
    expect(await outcome(guardFor({}).canActivate(ctx(admin(), controller, handler)))).toBe('allowed');
    // A denied key is not a held key (chat.staff_access_profile subtracts it), exactly as in deny-guard.spec.ts.
    const denied = guardFor({ permissions: new Set<string>(), denied: new Set(['calls.use']) });
    for (const actor of [admin(), manager('m-1')]) {
      expect(await outcome(denied.canActivate(ctx(actor, controller, handler)))).toBe(CommErrorCode.PERMISSION_DENIED);
    }
  });

  it('an account that does not hold calls.use at all is refused too', async () => {
    const guard = guardFor({ tier: 'specialist', permissions: new Set<string>() });
    expect(await outcome(guard.canActivate(ctx(admin(), ConversationController, 'callCapability')))).toBe(CommErrorCode.PERMISSION_DENIED);
  });
});
