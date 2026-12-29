import type { QuestionKind } from './application-answers';
import type { HiringLevel } from './application-stages';

/**
 * PD-96: what the staff-hiring circle starts with: the departments, the jobs (which are open), the form, the practical
 * tasks and the saved messages. Seeded once per organization by `ensureHiringDefaults` (insert-if-missing, so what
 * management edited afterwards is never overwritten). The owner's words are used as given; nothing here is invented.
 */

/** Written as the owner wrote it ("جَوِّد", with the marks). */
export const ACADEMY = 'جَوِّد';

export interface HiringDepartmentSeed {
  key: string;
  label: string;
  /** The department kind in chat.department when it is one of the three core ones; the others are linked by the super admin. */
  kind: 'operations' | 'teachers' | 'sales' | null;
}
export const HIRING_DEPARTMENTS: readonly HiringDepartmentSeed[] = [
  { key: 'follow', label: 'المتابعة', kind: 'operations' },
  { key: 'sales', label: 'المبيعات', kind: 'sales' },
  { key: 'teachers', label: 'المعلمين', kind: 'teachers' },
  { key: 'marketing', label: 'الماركتينج', kind: null },
  { key: 'accounts', label: 'الحسابات', kind: null },
  { key: 'programming', label: 'البرمجة', kind: null },
];

export interface HiringJobSeed {
  slug: string;
  department: string;
  level: HiringLevel;
  title: string;
  open: boolean;
}
const employee = (slug: string, department: string, title: string, open: boolean): HiringJobSeed => ({ slug, department, level: 'employee', title, open });
const manager = (department: string, label: string): HiringJobSeed => ({ slug: `manager-${department}`, department, level: 'manager', title: `مدير قسم ${label}`, open: false });

/** Open by default: the three supervisions. Everything else is closed until the super admin opens it. */
export const HIRING_JOBS: readonly HiringJobSeed[] = [
  employee('follow-supervisor', 'follow', 'إشراف المتابعة', true),
  employee('sales-supervisor', 'sales', 'إشراف المبيعات', true),
  employee('teachers-supervisor', 'teachers', 'إشراف المعلمين', true),
  employee('content-creator', 'marketing', 'كونتنت كرييتور', false),
  employee('designer', 'marketing', 'ديزاينر', false),
  employee('motion-graphics', 'marketing', 'موشن جرافيك', false),
  employee('voice-over', 'marketing', 'فويس أوفر', false),
  employee('video-editing', 'marketing', 'فيديو إديتنج', false),
  employee('media-buying', 'marketing', 'ميديا باينج', false),
  employee('accounts', 'accounts', 'الحسابات', false),
  employee('programming', 'programming', 'البرمجة', false),
  ...HIRING_DEPARTMENTS.map((d) => manager(d.key, d.label)),
];

// ------------------------------------------------------------------------------------------------------ the form
export type Audience = 'staff' | 'marketing' | 'manager';
export interface HiringQuestionSeed {
  audience: Audience;
  key: string;
  step: 1 | 2 | 3 | 4;
  kind: QuestionKind;
  label: string;
  help: string | null;
  required: boolean;
  locked?: boolean;
  sort: number;
  condition?: { key: string; equals: string | number | boolean };
}
const q = (audience: Audience, step: 1 | 2 | 3 | 4, sort: number, key: string, kind: QuestionKind, label: string, help: string | null, required: boolean, extra: Partial<HiringQuestionSeed> = {}): HiringQuestionSeed =>
  ({ audience, step, sort, key, kind, label, help, required, ...extra });

/** The steps of the staff form (the page titles). */
export const HIRING_STEPS = [
  { step: 1, title: 'بياناتك' },
  { step: 2, title: 'خبرتك' },
  { step: 3, title: 'الذكاء الاصطناعي وصوتك' },
  { step: 4, title: 'وقتك وراتبك' },
] as const;

export const HIRING_QUESTIONS: readonly HiringQuestionSeed[] = [
  q('staff', 1, 10, 'name', 'text', 'الاسم الكامل', null, true, { locked: true }),
  q('staff', 1, 20, 'whatsapp', 'text', 'رقم الموبايل', 'مع رمز الدولة، مثال: 20100…', true, { locked: true }),
  q('staff', 1, 30, 'email', 'text', 'البريد الإلكتروني', 'سنرسل إليه رابط متابعة طلبك', true, { locked: true }),
  q('staff', 1, 40, 'country', 'text', 'الدولة التي تقيم فيها', null, true),
  q('staff', 1, 50, 'age', 'number', 'العمر', null, true),
  q('staff', 2, 10, 'experience', 'textarea', 'خبراتك السابقة', 'اذكر أماكن عملك السابقة وما فعلته فيها', true),
  q('staff', 2, 20, 'cv', 'files', 'السيرة الذاتية (CV)', 'ملف PDF أو صورة، ويمكنك إضافة رابط', false),
  q('marketing', 2, 30, 'work_samples', 'files', 'نماذج من أعمالك السابقة', 'صور أو ملفات PDF، ويمكنك إضافة روابط', true),
  q('manager', 2, 40, 'largest_team', 'text', 'أكبر فريق أدرته', 'كم شخصًا، وفي أي مجال؟', true),
  q('manager', 2, 50, 'hard_situation', 'textarea', 'موقف صعب واجهته في الإدارة', 'ما الموقف، وكيف حللته؟', true),
  q('staff', 3, 10, 'ai_use', 'yesno', 'هل تستخدم الذكاء الاصطناعي (AI) في عملك؟', null, true),
  q('staff', 3, 20, 'ai_tools', 'text', 'ما الأدوات التي تستخدمها؟', null, true, { condition: { key: 'ai_use', equals: true } }),
  q('staff', 3, 30, 'ai_purpose', 'textarea', 'وفي ماذا تستخدمها؟', null, true, { condition: { key: 'ai_use', equals: true } }),
  q('staff', 3, 40, 'ai_example', 'files', 'مثال حقيقي استخدمت فيه الذكاء الاصطناعي', 'صورة أو ملف أو رابط', true, { condition: { key: 'ai_use', equals: true } }),
  q('staff', 3, 50, 'voice', 'audio', 'سجّل صوتك وأنت تعرّف بنفسك', 'تسجيل قصير من الموبايل، أو ارفع ملفًا صوتيًا', true),
  q('staff', 3, 60, 'video', 'video', 'فيديو قصير تعرّف فيه بنفسك (يفضّل)', 'اختياري، لكنه يساعدنا كثيرًا. ارفع الفيديو أو ضع رابطه', false),
  q('staff', 4, 10, 'availability', 'textarea', 'الأوقات المتاحة لك', 'اذكر الأيام والساعات، وبتوقيت أي دولة', true),
  q('staff', 4, 20, 'salary', 'text', 'الراتب المتوقع', 'اكتب المبلغ والعملة', true),
  q('staff', 4, 30, 'start_date', 'text', 'متى تستطيع البدء؟', null, true),
];

// ----------------------------------------------------------------------- the practical tasks (the owner's wording)
/** Ends every task. */
export const AI_ALLOWED_SENTENCE = 'استخدام الـ AI مسموح ومرحب به. اكتب لنا أين استخدمته، وماذا عدّلت بنفسك.';

/**
 * One saved text per job. `null` is a SEED SLOT: the owner's wording for that job has not arrived yet, so no task is created
 * and the job simply has none (the staff screen says so). Fill a slot with the owner's text, VERBATIM, without the closing
 * sentence (it is appended), then bump HIRING_SEED_VERSION so existing organizations pick it up.
 */
export const HIRING_TASK_SEEDS: Readonly<Record<string, string | null>> = {
  'follow-supervisor':
    'وصلتك هذه الرسالة من ولية أمر: (المعلم غاب عن حصة ابني للمرة الثانية هذا الشهر ولم يخبرنا أحد. ابني جلس ينتظر أمام الشاشة وزعل. بصراحة أفكر أوقف الاشتراك.) المطلوب: 1. اكتب ردك عليها كما سترسله تمامًا. 2. سجّل ردك صوتيًا في دقيقة، كأنك تكلمها. 3. اكتب الخطوات التي ستعملها داخل الأكاديمية بعد الرد، بالترتيب. 4. كيف تتأكد أن المشكلة لن تتكرر؟ لا تعد بتعويض مالي أو حصة مجانية من نفسك، واذكر لمن سترجع.',
  'sales-supervisor':
    'ولي أمر حضر ابنه (7 سنوات) حصة تجريبية وأعجبته، ثم كتب لك: (الحصة ممتازة لكن السعر غالي، ولقيت أكاديمية أرخص. خليني أفكر.) المطلوب: 1. اكتب ردك عليه كما سترسله تمامًا. 2. سجّل مكالمة قصيرة في دقيقتين، كأنك تكلمه. 3. اكتب سؤالين تسألهما له لتفهم سبب تردده الحقيقي. 4. لم يرد عليك يومين، فاكتب رسالة المتابعة. لا تذم الأكاديمية الأخرى، ولا تعرض خصمًا من نفسك، ولا تضغط عليه.',
  'teachers-supervisor':
    'حضرت حصة قرآن لطفل عمره 6 سنوات، ولاحظت: بدأت متأخرة 7 دقائق، والمعلم صوته جميل وتصحيحه دقيق، لكنه تكلم أغلب الوقت، والطفل فقد تركيزه بعد 10 دقائق، وانتهت الحصة دون مراجعة أو تشجيع. المطلوب: 1. اكتب نقطتي قوة، وأهم 3 ملاحظات بالترتيب. 2. اكتب رسالتك للمعلم، صادقة ولطيفة وتحفظ كرامته. 3. اقترح نشاطًا أو لعبة تعيد تركيز الطفل. 4. ماذا تفعل لو تكرر التأخير؟',
  // ---- SEED SLOTS: the owner's 8 other task texts arrive in his next message. Do not invent them.
  'content-creator': null,
  designer: null,
  'motion-graphics': null,
  'voice-over': null,
  'video-editing': null,
  'media-buying': null,
  accounts: null,
  programming: null,
};

export function taskBody(text: string): string {
  return `${text}\n\n${AI_ALLOWED_SENTENCE}`;
}

// ----------------------------------------------------------------------------------- the messages of the stages
/**
 * One warm message per stage ({الاسم} first name, {الموعد} the interview time, {الملاحظة}/{السبب} a visible rejection reason).
 * `null` is a SEED SLOT: the owner's 8 stage messages arrive in his next message. Until a slot is filled the stage has no
 * automatic text: the staff member writes the message before sending (the screen says so) and nothing empty is e-mailed.
 */
export const HIRING_TEXT_SEEDS: Readonly<Record<string, string | null>> = {
  'hire.stage.received': null,
  'hire.stage.first_interview': null,
  'hire.stage.second_interview': null,
  'hire.stage.training': null,
  'hire.stage.management_meeting': null,
  'hire.stage.probation': null,
  'hire.stage.contract': null,
  'hire.stage.rejected': null,
  // The optional paragraph a visible rejection reason adds ({السبب}); also a slot.
  'hire.stage.rejected.note': null,
};

/** Bump when a slot above is filled, so organizations seeded earlier pick the new text up (insert-if-missing, never overwrite). */
export const HIRING_SEED_VERSION = 1;
export const SEED_MARKER_KEY = `hire.seed.v${HIRING_SEED_VERSION}`;

/** The saved texts the staff screen lists (key, label, placeholders). */
export const HIRING_TEXT_META: ReadonlyArray<{ key: string; label: string; hint?: string }> = [
  { key: 'hire.stage.received', label: 'في انتظار المراجعة', hint: '{الاسم}' },
  { key: 'hire.stage.first_interview', label: 'الانترفيو الأول', hint: '{الاسم} {الموعد}' },
  { key: 'hire.stage.second_interview', label: 'الانترفيو الثاني', hint: '{الاسم} {الموعد}' },
  { key: 'hire.stage.training', label: 'تحت التدريب', hint: '{الاسم}' },
  { key: 'hire.stage.management_meeting', label: 'لقاء الإدارة', hint: '{الاسم}' },
  { key: 'hire.stage.probation', label: 'تحت الاختبار', hint: '{الاسم}' },
  { key: 'hire.stage.contract', label: 'العقد', hint: '{الاسم}' },
  { key: 'hire.stage.rejected', label: 'لم يتم القبول', hint: '{الاسم} {الملاحظة}' },
  { key: 'hire.stage.rejected.note', label: 'ملاحظة الرفض (تظهر فقط إذا كُتب سبب للمتقدم)', hint: '{السبب}' },
];
