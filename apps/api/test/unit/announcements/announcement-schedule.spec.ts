import { CommErrorCode } from '../../../src/platform/errors';
import {
  assertLocalTimeNotQuiet,
  assertWithinWindow,
  earliestLocalInstant,
  outOfQuiet,
  parseSchedule,
  planDelivery,
  summarize,
  zonedInstant,
  zoneOrFallback,
} from '../../../src/communication/announcements/announcement-schedule';

const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
};
const iso = (d: Date) => d.toISOString();

describe('PD-72 phase 4: schedule parsing', () => {
  it('no schedule = send now', () => {
    expect(parseSchedule(undefined)).toEqual({ mode: 'now', acceptQuietShift: false });
  });
  it('accepts at / local / now with their own fields only', () => {
    expect(parseSchedule({ mode: 'at', at: '2026-12-20T18:00:00+02:00', acceptQuietShift: true })).toMatchObject({ mode: 'at', acceptQuietShift: true });
    expect(parseSchedule({ mode: 'local', localDate: '2026-12-20', localTime: '18:00' })).toMatchObject({ mode: 'local', localDate: '2026-12-20', localTime: '18:00' });
    expect(parseSchedule({ mode: 'now' }).mode).toBe('now');
  });
  it.each([
    [{ mode: 'later' }],
    [{ mode: 'at' }],
    [{ mode: 'at', at: '2026-12-20T18:00:00' }], // no offset
    [{ mode: 'at', at: 'tomorrow' }],
    [{ mode: 'at', at: '2026-12-20T18:00:00Z', localDate: '2026-12-20' }],
    [{ mode: 'local', localDate: '2026-02-30', localTime: '18:00' }],
    [{ mode: 'local', localDate: '2026-12-20', localTime: '24:00' }],
    [{ mode: 'local', localDate: '2026-12-20', localTime: '9:00' }],
    [{ mode: 'local', localDate: '2026-12-20', localTime: '18:00', at: '2026-12-20T18:00:00Z' }],
    [{ mode: 'now', at: '2026-12-20T18:00:00Z' }],
    [{ mode: 'now', acceptQuietShift: 'yes' }],
    [{ mode: 'now', extra: 1 }],
    ['now'],
    [[]],
  ])('refuses %j', (raw) => {
    expect(codeOf(() => parseSchedule(raw))).toBe(CommErrorCode.ANNOUNCEMENT_SCHEDULE_INVALID);
  });
});

describe('PD-72 phase 4: quiet hours rules', () => {
  it.each(['00:00', '03:30', '07:59'])('local time %s is refused (COMM.ANNOUNCEMENT_QUIET_HOURS)', (t) => {
    expect(codeOf(() => assertLocalTimeNotQuiet(t))).toBe(CommErrorCode.ANNOUNCEMENT_QUIET_HOURS);
  });
  it.each(['08:00', '08:01', '18:00', '23:59'])('local time %s is allowed', (t) => {
    expect(codeOf(() => assertLocalTimeNotQuiet(t))).toBeUndefined();
  });
  it('window: 5 minutes to 180 days ahead', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    expect(codeOf(() => assertWithinWindow(new Date('2026-12-15T10:04:59Z'), now))).toBe(CommErrorCode.ANNOUNCEMENT_SCHEDULE_INVALID);
    expect(codeOf(() => assertWithinWindow(new Date('2026-12-14T10:00:00Z'), now))).toBe(CommErrorCode.ANNOUNCEMENT_SCHEDULE_INVALID);
    expect(codeOf(() => assertWithinWindow(new Date('2026-12-15T10:05:00Z'), now))).toBeUndefined();
    expect(codeOf(() => assertWithinWindow(new Date(now.getTime() + 180 * 86_400_000), now))).toBeUndefined();
    expect(codeOf(() => assertWithinWindow(new Date(now.getTime() + 180 * 86_400_000 + 1000), now))).toBe(CommErrorCode.ANNOUNCEMENT_SCHEDULE_INVALID);
  });
  it('outOfQuiet moves 03:00 local to 08:00 local of the same day, leaves 08:00 and later alone', () => {
    // 2026-12-20 01:00Z = 03:00 Cairo (UTC+2)
    const r = outOfQuiet(new Date('2026-12-20T01:00:00Z'), 'Africa/Cairo');
    expect(r.shifted).toBe(true);
    expect(iso(r.at)).toBe('2026-12-20T06:00:00.000Z'); // 08:00 Cairo
    const ok = outOfQuiet(new Date('2026-12-20T06:00:00Z'), 'Africa/Cairo');
    expect(ok.shifted).toBe(false);
  });
});

describe('PD-72 phase 4: local time computation (Intl, DST safe)', () => {
  it('18:00 in Cairo (winter UTC+2) and Dubai (UTC+4) are two different instants', () => {
    expect(iso(zonedInstant('2026-12-20', '18:00', 'Africa/Cairo'))).toBe('2026-12-20T16:00:00.000Z');
    expect(iso(zonedInstant('2026-12-20', '18:00', 'Asia/Dubai'))).toBe('2026-12-20T14:00:00.000Z');
  });
  it('Cairo follows its own DST by the date (UTC+3 in July)', () => {
    expect(iso(zonedInstant('2026-07-15', '18:00', 'Africa/Cairo'))).toBe('2026-07-15T15:00:00.000Z');
    expect(iso(zonedInstant('2026-07-15', '18:00', 'Asia/Dubai'))).toBe('2026-07-15T14:00:00.000Z');
  });
  it('spring-forward gap: a time that does not exist lands just after the gap', () => {
    // London 2027-03-28: 01:00 GMT jumps to 02:00 BST. 01:30 does not exist.
    const t = zonedInstant('2027-03-28', '01:30', 'Europe/London');
    expect(iso(t)).toBe('2027-03-28T01:30:00.000Z'); // 02:30 BST
    // New York 2026-03-08 02:30 does not exist (02:00 -> 03:00)
    expect(iso(zonedInstant('2026-03-08', '02:30', 'America/New_York'))).toBe('2026-03-08T07:30:00.000Z'); // 03:30 EDT
  });
  it('autumn fold: a time that happens twice takes the first', () => {
    // London 2026-10-25: 02:00 BST goes back to 01:00 GMT; 01:30 happens twice, first is BST (00:30Z).
    expect(iso(zonedInstant('2026-10-25', '01:30', 'Europe/London'))).toBe('2026-10-25T00:30:00.000Z');
  });
  it('the day before and after a transition keep their own offsets', () => {
    expect(iso(zonedInstant('2027-03-27', '18:00', 'Europe/London'))).toBe('2027-03-27T18:00:00.000Z');
    expect(iso(zonedInstant('2027-03-29', '18:00', 'Europe/London'))).toBe('2027-03-29T17:00:00.000Z');
  });
  it('unknown zone falls back to Cairo', () => {
    expect(zoneOrFallback(null)).toEqual({ zone: 'Africa/Cairo', fallback: true });
    expect(zoneOrFallback('Mars/Olympus')).toEqual({ zone: 'Africa/Cairo', fallback: true });
    expect(zoneOrFallback('Asia/Dubai')).toEqual({ zone: 'Asia/Dubai', fallback: false });
  });
  it('earliestLocalInstant is the earliest zone (Dubai before Cairo)', () => {
    expect(iso(earliestLocalInstant('2026-12-20', '18:00', ['Africa/Cairo', 'Asia/Dubai', null]))).toBe('2026-12-20T14:00:00.000Z');
    expect(iso(earliestLocalInstant('2026-12-20', '18:00', [null]))).toBe('2026-12-20T16:00:00.000Z');
  });
});

describe('PD-72 phase 4: delivery plan', () => {
  const now = new Date('2026-12-15T10:00:00Z');
  const local = { mode: 'local' as const, sendAt: null, localDate: '2026-12-20', localTime: '18:00', now };

  it('local mode: each recipient gets the chosen hour in their own zone; no zone = Cairo', () => {
    const cairo = planDelivery(local, 'Africa/Cairo');
    const dubai = planDelivery(local, 'Asia/Dubai');
    const none = planDelivery(local, null);
    expect(iso(cairo.at)).toBe('2026-12-20T16:00:00.000Z');
    expect(iso(dubai.at)).toBe('2026-12-20T14:00:00.000Z');
    expect(iso(none.at)).toBe('2026-12-20T16:00:00.000Z');
    expect([cairo.fallback, dubai.fallback, none.fallback]).toEqual([false, false, true]);
    expect(cairo.shifted || dubai.shifted || none.shifted).toBe(false);
  });

  it('at mode: one moment, but recipients in their night move to 08:00 local', () => {
    // 2026-12-20 03:00Z = 05:00 Cairo (quiet), 07:00 Dubai (quiet), 22:00 New York (fine)
    const at = { mode: 'at' as const, sendAt: new Date('2026-12-20T03:00:00Z'), localDate: null, localTime: null, now };
    const c = planDelivery(at, 'Africa/Cairo');
    const d = planDelivery(at, 'Asia/Dubai');
    const n = planDelivery(at, 'America/New_York');
    expect(iso(c.at)).toBe('2026-12-20T06:00:00.000Z'); // 08:00 Cairo
    expect(iso(d.at)).toBe('2026-12-20T04:00:00.000Z'); // 08:00 Dubai
    expect(iso(n.at)).toBe('2026-12-20T03:00:00.000Z');
    expect([c.shifted, d.shifted, n.shifted]).toEqual([true, true, false]);
  });

  it('fired late (local time already passed): goes now, or 08:00 local when now is in the quiet hours', () => {
    // 2026-12-21 10:00Z, chosen 2026-12-20 18:00 has passed
    const late1 = planDelivery({ ...local, now: new Date('2026-12-21T10:00:00Z') }, 'Africa/Cairo');
    expect(late1.late).toBe(true);
    expect(iso(late1.at)).toBe('2026-12-21T10:00:00.000Z');
    // now = 2026-12-21 01:00Z = 03:00 Cairo (quiet): goes at 08:00 Cairo
    const late2 = planDelivery({ ...local, now: new Date('2026-12-21T01:00:00Z') }, 'Africa/Cairo');
    expect(late2.late).toBe(true);
    expect(late2.shifted).toBe(true);
    expect(iso(late2.at)).toBe('2026-12-21T06:00:00.000Z');
  });

  it('on-time grace: a fire within 2 minutes of the due instant keeps the exact instant and is not late', () => {
    const t = new Date('2026-12-20T14:00:00.000Z'); // 18:00 Dubai
    const d = planDelivery({ ...local, now: new Date(t.getTime() + 1500) }, 'Asia/Dubai');
    expect([iso(d.at), d.late]).toEqual(['2026-12-20T14:00:00.000Z', false]);
    const edge = planDelivery({ ...local, now: new Date(t.getTime() + 120_000) }, 'Asia/Dubai');
    expect([iso(edge.at), edge.late]).toEqual(['2026-12-20T14:00:00.000Z', false]);
    const past = planDelivery({ ...local, now: new Date(t.getTime() + 120_001) }, 'Asia/Dubai');
    expect(past.late).toBe(true);
    expect(iso(past.at)).toBe('2026-12-20T14:02:00.001Z');
    const at = { mode: 'at' as const, sendAt: t, localDate: null, localTime: null, now: new Date(t.getTime() + 1000) };
    expect(iso(planDelivery(at, 'Asia/Dubai').at)).toBe(iso(t));
  });

  it('mode at fired after its moment uses now (never the past)', () => {
    const at = { mode: 'at' as const, sendAt: new Date('2026-12-15T09:00:00Z'), localDate: null, localTime: null, now };
    expect(iso(planDelivery(at, 'Africa/Cairo').at)).toBe('2026-12-15T10:00:00.000Z');
  });

  it('summarize counts per zone, the Cairo fallback and the quiet shifts', () => {
    const at = { mode: 'at' as const, sendAt: new Date('2026-12-20T03:00:00Z'), localDate: null, localTime: null, now };
    const s = summarize(at, ['Africa/Cairo', 'Africa/Cairo', 'Asia/Dubai', null, 'America/New_York']);
    expect(s.fallbackToCairo).toBe(1);
    expect(s.quietShifted).toBe(4);
    expect(s.perZone.find((z) => z.zone === 'Africa/Cairo')).toEqual({ zone: 'Africa/Cairo', recipients: 3, fallback: 1 });
    expect(s.perZone.find((z) => z.zone === 'Asia/Dubai')?.recipients).toBe(1);
    const l = summarize(local, ['Africa/Cairo', 'Asia/Dubai', null]);
    expect(l.quietShifted).toBe(0);
    expect(l.firstDeliveryAt).toBe('2026-12-20T14:00:00.000Z');
    expect(l.lastDeliveryAt).toBe('2026-12-20T16:00:00.000Z');
  });

  it('no planned delivery in local mode is ever inside 00:00-08:00 of its zone (sweep over zones and times)', () => {
    const zones = ['Africa/Cairo', 'Asia/Dubai', 'Europe/London', 'America/New_York', 'Australia/Sydney', 'Asia/Kolkata', null];
    for (const time of ['08:00', '12:30', '23:59']) {
      for (const z of zones) {
        for (const nowAt of ['2026-12-20T00:00:00Z', '2026-12-20T03:00:00Z', '2026-12-21T05:00:00Z', '2026-12-25T22:00:00Z']) {
          const d = planDelivery({ ...local, localTime: time, now: new Date(nowAt) }, z);
          const { zone } = zoneOrFallback(z);
          const f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(d.at);
          const h = Number(f.find((x) => x.type === 'hour')!.value);
          expect(h).toBeGreaterThanOrEqual(8);
        }
      }
    }
  });
});
