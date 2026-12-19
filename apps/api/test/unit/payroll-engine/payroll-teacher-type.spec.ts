import { parseTeacherSubject, teacherTypeOf } from '../../../src/payroll-engine/payroll-rules';

describe('teacherTypeOf (PD-85): the Teachers list is split by the engine\'s own terms', () => {
  it('hourly terms are hourly whatever the working time', () => {
    expect(teacherTypeOf('hourly', null)).toBe('hourly');
    expect(teacherTypeOf('hourly', 'full')).toBe('hourly');
  });
  it('fixed monthly terms follow the working time', () => {
    expect(teacherTypeOf('shift', 'part')).toBe('part');
    expect(teacherTypeOf('shift', 'full')).toBe('full');
  });
  it('fixed monthly terms without a working time, or no terms at all, need setting up', () => {
    expect(teacherTypeOf('shift', null)).toBe('setup');
    expect(teacherTypeOf(null, 'full')).toBe('setup');
    expect(teacherTypeOf(undefined, null)).toBe('setup');
  });
});

describe('parseTeacherSubject', () => {
  it.each(['quran', 'arabic', 'math', 'english', 'science', 'other'])('accepts %s', (s) => expect(parseTeacherSubject(s)).toBe(s));
  it('null and empty clear it', () => {
    expect(parseTeacherSubject(null)).toBeNull();
    expect(parseTeacherSubject('')).toBeNull();
  });
  it.each(['History', 5, 'قرآن', undefined])('refuses %p', (v) => expect(() => parseTeacherSubject(v)).toThrow());
});
