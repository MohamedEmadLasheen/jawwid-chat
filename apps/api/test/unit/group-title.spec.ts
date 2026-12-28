import { groupTitle } from '../../src/lessons/group-title';

describe('groupTitle (the name a block and an old app show)', () => {
  it('says the name and the number of students in Arabic', () => {
    expect(groupTitle('فقه', 6)).toBe('فقه، 6 طلاب');
    expect(groupTitle('سيرة', 1)).toBe('سيرة، طالب واحد');
    expect(groupTitle('سيرة', 2)).toBe('سيرة، طالبان');
    expect(groupTitle('فقه', 12)).toBe('فقه، 12 طالبًا');
  });
});
