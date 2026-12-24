import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import { Response } from 'express';

/**
 * The authentication error contract (API-CONTRACT §2, table of AUTH.* codes).
 *
 * Separate from CommErrorCode because these are not communication-domain
 * refusals: they are decided before any controller runs, and clients branch on
 * them to decide whether to refresh, re-login, or stop for good.
 */
export enum AuthErrorCode {
  /** 401. Missing / malformed / expired bearer token. Refresh once, then end. */
  UNAUTHENTICATED = 'AUTH.UNAUTHENTICATED',
  /** 401. Login: wrong username OR wrong password -- one code for both. */
  INVALID_CREDENTIALS = 'AUTH.INVALID_CREDENTIALS',
  /** 403. Account deactivated or suspended. Terminal for the client. */
  ACCOUNT_DISABLED = 'AUTH.ACCOUNT_DISABLED',
  /** 403. Temporarily locked after repeated failures. Terminal until unlock. */
  ACCOUNT_LOCKED = 'AUTH.ACCOUNT_LOCKED',
  /** 401. Refresh token revoked, rotated-and-reused, or session deleted. */
  SESSION_REVOKED = 'AUTH.SESSION_REVOKED',
  /** 403. Authenticated, but lacks the permission key. */
  FORBIDDEN = 'AUTH.FORBIDDEN',
  /**
   * 429. Too many login attempts from this identifier or this source -- or,
   * since Phase 8, too many of one rationed action (message send, upload grant,
   * story publish, call start) by one authenticated actor (ActionThrottleGuard).
   * One code for every rate limit, so a client handles `Retry-After` once.
   *
   * A COMMON.* code rather than an AUTH.* one because that is what
   * API-CONTRACT §2 names, and §3.1 lists it among POST /auth/login's errors.
   * It is served through this filter, for both raisers, because this is the
   * filter that sets the `Retry-After` header.
   */
  RATE_LIMITED = 'COMMON.RATE_LIMITED',
  /**
   * 401. PD-16 parent sign-up: the code is wrong, expired, used up or was never
   * issued -- one code for all of them, and the same whether the e-mail is
   * known or not, so the sign-up cannot enumerate parents.
   */
  SIGNUP_CODE_INVALID = 'AUTH.SIGNUP_CODE_INVALID',
  /**
   * 403. PD-32: ten wrong sign-up codes for this e-mail in 24 hours, across all
   * its codes. Further tries are refused until the window rolls or staff reset
   * it. Counted for ANY e-mail typed, known or not, so it enumerates nothing.
   */
  SIGNUP_LOCKED = 'AUTH.SIGNUP_LOCKED',
  /** 400. PD-16 parent sign-up / PD-21 reset: the chosen password is outside 4..128 characters. */
  PASSWORD_TOO_WEAK = 'AUTH.PASSWORD_TOO_WEAK',
  /**
   * 409. PD-56 O-3: cancelling a teacher's account deletion request when none
   * is pending (never made, already cancelled, or completed). A teacher with
   * work open is no longer refused: a deletion request is recorded instead
   * (AUTH.TEACHER_DELETION_BLOCKED is retired).
   */
  DELETION_REQUEST_NOT_PENDING = 'AUTH.DELETION_REQUEST_NOT_PENDING',
  /** TEACHER-023: a password change to the same password. */
  PASSWORD_UNCHANGED = 'AUTH.PASSWORD_UNCHANGED',
  /**
   * 401. PD-21 password reset: the code is wrong, expired, used up or was never
   * issued -- one code for all of them, and the same whether the login is known
   * or not, so the reset cannot enumerate accounts.
   */
  RESET_CODE_INVALID = 'AUTH.RESET_CODE_INVALID',
}

/**
 * The uniform messages.
 *
 * UNIFORM ON PURPOSE. `INVALID_CREDENTIALS` must read identically whether the
 * subject exists or not: a body that says "no such user" enumerates accounts,
 * and so does one that says "wrong password". Adopted from the archived AI #8
 * guard (315ed95) along with the rest of its uniform-401 discipline.
 */
const MESSAGES: Record<AuthErrorCode, string> = {
  [AuthErrorCode.UNAUTHENTICATED]: 'authentication required',
  [AuthErrorCode.INVALID_CREDENTIALS]: 'invalid credentials',
  [AuthErrorCode.ACCOUNT_DISABLED]: 'account is not active',
  [AuthErrorCode.ACCOUNT_LOCKED]: 'too many attempts; try again later',
  [AuthErrorCode.SESSION_REVOKED]: 'session is no longer valid',
  [AuthErrorCode.FORBIDDEN]: 'not permitted',
  // Deliberately the same wording the design system already specifies for this
  // state (docs/design/screens/auth.md §8: "Too many attempts. Try again in a
  // few minutes."), and deliberately identical whether the account exists or
  // not -- a rate-limit response that differs would enumerate accounts just as
  // effectively as a login response that differs.
  [AuthErrorCode.RATE_LIMITED]: 'too many attempts; try again later',
  [AuthErrorCode.SIGNUP_CODE_INVALID]: 'the e-mail and the code do not match; check the e-mail is typed correctly',
  [AuthErrorCode.SIGNUP_LOCKED]: 'too many wrong codes; please contact your supervisor',
  [AuthErrorCode.PASSWORD_TOO_WEAK]: 'choose a password of at least 4 characters',
  [AuthErrorCode.PASSWORD_UNCHANGED]: 'choose a password different from the current one',
  [AuthErrorCode.RESET_CODE_INVALID]: 'the code is not valid; ask your administrator for a new one',
  [AuthErrorCode.DELETION_REQUEST_NOT_PENDING]: 'there is no pending deletion request',
};

const STATUS: Record<AuthErrorCode, number> = {
  [AuthErrorCode.UNAUTHENTICATED]: 401,
  [AuthErrorCode.INVALID_CREDENTIALS]: 401,
  [AuthErrorCode.ACCOUNT_DISABLED]: 403,
  [AuthErrorCode.ACCOUNT_LOCKED]: 403,
  [AuthErrorCode.SESSION_REVOKED]: 401,
  [AuthErrorCode.FORBIDDEN]: 403,
  [AuthErrorCode.RATE_LIMITED]: 429,
  [AuthErrorCode.SIGNUP_CODE_INVALID]: 401,
  [AuthErrorCode.SIGNUP_LOCKED]: 403,
  [AuthErrorCode.DELETION_REQUEST_NOT_PENDING]: 409,
  [AuthErrorCode.PASSWORD_TOO_WEAK]: 400,
  [AuthErrorCode.PASSWORD_UNCHANGED]: 400,
  [AuthErrorCode.RESET_CODE_INVALID]: 401,
};

/**
 * An authentication refusal.
 *
 * Carries no detail beyond the code. Anything more -- which claim failed, which
 * gate refused, whether the account exists -- is a probe oracle, so it is
 * logged server-side and never serialised.
 */
export class AuthError extends Error {
  readonly status: number;

  /**
   * Seconds until the caller may retry. Serialised as the `Retry-After` header,
   * which API-CONTRACT §2 requires for COMMON.RATE_LIMITED ("Includes
   * `Retry-After`") and which the design system consumes as a visible countdown
   * (docs/design/screens/auth.md §8). Undefined for every other code.
   */
  constructor(
    readonly code: AuthErrorCode,
    readonly retryAfterSeconds?: number,
  ) {
    super(MESSAGES[code]);
    this.name = 'AuthError';
    this.status = STATUS[code];
  }
}

/** Maps an AuthError to the same `{error:{code,message}}` body every route uses. */
@Catch(AuthError)
export class AuthErrorFilter implements ExceptionFilter {
  catch(exception: AuthError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    // The header carries the wait; the BODY does not. A body field counting
    // down per-account would leak which accounts are under attack, and the
    // header is what API-CONTRACT §2 specifies.
    if (exception.retryAfterSeconds !== undefined) {
      response.setHeader('Retry-After', String(Math.max(1, Math.ceil(exception.retryAfterSeconds))));
    }

    response.status(exception.status).json({
      error: { code: exception.code, message: exception.message },
    });
  }
}
