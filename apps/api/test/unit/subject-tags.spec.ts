import { subjectPart, type SubjectTags } from '../../src/student-subjects/subject-tags';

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
