import { Body, Controller, Delete, Param, Post, Req, UseFilters } from '@nestjs/common';
import { CommError, CommErrorCode } from '../../platform/errors';
import type { AuthenticatedRequest } from '../../platform/auth/auth.guard';
import { NotificationService } from '../notifications/notification.service';
import { ActorId } from './actor.decorator';
import { CommErrorFilter } from './http-exception.filter';
import { SelfService } from '../../platform/permissions/route-access';
import { RING_REPORT_OUTCOMES, RING_REPORT_REASONS, parseDeviceState, type DeviceState } from '../notifications/device-state';

/** The values `chat.device_token` accepts (its CHECK constraints). */
const DEVICE_PLATFORMS = ['android', 'ios', 'web'] as const;
const DEVICE_LOCALES = ['ar', 'en'] as const;
/** APNs tokens are 64 hex characters and FCM tokens a few hundred; this is a generous ceiling. */
const MAX_DEVICE_TOKEN_LENGTH = 4096;

type DeviceRegistration = {
  token: string;
  platform: (typeof DEVICE_PLATFORMS)[number];
  isVoip?: boolean;
  locale?: (typeof DEVICE_LOCALES)[number];
  state?: DeviceState;
};

function invalid(message: string): CommError {
  return new CommError(CommErrorCode.VALIDATION, message, 400);
}

/**
 * The body of `POST /notifications/devices`, whitelisted and type-checked.
 * Only these four fields are read; anything else in the body is ignored.
 * An optional field sent as `null` is treated as omitted.
 */
export function parseDeviceRegistration(body: unknown): DeviceRegistration {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid('body must be an object');
  }
  const b = body as Record<string, unknown>;

  const { token, platform, isVoip, locale } = b;
  if (typeof token !== 'string' || token.trim() === '') {
    throw invalid('token must be a non-empty string');
  }
  if (token.length > MAX_DEVICE_TOKEN_LENGTH) {
    throw invalid(`token must be at most ${MAX_DEVICE_TOKEN_LENGTH} characters`);
  }
  if (typeof platform !== 'string' || !(DEVICE_PLATFORMS as readonly string[]).includes(platform)) {
    throw invalid(`platform must be one of: ${DEVICE_PLATFORMS.join(', ')}`);
  }

  const out: DeviceRegistration = { token, platform: platform as DeviceRegistration['platform'] };
  if (isVoip !== undefined && isVoip !== null) {
    if (typeof isVoip !== 'boolean') throw invalid('isVoip must be true or false');
    out.isVoip = isVoip;
  }
  if (locale !== undefined && locale !== null) {
    if (typeof locale !== 'string' || !(DEVICE_LOCALES as readonly string[]).includes(locale)) {
      throw invalid(`locale must be one of: ${DEVICE_LOCALES.join(', ')}`);
    }
    out.locale = locale as DeviceRegistration['locale'];
  }
  // PD-64: what the phone says about itself. Lenient by design: a bad diagnostic field is dropped, never a failed registration.
  const state = parseDeviceState(b.state);
  if (Object.keys(state).length > 0) out.state = state;
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RingReport = {
  callId: string;
  token: string;
  outcome: (typeof RING_REPORT_OUTCOMES)[number];
  reason?: (typeof RING_REPORT_REASONS)[number];
  appVersion?: string;
  buildSha?: string;
  deviceAt?: Date;
};

/** The body of `POST /notifications/call-ring-reports`. Strict: a report is deliberate, unlike device state. */
export function parseRingReport(body: unknown): RingReport {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw invalid('body must be an object');
  const b = body as Record<string, unknown>;
  if (typeof b.callId !== 'string' || !UUID.test(b.callId)) throw invalid('callId must be a call id');
  if (typeof b.token !== 'string' || b.token.trim() === '' || b.token.length > MAX_DEVICE_TOKEN_LENGTH) throw invalid('token must be this device\'s push token');
  if (typeof b.outcome !== 'string' || !(RING_REPORT_OUTCOMES as readonly string[]).includes(b.outcome)) {
    throw invalid(`outcome must be one of: ${RING_REPORT_OUTCOMES.join(', ')}`);
  }
  const out: RingReport = { callId: b.callId, token: b.token, outcome: b.outcome as RingReport['outcome'] };
  if (b.reason !== undefined && b.reason !== null) {
    if (typeof b.reason !== 'string' || !(RING_REPORT_REASONS as readonly string[]).includes(b.reason)) {
      throw invalid(`reason must be one of: ${RING_REPORT_REASONS.join(', ')}`);
    }
    out.reason = b.reason as RingReport['reason'];
  }
  if (out.outcome === 'not_posted' && !out.reason) throw invalid('a ring that was not posted must say why');
  const state = parseDeviceState(b);
  if (state.appVersion) out.appVersion = state.appVersion;
  if (state.buildSha) out.buildSha = state.buildSha;
  if (typeof b.deviceAt === 'string') {
    const at = new Date(b.deviceAt);
    if (!Number.isNaN(at.getTime())) out.deviceAt = at;
  }
  return out;
}

@Controller('notifications')
@UseFilters(CommErrorFilter)
export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  /**
   * Register a push token. One actor may hold many.
   *
   * The device is ALWAYS registered to the authenticated caller: the service
   * input is built field by field from a whitelisted, type-checked body, and
   * `actorId` comes from the principal only. Nothing in the body is spread
   * (there is no global ValidationPipe, so this is the only shape check).
   */
  @SelfService()
  @Post('devices')
  async register(@ActorId() actorId: string, @Body() body: unknown, @Req() request?: Pick<AuthenticatedRequest, 'sessionId'>) {
    const device = parseDeviceRegistration(body);
    // LR-46: bound to the caller's CURRENT session, from the verified request (never the body).
    await this.notifications.registerDevice({ ...device, actorId, sessionId: request?.sessionId ?? null });
    return { ok: true };
  }

  /**
   * PD-64: the phone's own word about one call's ring: posted, or not posted and why. Only a participant of the call, from
   * one of their own registered tokens (anything else is answered like an unknown call).
   */
  @SelfService()
  @Post('call-ring-reports')
  async ringReport(@ActorId() actorId: string, @Body() body: unknown) {
    await this.notifications.recordRingReport({ ...parseRingReport(body), actorId });
    return { ok: true };
  }

  /**
   * Retire one of your OWN device tokens. Scoped to the authenticated actor:
   * a token belonging to anyone else matches nothing and nothing happens.
   */
  @SelfService()
  @Delete('devices/:token')
  async unregister(@ActorId() actorId: string, @Param('token') token: string) {
    await this.notifications.unregisterDevice(token, actorId);
    return { ok: true };
  }

  /** Delivery and open are reported by the client; they are never inferred. */
  @SelfService()
  @Post(':id/delivered')
  async delivered(@ActorId() actorId: string, @Param('id') id: string) {
    await this.notifications.markDelivered(id, actorId);
    return { ok: true };
  }

  @SelfService()
  @Post(':id/opened')
  async opened(@ActorId() actorId: string, @Param('id') id: string) {
    await this.notifications.markOpened(id, actorId);
    return { ok: true };
  }
}
