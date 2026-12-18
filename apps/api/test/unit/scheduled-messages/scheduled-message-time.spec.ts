/**
 * PD-79: a scheduled message that must respect quiet hours waits for them to end. Fixed December dates: Cairo is UTC+2
 * all of December (no daylight-saving change on any of these days).
 */
import { afterQuietHours } from '../../../src/scheduled-messages/scheduled-message-time';

const CAIRO = 'Africa/Cairo';
const iso = (d: Date) => d.toISOString();
// The chat default: 00:00-08:00.
const NIGHT = [0, 480] as const;

describe('afterQuietHours (window 00:00-08:00, Cairo)', () => {
  it('leaves a time outside the window alone', () => {
    const at = new Date('2026-12-20T07:00:00Z'); // 09:00 Cairo
    expect(iso(afterQuietHours(at, NIGHT[0], NIGHT[1], CAIRO))).toBe(iso(at));
  });

  it('moves a time inside the window to its end the same Cairo morning', () => {
    expect(iso(afterQuietHours(new Date('2026-12-20T01:30:00Z'), NIGHT[0], NIGHT[1], CAIRO))).toBe('2026-12-20T06:00:00.000Z');
  });

  it('00:00 is inside and 08:00 is outside', () => {
    expect(iso(afterQuietHours(new Date('2026-12-19T22:00:00Z'), NIGHT[0], NIGHT[1], CAIRO))).toBe('2026-12-20T06:00:00.000Z');
    const eight = new Date('2026-12-20T06:00:00Z');
    expect(iso(afterQuietHours(eight, NIGHT[0], NIGHT[1], CAIRO))).toBe(iso(eight));
  });

  it('a window that wraps midnight (22:00-08:00) ends the next morning when entered in the evening', () => {
    expect(iso(afterQuietHours(new Date('2026-12-20T21:30:00Z'), 1320, 480, CAIRO))).toBe('2026-12-21T06:00:00.000Z'); // 23:30 Cairo
    expect(iso(afterQuietHours(new Date('2026-12-20T05:00:00Z'), 1320, 480, CAIRO))).toBe('2026-12-20T06:00:00.000Z'); // 07:00 Cairo
    const noon = new Date('2026-12-20T10:00:00Z');
    expect(iso(afterQuietHours(noon, 1320, 480, CAIRO))).toBe(iso(noon));
  });

  it('an empty window changes nothing', () => {
    const at = new Date('2026-12-20T01:30:00Z');
    expect(iso(afterQuietHours(at, 0, 0, CAIRO))).toBe(iso(at));
  });
});
