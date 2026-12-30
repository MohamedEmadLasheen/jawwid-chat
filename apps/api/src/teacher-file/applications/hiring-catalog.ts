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
  { key: 'follow', label: 'التشغيل', kind: 'operations' },
  { key: 'sales', label: 'المبيعات', kind: 'sales' },
  { key: 'teachers', label: 'المعلمين', kind: 'teachers' },
  { key: 'marketing', label: 'التسويق', kind: null },
  { key: 'accounts', label: 'محاسب', kind: null },
  { key: 'programming', label: 'مبرمج', kind: null },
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
  employee('follow-supervisor', 'follow', 'مشرف/مشرفة التشغيل', true),
  employee('sales-supervisor', 'sales', 'مشرف/مشرفة المبيعات', true),
  employee('teachers-supervisor', 'teachers', 'مشرف/مشرفة المعلمين', true),
  employee('content-creator', 'marketing', 'صانع محتوى', false),
  employee('designer', 'marketing', 'مصمم جرافيك', false),
  employee('motion-graphics', 'marketing', 'مصمم موشن جرافيك', false),
  employee('voice-over', 'marketing', 'معلّق صوتي', false),
  employee('video-editing', 'marketing', 'محرّر فيديو', false),
  employee('media-buying', 'marketing', 'مشتري إعلانات', false),
  employee('accounts', 'accounts', 'محاسب', false),
  employee('programming', 'programming', 'مبرمج', false),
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
  q('staff', 4, 10, 'availability', 'textarea', 'الأوقات المتاحة لك', 'اذكر الأيام والساعات بتوقيت القاهرة', true),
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
  // ---- the owner's other 8 task texts (his second message, 2026-12-29), verbatim.
  'content-creator':
    'اكتب سكريبت ريل مدته 30 ثانية يقنع أمًا في الخليج بحصة تجريبية لابنها، ومعه 3 بدايات مختلفة لأول 3 ثوانٍ، ونص البوست.',
  'designer':
    'صمم بوست واحدًا لحصة تجريبية في القرآن للأطفال بمقاسي 1080×1350 و1080×1920، واكتب في 3 أسطر سبب اختيارك للألوان والخط.',
  'motion-graphics':
    'حرّك جملة (رحلة طفلك مع القرآن تبدأ من هنا) في 8 إلى 10 ثوانٍ بمقاس الموبايل، وأرسل الفيديو وصورة من ملف العمل.',
  'voice-over':
    'سجّل هذا النص مرتين، مرة بالفصحى ومرة باللهجة الخليجية: (كل طفل يستحق معلمًا يحبه ويصبر عليه. في جَوِّد، نبدأ مع طفلك خطوة بخطوة.) بدون موسيقى.',
  'video-editing':
    'اختر فيديو من تصويرك مدته دقيقة أو أكثر، وحوّله لريل 30 ثانية فيه بداية قوية وترجمة مكتوبة، وأرسل الأصل والنتيجة.',
  'media-buying':
    'معك ميزانية افتراضية 1000 دولار لشهر، والهدف حجز حصص تجريبية من السعودية. اكتب تقسيم الميزانية والجمهور والإعلانات، ومتى توقف إعلانًا ومتى تزود ميزانيته، وأهم 3 أرقام تتابعها.',
  'accounts':
    'إيراد الشهر 50,000، ورواتب المعلمين 22,000، ورواتب الموظفين 9,000، والإعلانات 8,000، واسترداد لأولياء أمور 1,500. كتب زميلك أن الصافي 11,000. احسب الصافي الصحيح، ووضّح الخطأ، واكتب 3 أشياء تراجعها قبل اعتماد أي كشف رواتب.',
  'programming':
    'ولي أمر ضغط زر الحجز مرتين فسُجلت له حصتان. اشرح السبب المحتمل، واكتب حلًا يمنع التكرار بأي لغة تختارها، وكيف تختبره، واشرح المشكلة في 3 أسطر لشخص غير مبرمج.',
};

export function taskBody(text: string): string {
  return `${text}\n\n${AI_ALLOWED_SENTENCE}`;
}

// ----------------------------------------------------------------------------------- the messages of the stages
/**
 * One warm message per stage ({الاسم} first name, {الموعد} the interview time, {الملاحظة}/{السبب} a visible rejection reason).
 * `null` is a SEED SLOT: the owner's stage messages are filled below (2026-12-29). A slot that is ever null again the stage has no
 * automatic text: the staff member writes the message before sending (the screen says so) and nothing empty is e-mailed.
 */
export const HIRING_TEXT_SEEDS: Readonly<Record<string, string | null>> = {
  'hire.stage.received': 'أهلًا {الاسم}، وصلنا طلبك لوظيفة {الوظيفة} في جَوِّد، وسعدنا باهتمامك. سنراجعه بعناية، وتقدر تتابع كل خطوة من هذا اللينك.',
  // The practical task is its own stage before the first interview (2026-12-29); this message goes out when the answer is approved.
  'hire.stage.practical_task': 'أهلًا {الاسم}، أعجبنا طلبك ونحب أن نرى أسلوبك. أرسلنا لك مهمة عملية قصيرة، تسلمها قبل {التسليم}. خذ راحتك، وبعدها نحدد موعد المقابلة مباشرة.',
  'hire.stage.first_interview': 'أهلًا {الاسم}، سعدنا بإجابتك على المهمة ويسعدنا أن نتعرف عليك. موعد المقابلة {الموعد}.',
  'hire.stage.second_interview': 'أهلًا {الاسم}، سعدنا بحديثنا معك ونحب أن نكمله. موعد المقابلة الثانية {الموعد}.',
  'hire.stage.training': 'أهلًا {الاسم}، خطوة جميلة. تبدأ معنا التدريب يوم {الموعد}، وفريقنا بجانبك في كل سؤال.',
  'hire.stage.management_meeting': 'أهلًا {الاسم}، وصلت لخطوة مميزة. يسعد إدارة جَوِّد أن تلتقي بك شخصيًا {الموعد}، لنتعارف ونسمع منك.',
  'hire.stage.probation': 'أهلًا بك في فريق جَوِّد يا {الاسم}. تبدأ العمل يوم {الموعد}، وهذه فترة نتعرف فيها على بعضنا أكثر، ونحن معك خطوة بخطوة.',
  'hire.stage.contract': 'مبارك يا {الاسم}، أصبحت رسميًا من عائلة جَوِّد. سعداء بك، ونرسل لك تفاصيل العقد.',
  'hire.stage.rejected': 'أهلًا {الاسم}، شكرًا على وقتك وجهدك معنا. لن نكمل معك هذه المرة، ونتمنى لك كل التوفيق، ويسعدنا تقديمك مرة أخرى مستقبلًا.\n{الملاحظة}',
  // The optional paragraph a visible rejection reason adds ({السبب}); also a slot.
  'hire.stage.rejected.note': 'ملاحظة قد تفيدك: {السبب}.',
};

/** Bump when a slot above is filled, so organizations seeded earlier pick the new text up (insert-if-missing, never overwrite). */
export const HIRING_SEED_VERSION = 4;

/**
 * v3 (2026-12-29): the jobs and departments carry the names the system already uses. Applied once per organization and ONLY to a
 * row that still has its old seed name (management's own edits are never touched). Slugs and keys do not change, so every link
 * and every application keeps working.
 */
export const HIRING_RENAMES_V3 = {
  jobs: Object.entries({
    'follow-supervisor': ['إشراف المتابعة', 'مشرف/مشرفة التشغيل'],
    'sales-supervisor': ['إشراف المبيعات', 'مشرف/مشرفة المبيعات'],
    'teachers-supervisor': ['إشراف المعلمين', 'مشرف/مشرفة المعلمين'],
    'content-creator': ['كونتنت كرييتور', 'صانع محتوى'],
    designer: ['ديزاينر', 'مصمم جرافيك'],
    'motion-graphics': ['موشن جرافيك', 'مصمم موشن جرافيك'],
    'voice-over': ['فويس أوفر', 'معلّق صوتي'],
    'video-editing': ['فيديو إديتنج', 'محرّر فيديو'],
    'media-buying': ['ميديا باينج', 'مشتري إعلانات'],
    accounts: ['الحسابات', 'محاسب'],
    programming: ['البرمجة', 'مبرمج'],
    'manager-follow': ['مدير قسم المتابعة', 'مدير قسم التشغيل'],
    'manager-marketing': ['مدير قسم الماركتينج', 'مدير قسم التسويق'],
  }).map(([slug, [from, to]]) => ({ slug, from: from!, to: to! })),
  departments: [
    { key: 'follow', from: 'المتابعة', to: 'التشغيل' },
    { key: 'marketing', from: 'الماركتينج', to: 'التسويق' },
  ],
  /** v4: times in the forms are Cairo time (owner, 2026-12-29). Only a question that still has the old help line. */
  questions: [{ key: 'availability', from: 'اذكر الأيام والساعات، وبتوقيت أي دولة', to: 'اذكر الأيام والساعات بتوقيت القاهرة' }],
  /** The first interview no longer carries the task (the practical-task stage does): its saved text, if still the old seed. */
  texts: [
    {
      key: 'hire.stage.first_interview',
      from: 'أهلًا {الاسم}، أعجبنا طلبك ويسعدنا أن نتعرف عليك. موعد المقابلة {الموعد}، ومرفق مهمة عملية قصيرة تسلمها قبل {التسليم}. خذ راحتك وأرنا أسلوبك.',
      to: 'أهلًا {الاسم}، سعدنا بإجابتك على المهمة ويسعدنا أن نتعرف عليك. موعد المقابلة {الموعد}.',
    },
  ],
} as const;
export const SEED_MARKER_KEY = `hire.seed.v${HIRING_SEED_VERSION}`;

/** The saved texts the staff screen lists (key, label, placeholders). */
export const HIRING_TEXT_META: ReadonlyArray<{ key: string; label: string; hint?: string }> = [
  { key: 'hire.stage.received', label: 'في انتظار المراجعة', hint: '{الاسم}' },
  { key: 'hire.stage.practical_task', label: 'المهمة العملية', hint: '{الاسم} {التسليم}' },
  { key: 'hire.stage.first_interview', label: 'الانترفيو الأول', hint: '{الاسم} {الموعد}' },
  { key: 'hire.stage.second_interview', label: 'الانترفيو الثاني', hint: '{الاسم} {الموعد}' },
  { key: 'hire.stage.training', label: 'تحت التدريب', hint: '{الاسم}' },
  { key: 'hire.stage.management_meeting', label: 'لقاء الإدارة', hint: '{الاسم}' },
  { key: 'hire.stage.probation', label: 'تحت الاختبار', hint: '{الاسم}' },
  { key: 'hire.stage.contract', label: 'العقد', hint: '{الاسم}' },
  { key: 'hire.stage.rejected', label: 'لم يتم القبول', hint: '{الاسم} {الملاحظة}' },
  { key: 'hire.stage.rejected.note', label: 'ملاحظة الرفض (تظهر فقط إذا كُتب سبب للمتقدم)', hint: '{السبب}' },
];
