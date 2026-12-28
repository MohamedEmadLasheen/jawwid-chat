import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * PD-92: the public application form's anti-forgery token. Issued with the form, required to mint an upload and to
 * submit; stateless (HMAC under a label of its own, so no other feature's token matches). It proves the request
 * started from our form a short while ago; it does not identify anyone.
 */
export const APPLY_TOKEN_TTL_MS = 3 * 60 * 60 * 1000;
export const APPLY_MIN_FILL_MS = 4_000;
const LABEL = 'jawwid:teacher-application-form:v1';

function key(): Buffer {
  const secret = (process.env.JWT_ACCESS_SECRET ?? '').trim();
  if (!secret) throw new Error('JWT_ACCESS_SECRET is required for the application form');
  return createHmac('sha256', secret).update(LABEL).digest();
}
function mac(payload: string): string {
  return createHmac('sha256', key()).update(payload).digest('base64url');
}

export function issueApplyToken(now = Date.now()): string {
  const payload = `${now}.${randomBytes(12).toString('base64url')}`;
  return `${payload}.${mac(payload)}`;
}

/** The issue time when the token is genuine and young enough; otherwise null. */
export function readApplyToken(token: unknown, now = Date.now()): number | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [issued, nonce, given] = parts as [string, string, string];
  const at = Number(issued);
  if (!Number.isSafeInteger(at) || now - at > APPLY_TOKEN_TTL_MS || at - now > 60_000 || !nonce) return null;
  const expected = Buffer.from(mac(`${issued}.${nonce}`));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? at : null;
}
