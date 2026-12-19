import { emptyReport, scanInto } from '../../../src/contact-shield/scan';

describe('shield scan', () => {
  it('counts per kind and sender kind, and holds nothing but numbers', () => {
    const r = emptyReport();
    scanInto(r, [
      { body: 'الحصة الساعة 3:30', senderKind: 'contact' },
      { body: 'call 01012345678', senderKind: 'contact' },
      { body: 'wa.me/x', senderKind: 'teacher' },
      { body: 'ابعتلي رقمك', senderKind: 'contact' },
      { body: 'call 01012345678', senderKind: 'staff' },
      { body: null, senderKind: 'contact' },
    ]);
    expect(r.scanned).toBe(5);
    expect(r.wouldHold).toBe(2);
    expect(r.logOnly).toBe(2);
    expect(r.perSenderKind.contact).toEqual({ scanned: 3, wouldHold: 1 });
    expect(r.perFindingKind).toMatchObject({ phone: 2, link: 1, intent: 1 });
    expect(JSON.stringify(r)).not.toMatch(/0101|wa\.me/);
  });
});
