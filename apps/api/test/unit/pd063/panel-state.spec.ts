import { endOf, panelState } from '../../../src/lessons/lesson-panel.service';

const base = { startsAt: new Date('2026-12-01T10:00:00Z'), endsAt: new Date('2026-12-01T10:30:00Z'), now: new Date('2026-12-02T10:00:00Z').getTime(),
  counts: false, defaultCounts: false, decision: null as string | null, owesMakeup: false, makeupBooked: false };

describe('the panel\'s one state per lesson', () => {
  it('a lesson with no outcome is upcoming or waiting for its report', () => {
    expect(panelState({ ...base, outcome: null, startsAt: new Date('2026-12-05T10:00:00Z'), endsAt: new Date('2026-12-05T10:30:00Z') })).toBe('upcoming');
    expect(panelState({ ...base, outcome: null })).toBe('waiting_report');
  });
  it('counted, not counted, returned to the package, owed and made up', () => {
    expect(panelState({ ...base, outcome: 'held', counts: true, defaultCounts: true })).toBe('counted');
    expect(panelState({ ...base, outcome: 'held', counts: false, defaultCounts: true, decision: 'not_counted' })).toBe('returned');
    expect(panelState({ ...base, outcome: 'student_apology', counts: false, owesMakeup: true })).toBe('makeup_owed');
    expect(panelState({ ...base, outcome: 'student_apology', counts: false, makeupBooked: true })).toBe('made_up');
    expect(panelState({ ...base, outcome: 'student_apology', counts: true, defaultCounts: false, decision: 'counted' })).toBe('counted');
    expect(panelState({ ...base, outcome: 'student_apology', counts: false })).toBe('not_counted');
  });
  it('a paused, moved, cancelled or voided lesson is named as that', () => {
    expect(panelState({ ...base, outcome: 'suspended' })).toBe('paused');
    expect(panelState({ ...base, outcome: 'rescheduled' })).toBe('moved');
    expect(panelState({ ...base, outcome: 'voided' })).toBe('voided');
    expect(panelState({ ...base, outcome: 'admin_cancelled' })).toBe('cancelled');
  });
});

describe('a package\'s last day', () => {
  it('is its start plus its months, less a day; open-ended without months', () => {
    expect(endOf('2026-12-10', 3)).toBe('2027-03-09');
    expect(endOf('2026-01-31', 1)).toBe('2026-03-02');
    expect(endOf('2026-12-10', null)).toBeNull();
  });
});
