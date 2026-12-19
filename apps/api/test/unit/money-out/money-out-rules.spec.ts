import { ADS_PLATFORMS, isExpenseLine, monthBounds, parsePlatform, sniffReceipt } from '../../../src/money-out/money-out-rules';

describe('PD-75 phase 4: the rules of the expenses screens', () => {
  it('only plain expense lines are expenses: never pay, advances, system lines or ads lines', () => {
    for (const k of ['software', 'hosting_servers', 'office_rent', 'bank_fees', 'other_expenses', 'a_custom_line']) expect(isExpenseLine(k, 'expense')).toBe(true);
    for (const k of ['teacher_salaries', 'sales_commission', 'supervisors_bonus', 'grants_kpi', 'advances', 'refunds', 'stripe_fees', 'fx_differences', 'cash_bank', 'meta_ads', 'snapchat_ads', 'other_ads']) {
      expect([k, isExpenseLine(k, 'expense')]).toEqual([k, false]);
    }
    expect(isExpenseLine('software', 'income')).toBe(false);
  });

  it('knows its five ad platforms, each with its own money line', () => {
    expect(ADS_PLATFORMS.map((p) => [p.key, p.accountKey])).toEqual([
      ['meta', 'meta_ads'], ['google', 'google_ads'], ['tiktok', 'tiktok_ads'], ['snapchat', 'snapchat_ads'], ['other', 'other_ads'],
    ]);
    expect(parsePlatform('tiktok').accountKey).toBe('tiktok_ads');
    expect(() => parsePlatform('myspace')).toThrow();
    expect(() => parsePlatform(undefined)).toThrow();
  });

  it('judges a receipt by its bytes, not by what the client says: pdf, jpeg and png only', () => {
    expect(sniffReceipt(Buffer.from('%PDF-1.7 ...'))).toBe('application/pdf');
    expect(sniffReceipt(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('image/jpeg');
    expect(sniffReceipt(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(sniffReceipt(Buffer.from('<html><script>'))).toBeNull();
    expect(sniffReceipt(Buffer.from('GIF89a'))).toBeNull();
    expect(sniffReceipt(Buffer.alloc(0))).toBeNull();
  });

  it('gives a month\'s first and last day, leap years included', () => {
    expect(monthBounds('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthBounds('2027-02')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });
});
