import { detect } from '../../../src/contact-shield/detector/detector';
import { ActorKind } from '../../../src/communication/contracts/vocab';
import { SEEDED_ALLOWLIST } from '../../../src/contact-shield/contact-shield.config';

const ZW = '\u200B';
const keycap = (d: string) => `${d}\uFE0F\u20E3`;
const fullwidth = (s: string) => s.replace(/\d/g, (d) => String.fromCharCode(0xff10 + Number(d)));

// The lesson link is a setting, never in code: tests use a made-up one.
const LESSON = 'https://zoom.us/j/555000111?pwd=test';
const allowlist = { ...SEEDED_ALLOWLIST, links: [LESSON] };

const as = (kind: string, body: string, extra: Partial<Parameters<typeof detect>[0]> = {}) =>
  detect({ body, senderKind: kind, allowlist, ...extra });
const parent = (body: string, extra = {}) => as(ActorKind.CONTACT, body, extra);
const teacher = (body: string) => as(ActorKind.TEACHER, body);
const staff = (body: string) => as(ActorKind.STAFF, body);

const MUST_HOLD: Array<[string, string]> = [
  ['01012345678', '01012345678'],
  ['arabic-indic digits', '٠١٠١٢٣٤٥٦٧٨'],
  ['persian digits', '۰۱۰۱۲۳۴۵۶۷۸'],
  ['spaces', '010 1234 5678'],
  ['dashes', '010-1234-5678'],
  ['dots', '0.1.0.1.2.3.4.5.6.7.8'],
  ['newlines', '010\n1234\n5678'],
  ['keycap emoji', ['0', '1', '0', '1', '2', '3', '4', '5', '6', '7', '8'].map(keycap).join('')],
  ['zero-width separated', '0' + ZW + '1' + ZW + '0' + ZW + '1' + ZW + '2' + ZW + '3' + ZW + '4' + ZW + '5' + ZW + '6' + ZW + '7' + ZW + '8'],
  ['fullwidth', fullwidth('01012345678')],
  ['+20', '+20 101 234 5678'],
  ['0020', '00201012345678'],
  ['20 prefix', '201012345678'],
  ['uae intl', '+971 50 123 4567'],
  ['uae national', '0501234567'],
  ['ksa intl', '+966 55 123 4567'],
  ['arabic words', 'صفر واحد صفر واحد اتنين تلاتة اربعة خمسة ستة سبعة تمانية'],
  ['arabic-letter english', 'زيرو وان زيرو وان تو ثري فور فايف سكس سفن ايت'],
  ['english words', 'zero one zero one two three four five six seven eight'],
  ['mixed digits and words', '010 واحد اتنين 3 4 خمسة 678'],
  ['O for zero', 'O1O12345678'],
  ['email', 'ahmed.ali@gmail.com'],
  ['email at dot', 'ahmed at gmail dot com'],
  ['email [at] [.]', 'ahmed[at]hotmail[.]com'],
  ['email spaced letters', 'a h m e d @ g m a i l . c o m'],
  ['email arabic', 'احمد ات جيميل دوت كوم'],
  ['wa.me', 'wa.me/201012345678'],
  ['t.me', 't.me/ahmed_q'],
  ['instagram link', 'instagram.com/ahmed.quran'],
  ['arabic app + handle', 'ضيفني على الانستا @ahmed.quran'],
  ['snap handle', 'snap: ahmed_q'],
  ['zoom', 'https://zoom.us/j/123456789'],
  ['other link', 'شوف https://example.org/page'],
  ['bare domain', 'زور موقعنا example.com'],
];

// Numbers written without the leading 0, and bare runs of 9 to 13 digits.
const BARE_MUST_HOLD: Array<[string, string]> = [
  ['bare Egyptian mobile', '1012345678'],
  ['bare Egyptian mobile (015)', '1512345678'],
  ['bare Egyptian, spaces', '10 1234 5678'],
  ['bare Egyptian, dashes', '10-1234-5678'],
  ['bare Egyptian, dots', '10.1234.5678'],
  ['bare Egyptian, Arabic-Indic', '١٠١٢٣٤٥٦٧٨'],
  ['bare Gulf mobile', '501234567'],
  ['bare Gulf, spaces', '50 123 4567'],
  ['bare Gulf, dashes', '50-123-4567'],
  ['bare Gulf, Arabic-Indic', '٥٠١٢٣٤٥٦٧'],
  ['bare 10 digits (the production report)', '5067576567'],
  ['bare 10 digits, split', '506 757 6567'],
  ['bare 10 digits, Arabic-Indic', '٥٠٦٧٥٧٦٥٦٧'],
  ['bare 9 digits', '123456780'],
  ['bare 11 digits', '23456789012'],
  ['bare 12 digits (UK without +)', '447123456789'],
  ['bare 12 digits, spaces', '4471 2345 6789'],
  ['bare 12 digits, dashes', '44-7123-456-789'],
  ['bare 13 digits', '4471234567890'],
  ['bare 13 digits, split', '447 123 456 7890'],
  ['bare 12 digits in a sentence', 'كلمني على 447123456789 بعد الحصة'],
  ['in a sentence', 'كلمني على 5067576567 بعد الحصة'],
];

const MUST_NOT_HOLD: string[] = [
  'آيات 2:255-257 و 3:190',
  'البقرة 2:255 وآل عمران 3:190 والنساء 4:12',
  'المبلغ 1,234,567,890',
  'الاشتراك 1500 جنيه و 12500 جنيه',
  'AED 12,500,000',
  'يوم 16.12.2026',
  'يوم ١٦/١٢/٢٠٢٦',
  '2026-12-16 الساعة 15:30',
  '12345678',
  '1234567',
  '12345678901234',
  'المبلغ 1,234,567,890,123',
  'رقم الصفحة 604 و 605 و 606',

  'احفظ سورة البقرة من آية 255 لحد 286',
  'صفحة 604',
  'الجزء 30',
  '2:255',
  'البقرة ٢٥٥',
  'الحصة الساعة 3:30 العصر',
  'الاثنين والتلات 15:30 و 16:30',
  'الاشتراك 500 درهم',
  'AED 1,500',
  '$45',
  'يوم 16/12/2026',
  '2026-12-16',
  'عمره 7 سنين وعنده 3 اخوات',
  'حفظ 20 آية في 5 حصص',
  'آيات 1-7 من الفاتحة',
  'الواجب صفحة 23 و 24 و 25',
  '1 2 3 4 5 6 7 8 9 10',
  '0 1 2 3 4 5 6 7 8 9 10',
  '01 02 03 04 05 06 07 08 09 10',
  'يوم 05/12/2026 15 حصة',
  'الحصة يوم الاثنين الساعة 5 والتلات الساعة 4',
  'ان شاء الله نبدأ بكرة ونراجع صفحة 12 وصفحة 13',
  'جزاك الله خيرا',
  'ok :) 👍',
];

describe('contact shield detector', () => {
  describe.each(MUST_HOLD)('must hold: %s', (_name, body) => {
    it('a parent is held', () => {
      const r = parent(body);
      expect(r.verdict).toBe('hold');
      expect(r.findings.length).toBeGreaterThan(0);
    });
    it('a teacher is held', () => expect(teacher(body).verdict).toBe('hold'));
    it('staff is never held but it is logged', () => {
      const r = staff(body);
      expect(r.verdict).toBe('log');
      expect(r.findings.length).toBeGreaterThan(0);
    });
  });

  describe('bare numbers (no leading 0) and bare 9-13 digit runs', () => {
    for (const [name, body] of BARE_MUST_HOLD) {
      it(`${name} is held for a parent and a teacher, only logged for staff`, () => {
        expect(parent(body).verdict).toBe('hold');
        expect(teacher(body).verdict).toBe('hold');
        expect(staff(body).findings.length).toBeGreaterThan(0);
        expect(staff(body).verdict).not.toBe('hold');
      });
    }
    it('a bare number hashes the same as its national form', () => {
      expect(parent('1012345678').canon).toEqual(parent('01012345678').canon);
      expect(parent('501234567').canon).toEqual(parent('0501234567').canon);
    });
    it('the allowlisted number is still allowed written bare', () => {
      expect(parent('563036730').verdict).not.toBe('hold');
    });
  });

  describe('must not hold', () => {
    it.each(MUST_NOT_HOLD)('%s', (body) => {
      expect(parent(body).verdict).toBe('allow');
      expect(teacher(body).verdict).toBe('allow');
    });
    it('an @member mention is not a handle', () => {
      const body = 'كلم @ahmed على الواتس';
      const at = body.indexOf('@ahmed');
      expect(parent(body, { mentionRanges: [{ start: at, length: 6 }] }).verdict).not.toBe('hold');
      expect(parent('@member شكرا').verdict).toBe('allow');
    });
    it('the three allowlisted contacts, in any formatting', () => {
      for (const body of ['Jawwidacademy@gmail.com', 'info@jawwid.com', 'INFO@JAWWID.COM', '+971 56 303 6730', '0563036730', '00971563036730', '056-303-6730', '+971563036730']) {
        expect(parent(body).verdict).toBe('allow');
      }
    });
    it('the org lesson link from anyone, even re-sent', () => {
      for (const kind of [ActorKind.CONTACT, ActorKind.TEACHER]) {
        expect(as(kind, LESSON).verdict).toBe('allow');
        expect(as(kind, 'zoom.us/j/555000111?pwd=test').verdict).toBe('allow');
        expect(as(kind, `الحصة: ${LESSON}`).verdict).toBe('allow');
      }
    });
    it('a longer id or another meeting is not the lesson link', () => {
      expect(parent('https://zoom.us/j/5550001119').verdict).toBe('hold');
      expect(parent('https://zoom.us/j/999').verdict).toBe('hold');
    });
    it('another number is held next to an allowlisted one', () => {
      expect(parent('0563036730 و 01012345678').verdict).toBe('hold');
    });
  });

  describe('log only (intent, no number)', () => {
    it.each(['ابعتلي رقمك', 'رقمك كام', 'كلمني واتس', 'send me your number'])('%s', (body) => {
      const r = parent(body);
      expect(r.verdict).toBe('log');
      expect(r.findings.every((f) => f.kind === 'intent')).toBe(true);
    });
  });

  describe('a number split across messages', () => {
    const msgs = (...bodies: string[]) => bodies.map((body, i) => ({ id: `m${i + 1}`, body }));
    it('"010" / "1234" / "5678" in 3 messages: the third is held and names the earlier two', () => {
      const r = parent('5678', { history: msgs('010', '1234') });
      expect(r.verdict).toBe('hold');
      expect(r.fragmentIds).toEqual(['m1', 'm2']);
      expect(r.findings[0].kind).toBe('phone_split');
    });
    it('the first two fragments alone are not held', () => {
      expect(parent('1234', { history: msgs('010') }).verdict).toBe('allow');
      expect(parent('010').verdict).toBe('allow');
    });
    it('ordinary messages in between break the chain', () => {
      expect(parent('5678', { history: msgs('010', 'تمام يا استاذ', '1234') }).verdict).toBe('allow');
    });
    it('a counting sequence across messages is not a number', () => {
      expect(parent('3', { history: msgs('0', '1', '2') }).verdict).toBe('allow');
    });
    it('a message with words is not a fragment', () => {
      expect(parent('صفحة 5678', { history: msgs('010', '1234') }).verdict).toBe('allow');
    });
  });

  describe('findings', () => {
    it('point at the original text', () => {
      const body = 'كلمني على 010 1234 5678 بكرة';
      const r = parent(body);
      const f = r.findings.find((x) => x.kind === 'phone')!;
      expect(body.slice(f.start, f.end)).toBe('010 1234 5678');
    });
    it('hand back canonical values only through canon (for the HMAC), the same for any formatting', () => {
      const a = parent('+20 101 234 5678').canon;
      const b = parent('٠١٠١٢٣٤٥٦٧٨').canon;
      expect(a).toEqual(b);
      expect(a[0].kind).toBe('phone');
    });
    it('does not break on empty or missing text', () => {
      expect(detect({ body: null, senderKind: ActorKind.CONTACT }).verdict).toBe('allow');
      expect(detect({ body: '', senderKind: ActorKind.CONTACT }).verdict).toBe('allow');
    });
  });

  describe('speed', () => {
    it('a long (650 characters) message takes under 5 ms (best of 50: the CPU cost, not the machine load)', () => {
      const body = ('الحصة الساعة 3:30 العصر يوم 16/12/2026 صفحة 23 و 24 ' + 'ok '.repeat(10)).repeat(8);
      detect({ body, senderKind: ActorKind.CONTACT });
      let best = Infinity;
      for (let i = 0; i < 50; i += 1) {
        const t0 = process.hrtime.bigint();
        detect({ body, senderKind: ActorKind.CONTACT, allowlist });
        best = Math.min(best, Number(process.hrtime.bigint() - t0) / 1e6);
      }
      expect(best).toBeLessThan(5);
    });
  });
});
