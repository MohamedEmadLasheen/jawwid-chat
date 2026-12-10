/**
 * A CALL PUSH IS ONLY WORTH SENDING WHILE THE CALL IS STILL RINGING (owner, 2026-12-10).
 *
 * A ring that reaches a phone after the call has ended is worse than no ring: it puts a dead call on a lock screen, and the
 * person who answers it reaches nobody. Ordinary notifications are retried with a growing backoff, which is right for a
 * message and wrong for a call. A call push is therefore never sent, and never retried, once the ring window has passed.
 *
 * The window is the server's own `call.ring_timeout_seconds` (45 s by default), measured from when the push was scheduled:
 * after that the call is missed on the server, whatever any device does.
 */

/** Used only if the setting cannot be read; the same 45 s as the provider's time-to-live. */
export const DEFAULT_RING_WINDOW_SECONDS = 45;

/** Has the ring window of a push scheduled at `scheduledAt` already closed at `now`? */
export function callRingWindowPassed(scheduledAt: Date, now: Date, windowSeconds: number): boolean {
  return now.getTime() - scheduledAt.getTime() >= windowSeconds * 1000;
}

/**
 * Would a retry `delayMs` from `now` land after the window? Then it is not scheduled: a retry that can only ring a dead call
 * is dropped, and the attempt that failed is the last one.
 */
export function retryWouldRingTooLate(scheduledAt: Date, now: Date, delayMs: number, windowSeconds: number): boolean {
  return now.getTime() + delayMs - scheduledAt.getTime() >= windowSeconds * 1000;
}
