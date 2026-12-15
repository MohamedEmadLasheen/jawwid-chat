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
  subtitleOpsManager: {
    en: 'Send an announcement to all families. It appears in their notifications, and as a push where they allow it.',
    ar: 'أرسل إعلانًا إلى كل العائلات. يظهر في إشعاراتهم، وكإشعار فوري لمن يسمح به.',
  },
  subtitleTeachersManager: {
    en: 'Send an announcement to all teachers. It appears in their notifications, and as a push where they allow it.',
    ar: 'أرسل إعلانًا إلى كل المعلمين. يظهر في إشعاراتهم، وكإشعار فوري لمن يسمح به.',
  },
  lockedAllFamilies: { en: 'All families', ar: 'كل العائلات' },
  lockedAllFamiliesHint: {
    en: 'Announcements from the Operations manager go to all families. You can narrow them below.',
    ar: 'إعلانات مدير العمليات تصل إلى كل العائلات. يمكنك تضييق الاختيار أدناه.',
  },
  lockedAllTeachers: { en: 'All teachers', ar: 'كل المعلمين' },
  lockedAllTeachersHint: {
    en: 'Announcements from the Teachers manager go to all teachers.',
    ar: 'إعلانات مدير المعلمين تصل إلى كل المعلمين.',
  },
  confirmAllFamilies: { en: '{families}, all families.', ar: '{families}، من كل العائلات.' },
  confirmAllTeachers: { en: '{teachers}, all teachers.', ar: '{teachers}، من كل المعلمين.' },
  scopeForbiddenOps: {
    en: 'You can send only to families. Nothing was sent.',
    ar: 'يمكنك الإرسال إلى العائلات فقط. لم يُرسَل شيء.',
  },
  scopeForbiddenTeachers: {
    en: 'You can send only to teachers, without a pay type filter. Nothing was sent.',
    ar: 'يمكنك الإرسال إلى المعلمين فقط ودون تصفية بنوع الأجر. لم يُرسَل شيء.',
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
  tabLogDepartment: { en: 'Sent by my department', ar: 'إرسالات قسمي' },
  logEmpty: { en: 'Nothing sent yet', ar: 'لا شيء مرسَل بعد' },
  logEmptyHint: { en: 'Announcements and stories sent to families appear here.', ar: 'تظهر هنا الإعلانات والحالات المرسَلة إلى العائلات.' },
  filterSupervisor: { en: 'Supervisor', ar: 'المشرف/ة' },
  filterSender: { en: 'Sender', ar: 'المُرسِل' },
  filterAllSenders: { en: 'All senders', ar: 'كل المُرسِلين' },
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

  // saved audiences
  savedAudiences: { en: 'Saved audiences', ar: 'الجماهير المحفوظة' },
  savedAudiencesEmpty: { en: 'No saved audiences yet. Choose an audience, then save it to reuse it.', ar: 'لا جماهير محفوظة بعد. اختر جمهورًا ثم احفظه لإعادة استخدامه.' },
  saveAudience: { en: 'Save this audience', ar: 'احفظ هذا الجمهور' },
  saveAudienceTitle: { en: 'Save this audience', ar: 'حفظ هذا الجمهور' },
  savedAudienceLoaded: { en: 'Audience loaded: the count is recalculated now.', ar: 'حُمّل الجمهور: يُعاد حساب العدد الآن.' },
  // saved templates
  templates: { en: 'Templates', ar: 'القوالب' },
  templatesEmpty: { en: 'No templates yet. Write a message, then save it as a template.', ar: 'لا قوالب بعد. اكتب رسالة ثم احفظها كقالب.' },
  saveTemplate: { en: 'Save as template', ar: 'احفظ كقالب' },
  saveTemplateTitle: { en: 'Save as template', ar: 'الحفظ كقالب' },
  templateLoaded: { en: 'Template loaded into the message.', ar: 'حُمّل القالب في الرسالة.' },
  // shared by both lists
  savedLoading: { en: 'Loading…', ar: 'جارٍ التحميل…' },
  savedLoadFailed: { en: 'The list could not be loaded.', ar: 'تعذّر تحميل القائمة.' },
  scopeOrg: { en: 'Shared', ar: 'مشترك' },
  scopeOwn: { en: 'Mine', ar: 'خاص بي' },
  scopeOrgHint: { en: 'Shared with every super admin of the academy.', ar: 'مشترك مع كل المشرفين العامين في الأكاديمية.' },
  scopeOwnHint: { en: 'Private: only you see it.', ar: 'خاص: لا يراه غيرك.' },
  nameLabel: { en: 'Name', ar: 'الاسم' },
  nameHint: { en: 'Up to 60 characters.', ar: 'حتى 60 حرفًا.' },
  nameRequired: { en: 'Give it a name (up to 60 characters).', ar: 'أعطه اسمًا (حتى 60 حرفًا).' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  rename: { en: 'Rename', ar: 'إعادة التسمية' },
  renameTitle: { en: 'Rename', ar: 'إعادة التسمية' },
  deleteItem: { en: 'Delete', ar: 'حذف' },
  deleting: { en: 'Deleting…', ar: 'جارٍ الحذف…' },
  deleteTitle: { en: 'Delete "{name}"?', ar: 'حذف "{name}"؟' },
  deleteBody: { en: 'It is removed from the list. Nothing that was already sent changes.', ar: 'يُزال من القائمة. لا يتغيّر شيء مما أُرسل سابقًا.' },
  savedOk: { en: 'Saved.', ar: 'تم الحفظ.' },
  deletedOk: { en: 'Deleted.', ar: 'تم الحذف.' },
  errDuplicate: { en: 'You already have one with this name. Choose another name.', ar: 'لديك عنصر بهذا الاسم. اختر اسمًا آخر.' },
  errLimit: { en: 'The list is full (50). Delete one to save a new one.', ar: 'القائمة ممتلئة (50). احذف عنصرًا لتحفظ جديدًا.' },
  errInvalid: { en: 'This could not be saved: check the name and the content.', ar: 'تعذّر الحفظ: راجع الاسم والمحتوى.' },
  errScope: { en: "You can save only audiences of your students' families.", ar: 'يمكنك حفظ جماهير عائلات طلابك فقط.' },
  errNotFound: { en: 'It no longer exists. The list was refreshed.', ar: 'لم يعد موجودًا. حُدّثت القائمة.' },
  errGeneric: { en: 'It could not be done. Try again.', ar: 'تعذّر التنفيذ. حاول مجددًا.' },
  needAudienceToSave: { en: 'Choose an audience first.', ar: 'اختر الجمهور أولًا.' },
  needMessageToSave: { en: 'Write the message first: a language needs both its title and its text.', ar: 'اكتب الرسالة أولًا: كل لغة تحتاج عنوانها ونصها.' },

  // teachers filter (super admin)
  payType: { en: 'Pay type', ar: 'نوع الأجر' },
  payAll: { en: 'All', ar: 'الكل' },
  payShift: { en: 'Shift', ar: 'بالوردية' },
  payHourly: { en: 'Hourly', ar: 'بالساعة' },
  payNote: {
    en: 'Pay type is read only to pick the audience, and each read is logged. No pay amount is shown or sent.',
    ar: 'يُقرأ نوع الأجر لاختيار الجمهور فقط، وتُسجَّل كل قراءة. لا يُعرض أي مبلغ ولا يُرسَل.',
  },
  unknownPayTypeNote: {
    en: '{teachers} with no pay type on file are left out.',
    ar: 'استُبعد {teachers} بلا نوع أجر مسجّل.',
  },
  unknownPayTypeNoteOne: {
    en: '{teachers} with no pay type on file is left out.',
    ar: 'استُبعد {teachers} بلا نوع أجر مسجّل.',
  },
  payFacts: { en: 'Teachers by pay type', ar: 'المعلمون حسب نوع الأجر' },
  payFactShift: { en: 'Shift', ar: 'بالوردية' },
  payFactHourly: { en: 'Hourly', ar: 'بالساعة' },
  payFactUnknown: { en: 'No pay type on file', ar: 'بلا نوع أجر مسجّل' },
  viewRecipients: { en: 'View recipients', ar: 'عرض المستلمين' },
  recipientsTitle: { en: 'Who this reaches', ar: 'من يصلهم' },
  recipientsHint: { en: 'Names only, as of now, before device and push choices.', ar: 'قائمة المستلمين الآن، دون أي بيانات أخرى، وقبل خيارات الجهاز والإشعارات.' },
  recipientsEmpty: { en: 'Nobody matches this audience.', ar: 'لا أحد يطابق هذا الجمهور.' },
  recipientsFailed: { en: 'The list could not be loaded.', ar: 'تعذّر تحميل القائمة.' },
  retry: { en: 'Try again', ar: 'حاول مجددًا' },
  kindTeacher: { en: 'Teacher', ar: 'معلم' },
  kindContact: { en: 'Family contact', ar: 'جهة اتصال عائلة' },
  recipientsShown: { en: '{shown} of {total}', ar: '{shown} من {total}' },

  // phase 4: scheduling
  stepWhen: { en: 'When', ar: 'التوقيت' },
  whenNow: { en: 'Send now', ar: 'أرسل الآن' },
  whenAt: { en: 'On a date and time', ar: 'في تاريخ ووقت محدد' },
  whenLocal: { en: "At the recipient's local time", ar: 'بتوقيت كل مستلم المحلي' },
  whenGroup: { en: 'When to send', ar: 'متى يُرسَل' },
  dateField: { en: 'Date', ar: 'التاريخ' },
  timeField: { en: 'Time', ar: 'الوقت' },
  hourField: { en: 'Hour (24 h)', ar: 'الوقت (24 ساعة)' },
  zoneNote: { en: 'This time is in your time zone: {zone}.', ar: 'هذا الوقت بتوقيت منطقتك الزمنية: {zone}.' },
  localHint: {
    en: "Example: 6 PM in each family's own time zone. Each person gets it at that hour where they live. Between 00:00 and 08:00 is not allowed.",
    ar: 'مثال: السادسة مساءً بتوقيت كل عائلة. يصل كل شخص في هذه الساعة حيث يعيش. لا يُسمح بالفترة من 00:00 إلى 08:00.',
  },
  needDateTime: { en: 'Choose the date and the time.', ar: 'اختر التاريخ والوقت.' },
  quietHoursError: {
    en: 'Announcements are never delivered between 00:00 and 08:00 on the recipient\'s clock. Choose 08:00 or later.',
    ar: 'لا تُسلَّم الإعلانات بين 00:00 و08:00 بساعة المستلم. اختر 08:00 أو بعدها.',
  },
  errScheduleSoon: { en: 'Choose a moment at least 5 minutes from now.', ar: 'اختر وقتًا بعد 5 دقائق على الأقل من الآن.' },
  errScheduleFar: { en: 'Choose a moment within the next 180 days.', ar: 'اختر وقتًا خلال الأيام الـ180 القادمة.' },
  errScheduleInvalid: {
    en: 'This time cannot be used. Choose a moment at least 5 minutes from now and at most 180 days ahead.',
    ar: 'لا يمكن استخدام هذا الوقت. اختر وقتًا بعد 5 دقائق على الأقل وخلال 180 يومًا على الأكثر.',
  },
  previewScheduleTitle: { en: 'Delivery plan', ar: 'خطة التسليم' },
  previewLoading: { en: 'Planning delivery…', ar: 'جارٍ تخطيط التسليم…' },
  previewFailed: { en: 'The delivery plan could not be loaded.', ar: 'تعذّر تحميل خطة التسليم.' },
  firstDelivery: { en: 'First delivery', ar: 'أول تسليم' },
  lastDelivery: { en: 'Last delivery', ar: 'آخر تسليم' },
  perZoneTitle: { en: 'By time zone', ar: 'حسب المنطقة الزمنية' },
  fallbackCairo: { en: '{people} use Cairo time because no time zone is known.', ar: '{people} بتوقيت القاهرة لأن منطقتهم الزمنية غير معروفة.' },
  quietNote: {
    en: 'Never delivered between 00:00 and 08:00 on the recipient\'s clock.',
    ar: 'لا تُسلَّم أبدًا بين 00:00 و08:00 بساعة المستلم.',
  },
  quietShiftWarning: {
    en: '{people} would receive it at 08:00 their time instead, because your time falls in their night.',
    ar: '{people} سيصلهم الإعلان في 08:00 بتوقيتهم بدلًا من ذلك، لأن الوقت المختار يقع في ليلهم.',
  },
  acceptShift: { en: 'I accept: send those at 08:00 their time.', ar: 'أوافق: أرسله إلى هؤلاء في 08:00 بتوقيتهم.' },
  needAcceptShift: { en: 'Tick the box to accept the 08:00 shift, or choose another time.', ar: 'فعّل الخيار لقبول التأجيل إلى 08:00، أو اختر وقتًا آخر.' },
  schedule: { en: 'Schedule', ar: 'جدولة' },
  scheduling: { en: 'Scheduling…', ar: 'جارٍ الجدولة…' },
  scheduledOk: { en: 'Announcement scheduled. It is in the Scheduled list: you can edit or cancel it until it goes out.', ar: 'جُدول الإعلان. تجده في قائمة المجدولة، ويمكنك تعديله أو إلغاؤه قبل إرساله.' },
  updatedOk: { en: 'Changes saved.', ar: 'حُفظت التعديلات.' },
  confirmScheduleTitle: { en: 'Schedule this announcement?', ar: 'جدولة هذا الإعلان؟' },
  confirmScheduleBody: {
    en: 'It will go out {when}, to {people} ({push} by push, the rest in the app only). You can edit or cancel it until then.',
    ar: 'سيُرسَل {when}، إلى {people} ({push} بإشعار فوري والباقي داخل التطبيق فقط). يمكنك تعديله أو إلغاؤه قبل ذلك.',
  },
  confirmSchedule: { en: 'Schedule', ar: 'جدولة' },
  confirmSaveTitle: { en: 'Save these changes?', ar: 'حفظ هذه التعديلات؟' },
  confirmSave: { en: 'Save changes', ar: 'حفظ التعديلات' },
  saveChanges: { en: 'Save changes', ar: 'حفظ التعديلات' },
  confirmSendNowTitle: { en: 'Send this announcement now?', ar: 'إرسال هذا الإعلان الآن؟' },
  editingTitle: { en: 'Editing a scheduled announcement', ar: 'تعديل إعلان مجدول' },
  editingHint: { en: 'Nothing has been sent yet. Choose "Send now" to send it immediately.', ar: 'لم يُرسَل شيء بعد. اختر "أرسل الآن" لإرساله فورًا.' },
  stopEditing: { en: 'Back without saving', ar: 'رجوع دون حفظ' },
  alreadyWent: { en: 'It already went out, or was cancelled, so it can no longer be changed. The list was refreshed.', ar: 'خرج الإعلان بالفعل أو أُلغي، فلا يمكن تغييره. حُدّثت القائمة.' },
  editNotYours: { en: 'Only the person who scheduled it can edit it.', ar: 'يستطيع تعديله من جدوله فقط.' },
  quietShiftNotAccepted: { en: 'Some recipients are in their night at that time. Accept the 08:00 shift or choose another time.', ar: 'بعض المستلمين في ليلهم عند هذا الوقت. اقبل التأجيل إلى 08:00 أو اختر وقتًا آخر.' },

  // scheduled list
  tabScheduled: { en: 'Scheduled', ar: 'المجدولة' },
  scheduledEmpty: { en: 'Nothing scheduled', ar: 'لا شيء مجدول' },
  scheduledEmptyHint: { en: 'Announcements you schedule wait here until they go out.', ar: 'تنتظر هنا الإعلانات المجدولة حتى موعد إرسالها.' },
  scheduledFor: { en: 'Goes out', ar: 'موعد الإرسال' },
  whenLocalLine: { en: "{time} in each recipient's local time on {date}", ar: '{time} بتوقيت كل مستلم المحلي يوم {date}' },
  edit: { en: 'Edit', ar: 'تعديل' },
  cancel: { en: 'Cancel announcement', ar: 'إلغاء الإعلان' },
  cancelTitle: { en: 'Cancel this scheduled announcement?', ar: 'إلغاء هذا الإعلان المجدول؟' },
  cancelBody: { en: 'Nothing will be sent. This cannot be undone.', ar: 'لن يُرسَل شيء. لا يمكن التراجع عن هذا.' },
  cancelConfirm: { en: 'Yes, cancel it', ar: 'نعم، ألغِه' },
  cancelKeep: { en: 'Keep it', ar: 'أبقِه' },
  cancelling: { en: 'Cancelling…', ar: 'جارٍ الإلغاء…' },
  cancelledOk: { en: 'Cancelled. Nothing will be sent.', ar: 'أُلغي الإعلان. لن يُرسَل شيء.' },
  cancelFailed: { en: 'It could not be cancelled. Try again.', ar: 'تعذّر الإلغاء. حاول مجددًا.' },
  cancelNotFound: { en: 'You cannot cancel this one.', ar: 'لا يمكنك إلغاء هذا الإعلان.' },
  statusScheduled: { en: 'Scheduled', ar: 'مجدول' },
  statusCancelled: { en: 'Cancelled', ar: 'ملغى' },
  statusSkipped: { en: 'Skipped', ar: 'لم يُرسَل' },
  sendAtLabel: { en: 'Goes out', ar: 'يُرسَل' },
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

export const COUNT_TEACHERS: Plural = {
  en: { one: '{n} teacher', other: '{n} teachers' },
  ar: { zero: 'لا معلمين', one: 'معلم واحد', two: 'معلمان', few: '{n} معلمين', many: '{n} معلمًا', other: '{n} معلم' },
}
