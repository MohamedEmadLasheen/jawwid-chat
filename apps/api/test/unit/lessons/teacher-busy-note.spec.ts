import { TEACHER_BUSY_NOTE, teacherBusyFields } from '../../../src/lessons/trial-times';

describe('the note about a teacher\'s other lesson (owner, 2026-12-17)', () => {
  it('is the owner\'s exact Arabic wording, and says nothing when the teacher is free', () => {
    expect(TEACHER_BUSY_NOTE.ar).toBe('المعلم عنده حصة في نفس الوقت');
    expect(teacherBusyFields(true)).toEqual({ teacherBusy: true, teacherBusyNote: 'المعلم عنده حصة في نفس الوقت' });
    expect(teacherBusyFields(false)).toEqual({ teacherBusy: false, teacherBusyNote: null });
  });
});
