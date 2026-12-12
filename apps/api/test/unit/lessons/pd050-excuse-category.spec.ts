/**
 * PD-50 (the owner, 2026-10-29: "Parents see a category"): an excuse carries a
 * fixed reason category the family reads; the free-text reason stays with staff
 * and the lesson's teacher (PD-15). The pure parts, plus the make-up refreshes.
 */
import { renderCardBody } from '../../../src/lessons/lesson-card';
import { LessonService, categoryAfterCorrection, reasonCodeField, excuseCategoryFor, excuseOnCard } from '../../../src/lessons/lesson.service';

const base = { lessonId: 'l1', learnerName: 'Omar', teacherName: 'T', startsAt: '2026-11-02T15:00:00.000Z' };

const travel = { code: 'travel', labelAr: 'سفر', labelEn: 'Travel', requiresText: false };
const illness = { code: 'illness', labelAr: 'مرض', labelEn: 'Illness', requiresText: false };
const label = (r: typeof travel) => ({ reasonCategory: r.code, reasonLabelAr: r.labelAr, reasonLabelEn: r.labelEn });

describe('who reads the category (department head review of #298)', () => {
  it('a family reads its own excuse\'s category, never a teacher\'s; staff and the teacher read both', () => {
    const student = { outcome: 'student_apology', excuseCategory: 'travel' };
    const teacher = { outcome: 'teacher_apology', excuseCategory: 'illness' };
    expect(excuseCategoryFor('family', student)).toBe('travel');
    expect(excuseCategoryFor('family', teacher)).toBeNull();
    for (const s of ['teacher', 'supervisor', 'manager'] as const) {
      expect(excuseCategoryFor(s, teacher)).toBe('illness');
      expect(excuseCategoryFor(s, student)).toBe('travel');
    }
  });
});

describe('categoryAfterCorrection', () => {
  it('keeps the category only while the same party stays excused', () => {
    expect(categoryAfterCorrection('student_apology', 'student_apology', 'exams')).toBe('exams');
    expect(categoryAfterCorrection('teacher_apology', 'teacher_apology', 'illness')).toBe('illness');
    // The other party: one party's reason is never passed off as the other's.
    expect(categoryAfterCorrection('teacher_apology', 'student_apology', 'illness')).toBeNull();
    expect(categoryAfterCorrection('student_apology', 'teacher_apology', 'travel')).toBeNull();
    // Away from an excuse.
    expect(categoryAfterCorrection('student_apology', 'held', 'travel')).toBeNull();
    expect(categoryAfterCorrection('student_apology', 'voided', 'travel')).toBeNull();
  });
});

describe('reasonCodeField', () => {
  it('takes a code (either name), treats absence as none; which codes exist is the table\'s, not a list here', () => {
    expect(reasonCodeField({ reasonCategory: 'travel' })).toBe('travel');
    expect(reasonCodeField({ reasonCode: 'travel' })).toBe('travel');
    expect(reasonCodeField({})).toBeNull();
    expect(reasonCodeField({ reasonCategory: '' })).toBeNull();
    expect(() => reasonCodeField({ reasonCategory: 3 })).toThrow(/reasonCategory/);
  });
});

describe('excuseOnCard', () => {
  it('a category keeps everyone\'s words off the card; without one, only the family\'s own words show', () => {
    expect(excuseOnCard(illness, 'the child has a fever')).toEqual(label(illness));
    expect(excuseOnCard(null, 'travelling')).toEqual({ reason: 'travelling' });
    expect(excuseOnCard(null, null)).toEqual({});
  });
});

describe('the plain-text body', () => {
  it('names the reason on every excuse card, in both languages, from the words the card carries', () => {
    expect(renderCardBody('lesson_apology', { ...base, timing: 'before_start', ...label(travel) }, 'en')).toContain('Reason: Travel');
    expect(renderCardBody('lesson_apology', { ...base, timing: 'after_start', ...label({ code: 'exams', labelAr: 'امتحانات', labelEn: 'Exams', requiresText: false }) }, 'ar')).toContain('السبب: امتحانات');
    expect(renderCardBody('lesson_late_apology', { ...base, ...label({ code: 'emergency', labelAr: 'ظرف طارئ', labelEn: 'An emergency', requiresText: false }) }, 'ar')).toContain('ظرف طارئ');
    expect(renderCardBody('lesson_ruling', { ...base, decision: 'excused', ...label({ code: 'other', labelAr: 'أخرى', labelEn: 'Other', requiresText: true }) }, 'en')).toContain('Reason: Other');
    expect(renderCardBody('lesson_ruling', { ...base, decision: 'teacher_credited', ...label(illness) }, 'en')).not.toContain('Reason');
  });

  it('a teacher apology never names a category to the family, even if a payload carried one', () => {
    expect(renderCardBody('lesson_teacher_apology', { ...base, ...label(illness) }, 'en')).not.toContain('Illness');
    expect(renderCardBody('lesson_teacher_apology', { ...base, ...label(illness) }, 'ar')).not.toContain('مرض');
  });

  it('a card without a reason reads exactly as before, and a bare code is never shown', () => {
    expect(renderCardBody('lesson_teacher_apology', base, 'en')).not.toContain('Reason');
    expect(renderCardBody('lesson_apology', { ...base, timing: 'before_start', reasonCategory: 'travel' }, 'en')).not.toContain('travel');
  });
});

describe('a make-up that changes refreshes the card that owed it', () => {
  // PD-70: closing a lesson settles any apology request still waiting on it; here none waits.
  const tx = { apologyRequest: { findMany: jest.fn().mockResolvedValue([]) } };
  function service() {
    const svc = Object.create(LessonService.prototype) as LessonService;
    const enqueue = jest.fn().mockResolvedValue(undefined);
    const announce = jest.fn().mockResolvedValue(undefined);
    Object.assign(svc as object, { outbox: { enqueue }, announceOwedCard: announce });
    return { svc, enqueue, announce };
  }
  const lesson = (kind: string, makeupFor: string | null) => ({
    id: 'm1', learnerId: 'k', teacherId: 't', kind, makeupFor, outcome: 'admin_cancelled',
    startsAt: new Date('2026-11-04T16:00:00Z'), endsAt: new Date('2026-11-04T16:30:00Z'),
  });

  it('when a make-up is closed (cancelled, voided, excused, corrected)', async () => {
    const { svc, announce, enqueue } = service();
    await svc.emitClosed(tx as never, lesson('makeup', 'l1') as never, false);
    expect(announce).toHaveBeenCalledWith(tx, 'l1');
    expect(enqueue).toHaveBeenCalledWith(tx, 'lesson.closed', expect.objectContaining({ lessonId: 'm1' }));
  });

  it('never for a regular lesson', async () => {
    const { svc, announce } = service();
    await svc.emitClosed(tx as never, lesson('regular', null) as never, false);
    expect(announce).not.toHaveBeenCalled();
  });

  it('the announcement carries the card\'s seq, so a client re-reads that one message', async () => {
    const svc = Object.create(LessonService.prototype) as LessonService;
    const enqueue = jest.fn().mockResolvedValue(undefined);
    Object.assign(svc as object, { outbox: { enqueue } });
    const findMany = jest.fn().mockResolvedValue([
      { messageId: 'x', kind: 'lesson_apology', payload: base, message: { conversationId: 'c1', visibility: 'customer', seq: BigInt(42) } },
    ]);
    await svc.announceOwedCard({ messageCard: { findMany } } as never, 'l1');
    expect(enqueue.mock.calls[0][2]).toMatchObject({ conversationId: 'c1', messageId: 'x', seq: '42' });
  });
});
