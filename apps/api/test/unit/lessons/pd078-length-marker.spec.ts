/**
 * PD-78: the label a lesson report carries when its lesson was merged or extended, the card texts, and who may change a length.
 * Pure: no database.
 */
import { AuthorizationService } from '@platform/authorization.service';
import { renderCardBody } from '../../../src/lessons/lesson-card';
import { lengthMarker, markerLine } from '../../../src/lessons/length-marker';

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 5, 1, h, m));
const lesson = (minutes: number, over: Partial<{ weight: number; originalMinutes: number | null }> = {}) => ({
  weight: 1, originalMinutes: null, startsAt: at(10), endsAt: at(10, minutes), ...over,
});

describe('the marker of a merged lesson', () => {
  it('says "حصة مدموجة: الحصة 5 و6 من 20" with the real numbers', () => {
    const m = lengthMarker(lesson(60, { weight: 2 }), { n: 5, m: 20 })!;
    expect(m).toMatchObject({ kind: 'merged', weight: 2, minutes: 60, numberFrom: 5, numberTo: 6, total: 20 });
    expect(m.labelAr).toBe('حصة مدموجة: الحصة 5 و6 من 20');
    expect(m.labelEn).toBe('Merged lesson: lessons 5 and 6 of 20');
  });
  it('drops "of M" when there is no package, and the numbers when the place is not known yet', () => {
    expect(lengthMarker(lesson(60, { weight: 2 }), { n: 5, m: null })!.labelAr).toBe('حصة مدموجة: الحصة 5 و6');
    expect(lengthMarker(lesson(60, { weight: 2 }))!.labelAr).toBe('حصة مدموجة: حصتان');
  });
});

describe('the marker of an extended lesson', () => {
  it('says "مدة الحصة: 60 دقيقة بدل 30" with the real minutes', () => {
    const m = lengthMarker(lesson(60, { originalMinutes: 30 }))!;
    expect(m).toMatchObject({ kind: 'extended', weight: 1, minutes: 60, originalMinutes: 30 });
    expect(m.labelAr).toBe('مدة الحصة: 60 دقيقة بدل 30');
    expect(m.labelEn).toBe('Lesson length: 60 min instead of 30');
  });
  it('a lesson put back to its original length has no label', () => {
    expect(lengthMarker(lesson(30, { originalMinutes: 30 }))).toBeNull();
  });
});

describe('a normal lesson has no label', () => {
  it('no marker, no line on a report card', () => {
    expect(lengthMarker(lesson(30))).toBeNull();
    const body = renderCardBody('lesson_report', { learnerName: 'Sara', covered: 'Al-Fatiha', rating: 5 }, 'ar');
    expect(body).not.toContain('مدموجة');
    expect(body).not.toContain('مدة الحصة');
  });
});

describe('the report card', () => {
  it('shows the merged label at the top, under the title', () => {
    const marker = lengthMarker(lesson(60, { weight: 2 }), { n: 5, m: 20 });
    const lines = renderCardBody('lesson_report', { learnerName: 'Sara', lessonNumber: 5, lessonTotal: 20, covered: 'x', lengthMarker: marker }, 'ar').split('\n');
    expect(lines[0]).toContain('تقرير حصة Sara');
    expect(lines[1]).toBe('حصة مدموجة: الحصة 5 و6 من 20');
  });
  it('shows the extended label at the top, in English too', () => {
    const marker = lengthMarker(lesson(60, { originalMinutes: 30 }));
    expect(renderCardBody('lesson_report', { learnerName: 'Sara', covered: 'x', lengthMarker: marker }, 'ar').split('\n')[1]).toBe('مدة الحصة: 60 دقيقة بدل 30');
    expect(renderCardBody('lesson_report', { learnerName: 'Sara', covered: 'x', lengthMarker: marker }, 'en').split('\n')[1]).toBe('Lesson length: 60 min instead of 30');
  });
  it('a corrected-to-held report keeps the label', () => {
    const marker = lengthMarker(lesson(60, { weight: 2 }), { n: 1, m: 8 });
    expect(markerLine({ lengthMarker: marker }, true)).toBe('حصة مدموجة: الحصة 1 و2 من 8');
    expect(markerLine({}, true)).toBeNull();
  });
});

describe('the family card for a length change', () => {
  const base = { learnerName: 'Sara', minutes: 60, previousMinutes: 30 };
  it('a merge says it counts as two lessons and the next one was removed (the "حصتين" wording)', () => {
    const body = renderCardBody('lesson_length_changed', { ...base, action: 'merge' }, 'ar');
    expect(body).toContain('دُمجت');
    expect(body).toContain('حصتين من الباقة');
    expect(body).toContain('أُزيلت الحصة التالية');
  });
  it('an extension says it is still one lesson, and for "rest" how many', () => {
    expect(renderCardBody('lesson_length_changed', { ...base, action: 'extend', scope: 'this' }, 'ar')).toContain('حصة واحدة من الباقة');
    expect(renderCardBody('lesson_length_changed', { ...base, action: 'extend', scope: 'rest', lessons: 6 }, 'ar')).toContain('6');
  });
  it('an undo says what came back, and never carries a reason', () => {
    expect(renderCardBody('lesson_length_changed', { ...base, action: 'undo', mergedLessonRestored: true }, 'ar')).toContain('عادت الحصة التالية');
    expect(renderCardBody('lesson_length_changed', { ...base, action: 'undo', minutes: 30, previousMinutes: 60 }, 'ar')).toContain('30');
    expect(renderCardBody('lesson_length_changed', { ...base, action: 'merge', reason: 'secret' }, 'ar')).not.toContain('secret');
  });
});

describe('who may change a lesson\'s length', () => {
  const authz = new AuthorizationService({} as never);
  const staff = { kind: 'staff', actorId: 's', organizationId: 'o', isActive: true, staffRole: 'admin' } as never;
  const teacher = { kind: 'teacher', actorId: 't', organizationId: 'o', isActive: true } as never;
  const parent = { kind: 'contact', actorId: 'c', organizationId: 'o', isActive: true, familyId: 'f', canMessage: true } as never;
  it.each([
    [staff, 'supervisor', true], // the child's supervisor, and their active backup (same standing)
    [staff, 'manager', true], // the managers above them
    [teacher, 'teacher', false],
    [parent, 'family', false],
  ] as const)('%s standing %s -> %s', (actor, standing, allowed) => {
    expect(authz.canRecordLessonAct(actor, standing, 'change_length').allowed).toBe(allowed);
  });
  it('a person who cannot see the lesson gets "not found"', () => {
    expect(authz.canRecordLessonAct({ kind: 'staff', actorId: 's', organizationId: 'o', isActive: true } as never, null, 'change_length').allowed).toBe(false);
  });
});
