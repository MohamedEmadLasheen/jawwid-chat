import { parseExtraLessons, parseNewSubject, parseSubjectPackage, parseSubjectPatch, parseSubjectTimes, chatFollowsStudentSupervisor, subjectSupervisorSwap, supervisorOfSubject } from '../../src/student-subjects/subject-rules';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const WITH = { lessons: 8, schedule: [{ weekday: 2, time: '16:30' }] };

describe('student-subjects request rules (PD-97)', () => {
  it('case A: another teacher gets its own chat', () => {
    expect(parseNewSubject({ courseId: A, teacherId: B, ...WITH }, C)).toEqual({
      courseId: A, teacherId: B, supervisorId: null, sameChat: false,
      package: { lessons: 8, planMonths: null, startsOn: null, note: null },
      times: { schedule: [{ weekday: 2, time: '16:30' }], durationMinutes: 30 },
    });
  });
  it('case B: sameChat only with the student\'s own teacher', () => {
    expect(parseNewSubject({ courseId: A, teacherId: C, sameChat: true, ...WITH }, C).sameChat).toBe(true);
    expect(() => parseNewSubject({ courseId: A, teacherId: B, sameChat: true, ...WITH }, C)).toThrow(/sameChat/);
    expect(() => parseNewSubject({ courseId: A, teacherId: C, sameChat: true, ...WITH }, null)).toThrow(/sameChat/);
  });
  it('refuses bad ids and a non-boolean sameChat', () => {
    expect(() => parseNewSubject({ courseId: 'x', teacherId: B, ...WITH }, C)).toThrow(/courseId/);
    expect(() => parseNewSubject({ courseId: A, teacherId: B, sameChat: 'yes', ...WITH }, C)).toThrow(/sameChat/);
  });
  it('PD-102: a subject is never added without its package and at least one weekly time', () => {
    expect(() => parseNewSubject({ courseId: A, teacherId: B, lessons: 8 }, C)).toThrow(/at least one weekly lesson time/);
    expect(() => parseNewSubject({ courseId: A, teacherId: B, lessons: 8, schedule: [] }, C)).toThrow(/at least one weekly lesson time/);
    expect(() => parseNewSubject({ courseId: A, teacherId: B, schedule: WITH.schedule }, C)).toThrow(/lessons/);
  });
  it('PD-102: weekly times are validated like the registration\'s; the lesson length defaults to 30 minutes', () => {
    expect(parseSubjectTimes({}, false)).toBeNull();
    expect(() => parseSubjectTimes({}, true)).toThrow(/at least one/);
    expect(() => parseSubjectTimes({ schedule: [{ weekday: 8, time: '16:30' }] }, true)).toThrow(/weekday/);
    expect(() => parseSubjectTimes({ schedule: [{ weekday: 1, time: '16:31' }] }, true)).toThrow(/time/);
    expect(() => parseSubjectTimes({ schedule: [{ weekday: 1, time: '16:30' }, { weekday: 1, time: '16:30' }] }, true)).toThrow(/twice/);
    expect(() => parseSubjectTimes({ schedule: [{ weekday: 1, time: '16:30' }], durationMinutes: 5 }, true)).toThrow(/durationMinutes/);
    expect(parseSubjectTimes({ schedule: [{ weekday: 3, time: '10:00' }, { weekday: 1, time: '09:00' }], durationMinutes: 45 }, true)).toEqual({
      schedule: [{ weekday: 1, time: '09:00' }, { weekday: 3, time: '10:00' }], durationMinutes: 45,
    });
  });
  it('patch: needs something; null supervisor is allowed (back to the student\'s)', () => {
    expect(() => parseSubjectPatch({})).toThrow(/nothing to change/);
    expect(parseSubjectPatch({ supervisorId: null })).toEqual({ supervisorId: null });
    expect(parseSubjectPatch({ teacherId: B, supervisorId: C })).toEqual({ teacherId: B, supervisorId: C });
  });
  it('package: lessons 1..1000, plan months from the vocabulary', () => {
    expect(parseSubjectPackage({ lessons: 8 })).toEqual({ lessons: 8, planMonths: null, startsOn: null, note: null });
    expect(parseSubjectPackage({ lessons: 12, planMonths: 3, note: ' x ' }).note).toBe('x');
    expect(() => parseSubjectPackage({ lessons: 0 })).toThrow(/lessons/);
    expect(() => parseSubjectPackage({ lessons: 5, planMonths: 5 })).toThrow(/planMonths/);
  });
  it('extra lessons: 1..100 and a reason', () => {
    expect(parseExtraLessons({ lessons: 2, reason: 'sick' })).toEqual({ lessons: 2, reason: 'sick' });
    expect(() => parseExtraLessons({ lessons: 101, reason: 'x' })).toThrow(/lessons/);
    expect(() => parseExtraLessons({ lessons: 1 })).toThrow(/reason/);
  });
  it('rule 2: a subject\'s own supervisor wins, else the student\'s', () => {
    expect(supervisorOfSubject(A, B)).toBe(A);
    expect(supervisorOfSubject(null, B)).toBe(B);
    expect(supervisorOfSubject(null, null)).toBeNull();
  });
  it('rule 2 on the student\'s supervisor change: only a subject chat with its own supervisor stays', () => {
    const own = new Set([A]);
    expect(chatFollowsStudentSupervisor(null, own)).toBe(true);
    expect(chatFollowsStudentSupervisor(B, own)).toBe(true);
    expect(chatFollowsStudentSupervisor(A, own)).toBe(false);
    expect(chatFollowsStudentSupervisor(null, new Set())).toBe(true);
  });
  it('a subject supervisor patch: who leaves the chat and who sits there', () => {
    expect(subjectSupervisorSwap(null, undefined, C)).toBeNull();
    expect(subjectSupervisorSwap(A, B, C)).toEqual({ from: A, to: B });
    expect(subjectSupervisorSwap(null, A, C)).toEqual({ from: C, to: A });
    expect(subjectSupervisorSwap(A, null, C)).toEqual({ from: A, to: C });
    expect(subjectSupervisorSwap(C, C, C)).toBeNull();
    expect(subjectSupervisorSwap(A, null, null)).toBeNull();
    expect(subjectSupervisorSwap(null, A, null)).toEqual({ from: null, to: A });
  });
});
