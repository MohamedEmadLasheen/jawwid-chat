import { generatedKey, isGeneratedKey, specFor, supervisorColour, type AvatarSubject } from '../../../src/avatars/avatar-subjects';
import { BRAND, colourForKey } from '../../../src/avatars/palette';

const staff = (over: Partial<Extract<AvatarSubject, { kind: 'staff' }>> = {}): AvatarSubject => ({ kind: 'staff', id: 's1', name: 'سلمى', isOfficialAcademy: false, colourKey: null, ...over });
const group = (over: Partial<Extract<AvatarSubject, { kind: 'conversation' }>> = {}): AvatarSubject => ({ kind: 'conversation', id: 'c1', type: 'family_group', title: null, childName: 'يوسف', supervisorColourKey: 'sky', ...over });
const UUID = /^avatars\/[a-z]+\/[^/]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('generated avatars: which design for whom', () => {
  it('an Operations supervisor wears the star on her palette colour', () => {
    expect(specFor(staff({ colourKey: 'green' }))).toEqual({ design: 'star', colour: colourForKey('green'), name: 'سلمى' });
  });
  it('any other staff member wears the star on Jawwid teal (no colour, or a retired shade)', () => {
    expect(specFor(staff())).toMatchObject({ design: 'star', colour: BRAND.teal });
    expect(specFor(staff({ colourKey: 'red' }))).toMatchObject({ design: 'star', colour: BRAND.teal });
    expect(supervisorColour('peach')).toBe(BRAND.teal);
  });
  it('the official academy account wears the logo', () => {
    expect(specFor(staff({ isOfficialAcademy: true }))).toEqual({ design: 'logo' });
  });
  it('a teacher gets the teacher shamsa, a parent the parent design', () => {
    expect(specFor({ kind: 'teacher', id: 't', name: 'هادي' })).toEqual({ design: 'teacher', name: 'هادي' });
    expect(specFor({ kind: 'contact', id: 'p', name: 'سامي' })).toEqual({ design: 'parent', name: 'سامي' });
  });
  it('a child group shows the child first name on its primary supervisor colour; teal with none', () => {
    expect(specFor(group())).toEqual({ design: 'child', colour: colourForKey('sky'), name: 'يوسف' });
    expect(specFor(group({ supervisorColourKey: null }))).toMatchObject({ colour: BRAND.teal });
  });
  it('a group of several children wears the fixed family emblem on its supervisor colour: no letters, no title, teal with none', () => {
    expect(specFor(group({ childName: null, severalChildren: true, title: 'عائلة' }))).toEqual({ design: 'family', colour: colourForKey('sky') });
    expect(specFor(group({ childName: null, severalChildren: true, supervisorColourKey: null }))).toEqual({ design: 'family', colour: BRAND.teal });
  });
  it('the family emblem does not change when children come or go, or the title changes', () => {
    const k = (s: AvatarSubject) => generatedKey('conversation', s.id, specFor(s));
    expect(k(group({ childName: null, severalChildren: true, title: 'a' }))).toBe(k(group({ childName: null, severalChildren: true, title: 'b' })));
  });
  it('a nameless group wears the logo', () => {
    expect(specFor(group({ childName: null, title: null }))).toEqual({ design: 'logo' });
  });
  it('management, official and internal staff groups wear the logo', () => {
    for (const type of ['official', 'department_room', 'staff_group', 'teacher_supervision']) expect(specFor(group({ type }))).toEqual({ design: 'logo' });
  });
});

describe('generated avatars: regeneration triggers (the key follows the facts)', () => {
  const key = (s: AvatarSubject) => generatedKey(s.kind as 'staff', s.id, specFor(s));

  it('is deterministic and shaped like every avatar key', () => {
    expect(key(staff())).toBe(key(staff()));
    expect(key(staff())).toMatch(UUID);
    expect(isGeneratedKey(key(staff()))).toBe(true);
  });
  it('changes when the display name changes', () => {
    expect(key(staff({ name: 'ريم' }))).not.toBe(key(staff()));
    expect(key(group({ childName: 'ليلى' }))).not.toBe(key(group()));
  });
  it('changes when a group primary supervisor (her colour) changes', () => {
    expect(key(group({ supervisorColourKey: 'purple' }))).not.toBe(key(group()));
  });
  it('changes when a supervisor colour changes: her avatar and all her groups', () => {
    expect(key(staff({ colourKey: 'olive' }))).not.toBe(key(staff({ colourKey: 'slate' })));
    expect(key(group({ supervisorColourKey: 'olive' }))).not.toBe(key(group({ supervisorColourKey: 'slate' })));
  });
  it('does not change for facts that are not drawn', () => {
    expect(key(group({ title: 'another title' }))).toBe(key(group()));
  });
  it('an uploaded key (random v4 uuid) is never taken for a generated one', () => {
    expect(isGeneratedKey('avatars/conversation/c1/7b1f0c52-3d9a-4e6b-8a47-1c2d3e4f5a6b')).toBe(false);
    expect(isGeneratedKey(null)).toBe(false);
  });
});
