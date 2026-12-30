import { standingOf } from '../../src/student-subjects/subject-packages';

describe('standingOf (PD-97)', () => {
  it('a subject with no package is "none"', () => {
    expect(standingOf(null, null, false, 0)).toEqual({ included: null, used: null, left: null, state: 'none', extrasLeft: 0 });
  });
  it('counts used and left from the balance', () => {
    expect(standingOf(8, 3, false, 0)).toEqual({ included: 8, used: 5, left: 3, state: 'open', extrasLeft: 0 });
  });
  it('a used-up locked subject is closed; left never goes below zero', () => {
    expect(standingOf(8, -2, true, 1)).toEqual({ included: 8, used: 10, left: 0, state: 'closed', extrasLeft: 1 });
  });
});
