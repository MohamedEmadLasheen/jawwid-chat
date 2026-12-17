import { CommError } from '@platform/errors';
import { costPerNewStudent, monthState, outBucket, parseSalaryUsd, totalOf, withResult } from '../../../src/month-result/month-result-rules';

describe('month result rules', () => {
  it('buckets money out: ads by kind, tools by money line, the rest other', () => {
    expect(outBucket('ads', 'meta_ads')).toBe('ads');
    expect(outBucket('expense', 'software')).toBe('tools');
    expect(outBucket('expense', 'hosting_servers')).toBe('tools');
    expect(outBucket('expense', 'office_rent')).toBe('other');
    expect(outBucket('expense', 'bank_fees')).toBe('other');
  });

  it('parses a salaries total in USD: two decimals at most, zero allowed, nothing else', () => {
    expect(parseSalaryUsd('0')).toBe(0n);
    expect(parseSalaryUsd('250.5')).toBe(25050n);
    expect(parseSalaryUsd(12)).toBe(1200n);
    for (const bad of ['', '-1', '1.234', 'abc', '1e3', null, undefined, '9999999999']) {
      expect(() => parseSalaryUsd(bad)).toThrow(CommError);
    }
  });

  it('result is in minus out, salaries included; the total adds the departments', () => {
    const a = withResult({ key: 'sales', nameAr: 'المبيعات', nameEn: 'Sales', moneyInUsd: 1000, adsUsd: 100, toolsUsd: 20, otherUsd: 30, salariesUsd: 50 });
    const b = withResult({ key: 'general', nameAr: 'عام', nameEn: 'General', moneyInUsd: 0, adsUsd: 0, toolsUsd: 0, otherUsd: 0, salariesUsd: 400 });
    expect(a).toMatchObject({ outUsd: 200, resultUsd: 800 });
    expect(b.resultUsd).toBe(-400);
    expect(totalOf([a, b])).toMatchObject({ moneyInUsd: 1000, outUsd: 600, resultUsd: 400, salariesUsd: 450 });
  });

  it('cost per new student divides Sales money out by the count, and is null with no students', () => {
    expect(costPerNewStudent(40050, 3)).toBe(13350);
    expect(costPerNewStudent(100, 3)).toBe(33);
    expect(costPerNewStudent(5000, 0)).toBeNull();
  });

  it('says why there are no figures: no books start date, or a month before it', () => {
    expect(monthState(null, '2026-12')).toBe('books_not_started');
    expect(monthState('2026-12-01', '2026-11')).toBe('before_books_start');
    expect(monthState('2026-12-15', '2026-12')).toBe('ready');
    expect(monthState('2026-12-01', '2027-01')).toBe('ready');
  });
});
