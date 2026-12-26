import { isMoneySticker, FAMILY_STICKER_COUNT, TEACHER_STICKER_COUNT, libraryStickerAllowed, stickerRoleOfActorKind, stillIdOf } from '../../../src/communication/stickers/sticker-roles';

/** The ids the owner named as NOT for the teacher, minus 115 ("daily homework"), which the teacher keeps. */
const NOT_FOR_TEACHER = `126 127 128 129 130 131 132 133 135 147 147-f 148 148-b 149 150 151 151-b 152 153 154 155 156 157 158 159 159-b 160 161
162 163 163-b 164 165 166 182 183 184 185 185-f 186 186-f 187 187-b 190 190-f 191 192 193 194 195 196 196-f 197 197-f 198 199 200 201 202 203
203-f 204 204-f 204-b 204-b-f 205 205-f 205-b 205-b-f 206 207 208 208-f 209 209-f 210 210-f 211 211-f 212 212-f 213 213-f 214 215 216 216-f
216-b 216-b-f 217 217-f 218 218-f 219 219-f 220 221 222 223 224 224-f 225 225-f 226 227 228 229 230 232 235 235-f 238 238-f 239 239-f`.split(/\s+/);

describe('sticker roles', () => {
  it('the lists have the sizes the owner gave: 174 for a family (176 minus the two payment ones), 614 - 115 = 499 for a teacher', () => {
    expect(NOT_FOR_TEACHER).toHaveLength(115);
    expect(FAMILY_STICKER_COUNT).toBe(174);
    expect(TEACHER_STICKER_COUNT).toBe(499);
  });

  it('staff may use every sticker, a new one included', () => {
    for (const k of ['1', '126', '115', 'badge-juz-30', 'brand-new', '126-a', null]) expect(libraryStickerAllowed('staff', k)).toBe(true);
  });

  it('a teacher may use all but the 115 "not for the teacher"; 115 (daily homework) is allowed', () => {
    for (const k of NOT_FOR_TEACHER) expect(libraryStickerAllowed('teacher', k)).toBe(false);
    for (const k of ['1', '115', '2', '300', '353', 'badge-juz-30', 'badge-surah-078']) expect(libraryStickerAllowed('teacher', k)).toBe(true);
  });

  it('a parent or student may use only the family list', () => {
    for (const k of ['1', '1-b', '204-b-f', '253-b-f', '316-b', '354']) expect(libraryStickerAllowed('family', k)).toBe(true);
    for (const k of ['115', '126', '2-b', 'badge-juz-30', '18-f']) expect(libraryStickerAllowed('family', k)).toBe(false);
  });

  it('everything about money is for staff only: the two sections, the subscription ones, and 221 / 222 (owner, 2026-12-26)', () => {
    // 149-166 are the "payment reminder" and "thank you after payment" sections; 187 "the subscription is done"; 221 "paid"; 222 "I sent the transfer picture".
    const money = ['149', '150', '151', '151-b', '152', '153', '154', '155', '156', '157', '158', '159', '159-b', '160', '161', '162', '163', '163-b', '164', '165', '166', '187', '187-b', '221', '222'];
    for (const k of money) {
      for (const key of [k, `${k}-a`]) {
        expect(libraryStickerAllowed('staff', key)).toBe(true);
        expect(libraryStickerAllowed('teacher', key)).toBe(false);
        expect(libraryStickerAllowed('family', key)).toBe(false);
      }
    }
  });

  it('isMoneySticker: the money ids and their animated twins, nothing else', () => {
    for (const k of ['149', '166', '187-b', '221', '222', '149-a', '221-a']) expect(isMoneySticker(k)).toBe(true);
    for (const k of ['1', '148', '167', '220', '223', 'brand-new', null, undefined]) expect(isMoneySticker(k)).toBe(false);
  });

  it('an animated twin (same id plus -a) follows its still twin', () => {
    expect(stillIdOf('204-b-f-a')).toBe('204-b-f');
    expect(stillIdOf('1-a')).toBe('1');
    expect(stillIdOf('1')).toBe('1');
    expect(libraryStickerAllowed('family', '1-a')).toBe(true);
    expect(libraryStickerAllowed('family', '126-a')).toBe(false);
    expect(libraryStickerAllowed('teacher', '126-a')).toBe(false);
    expect(libraryStickerAllowed('teacher', '115-a')).toBe(true);
    expect(libraryStickerAllowed('family', '115-a')).toBe(false);
  });

  it('a library sticker in no list (a new one) is for staff only; no key is never allowed to a non-staff account', () => {
    expect(libraryStickerAllowed('teacher', 'brand-new')).toBe(false);
    expect(libraryStickerAllowed('family', 'brand-new')).toBe(false);
    expect(libraryStickerAllowed('teacher', null)).toBe(false);
  });

  it('actor kinds map to roles; the system has none', () => {
    expect(stickerRoleOfActorKind('staff')).toBe('staff');
    expect(stickerRoleOfActorKind('teacher')).toBe('teacher');
    expect(stickerRoleOfActorKind('contact')).toBe('family');
    expect(stickerRoleOfActorKind('system')).toBeNull();
  });
});
