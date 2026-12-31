import { chatSubjectTag, subjectPart, type SubjectTags } from '../../src/student-subjects/subject-tags';

const tags: SubjectTags = {
  primary: new Map([['l1', { id: null, name: 'Quran' }]]),
  added: new Map([['s1', { id: 's1', name: 'Arabic' }]]),
};

describe('subjectPart (PD-97)', () => {
  it('adds nothing for a student with no added subject', () => {
    expect(subjectPart(tags, 'other', null)).toEqual({});
    expect(subjectPart(tags, null, null)).toEqual({});
  });
  it('names the primary subject for a student that has added ones', () => {
    expect(subjectPart(tags, 'l1', null)).toEqual({ subject: { id: null, name: 'Quran' } });
  });
  it('names an added subject', () => {
    expect(subjectPart(tags, 'l1', 's1')).toEqual({ subject: { id: 's1', name: 'Arabic' } });
  });
  it('adds nothing for an unknown subject id', () => {
    expect(subjectPart(tags, 'l1', 'zz')).toEqual({});
  });
});

describe('chatSubjectTag (PD-97 chat list)', () => {
  const chat = (over: object) => ({ id: 'c1', type: 'student_group', learnerId: 'l1', subjectId: null, ...over });
  it('names the PRIMARY subject chat of a student with added subjects', () => {
    expect(chatSubjectTag(tags, chat({}))).toEqual({ id: null, name: 'Quran' });
  });
  it('names an added subject chat', () => {
    expect(chatSubjectTag(tags, chat({ subjectId: 's1' }))).toEqual({ id: 's1', name: 'Arabic' });
  });
  it('lists the subjects that share the primary chat', () => {
    expect(chatSubjectTag(tags, chat({}), ['Maths'])).toEqual({ id: null, name: 'Quran · Maths' });
  });
  it('adds nothing for a one-subject student or a non-student chat', () => {
    expect(chatSubjectTag(tags, chat({ learnerId: 'other' }))).toBeNull();
    expect(chatSubjectTag(tags, chat({ type: 'direct' }))).toBeNull();
  });
});
