import { renderCardBody } from '../../src/lessons/lesson-card';
import { CardKind } from '../../src/communication/contracts/vocab';

// PD-97 case B: a finished subject of a chat that still holds an open subject must not say the chat is read-only.
describe('PACKAGE_CLOSED card text', () => {
  it('keeps the old wording when the chat itself closes', () => {
    expect(renderCardBody(CardKind.PACKAGE_CLOSED, { learnerName: 'Adam' }, 'ar')).toContain('للقراءة فقط');
    expect(renderCardBody(CardKind.PACKAGE_CLOSED, { learnerName: 'Adam' }, 'en')).toContain('not write');
  });
  it('says the chat stays open when only one subject of a shared chat finished', () => {
    const ar = renderCardBody(CardKind.PACKAGE_CLOSED, { learnerName: 'Adam · Maths', chatStaysOpen: true }, 'ar');
    expect(ar).toContain('تبقى المحادثة مفتوحة');
    expect(ar).not.toContain('للقراءة فقط');
    const en = renderCardBody(CardKind.PACKAGE_CLOSED, { learnerName: 'Adam · Maths', chatStaysOpen: true }, 'en');
    expect(en).toContain('stays open');
    expect(en).not.toContain('not write');
  });
});

import { stoppedPushLearner } from '../../src/platform/package-lock-notice';

// The teacher's push "{learner} متوقف لحين التجديد": it must not say the whole student is stopped when only one subject of a
// still-open shared chat finished.
describe('stoppedPushLearner (teacher push, PD-97)', () => {
  it('names only the stopped subject when the chat stays open, in both languages', () => {
    expect(stoppedPushLearner('Adam · Maths', 'Maths', true, 'ar')).toBe('Adam (حصص Maths فقط)');
    expect(stoppedPushLearner('Adam · Maths', 'Maths', true, 'en')).toBe('Adam (Maths lessons only)');
    expect(stoppedPushLearner('Adam', 'Maths', true, 'en')).toBe('Adam (Maths lessons only)');
  });
  it('leaves the name exactly as it was when the group really locks, or the student has one subject', () => {
    expect(stoppedPushLearner('Adam · Maths', 'Maths', false, 'ar')).toBe('Adam · Maths');
    expect(stoppedPushLearner('Adam', null, false, 'en')).toBe('Adam');
    expect(stoppedPushLearner('Adam', null, true, 'en')).toBe('Adam');
  });
});
