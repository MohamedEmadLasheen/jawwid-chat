import type { Bilingual, Plural } from '@/features/admin/copy'
import type { LinkKind } from './api'

/** The Announcements page's words, in both languages. Arabic is the primary voice. */
export const A = {
  title: { en: 'Notifications & announcements', ar: 'الإشعارات والإعلانات' },
  subtitle: {
    en: 'Send an announcement to families or teachers. It appears in their notifications, and as a push where they allow it.',
    ar: 'أرسل إعلانًا إلى العائلات أو المعلمين. يظهر في إشعاراتهم، وكإشعار فوري لمن يسمح به.',
  },
  tabNew: { en: 'New announcement', ar: 'إعلان جديد' },
  tabHistory: { en: 'Sent announcements', ar: 'الإعلانات المرسلة' },
  views: { en: 'Announcements', ar: 'الإعلانات' },

  // steps
  stepAudience: { en: 'Audience', ar: 'الجمهور' },
  stepMessage: { en: 'Message', ar: 'الرسالة' },
  stepLink: { en: 'Opens', ar: 'يفتح' },

  // live count
  countTitle: { en: 'Who will get it', ar: 'من سيستلمه' },
  countPick: { en: 'Choose an audience to see how many people it reaches.', ar: 'اختر الجمهور لترى عدد من يصلهم الإعلان.' },
  counting: { en: 'Counting…', ar: 'جارٍ العدّ…' },
  countFailed: { en: 'The count could not be loaded.', ar: 'تعذّر تحميل العدد.' },
  countEmpty: { en: 'Nobody matches this audience.', ar: 'لا أحد يطابق هذا الجمهور.' },
  matched: { en: 'Matched', ar: 'المطابقون' },
  reachable: { en: 'Have the app', ar: 'لديهم التطبيق' },
  optedIn: { en: 'Allow push', ar: 'يسمحون بالإشعارات' },
  willPush: { en: 'Will get a push', ar: 'سيصلهم إشعار فوري' },
  inboxOnly: { en: 'In-app only', ar: 'داخل التطبيق فقط' },
  inboxOnlyHint: {
    en: 'Everyone matched still gets the announcement in their notifications.',
    ar: 'كل المطابقين يصلهم الإعلان في إشعاراتهم داخل التطبيق.',
  },
  excluded: { en: 'Not reached by push', ar: 'لا يصلهم إشعار فوري' },
  exNoDevice: { en: 'No device with the app', ar: 'لا جهاز عليه التطبيق' },
  exOptedOut: { en: 'Switched push off', ar: 'أوقفوا الإشعارات الفورية' },
  exUnknownCountry: { en: 'Country unknown', ar: 'الدولة غير معروفة' },
  exUnknownPlan: { en: 'Plan unknown', ar: 'الباقة غير معروفة' },

  // composer
  langAr: { en: 'Arabic', ar: 'العربية' },
  langEn: { en: 'English', ar: 'الإنجليزية' },
  titleField: { en: 'Title ({lang})', ar: 'العنوان ({lang})' },
  bodyField: { en: 'Message ({lang})', ar: 'نص الرسالة ({lang})' },
  counter: { en: '{n} of {max}', ar: '{n} من {max}' },
  required: { en: 'Fill the title and the message for this language, or clear it.', ar: 'املأ العنوان والنص لهذه اللغة، أو أفرغها.' },
  needOneLanguage: { en: 'Write the message in Arabic, English or both.', ar: 'اكتب الرسالة بالعربية أو بالإنجليزية أو بهما.' },
  previewOneLanguage: { en: 'Written in one language: everyone gets this text.', ar: 'مكتوبة بلغة واحدة: يصل هذا النص إلى الجميع.' },
  tooLong: { en: 'Too long: at most {max} characters.', ar: 'طويل جدًا: الحد الأقصى {max} حرفًا.' },
  languageHint: {
    en: 'Write in Arabic, English or both. With one language, everyone gets it; with both, each person gets the language of their app.',
    ar: 'اكتب بالعربية أو بالإنجليزية أو بهما. إن كتبت بلغة واحدة وصلت إلى الجميع، وإن كتبت باللغتين وصلت كل شخص بلغة تطبيقه.',
  },
  needAudience: { en: 'Choose who it is for.', ar: 'اختر لمن يُرسَل.' },
  linkLabel: { en: 'Tapping it opens', ar: 'عند النقر يفتح' },
  linkHint: { en: 'A screen inside the app, never a web link.', ar: 'شاشة داخل التطبيق، وليس رابط ويب.' },

  // preview
  previewTitle: { en: 'Preview', ar: 'معاينة' },
  previewPush: { en: 'Push', ar: 'إشعار فوري' },
  previewInbox: { en: 'Inbox card', ar: 'بطاقة الإشعارات' },
  previewEmpty: { en: 'Your title and message appear here.', ar: 'يظهر هنا العنوان والنص.' },
  appName: { en: 'Jawwid', ar: 'جوّد' },
  now: { en: 'now', ar: 'الآن' },

  // actions
  sendTest: { en: 'Send test to me', ar: 'أرسل تجربة لي' },
  sendingTest: { en: 'Sending…', ar: 'جارٍ الإرسال…' },
  testSent: { en: 'Test sent to your account ({n} devices).', ar: 'أُرسلت التجربة إلى حسابك ({n} أجهزة).' },
  testSentNoDevice: { en: 'Test sent to your inbox. None of your devices is registered for push.', ar: 'أُرسلت التجربة إلى إشعاراتك. لا جهاز مسجّل لديك للإشعارات الفورية.' },
  testFailed: { en: 'The test could not be sent.', ar: 'تعذّر إرسال التجربة.' },
  testHint: { en: 'Goes only to your own account, never to the audience.', ar: 'تصل إلى حسابك أنت فقط، ولا تصل إلى الجمهور.' },
  send: { en: 'Send', ar: 'إرسال' },
  sending: { en: 'Sending…', ar: 'جارٍ الإرسال…' },
  sendFailed: { en: 'The announcement was not sent. Check the connection and try again: it will not be sent twice.', ar: 'لم يُرسَل الإعلان. تحقق من الاتصال وحاول مجددًا: لن يُرسَل مرتين.' },
  sentOk: { en: 'Announcement sent.', ar: 'أُرسل الإعلان.' },

  // confirm
  confirmTitle: { en: 'Send this announcement?', ar: 'إرسال هذا الإعلان؟' },
  confirmBody: {
    en: 'It goes now to {people}: {push} by push, the rest in the app only. Both languages are sent; each person gets their own. It cannot be recalled.',
    ar: 'يُرسَل الآن إلى {people}: {push} بإشعار فوري، والباقون داخل التطبيق فقط. يُرسَل بالعربية والإنجليزية ويصل كل شخص بلغته. لا يمكن سحبه.',
  },
  confirmBodyAr: {
    en: 'It goes now to {people}: {push} by push, the rest in the app only. It is written in Arabic only, so everyone gets the Arabic text. It cannot be recalled.',
    ar: 'يُرسَل الآن إلى {people}: {push} بإشعار فوري، والباقون داخل التطبيق فقط. الرسالة بالعربية فقط، فيصل النص العربي إلى الجميع. لا يمكن سحبه.',
  },
  confirmBodyEn: {
    en: 'It goes now to {people}: {push} by push, the rest in the app only. It is written in English only, so everyone gets the English text. It cannot be recalled.',
    ar: 'يُرسَل الآن إلى {people}: {push} بإشعار فوري، والباقون داخل التطبيق فقط. الرسالة بالإنجليزية فقط، فيصل النص الإنجليزي إلى الجميع. لا يمكن سحبه.',
  },
  confirmAudience: { en: 'Audience', ar: 'الجمهور' },
  confirmSend: { en: 'Send now', ar: 'أرسل الآن' },

  // history
  historyEmpty: { en: 'No announcements yet', ar: 'لا توجد إعلانات بعد' },
  historyEmptyHint: { en: 'Announcements you send are listed here with how they were delivered.', ar: 'تظهر هنا الإعلانات التي ترسلها مع تفاصيل وصولها.' },
  colWhen: { en: 'Sent', ar: 'وقت الإرسال' },
  colSender: { en: 'By', ar: 'المُرسِل' },
  colAudience: { en: 'Audience', ar: 'الجمهور' },
  colMessage: { en: 'Message', ar: 'الرسالة' },
  cTargeted: { en: 'People', ar: 'الأشخاص' },
  cSent: { en: 'Sent', ar: 'أُرسل' },
  cDelivered: { en: 'Delivered', ar: 'وصل' },
  cFailed: { en: 'Failed', ar: 'فشل' },
  cRead: { en: 'Read', ar: 'قُرئ' },
  cInbox: { en: 'In the inbox', ar: 'في الإشعارات' },
  deliveredHint: { en: 'Delivered means the push service accepted it. Opens are not counted yet.', ar: 'وصل: أي قبلته خدمة الإشعارات. لا تُحسب مرات الفتح بعد.' },
  statusSending: { en: 'Sending', ar: 'قيد الإرسال' },
  statusSent: { en: 'Sent', ar: 'أُرسل' },
  open: { en: 'Details', ar: 'التفاصيل' },
  detailTitle: { en: 'Announcement details', ar: 'تفاصيل الإعلان' },
  opens: { en: 'Opens', ar: 'يفتح' },
  close: { en: 'Close', ar: 'إغلاق' },

  // supervisor mode (her own students' families only)
  subtitleSupervisor: {
    en: "Send an announcement to your students' families. It appears in their notifications, and as a push where they allow it.",
    ar: 'أرسل إعلانًا إلى عائلات طلابك. يظهر في إشعاراتهم، وكإشعار فوري لمن يسمح به.',
  },
  subtitleViewer: {
    en: 'Follow the announcements and stories your department supervisors sent to families.',
    ar: 'تابع الإعلانات والحالات التي أرسلها مشرفو قسمك إلى العائلات.',
  },
  lockedAudience: { en: "Your students' families only", ar: 'عائلات طلابك فقط' },
  lockedAudienceHint: {
    en: 'Announcements from a supervisor go to the families of her own students. You can narrow them below.',
    ar: 'إعلانات المشرفة تصل إلى عائلات طلابها هي فقط. يمكنك تضييق الاختيار أدناه.',
  },
  countFamilies: { en: 'Families', ar: 'العائلات' },
  skippedRateLimited: {
    en: '{families} already received the maximum number of messages in the last 24 hours and are skipped.',
    ar: 'تخطّينا {families} لأنها استلمت الحد الأقصى من الرسائل خلال آخر 24 ساعة.',
  },
  confirmSupervisor: {
    en: '{families}, your students\' families only.',
    ar: '{families}، من عائلات طلابك فقط.',
  },
  scopeForbidden: {
    en: "You can send only to your own students' families. Nothing was sent.",
    ar: 'يمكنك الإرسال إلى عائلات طلابك فقط. لم يُرسَل شيء.',
  },
  rateLimited: {
    en: 'Every one of these families already received the maximum number of messages in the last 24 hours. Nothing was sent; try again later.',
    ar: 'كل هذه العائلات استلمت الحد الأقصى من الرسائل خلال آخر 24 ساعة. لم يُرسَل شيء، حاول لاحقًا.',
  },
  testForbidden: {
    en: 'You do not have permission to send this.',
    ar: 'ليست لديك صلاحية لإرسال هذا.',
  },

  // sent log
  tabLogOrg: { en: 'All sends', ar: 'كل المرسَل' },
  tabLogSupervisor: { en: 'My sends', ar: 'ما أرسلته' },
  tabLogDepartment: { en: 'Sent by my department', ar: 'أرسله قسمي' },
  logEmpty: { en: 'Nothing sent yet', ar: 'لا شيء مرسَل بعد' },
  logEmptyHint: { en: 'Announcements and stories sent to families appear here.', ar: 'تظهر هنا الإعلانات والحالات المرسَلة إلى العائلات.' },
  filterSupervisor: { en: 'Supervisor', ar: 'المشرف/ة' },
  filterAllSupervisors: { en: 'All supervisors', ar: 'كل المشرفين' },
  filterKind: { en: 'Kind', ar: 'النوع' },
  kindAll: { en: 'All', ar: 'الكل' },
  kindAnnouncement: { en: 'Announcements', ar: 'الإعلانات' },
  kindStory: { en: 'Stories', ar: 'الحالات' },
  badgeAnnouncement: { en: 'Announcement', ar: 'إعلان' },
  badgeStory: { en: 'Story', ar: 'حالة' },
  loadMore: { en: 'Load more', ar: 'عرض المزيد' },
  loadingMore: { en: 'Loading…', ar: 'جارٍ التحميل…' },
  cViewed: { en: 'Viewed', ar: 'شاهدوها' },
  storyMedia: { en: '{kind} story', ar: 'حالة ({kind})' },
  mediaImage: { en: 'image', ar: 'صورة' },
  mediaVideo: { en: 'video', ar: 'فيديو' },
  mediaAudio: { en: 'voice', ar: 'صوت' },
  statusPublished: { en: 'Published', ar: 'منشورة' },
  statusExpired: { en: 'Expired', ar: 'انتهت' },
  statusDeleted: { en: 'Deleted', ar: 'محذوفة' },
  logDetailTitle: { en: 'Sent item details', ar: 'تفاصيل المرسَل' },
  storyText: { en: 'Story text', ar: 'نص الحالة' },
  noText: { en: 'No text', ar: 'بلا نص' },
} satisfies Record<string, Bilingual>

export const LINK_LABEL: Record<LinkKind, Bilingual> = {
  none: { en: 'Nothing (plain announcement)', ar: 'لا شيء (إعلان عادي)' },
  open_payments: { en: 'Payments', ar: 'المدفوعات' },
  view_lesson: { en: 'Lesson', ar: 'الحصة' },
  open_stories: { en: 'Stories', ar: 'الحالات' },
  open_calls: { en: 'Calls', ar: 'المكالمات' },
}

export const COUNT_PEOPLE: Plural = {
  en: { one: '{n} person', other: '{n} people' },
  ar: { zero: 'لا أحد', one: 'شخص واحد', two: 'شخصان', few: '{n} أشخاص', many: '{n} شخصًا', other: '{n} شخص' },
}

export const COUNT_FAMILIES: Plural = {
  en: { one: '{n} family', other: '{n} families' },
  ar: { zero: 'لا عائلات', one: 'عائلة واحدة', two: 'عائلتان', few: '{n} عائلات', many: '{n} عائلة', other: '{n} عائلة' },
}

export const COUNT_RECIPIENTS: Plural = {
  en: { one: '{n} recipient', other: '{n} recipients' },
  ar: { zero: 'لا مستلمين', one: 'مستلم واحد', two: 'مستلمان', few: '{n} مستلمين', many: '{n} مستلمًا', other: '{n} مستلم' },
}
