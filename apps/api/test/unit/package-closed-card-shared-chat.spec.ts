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
