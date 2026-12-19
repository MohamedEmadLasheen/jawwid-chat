import {
  PUSH_BRAND,
  baseKey,
  clock12,
  composeCardPush,
  composeHeldPush,
  composeMessagePush,
  composeNoticePush,
  isoDayLabel,
  messagePreview,
  shorten,
  type ZoneCtx,
} from '../../../src/communication/notifications/push-details';
import { PushDetailsService } from '../../../src/communication/notifications/push-details.service';

// 2026-12-10 is a Thursday. Cairo is UTC+2 in winter, so 13:00Z is 3:00 PM there.
const THREE_PM_CAIRO = '2026-12-10T13:00:00.000Z';
const FIVE_PM_CAIRO = '2026-12-10T15:00:00.000Z';
const NEXT_DAY = '2026-12-11T15:00:00.000Z';
const own: ZoneCtx = { zone: 'Africa/Cairo', own: true, label: 'بتوقيت القاهرة' };
const academyOnly: ZoneCtx = { zone: 'Africa/Cairo', own: false, label: 'بتوقيت القاهرة' };

describe('push details: times', () => {
  it('writes a 12-hour clock with Western digits in the receiver zone', () => {
    expect(clock12(new Date(THREE_PM_CAIRO), 'Africa/Cairo')).toBe('3:00 م');
    // The same instant for a receiver in Riyadh (UTC+3) is 4:00 PM, in New York 8:00 AM.
    expect(clock12(new Date(THREE_PM_CAIRO), 'Asia/Riyadh')).toBe('4:00 م');
    expect(clock12(new Date(THREE_PM_CAIRO), 'America/New_York')).toBe('8:00 ص');
  });
  it('labels a calendar date', () => {
    expect(isoDayLabel('2026-12-10')).toBe('الخميس 10 ديسمبر');
  });
});

describe('push details: chat messages', () => {
  const text = { type: 'text', body: 'السلام عليكم، هل الحصة غدًا؟' };

  it('direct chat: title is the sender, body is the text', () => {
    expect(composeMessagePush({ sender: 'أ. سارة', group: null, message: text, unread: 1 })).toEqual({
      title: 'أ. سارة',
      body: 'السلام عليكم، هل الحصة غدًا؟',
    });
  });
  it('group chat: the title names the sender and the group', () => {
    expect(composeMessagePush({ sender: 'أ. سارة', group: 'مجموعة عمر', message: text, unread: 1 }).title).toBe('أ. سارة · مجموعة عمر');
  });
  it('a long text is shortened on a character boundary', () => {
    const body = composeMessagePush({ sender: 'س', group: null, message: { type: 'text', body: 'ا'.repeat(500) }, unread: 1 }).body;
    expect(Array.from(body)).toHaveLength(140);
    expect(body.endsWith('…')).toBe(true);
  });
  it('says what KIND of thing a photo, voice note, video or file is', () => {
    expect(messagePreview({ type: 'image', body: null })).toBe('صورة');
    expect(messagePreview({ type: 'image', body: 'شاهد هذا' })).toBe('شاهد هذا');
    expect(messagePreview({ type: 'video', body: null })).toBe('فيديو');
    expect(messagePreview({ type: 'voice', body: null, attachment: { kind: 'voice', durationMs: 12_400 } })).toBe('رسالة صوتية');
    expect(messagePreview({ type: 'file', body: null, attachment: { kind: 'file', originalName: 'واجب.pdf' } })).toBe('ملف');
    // An attachment-only message may arrive typed as text with an attachment row.
    expect(messagePreview({ type: 'text', body: null, attachment: { kind: 'image' } })).toBe('صورة');
    // Only the first line of a text message.
    expect(messagePreview({ type: 'text', body: '\n  السلام عليكم  \nسطر ثان' })).toBe('السلام عليكم');
  });
  it('a burst is one push with a count and the latest text', () => {
    expect(composeMessagePush({ sender: 'س', group: null, message: text, unread: 3 }).body).toBe('3 رسائل جديدة، آخرها: السلام عليكم، هل الحصة غدًا؟');
    expect(composeMessagePush({ sender: 'س', group: null, message: text, unread: 2 }).body.startsWith('رسالتان جديدتان')).toBe(true);
  });
  it('a push held across several chats carries counts only', () => {
    expect(composeHeldPush(1, 1)).toEqual({ title: PUSH_BRAND, body: 'لديك رسالة جديدة' });
    expect(composeHeldPush(7, 3)).toEqual({ title: PUSH_BRAND, body: 'لديك 7 رسائل جديدة في 3 محادثات' });
  });
  it('a mention says who mentioned the person', () => {
    expect(composeMessagePush({ sender: 'أ. سارة', group: 'مجموعة عمر', message: text, unread: 1, mention: true }).body).toBe('ذكرك: السلام عليكم، هل الحصة غدًا؟');
  });
  it('shorten collapses whitespace', () => {
    expect(shorten('a \n\n  b')).toBe('a b');
  });
});

describe('push details: lessons', () => {
  const v = { startsAt: THREE_PM_CAIRO, child: 'عمر' };
  const text = (key: string, vars: Record<string, unknown> = v, zone = own) => composeNoticePush({ key, vars, zone })?.body;

  it('teacher reminder names the student and the time (the owner example)', () => {
    expect(text('lesson_reminder_teacher')).toBe('حصة مع عمر الساعة 3:00 م');
  });
  it('parent reminders name the child and the time', () => {
    expect(text('lesson_reminder_soon')).toBe('حصة عمر بعد 30 دقيقة، الساعة 3:00 م');
    expect(text('lesson_reminder_tomorrow')).toBe('حصة عمر غدًا الساعة 3:00 م');
  });
  it('a receiver whose zone is unknown is told the academy zone', () => {
    expect(text('lesson_reminder_teacher', v, academyOnly)).toBe('حصة مع عمر الساعة 3:00 م (بتوقيت القاهرة)');
  });
  it('the same lesson reads in each receiver own zone', () => {
    const riyadh: ZoneCtx = { zone: 'Asia/Riyadh', own: true, label: 'بتوقيت الرياض' };
    expect(text('lesson_reminder_teacher', v, riyadh)).toBe('حصة مع عمر الساعة 4:00 م');
  });
  it('cancelled, absent, leave', () => {
    expect(text('lesson_cancelled_parent')).toBe('أُلغيت حصة عمر يوم الخميس 10 ديسمبر الساعة 3:00 م. تواصل مع المشرف للتفاصيل.');
    expect(text('lesson_cancelled_teacher')).toBe('أُلغيت حصتك مع عمر يوم الخميس 10 ديسمبر الساعة 3:00 م');
    expect(text('lesson_absent_parent')).toBe('غاب عمر عن حصة اليوم. إن كان هناك عذر فأخبر المشرف.');
    expect(text('teacher_leave_parent', { child: 'عمر', date: 'الأحد 13 ديسمبر' })).toBe('معلم عمر في إجازة (الأحد 13 ديسمبر). سيتواصل معك المشرف لترتيب الحصة.');
  });
  it('a lesson time change gives the old and the new time (same day, and across days)', () => {
    const same = composeCardPush('lesson_moved', { learnerName: 'عمر', startsAt: FIVE_PM_CAIRO, previousStartsAt: THREE_PM_CAIRO }, own);
    expect(same).toEqual({ title: PUSH_BRAND, body: 'تغيّر موعد حصة عمر يوم الخميس 10 ديسمبر: من 3:00 م إلى 5:00 م' });
    const across = composeCardPush('lesson_moved', { learnerName: 'عمر', startsAt: NEXT_DAY, previousStartsAt: THREE_PM_CAIRO }, own);
    expect(across?.body).toBe('تغيّر موعد حصة عمر: من الخميس 10 ديسمبر الساعة 3:00 م إلى الجمعة 11 ديسمبر الساعة 5:00 م');
  });
  it('other lesson cards name the child', () => {
    expect(composeCardPush('lesson_scheduled', { learnerName: 'عمر', startsAt: THREE_PM_CAIRO }, own)?.body).toBe('حصة جديدة لـعمر: الخميس 10 ديسمبر الساعة 3:00 م');
    expect(composeCardPush('lesson_report', { learnerName: 'عمر' }, own)?.body).toBe('تقرير جديد عن حصة عمر');
  });
  it('falls back (null) when a needed fact is missing, never prints a hole', () => {
    expect(composeNoticePush({ key: 'lesson_reminder_teacher', vars: { startsAt: THREE_PM_CAIRO }, zone: own })).toBeNull();
    expect(composeNoticePush({ key: 'lesson_reminder_soon', vars: { child: 'عمر', startsAt: 'not a date' }, zone: own })).toBeNull();
  });
});

describe('push details: every other type', () => {
  const run = (key: string, vars: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
    composeNoticePush({ key, vars, zone: own, ...extra })?.body;

  it.each([
    ['renewal_two_left', { child: 'عمر' }, 'بقيت حصتان في باقة عمر. تواصل مع المشرف للتجديد.'],
    ['renewal_low', { child: 'عمر' }, 'اقتربت باقة عمر من الانتهاء. تواصل مع المشرف للتجديد.'],
    ['package_last_lesson', { learner: 'عمر', renew_by: 'الأحد 13 ديسمبر' }, 'بقيت حصة واحدة في باقة عمر. جدّد قبل الأحد 13 ديسمبر حتى لا تُغلق المجموعة.'],
    ['subscription_grace', { learner: 'عمر', grace_left: '2' }, 'انتهت حصص باقة عمر. المتبقي من حصص السماح: 2. جدّد الباقة.'],
    ['subscription_unlocked', { learner: 'عمر' }, 'عاد حجز الحصص لـعمر.'],
    ['subscription_renewal_requested', { learner: 'عمر' }, 'طلب ولي الأمر تجديد باقة عمر.'],
    ['payment_d3', { amount: '500', currency: 'EGP', due_date: '2026-12-10' }, 'تذكير: دفعة 500 EGP مستحقة في الخميس 10 ديسمبر'],
    ['payment_received', { amount: '500', currency: 'EGP', invoice_number: 'INV-7' }, 'وصلتنا دفعتك 500 EGP (فاتورة INV-7). شكرًا لك.'],
    ['payment_receipt_rejected', { amount: '500', currency: 'EGP', reason: 'نص حر لا يظهر' }, 'رُفض إيصال الدفع بمبلغ 500 EGP. افتح التطبيق لمعرفة السبب.'],
    ['story_published', { organization_name: 'جَوِّد', story_title: 'قصة اليوم' }, 'قصة اليوم'],
    ['cover_started', { supervisor: 'أ. منى', families: 12 }, 'أنت تغطي عائلات أ. منى (12 عائلة).'],
    ['cover_ended', { cover: 'أ. هالة' }, 'انتهت تغطية أ. هالة وعادت إليك عائلاتك.'],
    ['report_digest', { count: 3, child: 'عمر، علي' }, 'تقارير لم تُرسل بعد: 3 (عمر، علي). افتح حصصك لإرسالها.'],
    ['certificate_requested', { type: 'إتمام جزء', printed_name: 'عمر' }, 'شهادة جديدة بانتظار التصميم: إتمام جزء — عمر'],
    ['block_created_manager', { blocker_name: 'أ', blocked_name: 'ب' }, 'حظر أ المستخدم ب. افتح البلاغات لمراجعة الحالة.'],
  ])('%s', (key, vars, expected) => {
    expect(run(key, vars)).toBe(expected);
  });

  it('a payment reminder never leaks the receipt reason (free text)', () => {
    expect(run('payment_receipt_rejected', { amount: '5', currency: 'EGP', reason: 'سرّي' })).not.toContain('سرّي');
  });
  it('tasks and cases name the title when it is known, else stay generic Arabic', () => {
    expect(run('task_assigned', {}, { task: { title: 'مراجعة تقارير الأسبوع' } })).toBe('أُسندت إليك مهمة: مراجعة تقارير الأسبوع');
    expect(run('task_assigned', {}, { task: { title: null } })).toBe('أُسندت إليك مهمة جديدة.');
    expect(run('case_assigned', {}, { caseTitle: 'شكوى متكررة' })).toBe('أُسندت إليك حالة: شكوى متكررة');
  });
  it('calls name the other person', () => {
    expect(run('missed_call', {}, { callParty: 'أ. سارة' })).toBe('مكالمة فائتة من أ. سارة');
    expect(run('missed_call', {}, { callParty: 'مجموعة عمر', callIsGroup: true })).toBe('مكالمة جماعية فائتة في مجموعة عمر');
    expect(run('call_connection_lost', {}, { callParty: 'أ. سارة' })).toBe('انتهت مكالمتك مع أ. سارة بسبب انقطاع الاتصال');
  });
  it('report, complaint, feedback and child-safety notices have no composer (fixed texts by design)', () => {
    for (const k of ['report_received_staff', 'report_child_safety', 'report_answered', 'teacher_complaint_received', 'feedback_replied', 'conduct_warning']) {
      expect(run(k, { child: 'عمر', title: 'x' })).toBeUndefined();
    }
  });
  it('baseKey drops _named and falls back to the event type for the generic template', () => {
    expect(baseKey('lesson_reminder_soon_named', 'lesson_scheduled')).toBe('lesson_reminder_soon');
    expect(baseKey('inbox.generic', 'task_assigned')).toBe('task_assigned');
  });
});

describe('PushDetailsService.compose (message path)', () => {
  const base = {
    id: 'n1', eventType: 'message_published', ruleKey: 'new_message', templateKey: 'new_message',
    recipientId: '00000000-0000-0000-0000-0000000000r1', conversationId: '00000000-0000-0000-0000-0000000000c1',
    dedupeKey: 'new_message:00000000-0000-0000-0000-000000000001:r1', variables: { lastSeq: '5' },
  } as never;
  const msg = (over: Record<string, unknown> = {}) => ({
    id: '00000000-0000-0000-0000-000000000001', seq: 5n, type: 'text', body: 'مرحبا', moderation: 'published', deletedAt: null,
    visibility: 'customer', authorType: 'teacher', authorId: 't1', displayAuthorId: null, attachments: [], card: null, ...over,
  });
  const prismaWith = (m: unknown, hidden: unknown = null) => ({
    message: { findUnique: jest.fn().mockResolvedValue({ seq: 5n, createdAt: new Date() }), findFirst: jest.fn().mockResolvedValue(m), count: jest.fn().mockResolvedValue(1) },
    conversation: { findUnique: jest.fn().mockResolvedValue({ type: 'student_group', title: 'مجموعة عمر' }) },
    teacher: { findUnique: jest.fn().mockResolvedValue({ name: 'أ. سارة' }) },
    staff: { findUnique: jest.fn() }, contact: { findUnique: jest.fn() },
    messageHiddenFor: { findUnique: jest.fn().mockResolvedValue(hidden) },
    actorTimeZone: { findUnique: jest.fn().mockResolvedValue({ timeZone: 'Africa/Cairo' }) },
  });

  it('reads the sender, the group and the text at send time', async () => {
    const svc = new PushDetailsService(prismaWith(msg()) as never);
    expect(await svc.compose(base, null)).toEqual({ title: 'أ. سارة · مجموعة عمر', body: 'مرحبا' });
  });
  it('a deleted, moderated or hidden message shows the generic line, never its text', async () => {
    for (const [m, hidden] of [[msg({ deletedAt: new Date() }), null], [msg({ moderation: 'rejected' }), null], [msg(), { messageId: 'x' }]] as const) {
      const svc = new PushDetailsService(prismaWith(m, hidden) as never);
      const out = await svc.compose(base, null);
      expect(out?.body).toBe('رسالة جديدة من Jawwid');
      expect(JSON.stringify(out)).not.toContain('مرحبا');
    }
  });
  it('a lesson-moved card message becomes the old-to-new time line in the receiver zone', async () => {
    const card = { kind: 'lesson_moved', payload: { learnerName: 'عمر', startsAt: FIVE_PM_CAIRO, previousStartsAt: THREE_PM_CAIRO } };
    const svc = new PushDetailsService(prismaWith(msg({ type: 'card', body: null, card })) as never);
    expect((await svc.compose(base, null))?.body).toBe('تغيّر موعد حصة عمر يوم الخميس 10 ديسمبر: من 3:00 م إلى 5:00 م');
  });
  it('any failure returns null so the plain template is sent', async () => {
    const broken = { message: { findUnique: jest.fn().mockRejectedValue(new Error('db down')) } };
    expect(await new PushDetailsService(broken as never).compose(base, null)).toBeNull();
  });
});

describe('details default and opt-out (privacy policy 4.12.4)', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { recipientAllowsDetails } = require('../../../src/communication/notifications/lock-screen-names');
  const { DEFAULTS } = (() => {
    // The academy default as shipped, read from the config source rather than restated here.
    const src = require('fs').readFileSync(require('path').join(__dirname, '../../../src/platform/app-config.service.ts'), 'utf8') as string;
    return { DEFAULTS: /'notification\.lock_screen_names_default':\s*(true|false)/.exec(src)?.[1] };
  })();
  const prisma = (showPreviews: boolean | null | undefined) => ({
    notificationSettings: { findUnique: jest.fn().mockResolvedValue(showPreviews === undefined ? null : { showPreviews }) },
  });
  const config = (v: boolean) => ({ get: jest.fn().mockResolvedValue(v) });

  it('the shipped academy default is ON', () => {
    expect(DEFAULTS).toBe('true');
  });
  it('someone who never chose (no row, or a null choice) gets details by the academy default', async () => {
    expect(await recipientAllowsDetails(prisma(undefined), config(true), 'a')).toBe(true);
    expect(await recipientAllowsDetails(prisma(null), config(true), 'a')).toBe(true);
  });
  it('an account that turned details OFF on purpose keeps them off, whatever the default', async () => {
    expect(await recipientAllowsDetails(prisma(false), config(true), 'a')).toBe(false);
  });
  it('an account that turned them ON keeps them on even if the academy default were turned off', async () => {
    expect(await recipientAllowsDetails(prisma(true), config(false), 'a')).toBe(true);
  });
});
