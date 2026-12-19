/** An absence card names the lesson's place in the package, like a held lesson's report. */
import { renderCardBody } from '../../../src/lessons/lesson-card';
import { CardKind } from '../../../src/communication/contracts/vocab';

const base = { learnerName: 'Omar' };

describe('lesson absence card', () => {
  it('says "الحصة 5 من 20" when the payload carries the place', () => {
    const body = renderCardBody(CardKind.LESSON_ABSENCE, { ...base, lessonNumber: 5, lessonTotal: 20 }, 'ar');
    expect(body).toContain('الحصة 5 من 20');
  });

  it('says "Lesson 5 of 20" in English', () => {
    expect(renderCardBody(CardKind.LESSON_ABSENCE, { ...base, lessonNumber: 5, lessonTotal: 20 }, 'en')).toContain('Lesson 5 of 20');
  });

  it('no subscription, no number: the card is as before', () => {
    const body = renderCardBody(CardKind.LESSON_ABSENCE, base, 'ar');
    expect(body).not.toContain('الحصة 5');
    expect(body).not.toMatch(/من \d/);
  });
});
