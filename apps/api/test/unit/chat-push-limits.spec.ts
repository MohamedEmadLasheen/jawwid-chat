import { chatPushLimits } from '../../src/communication/notifications/chat-push-policy';

const cfg = { windowSeconds: 60, capPerHour: 6, promptWindowSeconds: 5, promptCapPerHour: 0 };

describe('chatPushLimits (owner, 2026-12-12: a person-to-person chat notifies promptly)', () => {
  it.each(['direct', 'student_group', 'family_group', 'official'])('%s: 5 seconds of grouping, no hourly cap', (type) => {
    expect(chatPushLimits(type, cfg)).toEqual({ windowMs: 5_000, capPerHour: 0 });
  });

  it.each(['class_group', 'teacher_supervision', 'trial_group', 'department_room'])('%s keeps the PD-34 window and cap', (type) => {
    expect(chatPushLimits(type, cfg)).toEqual({ windowMs: 60_000, capPerHour: 6 });
  });

  it('an unknown type is not promoted: it keeps the generic limits', () => {
    expect(chatPushLimits('something_new', cfg)).toEqual({ windowMs: 60_000, capPerHour: 6 });
  });
});
