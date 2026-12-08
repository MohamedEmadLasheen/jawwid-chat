import { ParentSignupController } from './parent-signup.controller';
import { ParentSignupService } from './parent-signup.service';
import { FIRST_LOGIN_MAILER, selectMailSender } from '../../account-recovery/recovery-delivery';
import { PasswordResetController } from './password-reset.controller';
import { PasswordResetService } from './password-reset.service';
import { Logger, Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { RequestContextMiddleware } from '../request-context';
import { SupportSessionInterceptor } from './support-session.interceptor';
import Redis from 'ioredis';
import { AuthService } from './auth.service';
import { AuthenticatedGuard } from './auth.guard';
import { PermissionGuard } from '../permissions/permission.guard';
import { PermissionService } from '../permissions/permission.service';
import { ActionThrottleGuard } from './action-throttle.guard';
import { AuthController, MeController, MeSessionsController, PasswordChangeController } from './auth.controller';
import { AuthErrorFilter } from './auth.errors';
import { LoginRateLimiter, RATE_LIMIT_STORE, type RateLimitStore } from './login-rate-limit';
import { CLIENT_ADDRESS_POLICY, readClientAddressPolicy } from './client-address';
import { RedisRateLimitStore } from './redis-rate-limit.store';
import { LegalModule } from '../../legal/legal.module';
import { LegalGuard } from '../../legal/legal.guard';

/**
 * Runtime authentication (PR-B).
 *
 * The guard is registered as APP_GUARD, which is the whole security posture in
 * one line: every route in every module is protected unless it declares
 * `@Public()`. Registering it per-controller would leave the next controller
 * somebody adds unauthenticated, and "remember to add the guard" is not a
 * control.
 *
 * PlatformModule is @Global, so PrismaService, IDENTITY_SERVICE and
 * AUDIT_SERVICE are available here without an import cycle.
 */

/**
 * The login limiter's Redis connection.
 *
 * Its own client rather than the one in `communication/realtime/redis.provider`
 * because platform must not import communication -- the dependency runs the
 * other way.
 *
 * OPTIONS, AND WHY EACH ONE:
 *
 *   lazyConnect            a unit test that never logs in never opens a socket.
 *   enableOfflineQueue     TRUE, and this matters. With lazyConnect the FIRST
 *                          command is what establishes the connection; with the
 *                          offline queue disabled that command is rejected
 *                          before the connection is ready, so the limiter fails
 *                          closed and the very first login after every boot is
 *                          refused. A live HTTP test caught exactly that. The
 *                          queue lets the first command wait for the handshake
 *                          it triggered.
 *   maxRetriesPerRequest   1, so a genuinely dead server still fails FAST
 *                          rather than buffering forever -- which is what keeps
 *                          the fail-closed behaviour honest instead of turning
 *                          it into a hang.
 *
 * An error listener is mandatory: an unhandled ioredis 'error' event terminates
 * the process, and a Redis blip must not take the API down.
 */
export const loginRateLimitStoreProvider = {
  provide: RATE_LIMIT_STORE,
  useFactory: (): RateLimitStore | undefined => {
    const url = process.env.REDIS_URL;
    if (!url) {
      // REDIS_URL is `req` in local, staging and production
      // (infra/env/manifest.tsv). Absent means a misconfigured deployment, and
      // the limiter treats a missing store as "refuse", never as "allow".
      new Logger('LoginRateLimiter').error(
        'REDIS_URL is not set; login rate limiting has no store and will refuse logins',
      );
      return undefined;
    }
    const client = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: true,
    });
    client.on('error', (e: Error) =>
      // Never the message: an ioredis error can embed the connection string.
      new Logger('LoginRateLimiter').debug(`redis: ${e.name}`),
    );
    return new RedisRateLimitStore(client);
  },
};

@Module({
  // PD-58: the Terms of Use (LegalService for /me, login, refresh, sign-up; LegalGuard below).
  imports: [LegalModule],
  // PD-16: ParentSignupController -- a parent sets the password of the account Chat created at enrolment.
  // PD-21: PasswordResetController -- the person finishes a reset an administrator issued.
  // PD-23: MeSessionsController -- the person's own Devices & sessions.
  controllers: [AuthController, MeController, MeSessionsController, ParentSignupController, PasswordResetController, PasswordChangeController],
  providers: [
    AuthService,
    PermissionService,
    ParentSignupService,
    { provide: FIRST_LOGIN_MAILER, useFactory: () => selectMailSender() },
    PasswordResetService,
    LoginRateLimiter,
    loginRateLimitStoreProvider,
    // Resolved once at boot, from the same variable bootstrap.ts uses to set
    // Express `trust proxy`, so the two can never disagree about whether a
    // client is identifiable.
    { provide: CLIENT_ADDRESS_POLICY, useFactory: () => readClientAddressPolicy() },
    { provide: APP_GUARD, useClass: AuthenticatedGuard },
    // PD-40: the page and action gate. MUST stay directly after
    // AuthenticatedGuard (it reads the actor that guard attached) and before
    // the throttle, so a refused request spends no action budget.
    { provide: APP_GUARD, useClass: PermissionGuard },
    // PD-58: the Terms of Use gate on @RequiresLegal() routes. After the two
    // above (it reads the account AuthenticatedGuard attached) and BEFORE the
    // throttle, so a caller who has not accepted spends no action budget.
    { provide: APP_GUARD, useClass: LegalGuard },
    // Phase 8 abuse limits. MUST stay after AuthenticatedGuard: Nest runs
    // global guards in registration order, and this one counts against the
    // actor that guard resolved from the token. It shares the login limiter's
    // store (RATE_LIMIT_STORE) under its own key prefix, but not its failure
    // policy -- see action-throttle.guard.ts.
    { provide: APP_GUARD, useClass: ActionThrottleGuard },
    { provide: APP_FILTER, useClass: AuthErrorFilter },
    // PD-21: a support session may write only what its allowlist says, and
    // every request it makes is recorded.
    { provide: APP_INTERCEPTOR, useClass: SupportSessionInterceptor },
  ],
  // RATE_LIMIT_STORE (PD-37): the realtime gateway spends the same per-actor
  // action budget for a socket cursor move as ActionThrottleGuard does for HTTP.
  exports: [AuthService, LoginRateLimiter, PasswordResetService, RATE_LIMIT_STORE, PermissionService],
})
export class AuthModule implements NestModule {
  /**
   * PD-21: one request context per HTTP request, opened BEFORE the guards so
   * the guard can mark a support session in it and everything downstream
   * (audit, messages) reads it. A support session that reached a handler with
   * no context would go unstamped, so the guard refuses it instead.
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('{*splat}');
  }
}
