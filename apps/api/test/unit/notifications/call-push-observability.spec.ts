/**
 * PD-64: the pure rules behind call push observability -- the ring window, what a phone may say about itself, and the
 * shape of a ring report. No database, no provider.
 */
import { DEFAULT_RING_WINDOW_SECONDS, callRingWindowPassed, retryWouldRingTooLate } from '@communication/notifications/call-ring-window';
import { deviceStateColumns, parseDeviceState } from '@communication/notifications/device-state';
import { parseDeviceRegistration, parseRingReport } from '@communication/api/notification.controller';

const T0 = new Date('2026-12-10T12:00:00.000Z');
const at = (s: number) => new Date(T0.getTime() + s * 1000);
const CALL = '11111111-2222-4333-8444-555555555555';

describe('the ring window: a call push is never worth sending after its ring', () => {
  it('is 45 seconds by default, the same as the provider time-to-live', () => {
    expect(DEFAULT_RING_WINDOW_SECONDS).toBe(45);
  });

  it('is open at 44 s and closed at 45 s', () => {
    expect(callRingWindowPassed(T0, at(44), 45)).toBe(false);
    expect(callRingWindowPassed(T0, at(45), 45)).toBe(true);
    expect(callRingWindowPassed(T0, at(300), 45)).toBe(true);
  });

  it('a retry that would land inside the window is allowed, one that would land after it is not', () => {
    // a 30 s retry from 2 s lands at 32 s, inside a 45 s window
    expect(retryWouldRingTooLate(T0, at(2), 30_000, 45)).toBe(false);
    // a 60 s retry (the smallest the engine schedules for a first failure) lands after the ring is over
    expect(retryWouldRingTooLate(T0, at(32), 60_000, 45)).toBe(true);
    // the exact boundary counts as too late
    expect(retryWouldRingTooLate(T0, at(15), 30_000, 45)).toBe(true);
  });

  it('follows a different configured window', () => {
    expect(callRingWindowPassed(T0, at(50), 60)).toBe(false);
    expect(callRingWindowPassed(T0, at(61), 60)).toBe(true);
  });
});

describe('device state: what a phone says about itself is read leniently', () => {
  it('keeps every known field', () => {
    expect(
      parseDeviceState({
        appVersion: '0.1.0+1', buildSha: 'c3f8eba0f', notificationsEnabled: false, callChannelImportance: 'none',
        callChannelSound: true, ringerMode: 'vibrate', dndFilter: 'priority', fullScreenOk: false,
      }),
    ).toEqual({
      appVersion: '0.1.0+1', buildSha: 'c3f8eba0f', notificationsEnabled: false, callChannelImportance: 'none',
      callChannelSound: true, ringerMode: 'vibrate', dndFilter: 'priority', fullScreenOk: false,
    });
  });

  it('drops what it does not know instead of failing', () => {
    expect(
      parseDeviceState({ appVersion: 'x'.repeat(200), callChannelImportance: 'loud', ringerMode: 7, notificationsEnabled: 'yes', extra: 1, dndFilter: 'all' }),
    ).toEqual({ dndFilter: 'all' });
    expect(parseDeviceState(null)).toEqual({});
    expect(parseDeviceState([1, 2])).toEqual({});
    expect(parseDeviceState('state')).toEqual({});
  });

  it('stamps the report time only when something was reported', () => {
    expect(deviceStateColumns(undefined)).toEqual({});
    expect(deviceStateColumns({})).toEqual({});
    expect(deviceStateColumns({ ringerMode: 'silent' })).toMatchObject({ ringerMode: 'silent', stateReportedAt: expect.any(Date) });
  });

  it('a registration with a broken state is still a registration', () => {
    const reg = parseDeviceRegistration({ token: 't', platform: 'android', state: { ringerMode: 'nonsense', notificationsEnabled: false } });
    expect(reg.token).toBe('t');
    expect(reg.state).toEqual({ notificationsEnabled: false });
    expect(parseDeviceRegistration({ token: 't', platform: 'android', state: 'garbage' }).state).toBeUndefined();
  });
});

describe('a ring report', () => {
  const base = { callId: CALL, token: 'tok', outcome: 'posted' };

  it('a posted ring may be reported bare, or with a reason it is silent', () => {
    expect(parseRingReport(base)).toMatchObject({ callId: CALL, token: 'tok', outcome: 'posted' });
    expect(parseRingReport({ ...base, reason: 'do_not_disturb' }).reason).toBe('do_not_disturb');
  });

  it('a ring that was NOT posted must say why, with one of the known reasons', () => {
    expect(() => parseRingReport({ ...base, outcome: 'not_posted' })).toThrow(/why/);
    expect(parseRingReport({ ...base, outcome: 'not_posted', reason: 'notifications_denied' }).reason).toBe('notifications_denied');
    expect(() => parseRingReport({ ...base, outcome: 'not_posted', reason: 'sleepy' })).toThrow();
  });

  it('refuses a bad call id, a missing token or an unknown outcome', () => {
    expect(() => parseRingReport({ ...base, callId: 'not-a-uuid' })).toThrow();
    expect(() => parseRingReport({ ...base, token: '' })).toThrow();
    expect(() => parseRingReport({ ...base, outcome: 'maybe' })).toThrow();
    expect(() => parseRingReport(null)).toThrow();
  });

  it('carries the app version and the device clock only when they are well formed', () => {
    const r = parseRingReport({ ...base, appVersion: '0.1.0+1', buildSha: 'abc123', deviceAt: '2026-12-10T12:00:00.000Z' });
    expect(r).toMatchObject({ appVersion: '0.1.0+1', buildSha: 'abc123' });
    expect(r.deviceAt).toEqual(new Date('2026-12-10T12:00:00.000Z'));
    const bad = parseRingReport({ ...base, appVersion: '<script>', deviceAt: 'yesterday' });
    expect(bad.appVersion).toBeUndefined();
    expect(bad.deviceAt).toBeUndefined();
  });
});
