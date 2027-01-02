// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Arabic (`ar`).
class L10nAr extends L10n {
  L10nAr([String locale = 'ar']) : super(locale);

  @override
  String get appName => 'Jawwid';

  @override
  String get signInTitle => 'تسجيل الدخول إلى جَوِّد';

  @override
  String get signInSubtitle =>
      'يتم إنشاء حسابك من قِبَل جَوِّد. لا يوجد تسجيل ذاتي.';

  @override
  String get usernameLabel => 'اسم المستخدم';

  @override
  String get passwordLabel => 'كلمة المرور';

  @override
  String get signInAction => 'تسجيل الدخول';

  @override
  String get signInFailedCredentials =>
      'اسم المستخدم أو كلمة المرور غير صحيحة.';

  @override
  String get signInFailedDisabled =>
      'هذا الحساب لم يعد نشطًا. برجاء التواصل مع جَوِّد.';

  @override
  String get signInFailedLocked =>
      'محاولات كثيرة. برجاء المحاولة مرة أخرى بعد عدة دقائق.';

  @override
  String get signInFailedRoleUnsupported =>
      'لا يمكن تسجيل الدخول إلى تطبيق جَوِّد بهذا الحساب. حسابات الموظفين تستخدم لوحة تحكم جَوِّد.';

  @override
  String get sessionExpiredTitle => 'تم تسجيل خروجك';

  @override
  String get sessionExpiredBody => 'انتهت جلستك. برجاء تسجيل الدخول مرة أخرى.';

  @override
  String get sessionUnreachableBody =>
      'تعذّر الوصول إلى جَوِّد لفتح جلستك. ما زلت مسجّلًا للدخول — تحقق من اتصالك وحاول مرة أخرى.';

  @override
  String get signOutAction => 'تسجيل الخروج';

  @override
  String get signOutConfirm => 'هل تريد تسجيل الخروج من جَوِّد على هذا الجهاز؟';

  @override
  String get tabChats => 'المحادثات';

  @override
  String get tabCalls => 'المكالمات';

  @override
  String handledBy(String name) {
    return 'بمتابعة $name';
  }

  @override
  String get conversationsEmptyTitle => 'لا توجد محادثات بعد';

  @override
  String get conversationsEmptyBodyParent =>
      'عند وصول رسالة من جَوِّد أو من مجموعة ابنك، ستظهر هنا.';

  @override
  String get conversationsEmptyBodyTeacher =>
      'ستظهر هنا مجموعات الطلاب المسندة إليك.';

  @override
  String get conversationsErrorTitle => 'تعذّر تحميل المحادثات';

  @override
  String unreadCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count رسالة غير مقروءة',
      many: '$count رسالة غير مقروءة',
      few: '$count رسائل غير مقروءة',
      two: 'رسالتان غير مقروءتين',
      one: 'رسالة واحدة غير مقروءة',
      zero: 'لا رسائل غير مقروءة',
    );
    return '$_temp0';
  }

  @override
  String get muteAction => 'كتم';

  @override
  String get unmuteAction => 'إلغاء الكتم';

  @override
  String get archiveAction => 'أرشفة';

  @override
  String get markUnreadAction => 'تحديد كغير مقروء';

  @override
  String get markReadAction => 'تحديد كمقروء';

  @override
  String get markedUnreadLabel => 'محدّدة كغير مقروءة';

  @override
  String get unarchiveAction => 'إلغاء الأرشفة';

  @override
  String get archivedLabel => 'مؤرشفة';

  @override
  String get mutedLabel => 'مكتومة';

  @override
  String get composerHint => 'رسالة';

  @override
  String get composerSend => 'إرسال';

  @override
  String get composerAttach => 'إرفاق';

  @override
  String get composerRecord => 'تسجيل رسالة صوتية';

  @override
  String get composerRecording => 'جارٍ التسجيل';

  @override
  String get composerSlideToCancel => 'اسحب للإلغاء';

  @override
  String get composerReadOnly => 'لم يعد بإمكانك إرسال رسائل هنا.';

  @override
  String get composerContentNotAllowed =>
      'في هذه الرسالة كلمات غير مسموح بها هنا. عدّلها ثم أرسلها مرة أخرى.';

  @override
  String get voiceRecordingInProgress => 'جارٍ تسجيل رسالة صوتية';

  @override
  String voiceRecordingElapsed(String duration) {
    return 'تم تسجيل $duration';
  }

  @override
  String get voiceStopRecording => 'إيقاف التسجيل';

  @override
  String get voiceDeleteRecording => 'حذف التسجيل';

  @override
  String get voiceReviewTitle => 'راجعي رسالتك الصوتية';

  @override
  String get voiceSendRecording => 'إرسال الرسالة الصوتية';

  @override
  String get voicePlay => 'تشغيل';

  @override
  String get voicePause => 'إيقاف مؤقت';

  @override
  String get voiceReplay => 'تشغيل من جديد';

  @override
  String get voiceMessageLabel => 'رسالة صوتية';

  @override
  String voiceMessageDuration(String duration) {
    return 'رسالة صوتية، $duration';
  }

  @override
  String get voiceLoading => 'جارٍ تحميل الصوت…';

  @override
  String get voicePlaybackFailed => 'تعذّر تشغيل هذه الرسالة الصوتية.';

  @override
  String get voiceUploading => 'جارٍ إرسال الرسالة الصوتية';

  @override
  String get voicePermissionDeniedTitle => 'الوصول إلى الميكروفون معطّل';

  @override
  String get voicePermissionDeniedBody =>
      'اسمحي بالوصول إلى الميكروفون من إعدادات جهازك لتسجيل رسالة صوتية.';

  @override
  String get voiceUnsupported => 'لا يمكن لهذا الجهاز تسجيل رسائل صوتية.';

  @override
  String get voiceHoldToRecord =>
      'اضغطي مطوّلًا على الميكروفون لتسجيل رسالة صوتية';

  @override
  String get voiceSlideToCancel => 'اسحبي للإلغاء';

  @override
  String get voiceTooShort => 'استمرّي بالضغط مدة أطول لتسجيل رسالة صوتية.';

  @override
  String get voiceRecordingFailed =>
      'تعذّر إكمال التسجيل. يُرجى المحاولة مرة أخرى.';

  @override
  String get messageStateSending => 'جارٍ الإرسال';

  @override
  String get messageStateSent => 'تم الإرسال';

  @override
  String get messageStateDelivered => 'تم التسليم';

  @override
  String get messageStateRead => 'تمت القراءة';

  @override
  String get messageStateFailed => 'لم تُرسَل';

  @override
  String get messageContentNotAllowed =>
      'لم تُرسَل: في التعليق كلمات غير مسموح بها';

  @override
  String get messageStatePendingApproval => 'في انتظار المراجعة';

  @override
  String get messageStateRejected => 'لم تتم الموافقة';

  @override
  String messageRejectedReason(String reason) {
    return 'لم تتم الموافقة: $reason';
  }

  @override
  String get messageDeleted => 'تم حذف هذه الرسالة';

  @override
  String get messageRetry => 'إعادة المحاولة';

  @override
  String get messageDiscard => 'تجاهل';

  @override
  String get messageQueuedOffline => 'في انتظار الاتصال';

  @override
  String get replyAction => 'رد';

  @override
  String replyingTo(String name) {
    return 'رد على $name';
  }

  @override
  String get reactAction => 'تفاعل';

  @override
  String get copyAction => 'نسخ';

  @override
  String typingSingle(String name) {
    return '$name يكتب الآن…';
  }

  @override
  String typingMany(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count شخص يكتبون الآن…',
      many: '$count شخصًا يكتبون الآن…',
      few: '$count أشخاص يكتبون الآن…',
      two: 'شخصان يكتبان الآن…',
      one: 'شخص واحد يكتب الآن…',
      zero: 'لا أحد يكتب الآن…',
    );
    return '$_temp0';
  }

  @override
  String get loadingOlder => 'جارٍ تحميل الرسائل السابقة…';

  @override
  String get loadOlderFailed => 'تعذّر تحميل الرسائل السابقة.';

  @override
  String get messagesEmptyTitle => 'لا توجد رسائل بعد';

  @override
  String get messagesEmptyBody => 'ابدأ المحادثة بالسلام.';

  @override
  String get groupMembersTitle => 'الأعضاء';

  @override
  String get groupMemberRoleParent => 'ولي الأمر';

  @override
  String get groupMemberRoleTeacher => 'المعلم';

  @override
  String get groupMemberRoleAdmin => 'جَوِّد';

  @override
  String get groupApprovalNotice =>
      'تتم مراجعة الرسائل هنا من قِبَل جَوِّد قبل ظهورها للجميع.';

  @override
  String get callVoice => 'مكالمة صوتية';

  @override
  String get callGroup => 'مكالمة جماعية';

  @override
  String get callIncoming => 'مكالمة واردة';

  @override
  String get callConnecting => 'جارٍ الاتصال…';

  @override
  String get callReconnecting => 'جارٍ إعادة الاتصال…';

  @override
  String get callWaitingForReconnect =>
      'انقطع الاتصال. بانتظار عودة الطرف الآخر…';

  @override
  String get callEndedConnectionLost => 'انتهت المكالمة: انقطع الاتصال';

  @override
  String get callHistoryConnectionLost => 'انقطع الاتصال';

  @override
  String get callAccept => 'رد';

  @override
  String get callDecline => 'رفض';

  @override
  String get callEnd => 'إنهاء';

  @override
  String get callMute => 'كتم الصوت';

  @override
  String get callUnmute => 'إلغاء الكتم';

  @override
  String get callSpeaker => 'مكبر الصوت';

  @override
  String get callHistoryTitle => 'المكالمات';

  @override
  String get callHistoryEmpty => 'لا توجد مكالمات بعد';

  @override
  String get callOutcomeAnswered => 'تم الرد';

  @override
  String get callOutcomeMissed => 'فائتة';

  @override
  String get callOutcomeDeclined => 'مرفوضة';

  @override
  String get callOutcomeInProgress => 'جارية';

  @override
  String callDuration(int minutes, int seconds) {
    return '$minutes د $seconds ث';
  }

  @override
  String get callFailedMicrophone =>
      'يحتاج جَوِّد إلى إذن الميكروفون لإجراء المكالمات.';

  @override
  String get callFailedNotAllowed => 'هذه المكالمة غير متاحة.';

  @override
  String get callFailedOneLearnerLesson =>
      'هذا الدرس لطالب واحد، ولكل طفل آخر درسه الخاص.';

  @override
  String get callFailedOneLearnerLessonStart =>
      'أثناء الدرس تكون المكالمة لطالب واحد فقط.';

  @override
  String get callFailedNetwork =>
      'تعذّر إجراء المكالمة. تحقق من اتصالك وحاول مرة أخرى.';

  @override
  String get callOutgoing => 'جارٍ الاتصال…';

  @override
  String get callEnded => 'انتهت المكالمة';

  @override
  String get callSendMessageInstead => 'إرسال رسالة بدلاً من ذلك';

  @override
  String get callNoAnswer => 'لم يتم الرد';

  @override
  String get callMissedIncoming => 'مكالمة فائتة';

  @override
  String get callAgain => 'معاودة الاتصال';

  @override
  String get callRecordVoice => 'تسجيل رسالة صوتية';

  @override
  String get callMessage => 'رسالة';

  @override
  String get callIncomingVoice => 'مكالمة صوتية واردة';

  @override
  String get callAcademyName => 'Jawwid Academy';

  @override
  String get callVerifiedLabel => 'الحساب الرسمي للأكاديمية';

  @override
  String get callVerifiedExplain =>
      'هذا هو الحساب الرسمي للأكاديمية، وقد وثّقته الأكاديمية نفسها.';

  @override
  String get callRoleSupervisor => 'مشرف';

  @override
  String get callRoleManager => 'مدير';

  @override
  String get callRoleTeacher => 'معلّم';

  @override
  String get notificationsTitle => 'المستجدات';

  @override
  String get notificationsEmpty => 'لا يوجد جديد';

  @override
  String get notificationPermissionTitle => 'فعّل الإشعارات';

  @override
  String get notificationPermissionBody =>
      'الإشعارات هي الطريقة التي تصلك بها رسائل ومكالمات المعلّم في جَوِّد. اضغط «متابعة» ثم اسمح بها في الشاشة التالية.';

  @override
  String get notificationPermissionAction => 'فتح الإعدادات';

  @override
  String get profileTitle => 'حسابي';

  @override
  String get settingsTitle => 'الإعدادات';

  @override
  String get settingsLanguage => 'اللغة';

  @override
  String get settingsAppearance => 'المظهر';

  @override
  String get settingsAppearanceAuto => 'تلقائي';

  @override
  String get settingsAppearanceLight => 'الوضع الفاتح';

  @override
  String get settingsAppearanceDark => 'الوضع الداكن';

  @override
  String get settingsLanguageArabic => 'العربية';

  @override
  String get settingsLanguageEnglish => 'English';

  @override
  String get settingsLanguageSystem => 'تلقائي (لغة الحساب ثم الجهاز)';

  @override
  String get settingsNotifications => 'الإشعارات';

  @override
  String get settingsDevices => 'الأجهزة والجلسات';

  @override
  String get devicesThisDevice => 'هذا الجهاز';

  @override
  String devicesLastActive(String when) {
    return 'آخر نشاط $when';
  }

  @override
  String get devicesSignOutOther => 'تسجيل الخروج من هذا الجهاز';

  @override
  String devicesSignedIn(String date) {
    return 'تسجيل الدخول $date';
  }

  @override
  String get devicesJustNow => 'الآن';

  @override
  String devicesMinutesAgo(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'منذ $count دقيقة',
      many: 'منذ $count دقيقة',
      few: 'منذ $count دقائق',
      two: 'منذ دقيقتين',
      one: 'منذ دقيقة',
      zero: 'الآن',
    );
    return '$_temp0';
  }

  @override
  String devicesHoursAgo(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'منذ $count ساعة',
      many: 'منذ $count ساعة',
      few: 'منذ $count ساعات',
      two: 'منذ ساعتين',
      one: 'منذ ساعة',
      zero: 'الآن',
    );
    return '$_temp0';
  }

  @override
  String devicesDaysAgo(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'منذ $count يوم',
      many: 'منذ $count يومًا',
      few: 'منذ $count أيام',
      two: 'منذ يومين',
      one: 'منذ يوم',
      zero: 'اليوم',
    );
    return '$_temp0';
  }

  @override
  String get devicesNeverUsed => 'لم يُستخدم منذ تسجيل الدخول';

  @override
  String get devicesPlatformIphone => 'آيفون';

  @override
  String get devicesPlatformAndroid => 'هاتف أندرويد';

  @override
  String get devicesPlatformWeb => 'متصفح ويب';

  @override
  String get devicesPlatformUnknown => 'جهاز غير معروف';

  @override
  String devicesSignOutConfirmTitle(String device) {
    return 'تسجيل الخروج من $device؟';
  }

  @override
  String get devicesSignOutConfirmBody =>
      'سيحتاج ذلك الجهاز إلى كلمة المرور لتسجيل الدخول مرة أخرى.';

  @override
  String get devicesSignOutAllOthers => 'تسجيل الخروج من جميع الأجهزة الأخرى';

  @override
  String get devicesSignOutAllOthersConfirm =>
      'تسجيل الخروج من كل الأجهزة الأخرى؟ سيبقى هذا الجهاز وحده مسجّلًا الدخول.';

  @override
  String get devicesSignedOutOne => 'تم تسجيل الخروج من ذلك الجهاز';

  @override
  String devicesSignedOutOthers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'تم تسجيل الخروج من $count جهاز',
      many: 'تم تسجيل الخروج من $count جهازًا',
      few: 'تم تسجيل الخروج من $count أجهزة',
      two: 'تم تسجيل الخروج من جهازين',
      one: 'تم تسجيل الخروج من جهاز واحد',
      zero: 'لا توجد أجهزة أخرى مسجّلة الدخول',
    );
    return '$_temp0';
  }

  @override
  String get devicesSignOutFailed =>
      'تعذّر تسجيل خروج ذلك الجهاز. حاول مرة أخرى.';

  @override
  String get devicesEmpty => 'لا توجد جلسات نشطة';

  @override
  String get appLockTitle => 'قفل التطبيق';

  @override
  String appLockToggle(String platform) {
    String _temp0 = intl.Intl.selectLogic(platform, {
      'android': 'القفل ببصمة الإصبع أو الوجه (إن كان مدعومًا) أو قفل الشاشة',
      'other': 'القفل ببصمة الوجه أو الإصبع أو رمز المرور',
    });
    return '$_temp0';
  }

  @override
  String get appLockRequired =>
      'مطلوب لحسابات الموظفين: يطلب التطبيق بصمة الوجه أو بصمة الإصبع أو رمز مرور الهاتف عند فتحه.';

  @override
  String get appLockToggleSubtitle => 'اطلب فتح القفل عند العودة إلى التطبيق';

  @override
  String appLockUnavailable(String platform) {
    String _temp0 = intl.Intl.selectLogic(platform, {
      'android': 'لاستخدام قفل التطبيق، فعّل بصمة الإصبع أو قفل الشاشة على هذا الجهاز.',
      'other': 'لاستخدام قفل التطبيق، فعّل بصمة الوجه أو بصمة الإصبع أو رمز مرور على هذا الجهاز.',
    });
    return '$_temp0';
  }

  @override
  String get appLockOpenSettings => 'فتح الإعدادات';

  @override
  String get appLockTimeoutLabel => 'القفل تلقائيًا';

  @override
  String get appLockTimeoutImmediately => 'فورًا';

  @override
  String get appLockTimeoutOneMinute => 'بعد دقيقة واحدة';

  @override
  String get appLockTimeoutFifteenMinutes => 'بعد 15 دقيقة';

  @override
  String get appLockTimeoutOneHour => 'بعد ساعة واحدة';

  @override
  String get appLockReason => 'افتح قفل التطبيق';

  @override
  String get appLockLockedTitle => 'التطبيق مقفل';

  @override
  String get appLockLockedBody => 'افتح القفل لرؤية محادثاتك.';

  @override
  String get appLockUnlockAction => 'فتح القفل';

  @override
  String get appLockFailed => 'تعذّر فتح القفل. حاول مرة أخرى.';

  @override
  String get appLockOfferTitle => 'قفل التطبيق؟';

  @override
  String appLockOfferBody(String platform) {
    String _temp0 = intl.Intl.selectLogic(platform, {
      'android': 'استخدم بصمة الإصبع أو الوجه (إن كان مدعومًا) أو قفل الشاشة لفتح التطبيق، لتبقى محادثاتك خاصة إذا أمسك أحد غيرك بهاتفك. يمكنك تغيير ذلك في أي وقت من الإعدادات.',
      'other': 'استخدم بصمة الوجه أو بصمة الإصبع أو رمز المرور لفتح التطبيق، لتبقى محادثاتك خاصة إذا أمسك أحد غيرك بهاتفك. يمكنك تغيير ذلك في أي وقت من الإعدادات.',
    });
    return '$_temp0';
  }

  @override
  String get appLockOfferAccept => 'تفعيل';

  @override
  String get appLockOfferDecline => 'ليس الآن';

  @override
  String get searchHint => 'ابحث في محادثاتك';

  @override
  String get searchEmpty => 'لا توجد نتائج مطابقة';

  @override
  String get retryAction => 'إعادة المحاولة';

  @override
  String get cancelAction => 'إلغاء';

  @override
  String get okAction => 'حسنًا';

  @override
  String get closeAction => 'إغلاق';

  @override
  String get errorNetworkTitle => 'لا يوجد اتصال';

  @override
  String get errorNetworkBody => 'تحقق من اتصالك بالإنترنت وحاول مرة أخرى.';

  @override
  String get errorTimeoutTitle => 'الأمر يستغرق وقتًا أطول من المعتاد';

  @override
  String get errorServerTitle => 'حدث خطأ ما';

  @override
  String get errorServerBody => 'برجاء المحاولة بعد قليل.';

  @override
  String get errorForbiddenTitle => 'غير متاح';

  @override
  String get errorForbiddenBody => 'ليس لديك صلاحية الوصول إلى هذا.';

  @override
  String get errorNotFoundTitle => 'غير موجود';

  @override
  String get errorNotFoundBody => 'لم يعد هذا متاحًا.';

  @override
  String get todayLabel => 'اليوم';

  @override
  String get yesterdayLabel => 'أمس';

  @override
  String get filterAll => 'الكل';

  @override
  String get filterUnread => 'غير المقروءة';

  @override
  String get filterGroups => 'المجموعات';

  @override
  String get filterHeld => 'محجوزة';

  @override
  String get filterEmptyHeld => 'لا توجد رسائل محجوزة';

  @override
  String get filterEmptyHeldBody =>
      'لا توجد محادثة بها رسالة محجوزة تنتظر القرار.';

  @override
  String get heldRowLabel => 'محجوزة';

  @override
  String get heldPreview => 'رسالة محجوزة للمراجعة';

  @override
  String get filterFavorites => 'المفضلة';

  @override
  String get filterEmptyUnread => 'لا توجد رسائل غير مقروءة';

  @override
  String get filterEmptyUnreadBody => 'قرأت كل شيء. ستظهر الرسائل الجديدة هنا.';

  @override
  String get filterEmptyGroups => 'لا توجد مجموعات طلاب بعد';

  @override
  String get filterEmptyFavorites => 'لا توجد محادثات مفضلة';

  @override
  String get filterEmptyFavoritesBody =>
      'اضغط مطوّلًا على محادثة لإضافتها إلى المفضلة.';

  @override
  String get favoriteAction => 'إضافة إلى المفضلة';

  @override
  String get unfavoriteAction => 'إزالة من المفضلة';

  @override
  String get favoriteLabel => 'مفضلة';

  @override
  String get searchClear => 'مسح البحث';

  @override
  String get searchEmptyBody => 'يشمل البحث عناوين المحادثات والمجموعات.';

  @override
  String get archivedShow => 'عرض المؤرشفة';

  @override
  String get archivedHide => 'إخفاء المؤرشفة';

  @override
  String get chatArchiveTitle => 'الأرشيف';

  @override
  String get chatArchiveOpen => 'الأرشيف';

  @override
  String get chatArchiveDeadTitle => 'لا أحد متاح للرد';

  @override
  String get chatArchiveDeadBody =>
      'غادر أحد الأعضاء، أو حُذف أو عُطّل أحد الحسابات.';

  @override
  String get chatArchiveIdleTitle => 'بلا رسائل منذ 30 يومًا';

  @override
  String get chatArchiveIdleBody =>
      'الطرفان ما زالا موجودين لكن لم يكتب أحد منذ 30 يومًا. أي رسالة جديدة تعيد المحادثة إلى القائمة الرئيسية.';

  @override
  String get chatArchiveEmptyTitle => 'الأرشيف فارغ';

  @override
  String get chatArchiveEmptyBody =>
      'المحادثات التي لا أحد يستطيع الرد فيها، والمحادثات الهادئة منذ 30 يومًا، تظهر هنا.';

  @override
  String get chatArchiveErrorTitle => 'تعذّر تحميل الأرشيف';

  @override
  String get chatArchiveDeletePermanently => 'حذف نهائي';

  @override
  String get chatArchiveDeleteTitle => 'حذف هذه المحادثة نهائيًا؟';

  @override
  String chatArchiveDeleteBody(String title) {
    return 'سيتم حذف «$title» نهائيًا. لا يمكن التراجع عن ذلك، وسيُحذف معها كل الرسائل والوسائط.';
  }

  @override
  String get chatArchiveDeleted => 'تم حذف المحادثة نهائيًا.';

  @override
  String get chatArchiveDeleteFailed => 'تعذّر حذف المحادثة. حاول مرة أخرى.';

  @override
  String get callHistoryEmptyBody => 'ستظهر هنا المكالمات التي تشارك فيها.';

  @override
  String get callsUnavailableTitle => 'المكالمات غير متاحة بعد';

  @override
  String get callsUnavailableBody =>
      'لم يتم تفعيل المكالمات في هذا التطبيق بعد. لا ينقص حسابك شيء.';

  @override
  String get conversationActionsTitle => 'خيارات المحادثة';

  @override
  String get groupInfoTitle => 'معلومات المجموعة';

  @override
  String get groupLearnerLabel => 'الطالب';

  @override
  String get groupMemberUnresolved => 'عضو';

  @override
  String get memberMessageAction => 'مراسلة';

  @override
  String get myAccountTitle => 'حسابي';

  @override
  String get childrenTitle => 'الأبناء';

  @override
  String get childGroupLabel => 'المجموعة';

  @override
  String get childTeacherLabel => 'المعلم';

  @override
  String get childLevelLabel => 'المستوى';

  @override
  String get childSubscriptionLabel => 'باقة الدروس';

  @override
  String get childScheduleLabel => 'المواعيد';

  @override
  String get childrenEmpty => 'لا يوجد أبناء مرتبطون بحسابك بعد.';

  @override
  String get contactInfoTitle => 'معلومات التواصل';

  @override
  String get contactInfoUnavailable =>
      'لا يحتفظ التطبيق بأرقام هواتف أو عناوين بريد إلكتروني بعد.';

  @override
  String get fieldNotAvailableYet => 'غير متاح بعد';

  @override
  String get profileNoDirectContact =>
      'يمكنك التواصل مع المعلم داخل مجموعة ابنك.';

  @override
  String get messageActionsTitle => 'خيارات الرسالة';

  @override
  String get deleteAction => 'حذف';

  @override
  String get deleteForMeAction => 'حذف لدي';

  @override
  String get deleteForEveryoneAction => 'حذف لدى الجميع';

  @override
  String get deleteForMeExplainer => 'ستظل ظاهرة لبقية المشاركين.';

  @override
  String get deleteForEveryoneExplainer => 'ستُحذف من المحادثة لدى الجميع.';

  @override
  String get copiedConfirmation => 'تم النسخ';

  @override
  String get openAction => 'فتح';

  @override
  String get saveAction => 'حفظ';

  @override
  String get attachCamera => 'الكاميرا';

  @override
  String get attachPhoto => 'صورة';

  @override
  String get attachFile => 'ملف';

  @override
  String get attachVideo => 'فيديو';

  @override
  String get attachRecordVideo => 'تسجيل فيديو';

  @override
  String get videoRecordPermissionDenied =>
      'يحتاج جَوِّد إلى إذن لاستخدام الكاميرا والميكروفون لتسجيل فيديو. يمكنك السماح بذلك من الإعدادات.';

  @override
  String get cancelUpload => 'إلغاء الإرسال';

  @override
  String uploadingPercent(String percent) {
    return 'جارٍ الإرسال… $percent٪';
  }

  @override
  String get attachmentPhotoLabel => 'صورة';

  @override
  String get attachmentFileLabel => 'ملف';

  @override
  String get attachmentVoiceLabel => 'رسالة صوتية';

  @override
  String get attachmentVideoLabel => 'فيديو';

  @override
  String get attachmentSendTitle => 'إرسال هذه؟';

  @override
  String get attachmentTooLarge => 'هذا الملف أكبر من أن يُرسل.';

  @override
  String get attachmentTypeNotAllowed =>
      'لا يمكن إرسال هذا النوع من الملفات هنا.';

  @override
  String get attachmentPickFailed => 'تعذّر فتح ذلك. برجاء المحاولة مرة أخرى.';

  @override
  String get cameraPermissionDenied =>
      'يحتاج جَوِّد إلى إذن لاستخدام الكاميرا. يمكنك السماح بذلك من الإعدادات.';

  @override
  String get cameraUnavailable => 'لا توجد كاميرا متاحة على هذا الجهاز.';

  @override
  String get attachmentPermissionDenied =>
      'يحتاج جَوِّد إلى إذن للوصول إلى صورك. يمكنك السماح بذلك من الإعدادات.';

  @override
  String get attachmentUnsupported => 'لا يمكن اختيار الملفات على هذا الجهاز.';

  @override
  String get attachmentUploadFailed =>
      'تعذّر إرسال الملف. برجاء المحاولة مرة أخرى.';

  @override
  String get attachmentUploading => 'جارٍ الإرسال…';

  @override
  String unreadDividerLabel(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'رسائل جديدة ($count)',
      many: 'رسائل جديدة ($count)',
      few: 'رسائل جديدة ($count)',
      two: 'رسائل جديدة ($count)',
      one: 'رسائل جديدة ($count)',
      zero: 'رسائل جديدة ($count)',
    );
    return '$_temp0';
  }

  @override
  String get replyOriginalDeleted => 'الرسالة دي اتمسحت';

  @override
  String get scrollToLatest => 'الانتقال لآخر رسالة';

  @override
  String get replyOriginalUnavailable => 'الرسالة الأصلية';

  @override
  String get mediaAndFilesTitle => 'الوسائط والملفات';

  @override
  String get mediaPhotosTab => 'الصور';

  @override
  String get mediaFilesTab => 'الملفات';

  @override
  String get mediaVoiceTab => 'الصوتيات';

  @override
  String get mediaEmpty => 'لم تتم مشاركة أي شيء بعد';

  @override
  String get mediaEmptyBody =>
      'تظهر هنا الصور والملفات والرسائل الصوتية الخاصة بهذه المحادثة.';

  @override
  String get mediaLoadOlder => 'تحميل الأقدم';

  @override
  String get notificationsMuted => 'الإشعارات مكتومة';

  @override
  String get notificationsMutedExplainer => 'ستظل تصلك الرسائل.';

  @override
  String reactionCountSemantics(String emoji, int count) {
    return '$emoji، $count تفاعلات';
  }

  @override
  String reactionYoursSemantics(String emoji) {
    return '$emoji، من بينها تفاعلك';
  }

  @override
  String fileSizeKb(String size) {
    return '$size ك.ب';
  }

  @override
  String fileSizeMb(String size) {
    return '$size م.ب';
  }

  @override
  String storyRingUnviewed(String label) {
    return 'حالة غير مقروءة: $label';
  }

  @override
  String storyRingViewed(String label) {
    return 'حالة مقروءة: $label';
  }

  @override
  String get storyClose => 'إغلاق الحالة';

  @override
  String get storyPrevious => 'الحالة السابقة';

  @override
  String get storyNext => 'الحالة التالية';

  @override
  String get storyImageLabel => 'صورة الحالة';

  @override
  String get storyMediaFailed => 'لم نتمكّن من تحميل هذه الصورة.';

  @override
  String get storyUnavailable => 'هذه الحالة لم تعد متاحة.';

  @override
  String get storyVideoLabel => 'فيديو الحالة';

  @override
  String get storyVideoFailed => 'لم نتمكّن من تشغيل هذا الفيديو.';

  @override
  String get storyVideoRetry => 'إعادة المحاولة';

  @override
  String get storyTextLabel => 'حالة';

  @override
  String get storyVoiceLabel => 'حالة صوتية';

  @override
  String get storyVoiceFailed => 'لم نتمكّن من تشغيل هذه الرسالة الصوتية.';

  @override
  String get storyVoicePlay => 'تشغيل الحالة الصوتية';

  @override
  String get storyVoicePause => 'إيقاف الحالة الصوتية مؤقتًا';

  @override
  String get storyCtaWhatsApp => 'تواصل عبر واتساب';

  @override
  String get storyCtaMessage => 'أرسل رسالة';

  @override
  String get storyCtaLink => 'اعرف المزيد';

  @override
  String get storyCtaFailed => 'لم يُفتح. حاول مرة أخرى.';

  @override
  String get storiesEmpty => 'لا توجد حالات بعد';

  @override
  String get storiesEmptyBody => 'ستظهر هنا الحالات المنشورة إليك.';

  @override
  String systemGroupCreated(String learner) {
    return 'أُنشئت مجموعة الطالب لـ $learner';
  }

  @override
  String get systemGroupCreatedNoLearner => 'أُنشئت مجموعة الطالب';

  @override
  String systemGroupMembersUpdated(int added, int removed) {
    return 'تحدّث أعضاء المجموعة (+$added / −$removed)';
  }

  @override
  String get systemGroupArchived => 'أُرشفت المجموعة';

  @override
  String systemGroupSupervisorChanged(String name) {
    return 'أصبح $name مشرف هذه المجموعة';
  }

  @override
  String get systemGroupSupervisorChangedNoName => 'تغيّر مشرف هذه المجموعة';

  @override
  String systemDirectSupervisorChanged(String name) {
    return 'أصبح $name مشرفك؛ سجلّ المحادثة كما هو';
  }

  @override
  String get systemDirectSupervisorChangedNoName =>
      'تغيّر مشرفك؛ سجلّ المحادثة كما هو';

  @override
  String get systemGroupLearnerDetached =>
      'انتقل طفل من هذه المجموعة إلى مشرف آخر';

  @override
  String systemGroupLearnerAdded(String learner) {
    return 'انضم $learner إلى هذه المجموعة';
  }

  @override
  String get systemGroupLearnerAddedNoName => 'انضم طفل إلى هذه المجموعة';

  @override
  String systemCoverStarted(String cover, String supervisor) {
    return 'التغطية: $cover بدلًا من $supervisor';
  }

  @override
  String systemCoverExtended(String cover, String supervisor) {
    return 'التغطية مستمرة: $cover بدلًا من $supervisor';
  }

  @override
  String systemCoverEnded(String supervisor) {
    return 'انتهت التغطية؛ عادت المتابعة إلى $supervisor';
  }

  @override
  String get systemCoverStartedNoName => 'التغطية: مشرف بديل يتابع مؤقتًا';

  @override
  String get systemCoverEndedNoName => 'انتهت التغطية';

  @override
  String conversationCoverLine(String cover) {
    return 'التغطية: $cover';
  }

  @override
  String systemSeatJoined(String who) {
    return 'انضم $who للمساندة';
  }

  @override
  String systemSeatSteppedIn(String who) {
    return '$who يتابع هذه المحادثة';
  }

  @override
  String systemSeatLeft(String name) {
    return 'غادر $name';
  }

  @override
  String systemSeatLeftIdle(String name) {
    return 'غادر $name (لا نشاط)';
  }

  @override
  String systemSeatWho(String name, String role) {
    return '$name ($role)';
  }

  @override
  String get systemSeatSomeone => 'أحد أعضاء الفريق';

  @override
  String get systemSeatJoinedNoName => 'انضم أحد أعضاء الفريق';

  @override
  String get systemSeatSteppedInNoName => 'أحد أعضاء الفريق يتابع هذه المحادثة';

  @override
  String get systemSeatLeftNoName => 'غادر أحد أعضاء الفريق';

  @override
  String get seatRoleTeacherSupervisor => 'مشرف المعلمين';

  @override
  String get seatRoleSupervisor => 'مشرف';

  @override
  String get seatRoleManager => 'مدير';

  @override
  String get seatRoleAdministration => 'الإدارة';

  @override
  String get systemUpdate => 'تحديث من النظام';

  @override
  String get lessonTicketsHeader => 'الحصة';

  @override
  String get ticketReport => 'تقرير الحصة';

  @override
  String get ticketWriteReport => 'كتابة تقرير الحصة';

  @override
  String lessonsOtherLessons(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count حصة أخرى',
      many: '$count حصة أخرى',
      few: '$count حصص أخرى',
      two: 'حصتان أخريان',
      one: 'حصة أخرى',
    );
    return '$_temp0';
  }

  @override
  String get lessonsOtherLessonsTitle => 'حصص أخرى';

  @override
  String lessonsOtherUnreported(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count حصة أخرى بلا تقرير',
      many: '$count حصة أخرى بلا تقرير',
      few: '$count حصص أخرى بلا تقرير',
      two: 'حصتان أخريان بلا تقرير',
      one: 'حصة أخرى بلا تقرير',
    );
    return '$_temp0';
  }

  @override
  String get scheduleFilterAll => 'الكل';

  @override
  String scheduleFilterNeedsReport(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'تحتاج تقريرًا ($count)',
      many: 'تحتاج تقريرًا ($count)',
      few: 'تحتاج تقريرًا ($count)',
      two: 'تحتاج تقريرًا (2)',
      one: 'تحتاج تقريرًا (1)',
      zero: 'تحتاج تقريرًا',
    );
    return '$_temp0';
  }

  @override
  String get scheduleNeedsReportHeader => 'حصص لم يُكتب تقريرها';

  @override
  String get scheduleLessonNoActions => 'لا يوجد إجراء لهذه الحصة الآن.';

  @override
  String get scheduleLessonLoadFailed => 'تعذّر تحميل الحصة. حاول مرة أخرى.';

  @override
  String get ticketAbsence => 'غياب الطالب';

  @override
  String ticketLessonAt(String when) {
    return 'حصة $when';
  }

  @override
  String get reportCoveredLabel => 'ما تمت دراسته';

  @override
  String get reportHomeworkLabel => 'الواجب (اختياري)';

  @override
  String get reportRatingLabel => 'التقييم (اختياري)';

  @override
  String get reportNoteLabel => 'ملاحظة (اختياري)';

  @override
  String get ticketAbsenceHint => 'لم يصل اعتذار وانتهى وقت الحصة.';

  @override
  String get ticketSubmit => 'إرسال';

  @override
  String get ticketSent => 'تم الإرسال';

  @override
  String get ticketFailed => 'تعذّر الإرسال. حاول مرة أخرى.';

  @override
  String get ticketNoLongerAllowed =>
      'لم يعد بالإمكان تحديث هذه الحصة بهذه الطريقة.';

  @override
  String get certificateAlreadySuggested =>
      'هذه الشهادة مقترحة لهذا الطالب من قبل.';

  @override
  String get cardReportTitle => 'تقرير الحصة';

  @override
  String get cardAbsenceTitle => 'غياب عن الحصة';

  @override
  String get cardApologyTitle => 'اعتذار';

  @override
  String get cardTeacherApologyTitle => 'اعتذار المعلم عن الحصة';

  @override
  String get cardCancelledTitle => 'أُلغيت الحصة';

  @override
  String get cardTeacherAbsentTitle => 'لم تُعقد الحصة لغياب المعلم';

  @override
  String get cardLateApologyTitle => 'اعتذار متأخر';

  @override
  String get cardRulingExcusedTitle => 'قُبل الاعتذار';

  @override
  String get cardRulingCreditedTitle => 'سُجّلت الحصة غيابًا';

  @override
  String get cardUnderReview => 'قيد المراجعة من الإدارة';

  @override
  String get cardMakeupOwed => 'سيتم ترتيب حصة تعويضية.';

  @override
  String get cardCovered => 'ما تمت دراسته';

  @override
  String get cardHomework => 'الواجب';

  @override
  String get cardRating => 'التقييم';

  @override
  String get cardNote => 'ملاحظة';

  @override
  String get cardReason => 'السبب';

  @override
  String get cardMakeupLesson => 'الحصة التعويضية';

  @override
  String get cardMakeupInsteadOf => 'بدلًا من حصة';

  @override
  String get cardStaffReason => 'السبب (للإدارة والمعلم فقط)';

  @override
  String get cardStaffNote => 'ملاحظة (للإدارة والمعلم فقط)';

  @override
  String get cardFamilyDetails => 'تفاصيل من الأسرة (للإدارة والمعلم فقط)';

  @override
  String get excuseCategoryTravel => 'سفر';

  @override
  String get excuseCategoryIllness => 'مرض';

  @override
  String get excuseCategoryExams => 'امتحانات';

  @override
  String get excuseCategoryEmergency => 'ظرف طارئ';

  @override
  String get excuseCategoryOther => 'أخرى';

  @override
  String get ticketBookMakeup => 'حجز حصة التعويض';

  @override
  String get makeupPickDay => 'اختر يومًا';

  @override
  String get makeupPickTime => 'اختر وقتًا';

  @override
  String get makeupNoSlots =>
      'لا توجد أوقات متاحة خلال الأسبوعين القادمين، وستتولى الإدارة ترتيب الحصة التعويضية.';

  @override
  String get makeupBook => 'احجز';

  @override
  String makeupLength(int minutes) {
    return '$minutes دقيقة';
  }

  @override
  String get scheduleChangeNoOptions => 'لا توجد مواعيد أخرى متاحة حاليًا.';

  @override
  String get ticketLoadFailed => 'تعذّر تحميل الأوقات المتاحة. حاول مرة أخرى.';

  @override
  String get cardMakeupBookedTitle => 'حُجزت حصة تعويضية';

  @override
  String get cardMakeupResolvedTitle => 'تمت معالجة الحصة الفائتة';

  @override
  String get cardMakeupActionSubstitute => 'معلم بديل';

  @override
  String get cardMakeupActionCredit => 'رصيد للأسرة';

  @override
  String get cardMakeupActionExtension => 'تمديد الباقة';

  @override
  String get cardMakeupActionWaived => 'لا حاجة لحصة تعويضية';

  @override
  String get cardScheduleRequestedTitle => 'طلب تغيير المواعيد الثابتة';

  @override
  String get cardScheduleApprovedTitle => 'اعتُمدت المواعيد الجديدة';

  @override
  String get cardScheduleRejectedTitle => 'لم يُعتمد تغيير المواعيد';

  @override
  String cardEveryWeek(String when) {
    return 'كل $when';
  }

  @override
  String get tabSchedule => 'الجدول';

  @override
  String get scheduleEmpty => 'لا توجد حصص خلال الأسبوعين القادمين.';

  @override
  String get scheduleLoadFailed => 'تعذّر تحميل جدولك.';

  @override
  String get phaseUpcoming => 'قادمة';

  @override
  String get phaseInProgress => 'جارية';

  @override
  String get phaseAwaitingClose => 'بانتظار التقرير';

  @override
  String get phaseOverdue => 'تأخر التقرير';

  @override
  String get outcomeHeld => 'عُقدت';

  @override
  String get outcomeStudentApology => 'اعتذر الطالب';

  @override
  String get outcomeTeacherApology => 'اعتذر المعلم';

  @override
  String get outcomeAdminCancelled => 'أُلغيت';

  @override
  String get outcomeStudentNoShow => 'غاب الطالب';

  @override
  String get outcomeTeacherNoShow => 'غاب المعلم';

  @override
  String get outcomeRescheduled => 'نُقلت';

  @override
  String get lessonKindMakeup => 'تعويضية';

  @override
  String get cardTransferredTitle => 'معلم جديد';

  @override
  String cardTransferredBody(String teacher) {
    return 'سيتولى $teacher التدريس ابتداءً من الآن.';
  }

  @override
  String get cardHandoverTitle => 'طالب جديد';

  @override
  String get cardHandoverFrom => 'المعلم السابق';

  @override
  String get cardHandoverNote => 'ملاحظات التسليم';

  @override
  String get cardPausedTitle => 'توقف الحصص مؤقتًا';

  @override
  String cardPausedUntil(String date) {
    return 'حتى $date';
  }

  @override
  String get cardStoppedTitle => 'توقفت الحصص';

  @override
  String get cardReturnSoonTitle => 'تعود الحصص قريبًا';

  @override
  String cardReturnOn(String date) {
    return 'العودة يوم $date';
  }

  @override
  String get cardResumedTitle => 'عادت الحصص';

  @override
  String get cardBonusTitle => 'مكافأة لك';

  @override
  String get progressTitle => 'هذا الشهر';

  @override
  String get progressAttended => 'حضر';

  @override
  String get progressApologised => 'اعتذر';

  @override
  String get progressAbsent => 'غاب';

  @override
  String progressStreak(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count حصة متتالية',
      many: '$count حصة متتالية',
      few: '$count حصص متتالية',
      two: 'حصتان متتاليتان',
      one: 'حصة واحدة متتالية',
      zero: 'لا توجد سلسلة بعد',
    );
    return '$_temp0';
  }

  @override
  String progressAllTime(int count) {
    return '$count حصة حضرها إجمالًا';
  }

  @override
  String progressMakeupsOwed(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count حصة تعويضية مستحقة',
      few: '$count حصص تعويضية مستحقة',
      two: 'حصتان تعويضيتان مستحقتان',
      one: 'حصة تعويضية مستحقة',
    );
    return '$_temp0';
  }

  @override
  String progressNext(String when) {
    return 'الحصة القادمة: $when';
  }

  @override
  String progressLastCovered(String covered) {
    return 'آخر حصة: $covered';
  }

  @override
  String get progressCertificates => 'ستظهر الشهادات هنا.';

  @override
  String get progressUnavailable => 'التقدم غير متاح حاليًا.';

  @override
  String get scheduleViewList => 'قائمة';

  @override
  String get scheduleViewDay => 'يوم';

  @override
  String get scheduleViewWeek => 'أسبوع';

  @override
  String get scheduleViewMonth => 'شهر';

  @override
  String get calendarPrevious => 'السابق';

  @override
  String get calendarNext => 'التالي';

  @override
  String get calendarToday => 'اليوم';

  @override
  String get calendarLoadFailed => 'تعذّر تحميل جدولك. حاول مرة أخرى.';

  @override
  String calendarBooked(String hours) {
    return '$hours س من الحصص';
  }

  @override
  String calendarHeld(String hours) {
    return '$hours س منعقدة';
  }

  @override
  String calendarStudents(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count طالبًا',
      few: '$count طلاب',
      two: 'طالبان',
      one: 'طالب واحد',
      zero: 'لا طلاب',
    );
    return '$_temp0';
  }

  @override
  String calendarTrialStudents(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '+$count طالبًا تجريبيًا',
      few: '+$count طلاب تجريبيين',
      two: '+طالبان تجريبيان',
      one: '+طالب تجريبي',
    );
    return '$_temp0';
  }

  @override
  String calendarShiftUsed(String percent) {
    return '$percent من الشيفت محجوز';
  }

  @override
  String calendarEmptyInShift(String hours) {
    return '$hours س فارغة في الشيفت';
  }

  @override
  String calendarOutsideHours(String hours) {
    return '$hours س خارج الشيفت';
  }

  @override
  String get calendarLegendEmpty => 'وقت متاح بدون طالب';

  @override
  String get calendarLegendOutside => 'خارج الشيفت';

  @override
  String get calendarLegendLeave => 'إجازة';

  @override
  String get calendarLegendWork => 'ساعات العمل';

  @override
  String get calendarStatusActive => 'نشط';

  @override
  String get calendarStatusTrial => 'تجريبي';

  @override
  String get calendarStatusPaused => 'متوقف مؤقتاً';

  @override
  String get calendarOutsideShift => 'خارج الشيفت';

  @override
  String get calendarNoLessons => 'لا حصص';

  @override
  String calendarDayLessons(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count حصة',
      few: '$count حصص',
      two: 'حصتان',
      one: 'حصة واحدة',
      zero: 'لا حصص',
    );
    return '$_temp0';
  }

  @override
  String calendarTimesIn(String zone) {
    return 'الأوقات بتوقيت $zone';
  }

  @override
  String calendarHoursShort(String hours) {
    return '$hours س';
  }

  @override
  String get workloadTitle => 'هذا الشهر';

  @override
  String workloadHeld(int lessons, String hours) {
    return '$lessons حصة · $hours ساعة';
  }

  @override
  String workloadNeedsReport(int count) {
    return '$count بانتظار التقرير';
  }

  @override
  String workloadOnTime(String percent) {
    return '$percent من التقارير في موعدها';
  }

  @override
  String get supervisionChatTitle => 'الإشراف';

  @override
  String get supervisionChatSubtitle => 'قسم المعلمين · خاصة';

  @override
  String get supervisionTicketsHeader => 'الطلبات';

  @override
  String get ticketCertificate => 'اقتراح شهادة';

  @override
  String get ticketLeave => 'طلب إجازة';

  @override
  String get certificateFormTitle => 'اقتراح شهادة';

  @override
  String get certificateFormHint =>
      'يُرسل بشكل خاص إلى مشرف الطالب في العمليات ليقرر. عند قبوله تُصمَّم الشهادة وتُنشر في مجموعة الطالب، حيث تستلمها أنت وأولياء الأمر.';

  @override
  String get certificateStudent => 'الطالب';

  @override
  String get certificateTitleField => 'الشهادة';

  @override
  String get certificateTitleHint => 'مثال: جزء عمّ';

  @override
  String get certificateAchievement => 'الإنجاز';

  @override
  String get certificateAchievedOn => 'تاريخ الإنجاز';

  @override
  String get certificateGrade => 'التقدير (اختياري)';

  @override
  String get certificatePrintedName => 'الاسم كما يُكتب على الشهادة';

  @override
  String get certificateNote => 'ملاحظة للقسم (اختيارية)';

  @override
  String get leaveFormTitle => 'طلب إجازة';

  @override
  String get leaveFormHint =>
      'يُرسل بشكل خاص إلى قسم المعلمين. تُخصم الأيام المعتمدة من رصيدك.';

  @override
  String get leaveFirstDay => 'أول يوم';

  @override
  String get leaveLastDay => 'آخر يوم';

  @override
  String get leaveReason => 'السبب';

  @override
  String leaveDaysCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count يوم',
      many: '$count يومًا',
      few: '$count أيام',
      two: 'يومان',
      one: 'يوم واحد',
    );
    return '$_temp0';
  }

  @override
  String leaveBalanceNow(String balance) {
    return 'رصيدك الحالي: $balance';
  }

  @override
  String get leaveSameYear => 'أرسل طلبًا منفصلًا لكل عام.';

  @override
  String get leaveLastBeforeFirst => 'آخر يوم قبل أول يوم.';

  @override
  String get formRequired => 'مطلوب';

  @override
  String get formSend => 'إرسال';

  @override
  String get myLeaveTitle => 'إجازاتي';

  @override
  String myLeaveAllowance(String year) {
    return 'رصيد $year';
  }

  @override
  String get myLeaveUsed => 'المستخدم';

  @override
  String get myLeaveBalance => 'المتبقي';

  @override
  String get myLeaveNoAllowance => 'لم يُحدَّد بعد';

  @override
  String get myLeaveNoRequests => 'لا توجد طلبات إجازة هذا العام.';

  @override
  String get myLeaveRequest => 'طلب إجازة';

  @override
  String get myLeaveWithdraw => 'سحب';

  @override
  String get myLeaveWithdrawConfirm => 'سحب طلب الإجازة هذا؟';

  @override
  String get leaveStateRequested => 'بانتظار القرار';

  @override
  String get leaveStateApproved => 'معتمدة';

  @override
  String get leaveStateDeclined => 'غير معتمدة';

  @override
  String get leaveStateWithdrawn => 'مسحوبة';

  @override
  String get leaveStateCancelled => 'ملغاة';

  @override
  String get cardCertificateRequestedTitle => 'اقتراح شهادة';

  @override
  String get cardCertificateIssuedTitle => 'شهادة';

  @override
  String get cardCertificateDeclinedTitle => 'لم يُعتمد اقتراح الشهادة';

  @override
  String get cardCertificateAcceptedTitle => 'قُبل اقتراح الشهادة';

  @override
  String get cardCertificateAwardedTitle => 'شهادة تقدير';

  @override
  String get cardAwardType => 'التقدير';

  @override
  String get cardAwardPeriod => 'الفترة';

  @override
  String get cardAwardThanks => 'شكرًا لعطائك! الشهادة مرفقة.';

  @override
  String get cardLeaveRequestedTitle => 'طلب إجازة';

  @override
  String get cardLeaveApprovedTitle => 'تمت الموافقة على الإجازة';

  @override
  String get cardLeaveDeclinedTitle => 'لم تتم الموافقة على الإجازة';

  @override
  String get cardLeaveWithdrawnTitle => 'سُحب طلب الإجازة';

  @override
  String get cardLeaveCancelledTitle => 'أُلغيت الإجازة';

  @override
  String get cardAchievement => 'الإنجاز';

  @override
  String get cardGrade => 'التقدير';

  @override
  String get cardDays => 'الأيام';

  @override
  String get cardBalance => 'الرصيد';

  @override
  String get cardDaysReturned => 'أيام أُعيدت';

  @override
  String get cardCongratulations => 'مبارك! الشهادة مرفقة.';

  @override
  String get leaveNotAllowed =>
      'لا يمكن طلب هذه الأيام: تتداخل مع طلب آخر أو مضت.';

  @override
  String get progressCertificatesTitle => 'الشهادات';

  @override
  String get cardDisciplineWarningTitle => 'تنبيه';

  @override
  String get cardDisciplineDeduction1Title => 'الخصم الأول';

  @override
  String get cardDisciplineDeduction2Title => 'الخصم الثاني';

  @override
  String get cardDisciplineTemporaryTitle => 'إيقاف مؤقت';

  @override
  String get cardDisciplinePermanentTitle => 'إيقاف نهائي';

  @override
  String get cardViolation => 'ما حدث';

  @override
  String cardViolationLate(String minutes) {
    return 'تأخر $minutes دقيقة';
  }

  @override
  String get cardViolationNoShow => 'غياب عن الحصة';

  @override
  String get cardViolationApology => 'اعتذار عن الحصة';

  @override
  String get cardViolationAbsence => 'غياب';

  @override
  String get cardViolationComplaint => 'شكوى ثبتت';

  @override
  String chatTeacherOnLeave(String name, String date) {
    return '$name في إجازة حتى $date. تظل الرسائل تصله.';
  }

  @override
  String chatTeacherAway(String name, String date) {
    return '$name غير متاح حتى $date. تظل الرسائل تصله.';
  }

  @override
  String cardViolationStep(String step) {
    return 'المخالفة رقم $step هذا الشهر';
  }

  @override
  String get cardPayrollNote => 'يُحدَّد المبلغ في الرواتب.';

  @override
  String get trialGroupTitle => 'الحصص التجريبية';

  @override
  String get trialGroupSubtitle => 'المبيعات · للموظفين فقط';

  @override
  String get trialTicketsHeader => 'الحصص التجريبية';

  @override
  String get trialReportTitle => 'تقرير الحصة التجريبية';

  @override
  String get trialAttended => 'حضر';

  @override
  String get trialDidNotAttend => 'لم يحضر';

  @override
  String get trialCovered => 'ما تم في الحصة';

  @override
  String get trialRating => 'التقييم';

  @override
  String get trialNote => 'ملاحظة (اختيارية)';

  @override
  String get cardTrialBookedTitle => 'حُجزت حصة تجريبية';

  @override
  String get cardTrialCancelledTitle => 'أُلغيت الحصة التجريبية';

  @override
  String get cardTrialReportTitle => 'تقرير الحصة التجريبية';

  @override
  String get cardTrialNoShowTitle => 'لم يحضر الطالب الحصة التجريبية.';

  @override
  String get cardTrialSubscribedTitle => 'التحق الطالب بالدروس.';

  @override
  String get cardTrialNotSubscribedTitle => 'لم يلتحق الطالب بالدروس.';

  @override
  String get cardTrialLevel => 'المستوى';

  @override
  String get cardTrialCorrectionTitle => 'تم تصحيح النتيجة';

  @override
  String get cardTrialNewOutcome => 'الآن';

  @override
  String get callsSearchHint => 'ابحث بالاسم';

  @override
  String get callActionStart => 'بدء مكالمة';

  @override
  String get callActionNewLink => 'رابط مكالمة جديد';

  @override
  String get callActionSelectMember => 'اختيار عضو';

  @override
  String get callActionSchedule => 'جدولة مكالمة';

  @override
  String get callsSectionUpcoming => 'القادمة';

  @override
  String get callsSectionFavorites => 'المفضلة';

  @override
  String get callsSectionRecent => 'الأخيرة';

  @override
  String get callsUpcomingEmpty => 'لا توجد مكالمات مجدولة';

  @override
  String get callsUpcomingError => 'تعذّر تحميل المكالمات القادمة.';

  @override
  String get callsFavoritesEmpty => 'أضف محادثة إلى المفضلة لتتصل بها من هنا.';

  @override
  String get callsSearchNoMatch => 'لا توجد نتائج مطابقة لبحثك';

  @override
  String get callsUnnamed => 'محادثة بلا اسم';

  @override
  String get callBack => 'معاودة الاتصال';

  @override
  String get callDirectionOutgoing => 'صادرة';

  @override
  String get callDirectionIncoming => 'واردة';

  @override
  String callWhen(String day, String time) {
    return '$day، $time';
  }

  @override
  String get callPickerPeople => 'الأشخاص';

  @override
  String get callPickerGroups => 'المجموعات';

  @override
  String get callPickerEmpty => 'لا توجد محادثات للاختيار منها.';

  @override
  String get callPickerNoMatch => 'لا توجد محادثات تطابق بحثك';

  @override
  String get callRefusedParentGroup =>
      'يبدأ مكالمةَ المجموعة الموظفون أو المعلم فقط';

  @override
  String get callRefusedGeneric => 'المكالمات غير متاحة في هذه المحادثة';

  @override
  String get scheduledCallDefaultTitle => 'مكالمة مجدولة';

  @override
  String get scheduledCallLinkLabel => 'رابط مكالمة';

  @override
  String get scheduledCallStateOpen => 'متاحة الآن';

  @override
  String get scheduledCallStateUpcoming => 'مجدولة';

  @override
  String get scheduledCallJoin => 'انضمام';

  @override
  String get scheduledCallCancel => 'إلغاء المكالمة';

  @override
  String get scheduledCallCancelConfirmTitle => 'إلغاء هذه المكالمة؟';

  @override
  String get scheduledCallCancelConfirmBody =>
      'سيرى كل من في المحادثة أنها أُلغيت.';

  @override
  String get scheduledCallKeep => 'إبقاء';

  @override
  String get scheduledCallCancelled => 'أُلغيت المكالمة';

  @override
  String scheduledCallBy(String name) {
    return 'بواسطة $name';
  }

  @override
  String get scheduledCallJoinHint => 'يمكنك الانضمام قبل الموعد بعشر دقائق.';

  @override
  String get scheduledJoinNotJoinable =>
      'لا يمكن الانضمام إلى هذه المكالمة الآن';

  @override
  String get scheduledJoinWaitingForHost =>
      'تبدأ المكالمة عندما ينضم الموظفون أو المعلم';

  @override
  String get scheduledJoinBusy => 'أنهِ مكالمتك الحالية أولًا';

  @override
  String get callScheduleDate => 'التاريخ';

  @override
  String get callScheduleTime => 'الوقت';

  @override
  String get callScheduleTitleLabel => 'العنوان (اختياري)';

  @override
  String get callScheduleInPast => 'اختر وقتًا في المستقبل';

  @override
  String callSchedulePosted(String chat) {
    return 'تمت الجدولة — نُشرت في $chat';
  }

  @override
  String callLinkPosted(String chat) {
    return 'نُشر رابط المكالمة في $chat';
  }

  @override
  String get callLinkJoinNow => 'انضم الآن';

  @override
  String get callLinkOpenChat => 'فتح المحادثة';

  @override
  String get profilePhotoTitle => 'الصورة الشخصية';

  @override
  String get profilePhotoHint => 'يرى هذه الصورة كل من تتحدث معه.';

  @override
  String get profilePhotoAdd => 'إضافة صورة';

  @override
  String get profilePhotoChange => 'تغيير الصورة';

  @override
  String get profilePhotoRemove => 'إزالة الصورة';

  @override
  String get profilePhotoSaving => 'جارٍ الحفظ…';

  @override
  String get profilePhotoFailed => 'تعذّر حفظ الصورة. حاول مرة أخرى.';

  @override
  String get profilePhotoInvalid =>
      'استخدم صورة JPEG أو PNG أو WebP، بحجم ٦٤ × ٦٤ بكسل على الأقل وأقل من ٢ ميغابايت.';

  @override
  String get childrenPhotosTitle => 'صور الأطفال';

  @override
  String get childrenPhotosHint => 'تظهر في مجموعات طفلك لمعلمه ومشرفه.';

  @override
  String get starAction => 'تمييز بنجمة';

  @override
  String get unstarAction => 'إلغاء التمييز';

  @override
  String get pinAction => 'تثبيت الرسالة';

  @override
  String get unpinAction => 'إلغاء تثبيت الرسالة';

  @override
  String get starredMark => 'مميّزة بنجمة';

  @override
  String get pinnedMark => 'مثبّتة';

  @override
  String get pinnedBannerOne => 'رسالة مثبّتة';

  @override
  String pinnedBannerOf(int index, int total) {
    return 'رسالة مثبّتة $index من $total';
  }

  @override
  String get starredMessagesTitle => 'الرسائل المميّزة بنجمة';

  @override
  String get starredMessagesEmpty =>
      'لم تميّز أي رسالة بعد. اضغط مطولًا على رسالة واختر «تمييز بنجمة».';

  @override
  String get forwardAction => 'إعادة توجيه';

  @override
  String get forwardTitle => 'إعادة التوجيه إلى…';

  @override
  String get forwardEmpty => 'لا توجد محادثات لإعادة التوجيه إليها.';

  @override
  String forwardSendTo(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'إرسال إلى $count',
      zero: 'إرسال',
    );
    return '$_temp0';
  }

  @override
  String get forwardMax => 'يمكن اختيار ١٠ محادثات كحد أقصى.';

  @override
  String forwardDone(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'أُعيد توجيهها إلى $count محادثات',
      one: 'أُعيد توجيهها إلى محادثة واحدة',
    );
    return '$_temp0';
  }

  @override
  String get forwardedLabel => 'مُعاد توجيهها';

  @override
  String get sentBySupportLabel => 'أرسلها الدعم';

  @override
  String sentByCoveringLabel(String name, String supervisor) {
    return '$name، بدلًا من $supervisor';
  }

  @override
  String get editedMark => 'معدّلة';

  @override
  String get selectAction => 'تحديد';

  @override
  String get moreActions => 'المزيد';

  @override
  String selectedCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count رسائل محددة',
      one: 'رسالة محددة',
    );
    return '$_temp0';
  }

  @override
  String get cancelSelection => 'إلغاء التحديد';

  @override
  String get searchInChat => 'البحث في المحادثة';

  @override
  String get searchMessagesHint => 'ابحث في الرسائل';

  @override
  String get searchClose => 'إغلاق البحث';

  @override
  String get searchOlder => 'النتيجة الأقدم';

  @override
  String get searchNewer => 'النتيجة الأحدث';

  @override
  String get searchNoMatches => 'لا توجد رسائل مطابقة';

  @override
  String get searchFilterAll => 'الكل';

  @override
  String get searchFilterMedia => 'صور وفيديو';

  @override
  String get searchFilterFiles => 'ملفات';

  @override
  String get searchFilterVoice => 'رسائل صوتية';

  @override
  String get searchFilterLinks => 'لينكات';

  @override
  String get searchPickDate => 'الانتقال إلى تاريخ';

  @override
  String get searchNoMessagesFromDate => 'لا توجد رسائل من هذا التاريخ فصاعدًا';

  @override
  String get searchClearDate => 'إزالة التاريخ';

  @override
  String get mediaMediaTab => 'صور وفيديو';

  @override
  String get mediaLinksTab => 'لينكات';

  @override
  String get mediaOpenInChat => 'عرض في المحادثة';

  @override
  String get searchTooShort => 'اكتب حرفين على الأقل';

  @override
  String searchPosition(int index, String total) {
    return '$index من $total';
  }

  @override
  String get searchPeopleSection => 'الأشخاص';

  @override
  String get membersSearchHint => 'بحث في الأعضاء';

  @override
  String get membersSearchNone => 'لا يوجد عضو يطابق بحثك';

  @override
  String get searchMessagesSection => 'الرسائل';

  @override
  String get searchMessagesNone => 'لا توجد رسائل مطابقة في محادثاتك';

  @override
  String get chatThemeAction => 'سمة المحادثة';

  @override
  String get chatWallpaperBadType => 'هذه ليست صورة JPEG أو PNG أو WebP صالحة.';

  @override
  String get chatWallpaperTooLarge =>
      'الصورة كبيرة جدًا (4 ميغابايت على الأكثر).';

  @override
  String get chatWallpaperBadSize =>
      'يجب أن يكون طول الصورة وعرضها بين 200 و4096 بكسل.';

  @override
  String get chatWallpaperAnimated => 'لا يمكن استخدام صورة متحركة خلفيةً.';

  @override
  String get chatThemeHint =>
      'لك وحدك: تغيّر خلفية هذه المحادثة على كل أجهزتك، ولا يراها غيرك.';

  @override
  String get chatThemeDefault => 'الافتراضية';

  @override
  String get chatThemeLagoon => 'بحيرة';

  @override
  String get chatThemeSand => 'رمل';

  @override
  String get chatThemeRose => 'ورد';

  @override
  String get chatThemeSky => 'سماء';

  @override
  String get chatThemeLilac => 'ليلك';

  @override
  String get chatThemeOlive => 'زيتون';

  @override
  String get chatThemeSlate => 'رمادي';

  @override
  String get chatThemeDusk => 'غروب';

  @override
  String get chatWallpaperTitle => 'صورة خلفية';

  @override
  String get chatWallpaperChoose => 'اختيار صورة';

  @override
  String get chatWallpaperReplace => 'تغيير الصورة';

  @override
  String get chatWallpaperRemove => 'إزالة الصورة';

  @override
  String get teacherProfileTitle => 'الملف المهني للمعلم';

  @override
  String get teacherProfileSettingsEntry => 'الملف المهني';

  @override
  String get teacherProfileSettingsSubtitle => 'ما تقرؤه الأسر عنك';

  @override
  String get teacherProfileAboutSection => 'نبذة';

  @override
  String get teacherProfileBioLabel => 'نبذة تعريفية';

  @override
  String get teacherProfileBioHint => 'تعريف موجز للأسر.';

  @override
  String get teacherProfileProfessionalSection => 'المعلومات المهنية';

  @override
  String get teacherProfileSpecializationLabel => 'التخصص';

  @override
  String get teacherProfileQualificationsLabel => 'المؤهلات';

  @override
  String get teacherProfileExperienceLabel => 'الخبرة';

  @override
  String get teacherProfileLanguagesLabel => 'اللغات';

  @override
  String get teacherProfileLanguagesHint => 'افصل بين اللغات بفاصلة.';

  @override
  String get teacherProfileCertificatesSection => 'الشهادات';

  @override
  String get teacherProfileCertificatesEmpty => 'لا توجد شهادات بعد.';

  @override
  String get teacherProfileAddCertificate => 'إضافة شهادة';

  @override
  String get teacherProfileCertificateTitleLabel => 'اسم الشهادة';

  @override
  String get teacherProfileCertificateIssuerLabel => 'الجهة المانحة';

  @override
  String get teacherProfileCertificateYearLabel => 'سنة الإصدار';

  @override
  String get teacherProfileCertificateFile => 'اختيار ملف';

  @override
  String teacherProfileCertificateFileChosen(String name) {
    return '$name جاهز للرفع';
  }

  @override
  String get teacherProfileCertificateUploading => 'جارٍ الرفع…';

  @override
  String get teacherProfileCertificateOpen => 'فتح';

  @override
  String get teacherProfileCertificateRemove => 'حذف';

  @override
  String get teacherProfileCertificateRemoveTitle => 'حذف هذه الشهادة؟';

  @override
  String get teacherProfileCertificateRemoveBody =>
      'ستُزال من ملفك، ويُحذف الملف المرفوع.';

  @override
  String get teacherProfileCertificatePending => 'بانتظار المراجعة';

  @override
  String get teacherProfileCertificateApproved => 'معتمدة';

  @override
  String get teacherProfileCertificateRejected => 'غير مقبولة';

  @override
  String get teacherProfileSave => 'حفظ';

  @override
  String get teacherProfileSaving => 'جارٍ الحفظ…';

  @override
  String get teacherProfileSaved => 'تم الحفظ';

  @override
  String get teacherProfileEmptyTitle => 'أنشئ ملفك المهني';

  @override
  String get teacherProfileEmptyBody =>
      'عرِّف الأسر بخبرتك. يتم حفظ تعديلاتك وتظهر فوراً.';

  @override
  String get teacherProfileUnavailable => 'ملفك المهني غير متاح الآن.';

  @override
  String get teacherProfileCertificateTitleRequired => 'أدخل اسم الشهادة.';

  @override
  String get teacherProfileCertificateFileRequired => 'اختر ملفًا أولًا.';

  @override
  String get teacherProfileCertificateBadType => 'اختر ملف PDF أو JPEG أو PNG.';

  @override
  String get teacherProfileCertificateTooLarge =>
      'حجم الملف أكبر من ١٠ ميجابايت.';

  @override
  String get teacherProfileCertificateEdit => 'تعديل';

  @override
  String get teacherProfileCertificateEditTitle => 'تعديل الشهادة';

  @override
  String get teacherProfileCertificateEditNote =>
      'تعديل البيانات يُعيد إرسال الشهادة للمراجعة. الملف نفسه لا يتغير.';

  @override
  String get teacherProfileNameLabel => 'اسمك';

  @override
  String get teacherProfileNameSave => 'حفظ الاسم';

  @override
  String get teacherProfileNameSaved => 'تم حفظ الاسم';

  @override
  String get teacherProfileNameRequired => 'أدخل اسمك.';

  @override
  String get teacherProfilePhotoChoose => 'صورة الملف';

  @override
  String get teacherProfilePhotoReplace => 'تغيير الصورة';

  @override
  String get teacherProfilePhotoRemove => 'إزالة الصورة';

  @override
  String get teacherProfilePhotoRemoveTitle => 'إزالة صورتك؟';

  @override
  String get teacherProfilePhotoRemoveBody =>
      'سيظهر ملفك بالأحرف الأولى من اسمك بدلاً من الصورة.';

  @override
  String get teacherProfilePhotoUploading => 'جارٍ رفع الصورة…';

  @override
  String get teacherProfileCertificateSave => 'حفظ الشهادة';

  @override
  String get myProfileTitle => 'ملفي الشخصي';

  @override
  String get myProfileSettingsSubtitle => 'صورتك واسمك ونبذتك';

  @override
  String get profileAboutLabel => 'نبذة';

  @override
  String get profileAboutHint => 'نبذة قصيرة عنك';

  @override
  String get profileAboutEmpty => 'لا توجد نبذة بعد';

  @override
  String get profileNameLabel => 'الاسم';

  @override
  String get profileNameEmptyError => 'يُرجى إدخال الاسم';

  @override
  String get profileNameTooLongError => 'الاسم طويل جدًا';

  @override
  String get profileAboutTooLongError => 'النص طويل جدًا';

  @override
  String get profileEdit => 'تعديل';

  @override
  String get profileSave => 'حفظ';

  @override
  String get profileCancel => 'إلغاء';

  @override
  String get profileSaved => 'تم الحفظ';

  @override
  String get profileSaveFailed => 'تعذّر الحفظ. يُرجى المحاولة مرة أخرى.';

  @override
  String get profilePhotoRemoveFailed =>
      'تعذّر إزالة الصورة. يُرجى المحاولة مرة أخرى.';

  @override
  String get profilePhotoEditLabel => 'تغيير صورتك';

  @override
  String profileChildPhotoEditLabel(String name) {
    return 'تغيير صورة $name';
  }

  @override
  String profileChildEditTitle(String name) {
    return 'ملف $name';
  }

  @override
  String get profileLoadFailed => 'تعذّر تحميل ملفك الشخصي.';

  @override
  String get ticketReportChoose => 'ماذا حدث في هذه الحصة؟';

  @override
  String get ticketReportAttended => 'حضر الطالب';

  @override
  String get ticketReportNotAttended => 'لم يحضر الطالب';

  @override
  String get ticketAbsenceConfirm =>
      'سيُبلَّغ أعضاء المجموعة بأن الطالب لم يحضر هذه الحصة.';

  @override
  String get reportLessonNumberLabel => 'رقم الحصة';

  @override
  String get reportTopicsLabel => 'ماذا تعلّم الطالب؟';

  @override
  String get reportDetailsLabel => 'تفاصيل (اختياري، باختصار)';

  @override
  String get reportPerformanceLabel => 'مستوى الأداء في هذه الحصة';

  @override
  String get reportNextLabel => 'المطلوب للحصة القادمة';

  @override
  String get reportHomeworkDetailsLabel => 'تفاصيل الواجب (اختياري)';

  @override
  String get reportPrivateNoteLabel => 'ملاحظة خاصة (للمشرفين فقط)';

  @override
  String get reportNeedsCovered => 'اختر موضوعًا أو اكتب سطرًا قصيرًا.';

  @override
  String get reportEdit => 'تعديل التقرير';

  @override
  String get reportUpdated => 'تم تحديث التقرير';

  @override
  String get topicNewMemorization => 'حفظ جديد';

  @override
  String get topicRevision => 'مراجعة';

  @override
  String get topicRecitation => 'تلاوة';

  @override
  String get topicTajweed => 'أحكام التجويد';

  @override
  String get topicReading => 'قراءة';

  @override
  String get topicWriting => 'كتابة';

  @override
  String get topicGrammar => 'قواعد';

  @override
  String get topicVocabulary => 'مفردات';

  @override
  String get topicIslamicStudies => 'تربية إسلامية';

  @override
  String get topicAssessment => 'اختبار وتقييم';

  @override
  String get taskMemorizeNew => 'حفظ المقطع الجديد';

  @override
  String get taskRevisePrevious => 'مراجعة ما سبق';

  @override
  String get taskPractiseRecitation => 'التدرّب على التلاوة';

  @override
  String get taskPractiseReading => 'التدرّب على القراءة';

  @override
  String get taskWrittenHomework => 'واجب كتابي';

  @override
  String get taskPrepareNext => 'التحضير للدرس القادم';

  @override
  String get taskNothing => 'لا يوجد واجب';

  @override
  String get level5 => 'ممتاز';

  @override
  String get level4 => 'جيد جدًا';

  @override
  String get level3 => 'جيد';

  @override
  String get level2 => 'مقبول';

  @override
  String get level1 => 'يحتاج إلى متابعة';

  @override
  String get cardLessonNumber => 'رقم الحصة';

  @override
  String get cardNextLesson => 'المطلوب للحصة القادمة';

  @override
  String get cardPerformance => 'مستوى الأداء';

  @override
  String get cardCorrectedTitle => 'تم تصحيح سجل الحصة';

  @override
  String get cardCorrectedNow => 'السجل الآن';

  @override
  String get cardExcusedAfterTitle => 'عذر بعد بداية الحصة';

  @override
  String get cardReportCorrected => 'صحّحه المشرف';

  @override
  String get cardOutcomeHeld => 'حضر الطالب';

  @override
  String get cardOutcomeStudentNoShow => 'لم يحضر الطالب';

  @override
  String get cardOutcomeExcusedBefore => 'عذر للطالب قبل بداية الحصة';

  @override
  String get cardOutcomeExcusedAfter => 'عذر للطالب بعد بداية الحصة';

  @override
  String get cardOutcomeTeacherApology => 'اعتذار المعلم';

  @override
  String get cardOutcomeTeacherNoShow => 'غياب المعلم';

  @override
  String get cardOutcomeCancelled => 'ملغاة';

  @override
  String get makeupOtherTime => 'موعد آخر متفق عليه';

  @override
  String get makeupAgreedHint =>
      'سجّل الحصة التعويضية بعد الاتفاق مع الأسرة على الموعد.';

  @override
  String makeupChosen(String when) {
    return 'الموعد المختار: $when';
  }

  @override
  String get groupChildrenTitle => 'الأطفال في هذه المجموعة';

  @override
  String groupChildAge(int age) {
    String _temp0 = intl.Intl.pluralLogic(
      age,
      locale: localeName,
      other: '$age سنة',
      many: '$age سنة',
      few: '$age سنوات',
      two: 'سنتان',
      one: 'سنة واحدة',
    );
    return '$_temp0';
  }

  @override
  String get groupChildAgeLabel => 'العمر';

  @override
  String get groupChildCourse => 'الدورة';

  @override
  String get groupChildSchedule => 'أيام ومواعيد الحصص';

  @override
  String get groupChildPackage => 'الباقة';

  @override
  String groupChildPackageLessons(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count حصة',
      many: '$count حصة',
      few: '$count حصص',
      two: 'حصتان',
      one: 'حصة واحدة',
    );
    return '$_temp0';
  }

  @override
  String get groupChildTeacher => 'المعلم';

  @override
  String get groupChildNotSet => 'غير محدد';

  @override
  String get groupChildNoSchedule => 'لا توجد مواعيد ثابتة بعد';

  @override
  String groupChildMinutes(int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: '$minutes دقيقة',
      many: '$minutes دقيقة',
      few: '$minutes دقائق',
      two: 'دقيقتان',
      one: 'دقيقة واحدة',
    );
    return '$_temp0';
  }

  @override
  String get signupOpen => 'أول مرة؟ جهّز حسابك';

  @override
  String get signupTitle => 'تجهيز حسابك';

  @override
  String get signupEmailIntro =>
      'أدخل البريد الإلكتروني الذي سجّلته عند التحاقكم بالأكاديمية.';

  @override
  String get signupEmailLabel => 'البريد الإلكتروني';

  @override
  String get signupEmailInvalid => 'أدخل بريدًا إلكترونيًا صحيحًا.';

  @override
  String get signupSendCode => 'احصل على الرمز';

  @override
  String get signupCodeSent =>
      'سيرسل إليك مشرفك رمزًا من 6 أرقام عبر واتساب. أدخله أدناه مع كلمة المرور التي تريدها.';

  @override
  String get signupCodeLabel => 'الرمز المكوّن من 6 أرقام';

  @override
  String get signupPasswordLabel => 'كلمة مرور جديدة (4 أحرف على الأقل)';

  @override
  String get signupPasswordConfirmLabel => 'أعد كتابة كلمة المرور';

  @override
  String get signupPasswordTooShort => 'استخدم 4 أحرف على الأقل.';

  @override
  String get signupPasswordsDiffer => 'كلمتا المرور غير متطابقتين.';

  @override
  String get signupFinish => 'جهّز حسابي';

  @override
  String get signupCodeInvalid =>
      'البريد الإلكتروني والرمز غير متطابقين. تأكد أنك كتبت البريد بشكل صحيح وأنك تستخدم الرمز الذي وصلك.';

  @override
  String get signupNewCode => 'أرسل لي الرمز مرة أخرى';

  @override
  String get signupTooMany => 'محاولات كثيرة. حاول مرة أخرى بعد دقائق.';

  @override
  String get signupFailed => 'حدث خطأ. حاول مرة أخرى.';

  @override
  String get resetOpen =>
      'نسيت كلمة المرور؟ لديّ رمز الدخول الأول أو رمز إعادة التعيين';

  @override
  String get resetTitle => 'تعيين كلمة المرور';

  @override
  String get resetIntro =>
      'اطلب من الأكاديمية رمزًا لمرة واحدة، ثم أدخل بيانات الدخول والرمز وكلمة مرور جديدة تختارها بنفسك. لن يعرفها أحد غيرك.';

  @override
  String get resetUsernameLabel => 'بيانات الدخول (البريد الإلكتروني)';

  @override
  String get resetUsernameRequired => 'أدخل بيانات الدخول.';

  @override
  String get resetCodeLabel => 'الرمز المكوّن من 6 أرقام';

  @override
  String get resetCodeInvalid =>
      'هذا الرمز غير صالح أو منتهي أو مستخدم من قبل. اطلب رمزًا جديدًا من الأكاديمية.';

  @override
  String get resetFinish => 'تعيين كلمة المرور';

  @override
  String get recoveryOpen => 'نسيت كلمة المرور؟';

  @override
  String get changePasswordTitle => 'تغيير كلمة المرور';

  @override
  String get changePasswordCurrentLabel => 'كلمة المرور الحالية';

  @override
  String get changePasswordWrongCurrent => 'هذه ليست كلمة مرورك الحالية.';

  @override
  String get changePasswordCurrentRequired => 'أدخل كلمة مرورك الحالية.';

  @override
  String get changePasswordUnchanged =>
      'اختر كلمة مرور مختلفة عن كلمة مرورك الحالية.';

  @override
  String get changePasswordAction => 'تغيير كلمة المرور';

  @override
  String get changePasswordDone =>
      'تم تغيير كلمة المرور. سُجِّل خروجك من أجهزتك الأخرى.';

  @override
  String get recoveryTitle => 'استعادة حسابك';

  @override
  String get recoveryIntro =>
      'اختر ما تحتاج المساعدة فيه. لن يستغرق الأمر سوى دقيقة.';

  @override
  String get recoveryUnavailable =>
      'لاستعادة حسابك، اطلب من مشرفك رمز إعادة تعيين لمرة واحدة، ثم أدخله هنا.';

  @override
  String get recoveryForgotPassword => 'نسيت كلمة المرور';

  @override
  String get recoveryForgotPasswordHint =>
      'أولياء الأمور: سنرسل رمزًا إلى البريد الإلكتروني الذي تسجّل الدخول به.';

  @override
  String get recoveryForgotEmail => 'نسيت بريدي الإلكتروني';

  @override
  String get recoveryForgotEmailHint =>
      'سنرسل رمزًا عبر واتساب إلى رقم الهاتف المسجّل لك لدى الأكاديمية.';

  @override
  String get recoveryHaveCode => 'لديّ رمز الدخول الأول أو رمز إعادة التعيين';

  @override
  String get recoveryHaveCodeHint =>
      'أعطاك مشرفك رمز الدخول الأول أو رمز إعادة التعيين، وهو يعمل مرة واحدة.';

  @override
  String get recoveryStillStuck =>
      'ما زلت تواجه مشكلة؟ يمكن لمشرفك أن يرسل لك رمز إعادة تعيين لمرة واحدة.';

  @override
  String recoveryStep(int number, int total) {
    return 'الخطوة $number من $total';
  }

  @override
  String get recoverySendCode => 'إرسال الرمز';

  @override
  String get recoveryResend => 'إرسال رمز جديد';

  @override
  String recoveryResendIn(int seconds) {
    return 'إرسال رمز جديد بعد $seconds ث';
  }

  @override
  String get recoveryResent => 'تم إرسال رمز جديد. يعمل أحدث رمز فقط.';

  @override
  String get recoveryContinue => 'متابعة';

  @override
  String get recoveryChangeEmail => 'استخدام بريد إلكتروني آخر';

  @override
  String get recoveryChangePhone => 'استخدام رقم آخر';

  @override
  String get recoveryCodeFormat => 'أدخل أرقام الرمز الستة.';

  @override
  String get recoveryCodeInvalid =>
      'الرمز غير صحيح أو انتهت صلاحيته. تحقّق منه، أو اطلب رمزًا جديدًا.';

  @override
  String get forgotPasswordTitle => 'إعادة تعيين كلمة المرور';

  @override
  String get forgotPasswordIntro =>
      'أولياء الأمور: اكتبوا البريد الإلكتروني الذي تسجّلون الدخول به وسنرسل لكم رمزًا من 6 أرقام. المعلمون والموظفون: لا يُرسل شيء من هنا، فرمزكم يأتي من مشرفكم؛ ارجعوا واختاروا «لديّ رمز الدخول الأول أو رمز إعادة التعيين».';

  @override
  String forgotPasswordCodeSent(String email, int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: '$minutes دقيقة',
      many: '$minutes دقيقة',
      few: '$minutes دقائق',
      two: 'دقيقتين',
      one: 'دقيقة واحدة',
    );
    return 'إذا كان $email حساب وليّ أمر، فإن رمزًا من 6 أرقام في الطريق إليه. يعمل الرمز لمدة $_temp0؛ تحقّق من مجلد الرسائل غير المرغوب فيها إن لم تجده. ثم اختر كلمة مرور جديدة. المعلمون والموظفون: لا يُرسل شيء من هنا؛ رمزكم يأتي من مشرفكم.';
  }

  @override
  String get forgotEmailTitle => 'معرفة بريد تسجيل الدخول';

  @override
  String get forgotEmailIntro =>
      'أدخل رقم هاتفك المسجّل لدى الأكاديمية، وسنرسل إليه رمزًا من 6 أرقام عبر واتساب.';

  @override
  String get forgotEmailPhoneLabel => 'رقم الهاتف';

  @override
  String get forgotEmailPhoneHint =>
      'إذا لم يكن رقمك مصريًا، فابدأ بـ + ثم رمز الدولة.';

  @override
  String get forgotEmailPhoneInvalid => 'أدخل رقم هاتفك.';

  @override
  String forgotEmailCodeSent(int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: '$minutes دقيقة',
      many: '$minutes دقيقة',
      few: '$minutes دقائق',
      two: 'دقيقتين',
      one: 'دقيقة واحدة',
    );
    return 'إذا كان هذا الرقم مسجّلًا لدى الأكاديمية، فإن رمزًا من 6 أرقام في الطريق إليك عبر واتساب. يعمل الرمز لمدة $_temp0.';
  }

  @override
  String get forgotEmailFound => 'بريدك الإلكتروني لتسجيل الدخول هو:';

  @override
  String get forgotEmailFoundMany =>
      'رقم الهاتف هذا مرتبط بأكثر من حساب. اختر الحساب الذي تريده:';

  @override
  String get forgotEmailSignIn => 'تسجيل الدخول بهذا البريد';

  @override
  String get forgotEmailSetPassword => 'نسيت كلمة المرور أيضًا';

  @override
  String get studentProfileTitle => 'ملف الطالب';

  @override
  String get studentProfileView => 'عرض الملف';

  @override
  String get studentProfileTeacher => 'المعلّم المسؤول';

  @override
  String get studentProfileSchedule => 'مواعيد الحصص';

  @override
  String studentProfileTimeZone(String zone) {
    return 'المواعيد بتوقيت $zone';
  }

  @override
  String get studentProfileNotYoursTitle => 'لا يمكنك فتح ملف هذا الطالب';

  @override
  String get studentProfileNotYoursBody => 'يراه معلّم الطالب فقط.';

  @override
  String get myPaymentsTitle => 'المدفوعات';

  @override
  String get myPaymentsSettingsSubtitle => 'أقساطك وما تم دفعه';

  @override
  String get billingPlanLabel => 'الخطة';

  @override
  String billingPlanMonths(int months) {
    String _temp0 = intl.Intl.pluralLogic(
      months,
      locale: localeName,
      other: 'خطة $months شهر',
      many: 'خطة $months شهرًا',
      few: 'خطة $months أشهر',
      two: 'خطة شهرين',
      one: 'خطة شهر واحد',
    );
    return '$_temp0';
  }

  @override
  String get billingNoPlan => 'لا توجد خطة';

  @override
  String get billingMethodLabel => 'طريقة الدفع';

  @override
  String get billingMethodInvoice => 'فاتورة';

  @override
  String get billingMethodBankTransfer => 'تحويل بنكي';

  @override
  String get billingNotSet => 'غير محدد';

  @override
  String get billingPaidTotal => 'المدفوع';

  @override
  String get billingOutstandingTotal => 'المتبقي';

  @override
  String get billingOverdueTotal => 'منه متأخر';

  @override
  String get billingInstalmentsTitle => 'الأقساط';

  @override
  String get billingStatusOverdue => 'متأخر';

  @override
  String get billingStatusDue => 'مستحق اليوم';

  @override
  String get billingStatusUpcoming => 'قادم';

  @override
  String get billingStatusPaid => 'مدفوع';

  @override
  String get billingFamily => 'العائلة';

  @override
  String billingDueOn(String date) {
    return 'يستحق في $date';
  }

  @override
  String billingPaidOn(String date, String method) {
    return 'دُفع في $date · $method';
  }

  @override
  String billingPaidOnNoMethod(String date) {
    return 'دُفع في $date';
  }

  @override
  String billingDaysLate(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'متأخر $days يوم',
      many: 'متأخر $days يومًا',
      few: 'متأخر $days أيام',
      two: 'متأخر يومين',
      one: 'متأخر يومًا واحدًا',
    );
    return '$_temp0';
  }

  @override
  String billingDaysUntil(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'بعد $days يوم',
      many: 'بعد $days يومًا',
      few: 'بعد $days أيام',
      two: 'بعد يومين',
      one: 'بعد يوم واحد',
    );
    return '$_temp0';
  }

  @override
  String get billingEmptyTitle => 'لا توجد مدفوعات بعد';

  @override
  String get billingEmptyBody => 'ستظهر أقساطك هنا.';

  @override
  String get billingDeniedTitle => 'تظهر المدفوعات لأولياء أمور الأسرة';

  @override
  String get billingDeniedBody => 'إن كان لديك سؤال، تواصل مع الأكاديمية.';

  @override
  String get tabPayments => 'المدفوعات';

  @override
  String get tabSubscriptions => 'الباقات';

  @override
  String subscriptionMonthCount(int months) {
    String _temp0 = intl.Intl.pluralLogic(
      months,
      locale: localeName,
      other: '$months شهر',
      many: '$months شهرًا',
      few: '$months أشهر',
      two: 'شهران',
      one: 'شهر واحد',
    );
    return '$_temp0';
  }

  @override
  String subscriptionLessonCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count حصة',
      many: '$count حصة',
      few: '$count حصص',
      two: 'حصتان',
      one: 'حصة واحدة',
      zero: '0 حصة',
    );
    return '$_temp0';
  }

  @override
  String subscriptionPlanLessons(String months, String lessons) {
    return '$months — $lessons';
  }

  @override
  String get subscriptionNone => 'لا توجد باقة حصص بعد';

  @override
  String subscriptionLessonsLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'بقيت $count حصة',
      many: 'بقيت $count حصة',
      few: 'بقيت $count حصص',
      two: 'بقيت حصتان',
      one: 'بقيت حصة واحدة',
      zero: 'لم تبقَ حصص',
    );
    return '$_temp0';
  }

  @override
  String subscriptionGraceLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'تبقّت $count حصة سماح',
      many: 'تبقّت $count حصة سماح',
      few: 'تبقّت $count حصص سماح',
      two: 'تبقّت حصتا سماح',
      one: 'تبقّت حصة سماح واحدة',
      zero: 'لم تبقَ حصص سماح',
    );
    return '$_temp0';
  }

  @override
  String get subscriptionStateOpen => 'فعّال';

  @override
  String get subscriptionStateGrace => 'بانتظار الباقة التالية';

  @override
  String get subscriptionStateLocked => 'متوقف';

  @override
  String get subscriptionLessonsUsedUp => 'انتهت الحصص';

  @override
  String subscriptionOverdueSince(String label, String date) {
    return 'القسط $label متأخر منذ $date';
  }

  @override
  String get subscriptionRequestRenewal => 'طلب الباقة التالية';

  @override
  String get subscriptionRenewalRequested => 'تم طلب الباقة التالية';

  @override
  String get lockBannerTitle => 'حجز الحصص الجديدة متوقف مؤقتًا';

  @override
  String lockBannerChildBalance(String name) {
    return '$name: انتهت الحصص';
  }

  @override
  String lockBannerChildOverdue(String name, String label, String date) {
    return '$name: القسط $label متأخر منذ $date';
  }

  @override
  String lockBannerChildPaused(String name) {
    return '$name: توقّف حجز الحصص الجديدة';
  }

  @override
  String get lockBannerGeneric =>
      'المحادثة تبقى مفتوحة، والحصص المحجوزة مسبقًا تُقام في موعدها.';

  @override
  String get lockBannerOpenSubscriptions => 'عرض الباقات';

  @override
  String get packageClosedTitle => 'انتهت هذه الباقة';

  @override
  String get packageClosedRead =>
      'ما زال بإمكانكم قراءة كل الرسائل والتقارير والبطاقات في هذه المجموعة. تعود الكتابة بمجرد تجديد الباقة.';

  @override
  String packageClosedCovered(String name, int count, String from, String to) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name: $count حصة، من $from إلى $to',
      many: '$name: $count حصة، من $from إلى $to',
      few: '$name: $count حصص، من $from إلى $to',
      two: '$name: حصتان، من $from إلى $to',
      one: '$name: حصة واحدة، من $from إلى $to',
      zero: '$name: لا حصص، من $from إلى $to',
    );
    return '$_temp0';
  }

  @override
  String packageClosedCoveredShort(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name: $count حصة',
      many: '$name: $count حصة',
      few: '$name: $count حصص',
      two: '$name: حصتان',
      one: '$name: حصة واحدة',
      zero: '$name: لا حصص',
    );
    return '$_temp0';
  }

  @override
  String get packageClosedHow =>
      'للتجديد افتحوا «الباقات» واطلبوا الباقة التالية، أو أخبروا المشرف. تفتح المجموعة من جديد تلقائيًا فور تسجيل التجديد.';

  @override
  String reportLessonOf(int number, int total) {
    return 'الحصة $number من $total';
  }

  @override
  String cardLessonNumberOf(int number, int total) {
    return '$number من $total';
  }

  @override
  String get outcomeSuspended => 'موقوفة';

  @override
  String get outcomeSuspendedPayment => 'موقوفة — الدفع';

  @override
  String get cardLessonsPausedTitle => 'توقّف حجز الحصص الجديدة';

  @override
  String get cardLessonsPausedBody =>
      'الحصص المحجوزة مسبقًا تُقام في موعدها، والمحادثة تبقى مفتوحة.';

  @override
  String get cardSubscriptionLockedTitle => 'توقّف حجز الحصص الجديدة — الدفع';

  @override
  String get cardSubscriptionLockedHint =>
      'الحصص المحجوزة مسبقًا تُقام في موعدها. لحجز حصص جديدة، اطلبوا الباقة التالية أو ادفعوا القسط من «الباقات».';

  @override
  String get cardSubscriptionUnlockedTitle => 'عادت الحصص الجديدة';

  @override
  String get roleSales => 'المبيعات';

  @override
  String get roleSuperAdmin => 'المدير العام';

  @override
  String get conversationsEmptyBodySales =>
      'ستظهر هنا مجموعات الحصص التجريبية ومحادثاتك.';

  @override
  String get internalNoteLabel => 'ملاحظة داخلية';

  @override
  String get trialGroupNotMember => 'لست عضوًا في هذه المجموعة بعد.';

  @override
  String get trialGroupJoin => 'انضم إلى هذه المجموعة';

  @override
  String get salesSearchHint => 'ابحث عن ولي أمر أو عائلة';

  @override
  String get salesSearchEmpty => 'لم يُعثر على أولياء أمور';

  @override
  String get salesSearchTruncated =>
      'تُعرض أولى النتائج فقط. اكتب المزيد لتضييق البحث.';

  @override
  String salesChildrenCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count ابن',
      many: '$count ابنًا',
      few: '$count أبناء',
      two: 'ابنان',
      one: 'ابن واحد',
      zero: 'لا أبناء',
    );
    return '$_temp0';
  }

  @override
  String get salesPaymentsDenied => 'المدفوعات غير متاحة لحسابك.';

  @override
  String get billingCurrencyLabel => 'العملة';

  @override
  String get billingStatusVoided => 'ملغى';

  @override
  String salesPaidRecordedBy(String date, String method, String name) {
    return 'دُفع في $date · $method · سجّله $name';
  }

  @override
  String salesVoidedBy(String name, String reason) {
    return 'ألغاه $name: $reason';
  }

  @override
  String get salesOtherPaymentsTitle => 'دفعات أخرى';

  @override
  String salesRefundedAmount(String amount) {
    return 'استُرد $amount';
  }

  @override
  String salesVoidedReason(String reason) {
    return 'أُلغي: $reason';
  }

  @override
  String get salesRecordPayment => 'تسجيل دفعة';

  @override
  String get salesVoid => 'إلغاء';

  @override
  String get salesPaidOnLabel => 'تاريخ الدفع';

  @override
  String get salesReferenceLabel => 'المرجع (اختياري)';

  @override
  String get salesRecordSave => 'تسجيل';

  @override
  String get salesVoidTitle => 'إلغاء هذا القسط؟';

  @override
  String get salesVoidFinal => 'الإلغاء نهائي: لا يمكن دفع هذا القسط بعد ذلك.';

  @override
  String get salesVoidReasonLabel => 'السبب';

  @override
  String get salesVoidConfirm => 'إلغاء القسط';

  @override
  String get salesBillingStateConflict =>
      'سبق دفع هذا القسط أو إلغاؤه. تم تحديث القائمة.';

  @override
  String get salesBillingInvalid => 'تحقّق من التاريخ والمرجع ثم حاول مجددًا.';

  @override
  String get salesWriteFailed => 'تعذّر الحفظ. حاول مرة أخرى.';

  @override
  String get settingsDateTime => 'التاريخ والوقت';

  @override
  String settingsDateTimeSubtitle(String zone) {
    return 'المنطقة الزمنية: $zone';
  }

  @override
  String get timeZoneSetAutomatically => 'الضبط تلقائيًا';

  @override
  String get timeZoneAutomaticHint =>
      'يستخدم المنطقة الزمنية لهاتفك، وتتغيّر من تلقاء نفسها عند السفر.';

  @override
  String get timeZoneLabel => 'المنطقة الزمنية';

  @override
  String get timeZoneUnknown => 'غير معروفة بعد';

  @override
  String get timeZoneAppliesTo =>
      'تظهر مواعيد الحصص والتذكيرات والإشعارات بهذه المنطقة الزمنية.';

  @override
  String get timeZoneSearchHint => 'ابحث عن مدينة';

  @override
  String get timeZoneNoMatch => 'لا توجد منطقة زمنية مطابقة.';

  @override
  String get timeZoneSaveFailed =>
      'تعذّر تغيير المنطقة الزمنية. حاول مرة أخرى.';

  @override
  String get billingAmountDueTitle => 'المبلغ المستحق';

  @override
  String get billingPay => 'ادفع';

  @override
  String billingPaidOfTotal(String paid, String total) {
    return 'دُفع $paid من $total';
  }

  @override
  String billingPeriod(String start, String end) {
    return '$start – $end';
  }

  @override
  String get billingConfirmingPayment =>
      'جارٍ تأكيد دفعتك، وقد يستغرق ذلك دقيقة.';

  @override
  String get billingLiveOneToOneService =>
      'دروس قرآن فردية مباشرة، تجمع بين معلّم واحد وطالب واحد عبر اتصال مباشر. لا يتم تسجيل الدروس.';

  @override
  String get billingPaySheetTitle => 'كيف تريد أن تدفع؟';

  @override
  String get billingPayByCard => 'الدفع بالبطاقة';

  @override
  String get billingPayByCardHint => 'تُفتح صفحة دفع آمنة';

  @override
  String get billingBankTransferHint => 'حوّل المبلغ ثم ارفع إيصال التحويل';

  @override
  String get billingCardFailureLead => 'لم تنجح آخر محاولة للدفع بالبطاقة:';

  @override
  String get billingCardFailureNext =>
      'جرّبوا بطاقة أخرى أو ادفعوا بالتحويل البنكي.';

  @override
  String get billingCardFailureInsufficientFunds =>
      'رفض البنك الدفع لعدم كفاية الرصيد.';

  @override
  String get billingCardFailureExpiredCard => 'البطاقة منتهية الصلاحية.';

  @override
  String get billingCardFailureIncorrectCvc => 'رمز التحقق (CVC) غير صحيح.';

  @override
  String get billingCardFailureIncorrectNumber => 'رقم البطاقة غير صحيح.';

  @override
  String get billingCardFailureAuthentication =>
      'لم يكتمل تحقق البنك (3D Secure).';

  @override
  String get billingCardFailureProcessingError =>
      'حدث خطأ أثناء معالجة البطاقة.';

  @override
  String get billingCardFailureDeclined => 'رفض البنك الدفع بالبطاقة.';

  @override
  String get billingPaymentsUnavailable =>
      'الدفع بالبطاقة غير متاح حاليًا. يمكنك الدفع بالتحويل البنكي.';

  @override
  String get billingNoLongerOpen =>
      'تم دفع هذا المبلغ أو لم يعد مطلوبًا. تم تحديث القائمة.';

  @override
  String get billingReceiptPendingNotice =>
      'يوجد إيصال تحويل لهذا الطلب بانتظار مراجعة الأكاديمية. إن دفعت بالبطاقة أيضًا فقد يُخصم المبلغ مرتين.';

  @override
  String get billingReceiptPendingCardPaused =>
      'سيُتاح الدفع بالبطاقة مجددًا إذا تعذّر على الأكاديمية تأكيد التحويل.';

  @override
  String get billingCouldNotOpen => 'تعذّر فتح الصفحة. حاول مرة أخرى.';

  @override
  String get billingTransferAmount => 'المبلغ المطلوب تحويله';

  @override
  String get billingBankName => 'البنك';

  @override
  String get billingAccountName => 'اسم صاحب الحساب';

  @override
  String get billingIban => 'رقم الآيبان (IBAN)';

  @override
  String get billingAccountNumber => 'رقم الحساب';

  @override
  String get billingSwift => 'رمز السويفت (SWIFT)';

  @override
  String get billingCopy => 'نسخ';

  @override
  String get billingCopied => 'تم النسخ';

  @override
  String get billingNoBankAccount =>
      'لم تُضف الأكاديمية بياناتها البنكية بعد. اطلبها من المشرف.';

  @override
  String get billingUploadReceiptTitle => 'رفع إيصال التحويل';

  @override
  String get billingReceiptPhoto => 'صورة';

  @override
  String get billingReceiptCamera => 'الكاميرا';

  @override
  String get billingReceiptPdf => 'ملف PDF';

  @override
  String get billingReceiptFileHint =>
      'لقطة شاشة أو ملف PDF للتحويل: JPEG أو PNG أو WebP أو PDF، بحد أقصى 10 ميغابايت.';

  @override
  String get billingReceiptAttachedPhoto => 'تم إرفاق صورة';

  @override
  String get billingReceiptRemove => 'إزالة';

  @override
  String billingReceiptAmountLabel(String currency) {
    return 'المبلغ الذي حوّلته ($currency)';
  }

  @override
  String get billingReceiptDateLabel => 'تاريخ التحويل';

  @override
  String get billingReceiptNoteLabel => 'ملاحظة (اختياري)';

  @override
  String get billingReceiptSend => 'إرسال الإيصال';

  @override
  String get billingReceiptSent =>
      'تم إرسال الإيصال، وستؤكده الأكاديمية قريبًا.';

  @override
  String get billingReceiptNeedFile => 'أرفق الإيصال أولًا.';

  @override
  String get billingReceiptBadAmount => 'أدخل المبلغ الذي حوّلته.';

  @override
  String get billingReceiptWrongType =>
      'استخدم صورة JPEG أو PNG أو WebP، أو ملف PDF.';

  @override
  String get billingReceiptTooLarge => 'حجم الملف أكبر من 10 ميغابايت.';

  @override
  String get billingReceiptPickDenied =>
      'اسمح بالوصول من الإعدادات، ثم حاول مرة أخرى.';

  @override
  String get billingReceiptPickFailed =>
      'تعذّر استخدام هذا الملف. جرّب ملفًا آخر.';

  @override
  String get billingReceiptInvalid =>
      'تحقّق من المبلغ والتاريخ، ثم حاول مرة أخرى.';

  @override
  String get billingReceiptsTitle => 'إيصالات التحويل';

  @override
  String get billingReceiptPending => 'قيد التحقق';

  @override
  String get billingReceiptApproved => 'مقبول';

  @override
  String get billingReceiptRejected => 'مرفوض';

  @override
  String billingReceiptRejectReason(String reason) {
    return 'السبب: $reason';
  }

  @override
  String billingTransferredOn(String date) {
    return 'حُوِّل في $date';
  }

  @override
  String get billingInvoicesTitle => 'الفواتير';

  @override
  String billingInvoiceIssued(String date) {
    return 'صدرت في $date';
  }

  @override
  String get billingInvoiceRefunded => 'مُستردّة';

  @override
  String get billingInvoicePartiallyRefunded => 'مُستردّة جزئيًا';

  @override
  String get billingInvoiceDownload => 'تنزيل';

  @override
  String billingRefundedAmount(String amount) {
    return 'استُرِدّ $amount';
  }

  @override
  String get billingMethodCard => 'بطاقة';

  @override
  String get billingMethodCash => 'نقدًا';

  @override
  String get billingTooManyAttempts =>
      'محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.';

  @override
  String get billingReceiptNotAccepted =>
      'تعذّرت إضافة هذا الإيصال: إما أن المبلغ دُفع أو أُغلق، أو أن هناك إيصالات أخرى ما زالت قيد التحقق.';

  @override
  String get signInKeepSignedIn => 'إبقائي مسجّلًا للدخول على هذا الجهاز';

  @override
  String get webPortalTitle => 'بوابة الويب مخصّصة للمعلمين';

  @override
  String get webPortalFamilyBody => 'برجاء استخدام تطبيق جَوِّد على هاتفك.';

  @override
  String get webPortalStaffBody =>
      'برجاء استخدام لوحة التحكم (Admin Web)، أو تطبيق جَوِّد على هاتفك.';

  @override
  String get voiceNoteWebUnavailable =>
      'يمكن تسجيل الرسائل الصوتية من تطبيق الهاتف.';

  @override
  String get materialsTitle => 'المواد التعليمية';

  @override
  String get activityLoadFailed => 'تعذّر تحميل هذا الدرس.';

  @override
  String get materialsEntrySubtitle =>
      'المكتبة وتدريب هذا الأسبوع وخريطة الحفظ';

  @override
  String get materialsTabLibrary => 'المكتبة';

  @override
  String get materialsTabPractice => 'تدريب هذا الأسبوع';

  @override
  String get materialsTabOpened => 'ما فُتح هذا الأسبوع';

  @override
  String get materialsOpenedEmpty => 'لم يُفتح شيء هذا الأسبوع بعد';

  @override
  String get materialsOpenedWeekNote =>
      'يبدأ الأسبوع السبت وينتهي الجمعة بتوقيت الأكاديمية.';

  @override
  String materialsOpenedLast(String when) {
    return 'آخر فتح $when';
  }

  @override
  String get materialsSubjectQuran => 'القرآن الكريم';

  @override
  String get materialsSubjectArabic => 'اللغة العربية';

  @override
  String get materialsSubjectIslamic => 'التربية الإسلامية';

  @override
  String get materialsStrandMemorization => 'الحفظ';

  @override
  String get materialsStrandRecitation => 'التلاوة';

  @override
  String get materialsStrandWordMeanings => 'معاني الكلمات';

  @override
  String get materialsStrandTafsir => 'التفسير';

  @override
  String get materialsKindActivity => 'نشاط تفاعلي';

  @override
  String get materialsKindAudio => 'صوت';

  @override
  String get materialsKindVideo => 'فيديو';

  @override
  String get materialsKindPdf => 'ملف PDF';

  @override
  String get materialsKindImage => 'صورة';

  @override
  String get materialsAgeAll => 'كل الأعمار';

  @override
  String materialsAgeBand(String band) {
    return 'الأعمار $band';
  }

  @override
  String materialsAgeForChild(String band) {
    return '$band · عمر طفلك';
  }

  @override
  String get materialsLibraryEmpty =>
      'لا توجد مواد بعد لهذه المادة وهذا العمر.';

  @override
  String get materialsUnavailable => 'تعذّر تحميل المواد التعليمية.';

  @override
  String materialsAyahRange(String surah, String from, String to) {
    return 'سورة $surah، الآيات $from–$to';
  }

  @override
  String materialsWholeSurah(String surah) {
    return 'سورة $surah';
  }

  @override
  String get materialsItemGone => 'لم تعد هذه المادة في المكتبة.';

  @override
  String get materialsOpenExternally => 'فتح في المتصفح';

  @override
  String get materialsCannotOpen => 'تعذّر فتحه على هذا الجهاز.';

  @override
  String get materialsPlayFailed => 'تعذّر التشغيل.';

  @override
  String get reportPracticeLabel => 'تدريب هذا الأسبوع';

  @override
  String get reportPracticeAddAyahs => 'إضافة آيات';

  @override
  String get reportPracticeAddItem => 'من المكتبة';

  @override
  String get reportPracticeKeep => 'يبقى التدريب كما هو ما لم تغيّره.';

  @override
  String get reportSurahLabel => 'السورة';

  @override
  String get reportAyahFrom => 'من الآية';

  @override
  String get reportAyahTo => 'إلى الآية';

  @override
  String reportAyahInvalid(String count) {
    return 'الآيات من 1 إلى $count، والأولى لا تأتي بعد الأخيرة.';
  }

  @override
  String get reportAdd => 'إضافة';

  @override
  String get reportPickerSearch => 'ابحث في المكتبة';

  @override
  String get reportPickerEmpty => 'لا توجد مواد منشورة مطابقة.';

  @override
  String get slotsMorning => 'الصباح';

  @override
  String get slotsAfternoon => 'بعد الظهر';

  @override
  String get slotsEvening => 'المساء';

  @override
  String slotsFreeCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count وقت متاح',
      many: '$count وقتًا متاحًا',
      few: '$count أوقات متاحة',
      two: 'وقتان متاحان',
      one: 'وقت واحد متاح',
      zero: 'لا أوقات متاحة',
    );
    return '$_temp0';
  }

  @override
  String slotsExcept(String dates) {
    return 'عدا $dates';
  }

  @override
  String get slotsLocked => 'الحصص متوقفة — الدفع';

  @override
  String get slotsNone => 'لا توجد أوقات متاحة حاليًا.';

  @override
  String changeTimeSummary(String from, String to) {
    return '$from ← $to';
  }

  @override
  String get weeklyNoCurrent => 'لا توجد مواعيد أسبوعية بعد.';

  @override
  String get childScheduleTitle => 'المواعيد';

  @override
  String get childScheduleEntrySubtitle => 'المواعيد الأسبوعية والحصص القادمة';

  @override
  String get childScheduleWeekly => 'المواعيد الأسبوعية';

  @override
  String get childScheduleUpcoming => 'الأسابيع الأربعة القادمة';

  @override
  String get childScheduleNoLessons =>
      'لا توجد حصص خلال الأسابيع الأربعة القادمة.';

  @override
  String get childSchedulePending =>
      'طلب تغيير المواعيد بانتظار تأكيد الإدارة.';

  @override
  String get childScheduleLoadFailed => 'تعذّر تحميل المواعيد.';

  @override
  String childLessonMovedFrom(String when) {
    return 'اتنقلت من $when';
  }

  @override
  String get childLessonExcused => 'بعذر';

  @override
  String get cardMovedTitle => 'تغيّر موعد الحصة';

  @override
  String get cardMovedByFamily => 'غيّرته الأسرة';

  @override
  String get cardMovedByTeacher => 'غيّره المعلم';

  @override
  String get cardMovedByStaff => 'غيّرته الإدارة';

  @override
  String workloadMoved(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'نُقلت $count حصة',
      many: 'نُقلت $count حصة',
      few: 'نُقلت $count حصص',
      two: 'نُقلت حصتان',
      one: 'نُقلت حصة واحدة',
      zero: 'لم تُنقل أي حصة',
    );
    return '$_temp0';
  }

  @override
  String get filterStarred => 'المميّزة بنجمة';

  @override
  String get mgmtFilterWaiting => 'تنتظر ردّنا';

  @override
  String get mgmtFilterJoined => 'انضممت إليها';

  @override
  String get mgmtFilterArchived => 'المؤرشفة';

  @override
  String get mgmtFilterArchive => 'الأرشيف';

  @override
  String get mgmtFilterLabel => 'تصفية المحادثات';

  @override
  String get mgmtFilterEmpty => 'لا توجد محادثات في هذا العرض.';

  @override
  String get mgmtSupervisorTabs => 'المشرفون';

  @override
  String mgmtTabUnread(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count غير مقروءة',
      many: '$count غير مقروءة',
      few: '$count غير مقروءة',
      two: 'غير مقروءتان',
      one: 'غير مقروءة واحدة',
      zero: 'لا غير مقروءة',
    );
    return '$_temp0';
  }

  @override
  String get mgmtLabelFilter => 'تصفية حسب التصنيف';

  @override
  String mgmtWaitedLabel(String age) {
    return 'تنتظر منذ $age';
  }

  @override
  String mgmtWaitMinutes(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count دقيقة',
      many: '$count دقيقة',
      few: '$count دقائق',
      two: 'دقيقتان',
      one: 'دقيقة',
    );
    return '$_temp0';
  }

  @override
  String mgmtWaitHours(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count ساعة',
      many: '$count ساعة',
      few: '$count ساعات',
      two: 'ساعتان',
      one: 'ساعة',
    );
    return '$_temp0';
  }

  @override
  String mgmtWaitDays(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count يوم',
      many: '$count يومًا',
      few: '$count أيام',
      two: 'يومان',
      one: 'يوم',
    );
    return '$_temp0';
  }

  @override
  String get mgmtRowYou => 'أنت';

  @override
  String get mgmtRowMentioned => 'إشارة إليك';

  @override
  String mgmtRowCoveringFor(String name) {
    return 'تغطية عن $name';
  }

  @override
  String get mgmtRowCovering => 'تغطية';

  @override
  String mgmtRowListDraftFrom(String name) {
    return 'مسودة من $name:';
  }

  @override
  String get mgmtActionPin => 'تثبيت المحادثة';

  @override
  String get mgmtActionUnpin => 'إلغاء التثبيت';

  @override
  String get mgmtActionLabels => 'التصنيفات…';

  @override
  String get mgmtActions => 'خيارات المحادثة';

  @override
  String get mgmtActionFailed => 'تعذّر الحفظ. حاول مرة أخرى.';

  @override
  String get labelsTitle => 'التصنيفات';

  @override
  String get labelsHint =>
      'تُشارَك التصنيفات كما تحدّدها الأكاديمية فقط: المشرف وبديله والمدير والمشرف العام. لا تراها الأسر ولا المعلمون.';

  @override
  String get labelsNone => 'لا توجد تصنيفات بعد.';

  @override
  String get labelsNewTitle => 'تصنيف جديد';

  @override
  String get labelsNameLabel => 'اسم التصنيف';

  @override
  String get labelsColorLabel => 'اللون';

  @override
  String labelsColorOption(String n) {
    return 'اللون $n';
  }

  @override
  String get labelsAdd => 'إضافة';

  @override
  String get labelsRename => 'إعادة تسمية';

  @override
  String get labelsRecolor => 'تغيير اللون';

  @override
  String get labelsDelete => 'حذف التصنيف';

  @override
  String labelsChipMore(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '+$count',
    );
    return '$_temp0';
  }

  @override
  String get chatsOfflineBanner =>
      'غير متصل بالتحديثات الفورية. تُعرض آخر نسخة محفوظة.';

  @override
  String handoverMine(String name) {
    return '$name يتولى محادثاتك.';
  }

  @override
  String handoverHolding(String name) {
    return 'أنت تتولى محادثات $name.';
  }

  @override
  String get handoverTakeBack => 'استرداد محادثاتي';

  @override
  String get handoverEnd => 'إنهاء التسليم';

  @override
  String get handoverOpen => 'تسليم المحادثات';

  @override
  String get handoverTitle => 'تسليم المحادثات';

  @override
  String get handoverHint =>
      'يتولى البديل كل مجموعات المشرف ومحادثاته الخاصة مع أولياء الأمور. في المجموعات يظهر باسم المشرف، وفي المحادثات الخاصة يكتب باسمه هو. يبقى للمشرف وصول كامل. ينتهي التسليم عندما يسترد المشرف محادثاته أو ينهيه مديره.';

  @override
  String get handoverPrimary => 'المشرف';

  @override
  String get handoverSubstitute => 'البديل';

  @override
  String get handoverChoose => 'اختر…';

  @override
  String get handoverGo => 'تسليم';

  @override
  String get handoverNow => 'من يتولى المحادثات الآن';

  @override
  String get handoverNone => 'لا أحد يتولى محادثات أحد حاليًا.';

  @override
  String get handoverNothing => 'لا توجد محادثات يمكنك تسليمها.';

  @override
  String handoverLine(String sub, String primary) {
    return '$sub يتولى محادثات $primary';
  }

  @override
  String coverAwayBanner(String backup) {
    return 'أنت في غياب. $backup يغطي أسرك.';
  }

  @override
  String coverScheduledBanner(String backup) {
    return '$backup سيغطي أسرك.';
  }

  @override
  String coverCoveringBanner(String name) {
    return 'أنت تغطي أسر $name.';
  }

  @override
  String get coverExtend => 'تمديد';

  @override
  String get coverEndNow => 'إنهاء التغطية الآن';

  @override
  String get archiveTabDead => 'لا أحد متاح للرد';

  @override
  String get archiveTabIdle => 'بلا رسائل منذ 30 يومًا';

  @override
  String get archiveTabsLabel => 'أقسام الأرشيف';

  @override
  String get archiveSectionEmpty => 'لا توجد محادثات في هذا القسم.';

  @override
  String get trialBadge => 'تجريبية';

  @override
  String get signupLocked => 'أدخلت رمزًا خاطئًا مرات كثيرة. تواصل مع المشرف.';

  @override
  String get feedbackEntryTitle => 'ملاحظات عن المعلّم';

  @override
  String get feedbackEntrySubtitle => 'إشادة أو اقتراح أو شكوى';

  @override
  String get feedbackShortcutPraise => 'الثناء على المعلّم';

  @override
  String get feedbackShortcutProblem => 'الإبلاغ عن مشكلة';

  @override
  String feedbackTeacherLine(String name) {
    return 'المعلّم: $name';
  }

  @override
  String get feedbackHistoryTitle => 'ملاحظاتك السابقة';

  @override
  String get feedbackEmpty => 'لم ترسل أي ملاحظة بعد';

  @override
  String get feedbackEmptyBody =>
      'أخبر الإدارة بما يسير على ما يرام، أو بما يمكن أن يكون أفضل.';

  @override
  String get feedbackNoTeacher => 'لم يُعيَّن معلّم لهذا الطفل بعد.';

  @override
  String get feedbackNew => 'ملاحظة جديدة';

  @override
  String feedbackSentOn(String date) {
    return 'أُرسلت في $date';
  }

  @override
  String get feedbackStatusReceived => 'وصلت';

  @override
  String get feedbackStatusInReview => 'قيد المراجعة';

  @override
  String get feedbackStatusResolved => 'تمّت معالجتها';

  @override
  String get feedbackResponseLabel => 'ردّ الإدارة';

  @override
  String get feedbackNewReply => 'ردّ جديد من الإدارة';

  @override
  String get feedbackOpenReply => 'اضغط لقراءته';

  @override
  String get feedbackItemGone => 'هذه الملاحظة لم تعد متاحة.';

  @override
  String get feedbackCategoryLabel => 'ما نوع ملاحظتك؟';

  @override
  String get feedbackCategoryPraise => 'إشادة';

  @override
  String get feedbackCategorySuggestion => 'اقتراح';

  @override
  String get feedbackCategoryComplaint => 'شكوى';

  @override
  String get feedbackChooseCategory => 'اختر نوع الملاحظة.';

  @override
  String get feedbackBodyLabel => 'ملاحظتك';

  @override
  String get feedbackBodyHint => 'اكتب ما حدث، أو ما تودّ أن يتغيّر.';

  @override
  String get feedbackBodyRequired => 'اكتب ملاحظتك أولًا.';

  @override
  String get feedbackPrivacyNote =>
      'تراجع الإدارة كل ملاحظة، ولا يرى المعلّم اسم كاتبها.';

  @override
  String get feedbackSubmit => 'إرسال';

  @override
  String get feedbackSent => 'شكرًا لك. وصلت ملاحظتك إلى الإدارة.';

  @override
  String get feedbackLimit => 'أرسلت ملاحظات كثيرة اليوم. حاول مرة أخرى غدًا.';

  @override
  String get feedbackNotFound =>
      'لا يوجد الآن معلّم لهذا الطفل لتُرسل ملاحظة عنه.';

  @override
  String get feedbackDenied =>
      'إرسال الملاحظات عن المعلّمين متاح لأولياء الأمور فقط.';

  @override
  String get feedbackContentNotAllowed =>
      'في ملاحظتك كلمات غير مسموح بها. عدّلها ثم أرسلها مرة أخرى.';

  @override
  String get feedbackFailed => 'تعذّر إرسال ملاحظتك. حاول مرة أخرى.';

  @override
  String get notificationsCenterTitle => 'الإشعارات';

  @override
  String get notificationsTabAll => 'الكل';

  @override
  String get notificationsTabUnread => 'غير مقروءة';

  @override
  String get notificationsTabAction => 'تتطلب إجراءً';

  @override
  String get notificationsTabLessons => 'الحصص';

  @override
  String get notificationsTabPayments => 'المدفوعات';

  @override
  String get notificationsTabConversations => 'المحادثات';

  @override
  String get notificationsTabAnnouncements => 'الإعلانات';

  @override
  String get notificationsMarkAllRead => 'تحديد الكل كمقروء';

  @override
  String get notificationsLoadOlder => 'عرض الأقدم';

  @override
  String get notificationsActionOpenConversation => 'فتح المحادثة';

  @override
  String get notificationsActionViewLesson => 'عرض الحصة';

  @override
  String get notificationsActionViewPayments => 'عرض المدفوعات';

  @override
  String get notificationsActionOpenStories => 'عرض الحالة';

  @override
  String get notificationsActionOpenCalls => 'عرض المكالمات';

  @override
  String get notificationSettingsQuietHours => 'ساعات الهدوء';

  @override
  String get notificationSettingsQuietHoursBody =>
      'تنتظر الإشعارات حتى نهاية ساعات الهدوء بحسب توقيتك. المكالمات وتذكيرات بدء الحصة تصل دائمًا.';

  @override
  String get notificationSettingsFrom => 'من';

  @override
  String get notificationSettingsUntil => 'حتى';

  @override
  String get notificationSettingsUseDefault =>
      'استخدام الإعداد الافتراضي للأكاديمية';

  @override
  String get notificationSettingsShowNames => 'إظهار التفاصيل على شاشة القفل';

  @override
  String get notificationSettingsShowNamesBody =>
      'إظهار اسم الطفل في تذكيرات الحصص والمبلغ في تذكيرات الدفع والهاتف مقفل.';

  @override
  String get notificationSettingsShowNamesTeacherBody =>
      'إظهار اسم الطالب في تذكيرات الحصص والهاتف مقفل.';

  @override
  String get notificationSettingsCategories => 'الإشعارات الفورية';

  @override
  String get notificationSettingsCategoriesBody =>
      'عند إيقافها تظهر في الإشعارات دون تنبيه.';

  @override
  String get notificationSettingsLocked => 'مفعّلة دائمًا';

  @override
  String get notificationCategoryMessages => 'الرسائل';

  @override
  String get notificationCategoryCalls => 'المكالمات';

  @override
  String get notificationCategoryTasks => 'المهام';

  @override
  String get notificationCategoryAnnouncements => 'الإعلانات والحالات';

  @override
  String get notificationCategorySystem => 'النظام';

  @override
  String get mentionListLabel => 'الإشارة إلى شخص';

  @override
  String get mentionNoMatch => 'لا يوجد أحد بهذا الاسم هنا';

  @override
  String get mentionAskedToJoin => 'دعوة للانضمام';

  @override
  String get mentionRoleSupervisor => 'المشرف';

  @override
  String get mentionRoleAdmin => 'الإدارة';

  @override
  String get mentionRoleSupervisorHint => 'مشرف الطفل';

  @override
  String get mentionRoleAdminHint => 'المشرف ومدير العمليات';

  @override
  String get mentionStaffManager => 'مدير';

  @override
  String get mentionStaffSupervisor => 'مشرف';

  @override
  String get mentionStaffCoverage => 'مشرف تغطية';

  @override
  String get mentionWaiting => 'إشارة — بانتظار الانضمام';

  @override
  String mentionAskedBy(String name, String date) {
    return 'بطلب من $name، $date';
  }

  @override
  String get mentionSomeoneHere => 'أحد أعضاء المحادثة';

  @override
  String get mentionedMark => 'تمت الإشارة إليك';

  @override
  String typingOne(String name) {
    return '$name: جارٍ الكتابة…';
  }

  @override
  String typingTwo(String first, String second) {
    return '$first و$second: جارٍ الكتابة…';
  }

  @override
  String get messageInfoAction => 'معلومات الرسالة';

  @override
  String get messageInfoReadBy => 'قُرئت بواسطة';

  @override
  String get messageInfoDeliveredTo => 'وصلت إلى';

  @override
  String get messageInfoPending => 'لم تصل بعد';

  @override
  String get messageInfoNobody => 'لا أحد';

  @override
  String get messageInfoFailed => 'تعذّر تحميل معلومات الرسالة';

  @override
  String get adminWebOnlyTitle => 'هذا الحساب يستخدم لوحة التحكم (Admin Web)';

  @override
  String get adminWebOnlyBody =>
      'حسابات موظفي الأقسام تعمل في لوحة التحكم (Admin Web) عبر المتصفح. سجّل الدخول هناك بالبريد الإلكتروني وكلمة المرور نفسيهما.';

  @override
  String get adminWebOnlyAnotherAccount => 'استخدام حساب آخر';

  @override
  String scheduleFilterTodo(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'للإنجاز ($count)',
      many: 'للإنجاز ($count)',
      few: 'للإنجاز ($count)',
      two: 'للإنجاز (2)',
      one: 'للإنجاز (1)',
      zero: 'للإنجاز',
    );
    return '$_temp0';
  }

  @override
  String get todoEmpty => 'لا شيء لإنجازه.';

  @override
  String get todoLoadFailed => 'تعذّر تحميل مهامك. حاول مرة أخرى.';

  @override
  String get taskLevelHigh => 'عالية';

  @override
  String get taskLevelMedium => 'متوسطة';

  @override
  String get taskLevelLow => 'منخفضة';

  @override
  String get taskReasonOverdue => 'متأخرة';

  @override
  String get taskReasonDueSoon => 'قريبة الموعد';

  @override
  String get taskReasonSource => 'رفعها مصدرها';

  @override
  String get taskFinance => 'مالية';

  @override
  String taskTitleLessonReport(String learner, String when) {
    return 'اكتب تقرير الحصة: $learner، $when';
  }

  @override
  String taskTitleReportCorrection(String learner, String when) {
    return 'صحّح تقرير الحصة: $learner، $when';
  }

  @override
  String taskTitleTrialAttendance(String prospect, String when) {
    return 'سجّل الحضور: $prospect، تجربة $when';
  }

  @override
  String get taskTitleFromAcademy => 'مهمة من الأكاديمية';

  @override
  String taskDue(String when) {
    return 'الموعد $when';
  }

  @override
  String get taskNoDue => 'بلا موعد';

  @override
  String get taskStateReturned => 'أُعيدت بتعليمات';

  @override
  String get taskStateAwaiting => 'بانتظار قرار مديرك';

  @override
  String get taskStateWithdrawn => 'لم تعد مطلوبة';

  @override
  String taskGivenBy(String name) {
    return 'أسندها $name';
  }

  @override
  String get taskInstructions => 'التعليمات';

  @override
  String get taskWithdrawnNotice =>
      'العمل الذي تمثله هذه المهمة لم يعد موجودًا. أقِرّ بذلك لإزالتها.';

  @override
  String get taskOpenLesson => 'فتح الحصة';

  @override
  String get taskMarkDone => 'تمّ الإنجاز';

  @override
  String get taskAcknowledge => 'إقرار';

  @override
  String get taskNotMine => 'ليست من مسؤوليتي';

  @override
  String get taskNotMineHint => 'اذكر السبب. يقرر مديرك ما يحدث بعد ذلك.';

  @override
  String get taskComment => 'إضافة تعليق';

  @override
  String get taskSend => 'إرسال';

  @override
  String get taskActionFailed => 'تعذّر ذلك. حاول مرة أخرى.';

  @override
  String get taskDoneSnack => 'تم.';

  @override
  String get taskNotMineSent => 'أُرسلت إلى مديرك.';

  @override
  String get taskCommentSent => 'أُضيف التعليق.';

  @override
  String scheduleFilterTodoMore(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'للإنجاز ($count+)',
      many: 'للإنجاز ($count+)',
      few: 'للإنجاز ($count+)',
      two: 'للإنجاز (2+)',
      one: 'للإنجاز (1+)',
      zero: 'للإنجاز (+)',
    );
    return '$_temp0';
  }

  @override
  String get notificationsActionOpenTask => 'فتح قائمة الإنجاز';

  @override
  String get notificationsActionOpenFeedback => 'عرض الملاحظة';

  @override
  String get notificationsActionOpenTrial => 'فتح الحصة التجريبية';

  @override
  String get notificationsActionOpenPayroll => 'فتح المرتبات';

  @override
  String get notificationsActionOpenReceipts => 'مراجعة الإيصالات';

  @override
  String get notificationsActionOpenApplicant => 'فتح طلبات المعلمين';

  @override
  String get notificationsActionOpenHiring => 'فتح الوظائف';

  @override
  String get tabBoards => 'السبورات';

  @override
  String get boardsTitle => 'السبورات';

  @override
  String get boardsInUse => 'السبورات';

  @override
  String get boardsDeleted => 'السبورات المحذوفة';

  @override
  String get boardsEmpty => 'لا توجد سبورات بعد. أنشئ سبورة لتبدأ الرسم.';

  @override
  String get boardsDeletedEmpty => 'لا شيء في السبورات المحذوفة.';

  @override
  String get boardsDeletedFooter =>
      'يمكن استعادة السبورات المحذوفة خلال 30 يومًا، ثم تُحذف نهائيًا خلال 60 يومًا.';

  @override
  String get boardsNew => 'سبورة جديدة';

  @override
  String get boardsTitleLabel => 'اسم السبورة';

  @override
  String get boardsUntitled => 'سبورة بلا اسم';

  @override
  String get boardsCreate => 'إنشاء';

  @override
  String get boardsCancel => 'إلغاء';

  @override
  String get boardsSave => 'حفظ';

  @override
  String get boardsRename => 'إعادة التسمية';

  @override
  String get boardsDuplicate => 'نسخ';

  @override
  String get boardsDelete => 'حذف';

  @override
  String get boardsRestore => 'استعادة';

  @override
  String boardsPages(String count) {
    return 'الصفحات: $count';
  }

  @override
  String boardsUpdated(String date) {
    return 'آخر تعديل $date';
  }

  @override
  String boardsDeleteTitle(String title) {
    return 'نقل «$title» إلى السبورات المحذوفة؟';
  }

  @override
  String boardsDeleteBody(String date) {
    return 'يمكنك استعادتها حتى $date. بعد ذلك تُحذف نهائيًا.';
  }

  @override
  String boardsDeletedOnUntil(String deleted, String until) {
    return 'حُذفت في $deleted · يمكن استعادتها حتى $until';
  }

  @override
  String get boardsRestored => 'استُعيدت السبورة.';

  @override
  String get boardsMovedToTrash => 'نُقلت إلى السبورات المحذوفة.';

  @override
  String get boardSaved => 'محفوظ';

  @override
  String get boardSaving => 'جارٍ الحفظ…';

  @override
  String get boardUnsaved => 'لم يُحفظ بعد';

  @override
  String get boardConflictTitle => 'تغيّرت هذه السبورة في مكان آخر';

  @override
  String get boardConflictBody =>
      'عُدِّلت في تبويب أو جهاز آخر. أعد تحميلها لترى تلك النسخة، أو احتفظ بنسختك سبورةً جديدة.';

  @override
  String get boardConflictReload => 'إعادة التحميل';

  @override
  String get boardConflictCopy => 'احتفظ بنسختي سبورةً جديدة';

  @override
  String boardCopyTitle(String title) {
    return '$title (نسخة)';
  }

  @override
  String get boardFailedLimit =>
      'بلغت هذه السبورة حدًّا: الصفحة حتى 512 كيلوبايت، والسبورة 50 صفحة، وسبوراتك 25 ميغابايت من الرسوم.';

  @override
  String get boardFailedInvalid => 'تعذّر حفظ هذا التغيير.';

  @override
  String get boardFailedOther => 'تعذّر حفظ السبورة. حاول مرة أخرى.';

  @override
  String get boardReadOnly => 'للعرض فقط';

  @override
  String get boardEditNeedsLargerScreen =>
      'يحتاج تعديل السبورات إلى حاسوب محمول أو جهاز لوحي. يمكنك عرض هذه السبورة هنا.';

  @override
  String get boardEditBrowserUnsupported =>
      'لا يدعم هذا المتصفح تعديل السبورات. جرّب أحدث إصدار من Chrome أو Edge أو Safari أو Firefox.';

  @override
  String boardPageOf(String page, String count) {
    return 'الصفحة $page من $count';
  }

  @override
  String get boardAddPage => 'إضافة صفحة';

  @override
  String get boardDuplicatePage => 'نسخ الصفحة';

  @override
  String get boardDeletePage => 'حذف الصفحة';

  @override
  String get boardMovePageEarlier => 'نقل الصفحة إلى الأمام';

  @override
  String get boardMovePageLater => 'نقل الصفحة إلى الخلف';

  @override
  String get boardLayout => 'التسطير';

  @override
  String get boardBackground => 'لون الصفحة';

  @override
  String get boardLayoutPlain => 'بلا تسطير';

  @override
  String get boardLayoutRuled => 'مسطّر';

  @override
  String get boardLayoutNarrowRuled => 'مسطّر ضيق';

  @override
  String get boardLayoutGrid => 'مربعات';

  @override
  String get boardLayoutArabicLines => 'أسطر الخط العربي';

  @override
  String get boardLayoutDotted => 'منقّط';

  @override
  String get boardBackgroundWhite => 'أبيض';

  @override
  String get boardBackgroundCream => 'كريمي';

  @override
  String get boardBackgroundGrey => 'رمادي';

  @override
  String get boardBackgroundGreen => 'أخضر السبورة';

  @override
  String get boardBackgroundDark => 'داكن';

  @override
  String get boardToolSelect => 'تحديد';

  @override
  String get boardToolHand => 'تحريك العرض';

  @override
  String get boardToolPen => 'قلم';

  @override
  String get boardToolHighlighter => 'قلم تمييز';

  @override
  String get boardToolEraser => 'ممحاة (الخط كاملًا)';

  @override
  String get boardToolAreaEraser => 'ممحاة (جزء)';

  @override
  String get boardToolText => 'نص';

  @override
  String get boardToolLaser => 'مؤشر الليزر';

  @override
  String get boardTextSmaller => 'تصغير النص';

  @override
  String get boardTextBigger => 'تكبير النص';

  @override
  String get boardTextBold => 'عريض';

  @override
  String get boardTextColour => 'لون النص';

  @override
  String get boardTextDone => 'تم';

  @override
  String get boardToolRect => 'مستطيل';

  @override
  String get boardToolEllipse => 'دائرة';

  @override
  String get boardToolTriangle => 'مثلث';

  @override
  String get boardToolLine => 'خط';

  @override
  String get boardToolArrow => 'سهم';

  @override
  String get boardToolStamp => 'ختم';

  @override
  String get boardUndo => 'تراجع';

  @override
  String get boardRedo => 'إعادة';

  @override
  String get boardZoomIn => 'تكبير';

  @override
  String get boardZoomOut => 'تصغير';

  @override
  String get boardFullScreen => 'ملء الشاشة';

  @override
  String get boardExitFullScreen => 'الخروج من ملء الشاشة';

  @override
  String get boardShowTools => 'إظهار الأدوات';

  @override
  String get boardHideTools => 'إخفاء الأدوات';

  @override
  String get boardPreviousPage => 'الصفحة السابقة';

  @override
  String get boardNextPage => 'الصفحة التالية';

  @override
  String get boardEmoji => 'رموز تعبيرية';

  @override
  String get boardEmojiPick => 'اختر رمزًا تعبيريًا';

  @override
  String get boardEmojiSmileys => 'وجوه مبتسمة';

  @override
  String get boardEmojiAnimals => 'حيوانات';

  @override
  String get boardEmojiNature => 'طبيعة';

  @override
  String get boardEmojiFood => 'طعام';

  @override
  String get boardEmojiSchool => 'المدرسة واللعب';

  @override
  String get boardEmojiSymbols => 'رموز';

  @override
  String get boardWidePage => 'صفحة عريضة';

  @override
  String get boardTallPage => 'صفحة طولية';

  @override
  String get boardZoomFit => 'ملاءمة الصفحة';

  @override
  String get boardDeleteSelection => 'حذف المحدد';

  @override
  String get boardCopy => 'نسخ';

  @override
  String get boardPaste => 'لصق';

  @override
  String get boardDuplicate => 'تكرار';

  @override
  String get boardColour => 'اللون';

  @override
  String get boardThickness => 'السُّمك';

  @override
  String get boardTajweed => 'التجويد';

  @override
  String get boardTajweedMadd => 'المد';

  @override
  String get boardTajweedGhunnah => 'الغنة';

  @override
  String get boardTajweedIkhfa => 'الإخفاء';

  @override
  String get boardTajweedIzhar => 'الإظهار';

  @override
  String get boardElementUnknown => 'لا يظهر في هذا الإصدار';

  @override
  String get boardStampExcellent => 'ممتاز';

  @override
  String get boardStampWellDone => 'أحسنت';

  @override
  String get boardMore => 'المزيد';

  @override
  String get boardToolVerse => 'آية قرآنية';

  @override
  String get boardVerseSurah => 'السورة';

  @override
  String get boardVerseFrom => 'من الآية';

  @override
  String get boardVerseTo => 'إلى الآية';

  @override
  String boardVerseMax(String count) {
    return '$count آية على الأكثر في المرة الواحدة.';
  }

  @override
  String boardVerseSource(String source) {
    return 'نص القرآن الكريم: $source';
  }

  @override
  String get boardVerseInsert => 'إدراج';

  @override
  String get boardVerseLoading => 'جارٍ تحميل الآية…';

  @override
  String get boardVerseUnavailable => 'نص القرآن غير متاح';

  @override
  String get boardVerseChanged => 'تغيّر نص الآية، أعد إدراجها';

  @override
  String get boardToolImage => 'صورة';

  @override
  String get boardImageAdding => 'جارٍ إضافة الصورة…';

  @override
  String get boardImageLoading => 'جارٍ تحميل الصورة…';

  @override
  String get boardImageUnavailable => 'الصورة غير متاحة';

  @override
  String get boardImageOff => 'لم تُفعَّل الصور في السبورات بعد.';

  @override
  String get boardImageTooLarge =>
      'هذه الصورة كبيرة جدًا. استخدم صورة أصغر من 10 ميغابايت، أو صورًا أقل في هذه السبورة.';

  @override
  String get boardImageNotImage =>
      'هذا الملف ليس صورة يمكن للسبورة عرضها. استخدم PNG أو JPEG أو WebP.';

  @override
  String get boardImageFailed => 'تعذّرت إضافة الصورة. حاول مرة أخرى.';

  @override
  String get boardExportPng => 'تصدير هذه الصفحة كصورة (PNG)';

  @override
  String get boardExportPdf => 'تصدير السبورة كملف PDF';

  @override
  String get boardExporting => 'جارٍ تجهيز التصدير…';

  @override
  String get boardExportSaved => 'تم التصدير.';

  @override
  String get boardExportOff => 'لم يُفعَّل التصدير بعد.';

  @override
  String get boardExportBusy => 'يجري الآن تصدير كثير. حاول بعد دقيقة.';

  @override
  String get boardExportInProgress =>
      'لديك عمليات تصدير قيد التجهيز. انتظر بضع دقائق ثم حاول مرة أخرى.';

  @override
  String get boardExportExpired =>
      'استغرق التصدير وقتًا طويلًا وانتهت مهلته. صدِّر مرة أخرى.';

  @override
  String get boardExportTooLarge =>
      'هذه السبورة أكبر من أن تُصدَّر دفعة واحدة.';

  @override
  String get boardExportNotHere =>
      'التصدير متاح في المتصفح. افتح السبورة هناك لتصديرها.';

  @override
  String get boardExportFailed => 'تعذّر التصدير. حاول مرة أخرى.';

  @override
  String get boardDraftStale =>
      'لديك تغييرات من زيارة سابقة لم تُحفظ، على صفحات تغيّرت منذ ذلك الحين. احتفظ بتغييراتك (تحلّ محلّ تلك الصفحات) أو تجاهلها.';

  @override
  String get boardDraftStaleKeep => 'احتفظ بتغييراتي';

  @override
  String get boardDraftStaleDiscard => 'تجاهل';

  @override
  String get boardDraftNotKept =>
      'تعذّر الاحتفاظ بتغييراتك غير المحفوظة على هذا الجهاز. ابقَ على هذه السبورة حتى تظهر عبارة «محفوظ».';

  @override
  String get boardPageFull =>
      'امتلأت هذه الصفحة (512 كيلوبايت). أضف صفحة جديدة لتواصل الكتابة؛ لن يُحفظ المزيد على هذه الصفحة.';

  @override
  String get boardSaveFirst =>
      'يجب حفظ تغييراتك أولًا. حاول مرة أخرى عندما تظهر عبارة «محفوظ».';

  @override
  String get pickerSearchHint => 'اكتب للبحث';

  @override
  String get pickerNoMatches => 'لا توجد نتائج مطابقة';

  @override
  String get materialsAgeLabel => 'العمر';

  @override
  String get photoLabel => 'صورة';

  @override
  String photoPositionLabel(String position, String count) {
    return 'الصورة $position من $count';
  }

  @override
  String get chatDraftLabel => 'مسودة:';

  @override
  String get rewardPraiseExcellent => 'ممتاز';

  @override
  String get rewardPraiseWellDone => 'أحسنت';

  @override
  String get rewardPraiseGreat => 'رائع';

  @override
  String get rewardPraiseChampion => 'بطل';

  @override
  String get rewardTrayTitle => 'المكافآت';

  @override
  String get rewardTrayFor => 'إلى';

  @override
  String get rewardTrayEveryone => 'الجميع';

  @override
  String get rewardTrayNoLesson =>
      'تُحتسب المكافآت أثناء الحصة. الآن تُزيّن السبورة فقط.';

  @override
  String get rewardTrayStar => 'نجمة';

  @override
  String get rewardTrayStickers => 'ملصقات';

  @override
  String get rewardTrayPraise => 'ثناء';

  @override
  String get rewardTrayOwnWords => 'كلماتي…';

  @override
  String get rewardTrayCelebrate => 'احتفال';

  @override
  String get rewardTrayUndo => 'تراجع';

  @override
  String get rewardTraySent => 'أُعطيت المكافأة';

  @override
  String get rewardTrayFailed => 'لم تُسجَّل المكافأة. ما زالت على السبورة.';

  @override
  String get rewardCelebrationLine => 'معلّمك يحتفل بك!';

  @override
  String get rewardSoundTitle => 'صوت المكافآت';

  @override
  String get rewardSoundSubtitle =>
      'صوت قصير عندما يكافئ المعلّم طفلك: نغمة أو تصفيق أو احتفال.';

  @override
  String rewardStarLine(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'نجمة! $count نجمة في هذه الحصة',
      many: 'نجمة! $count نجمة في هذه الحصة',
      few: 'نجمة! $count نجوم في هذه الحصة',
      two: 'نجمة! نجمتان في هذه الحصة',
      one: 'نجمة! نجمة واحدة في هذه الحصة',
      zero: 'نجمة!',
    );
    return '$_temp0';
  }

  @override
  String get rewardBadgeBronze => 'جهد رائع';

  @override
  String get rewardBadgeSilver => 'جهد مذهل';

  @override
  String get rewardBadgeGold => 'نجم متألّق';

  @override
  String rewardToNextBadge(int count, String badge) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count نجمة أخرى لـ$badge',
      many: '$count نجمة أخرى لـ$badge',
      few: '$count نجوم أخرى لـ$badge',
      two: 'نجمتان أخريان لـ$badge',
      one: 'نجمة واحدة أخرى لـ$badge',
      zero: '$badge',
    );
    return '$_temp0';
  }

  @override
  String rewardBadgeEarned(String badge) {
    return 'الشارة: $badge';
  }

  @override
  String rewardReportStars(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count نجمة',
      many: '$count نجمة',
      few: '$count نجوم',
      two: 'نجمتان',
      one: 'نجمة واحدة',
      zero: 'لا نجوم',
    );
    return '$_temp0';
  }

  @override
  String get legalPrivacyPolicy => 'سياسة الخصوصية';

  @override
  String get legalTerms => 'شروط الاستخدام';

  @override
  String get supportHelpAction => 'المساعدة والدعم';

  @override
  String get supportContactAction => 'تواصل مع الدعم';

  @override
  String get deleteAccountTitle => 'حذف الحساب';

  @override
  String get deleteAccountIntro => 'حذف حسابك نهائي ولا يمكن التراجع عنه.';

  @override
  String get deleteAccountGoes =>
      'يُحذف فورًا: اسمك وصورتك (ويظهر اسمك «مستخدم محذوف»)، وبيانات التواصل المحفوظة لدى الأكاديمية، وكلمة المرور وجميع الجلسات، وإشعاراتك.';

  @override
  String get deleteAccountGoesOnRequest =>
      'يُحذف مع حسابك خلال 30 يومًا: اسمك وصورتك (ويظهر اسمك «مستخدم محذوف»)، وبيانات التواصل المحفوظة لدى الأكاديمية، وكلمة المرور وجميع الجلسات، وإشعاراتك. وحتى ذلك الحين، يعمل حسابك كالمعتاد.';

  @override
  String get deleteAccountKeptParent =>
      'يُحتفظ به: المدفوعات والفواتير لمدة 7 سنوات، والرسائل التي أرسلتها (باسم «مستخدم محذوف»)، وسجلات أبنائك لدى الأكاديمية. ويُبلَّغ فريق العمل لمتابعتها.';

  @override
  String get deleteAccountKeptTeacher =>
      'يُحتفظ به: سجلات الرواتب، والرسائل التي أرسلتها (باسم «مستخدم محذوف»). ويبقى طلابك مع الأكاديمية، ويُبلَّغ فريق العمل لنقلهم.';

  @override
  String get deleteAccountPasswordLabel => 'كلمة المرور';

  @override
  String get deleteAccountAction => 'حذف حسابي';

  @override
  String get deleteAccountConfirm =>
      'هل تريد حذف حسابك نهائيًا؟ لا يمكن التراجع عن ذلك.';

  @override
  String get deleteAccountWrongPassword => 'كلمة المرور غير صحيحة.';

  @override
  String get deleteAccountStaff => 'حسابات فريق العمل تُغلق عن طريق الإدارة.';

  @override
  String get deleteAccountFailed => 'تعذّر حذف الحساب. حاول مرة أخرى.';

  @override
  String get deleteAccountDone => 'تم حذف حسابك.';

  @override
  String get deleteAccountRequestIntro =>
      'ما زالت لديك حصص أو طلاب أو رواتب مفتوحة. يمكنك طلب حذف حسابك الآن: تغلقها الأكاديمية، ويُحذف حسابك خلال 30 يومًا على الأكثر.';

  @override
  String get deleteAccountRequestAction => 'طلب حذف الحساب';

  @override
  String deleteAccountRequestConfirm(String date) {
    return 'هل تريد طلب حذف حسابك؟ تغلق الأكاديمية حصصك ورواتبك، ويُحذف حسابك في موعد أقصاه $date. ويمكنك إلغاء الطلب حتى ذلك الحين.';
  }

  @override
  String get deleteAccountRequested => 'سُجّل طلب حذف حسابك.';

  @override
  String get deleteAccountRequestStatusTitle => 'طُلب حذف الحساب';

  @override
  String deleteAccountRequestStatus(String requested, String deadline) {
    return 'طُلب في $requested، وسيُحذف حسابك في موعد أقصاه $deadline.';
  }

  @override
  String get deleteAccountRequestCancel => 'إلغاء الطلب';

  @override
  String get deleteAccountRequestCancelConfirm =>
      'هل تريد إلغاء طلب حذف حسابك؟ سيبقى حسابك كما هو.';

  @override
  String get deleteAccountRequestKeep => 'إبقاء الطلب';

  @override
  String get deleteAccountRequestCancelled => 'أُلغي طلب حذف حسابك.';

  @override
  String get deleteAccountRequestCancelFailed =>
      'تعذّر إلغاء الطلب. حاول مرة أخرى.';

  @override
  String get locationRowTitle => 'الموقع';

  @override
  String get locationRowEmpty => 'غير محدد';

  @override
  String get locationSheetTitle => 'أين تقيم الأسرة؟';

  @override
  String get locationCountryLabel => 'الدولة';

  @override
  String locationSubdivisionError(String label) {
    return 'اختر $label من القائمة';
  }

  @override
  String get locationCountryError => 'اختر الدولة من القائمة';

  @override
  String locationSuggestion(String country) {
    return 'مقترح: $country';
  }

  @override
  String get locationPromptBody =>
      'أخبرنا أين تقيمون. يمكنك تغييره في أي وقت من ملفك الشخصي.';

  @override
  String get locationLater => 'لاحقًا';

  @override
  String get locationLoadFailed => 'تعذّر تحميل القائمة. حاول مرة أخرى.';

  @override
  String get locationSaveConflict =>
      'تعذّر حفظ ذلك. يُرجى التواصل مع الأكاديمية.';

  @override
  String get cardScheduledTitle => 'أُضيفت حصة';

  @override
  String cardNowAt(String when) {
    return 'الآن: $when';
  }

  @override
  String cardNowHeldAt(String when) {
    return 'عُقدت: $when';
  }

  @override
  String get cardNowCancelled => 'أُلغيت هذه الحصة';

  @override
  String get cardNowMerged => 'اندمجت مع الحصة السابقة';

  @override
  String get cardNowMissed => 'لم تُعقد هذه الحصة';

  @override
  String get reportAction => 'إبلاغ';

  @override
  String get reportPersonAction => 'الإبلاغ عن هذا الشخص';

  @override
  String get reportMemberAction => 'إبلاغ';

  @override
  String get reportSheetTitle => 'إبلاغ';

  @override
  String get reportSheetMessageIntro =>
      'ما المشكلة في هذه الرسالة؟ لا يطّلع على بلاغك إلا فريقنا، ولن يُخبَر الشخص بذلك.';

  @override
  String get reportSheetPersonIntro =>
      'لماذا تُبلّغ عن هذا الشخص؟ لا يطّلع على بلاغك إلا فريقنا، ولن يُخبَر الشخص بذلك.';

  @override
  String get reportReasonHarassment => 'تحرّش أو تنمّر';

  @override
  String get reportReasonInappropriate => 'محتوى غير لائق أو جنسي';

  @override
  String get reportReasonSpam => 'رسائل مزعجة أو احتيال';

  @override
  String get reportReasonChildSafety => 'سلامة طفل';

  @override
  String get reportReasonOther => 'سبب آخر (مع ملاحظة)';

  @override
  String get reportSheetNoteLabel => 'ملاحظة';

  @override
  String get reportNoteLabelOptional => 'ملاحظة (اختيارية)';

  @override
  String get reportNoteHint => 'اكتب لنا ما حدث بإيجاز';

  @override
  String get reportNoteRequired => 'فضلًا أضف ملاحظة قصيرة لنفهم ما حدث.';

  @override
  String get reportSubmit => 'إرسال البلاغ';

  @override
  String get reportSentTitle => 'شكرًا لك';

  @override
  String get reportSentBody =>
      'استلمنا بلاغك وسيراجعه فريقنا. يمكنك متابعته وقراءة ردّنا في «بلاغاتي».';

  @override
  String get reportAlreadyBody =>
      'سبق أن أبلغت عن هذا ونحن ما زلنا ننظر فيه. ستجد ردّنا في «بلاغاتي».';

  @override
  String get reportDone => 'تم';

  @override
  String get reportErrorNotVisible =>
      'لم نعد نجد هذا المحتوى، لذلك لا يمكن الإبلاغ عنه.';

  @override
  String get reportErrorSelf => 'لا يمكنك الإبلاغ عن نفسك أو عن رسائلك.';

  @override
  String get reportErrorNotReportable =>
      'لا يمكن الإبلاغ عن هذا النوع من الرسائل.';

  @override
  String get reportErrorRateLimited =>
      'أرسلت عدة بلاغات مؤخرًا. فضلًا حاول مرة أخرى بعد قليل.';

  @override
  String get reportErrorTerms =>
      'فضلًا وافق على شروط الاستخدام أولًا، ثم يمكنك الإبلاغ.';

  @override
  String get reportErrorGeneric => 'تعذّر إرسال بلاغك. فضلًا حاول مرة أخرى.';

  @override
  String get myReportsTitle => 'بلاغاتي';

  @override
  String get myReportsSubtitle => 'ما أبلغت عنه وردودنا';

  @override
  String get myReportsEmptyTitle => 'لا توجد بلاغات';

  @override
  String get myReportsEmptyBody =>
      'عندما تُبلّغ عن رسالة أو شخص ستتابع بلاغك هنا.';

  @override
  String get myReportsTargetMessage => 'رسالة';

  @override
  String get myReportsTargetPerson => 'شخص';

  @override
  String get myReportsReasonUnknown => 'أخرى';

  @override
  String get myReportsStatusOpen => 'تم الاستلام';

  @override
  String get myReportsStatusInReview => 'قيد المراجعة';

  @override
  String get myReportsStatusActioned => 'تمت المعالجة';

  @override
  String get myReportsStatusDismissed => 'أُغلق';

  @override
  String get myReportsAnswerLabel => 'ردّنا';

  @override
  String get blockAction => 'حظر';

  @override
  String get unblockAction => 'إلغاء الحظر';

  @override
  String get blockPersonAction => 'حظر هذا الشخص';

  @override
  String get unblockPersonAction => 'إلغاء حظر هذا الشخص';

  @override
  String get blockPersonFallbackName => 'هذا الشخص';

  @override
  String blockConfirmTitle(String name) {
    return 'حظر $name؟';
  }

  @override
  String get blockConfirmBody =>
      'لن يتمكن من مراسلتك أو الاتصال بك، ولن ترى رسائله.';

  @override
  String get blockConfirmLessons =>
      'تستمر الدروس كالمعتاد: مكالمات الدروس وبطاقات الدروس ورسائل الأكاديمية تصلك كما هي.';

  @override
  String get blockConfirmAcademy => 'سنُبلغ الأكاديمية بذلك لتتابع الأمر.';

  @override
  String blockedSnack(String name) {
    return 'تم حظر $name.';
  }

  @override
  String unblockConfirmTitle(String name) {
    return 'إلغاء حظر $name؟';
  }

  @override
  String get unblockConfirmBody =>
      'سترى رسائله مجددًا، ويمكنه مراسلتك والاتصال بك.';

  @override
  String unblockedSnack(String name) {
    return 'تم إلغاء حظر $name.';
  }

  @override
  String get blockErrorNotAllowed =>
      'لا يمكن حظر هذا الشخص. إن كانت لديك ملاحظة أو مشكلة، فيرجى التواصل مع الدعم.';

  @override
  String blockErrorNotAllowedWithEmail(String email) {
    return 'لا يمكن حظر هذا الشخص. إن كانت لديك ملاحظة أو مشكلة، فيرجى التواصل مع الدعم عبر $email.';
  }

  @override
  String get blockErrorNoSharedConversation =>
      'يمكنك حظر من تشاركه محادثة فقط.';

  @override
  String get blockErrorRateLimited =>
      'لقد حظرت عددًا كبيرًا اليوم. فضلًا حاول لاحقًا.';

  @override
  String get blockErrorTerms =>
      'فضلًا وافق على شروط الاستخدام أولًا، ثم يمكنك الحظر.';

  @override
  String get blockErrorGeneric => 'تعذّر الحظر الآن. فضلًا حاول مرة أخرى.';

  @override
  String get unblockErrorGeneric =>
      'تعذّر إلغاء الحظر الآن. فضلًا حاول مرة أخرى.';

  @override
  String get hiddenByBlockPlaceholder => 'رسالة مخفية: لقد حظرت هذا الشخص';

  @override
  String blockedComposerNotice(String name) {
    return 'لقد حظرت $name. ألغِ الحظر لتتمكن من الكتابة.';
  }

  @override
  String get blockedPeopleTitle => 'المحظورون';

  @override
  String get blockedPeopleSubtitle => 'من حظرتهم، ويمكنك إلغاء الحظر في أي وقت';

  @override
  String get blockedPeopleEmptyTitle => 'لا يوجد أحد محظور';

  @override
  String get blockedPeopleEmptyBody =>
      'عندما تحظر شخصًا يظهر هنا، ويمكنك إلغاء حظره.';

  @override
  String blockedPeopleSince(String date) {
    return 'محظور منذ $date';
  }

  @override
  String get blockedPeopleLoadError => 'تعذّر تحميل قائمة المحظورين.';

  @override
  String get legalGateTitle => 'قبل المتابعة';

  @override
  String get legalGateIntro =>
      'لمتابعة استخدام جَوِّد، يُرجى قراءة الوثائق التالية والموافقة على كلٍّ منها.';

  @override
  String get legalDocTermsTitle => 'شروط الاستخدام';

  @override
  String get legalDocCodeOfConductTitle => 'ميثاق السلوك';

  @override
  String get legalDocOtherTitle => 'وثيقة قانونية';

  @override
  String get legalAgreeTerms => 'قرأتُ شروط الاستخدام وأوافق عليها';

  @override
  String get legalAgreeCodeOfConduct => 'قرأتُ ميثاق السلوك وأوافق عليه';

  @override
  String get legalAgreeOther => 'قرأتُ هذه الوثيقة وأوافق عليها';

  @override
  String get legalGateOpen => 'فتح';

  @override
  String legalGateOpenDocument(String document) {
    return 'فتح $document';
  }

  @override
  String get legalGateAgree => 'أوافق';

  @override
  String get legalGateChanged =>
      'تغيّرت هذه الوثائق. يُرجى قراءتها والموافقة عليها من جديد.';

  @override
  String get legalGateSupportSession =>
      'لا يمكن لجلسة الدعم الموافقة نيابةً عن صاحب الحساب. يجب أن يوافق صاحب الحساب بنفسه.';

  @override
  String get legalGateFailed => 'تعذّر حفظ موافقتك. يُرجى المحاولة مرة أخرى.';

  @override
  String get legalUnavailableTitle => 'غير متاح مؤقتًا';

  @override
  String get legalUnavailableBody =>
      'لا يمكننا عرض شروط الاستخدام الآن. يُرجى المحاولة بعد قليل.';

  @override
  String get signupLegalUnavailable =>
      'إنشاء الحساب غير متاح مؤقتًا. يُرجى المحاولة بعد قليل.';

  @override
  String get signupLegalChanged =>
      'تغيّرت الشروط. يُرجى قراءتها والموافقة عليها من جديد.';

  @override
  String get legalLoadFailed =>
      'تعذّر تحميل شروط الاستخدام. يُرجى المحاولة مرة أخرى.';

  @override
  String get billingReviewModeNotice =>
      'حساب تجريبي لمراجعة المتجر: لا يمكن إجراء أي دفع حقيقي. خيار البطاقة يفتح صفحة تشرح الدفع الفعلي بالبطاقة، والتحويل البنكي يعرض بيانات تجريبية فقط.';

  @override
  String get billingReviewModeTransferNotice =>
      'حساب تجريبي لمراجعة المتجر: هذه البيانات البنكية ليست حقيقية. لا يمكن إجراء أي تحويل ولا إرسال أي إيصال من هذا الحساب.';

  @override
  String get chatUnavailable => 'هذه المحادثة لم تعد متاحة.';

  @override
  String get notificationSettingsLockedWhy =>
      'مفعّل دائمًا هنا: فهو يحمل أمورًا تحتاج إلى التصرف حيالها. لإسكاته استخدم إعدادات الإشعارات في هاتفك لتطبيق جَوِّد.';

  @override
  String get notificationSettingsCallsHint =>
      'إشعارات الرنين والمكالمات الفائتة عندما يكون التطبيق مغلقًا. تبقى المكالمات ترنّ والتطبيق مفتوح.';

  @override
  String get notificationSettingsOsNote =>
      'للهاتف الكلمة الأخيرة: إذا كانت الإشعارات متوقفة لتطبيق جَوِّد في إعدادات هاتفك فلن يصلك أي منها مهما اخترت هنا. افتح الإعدادات > الإشعارات > جَوِّد على هاتفك.';

  @override
  String get signupOneScreenIntro =>
      'اكتب بريدك الإلكتروني والرمز المكوّن من 6 أرقام الذي أرسلته لك الأكاديمية أو مشرفك، ثم اختر كلمة مرور، وتدخل مباشرة.';

  @override
  String get signupCodeResent =>
      'إذا كان هناك رمز ولي أمر بانتظار هذا البريد فقد أُرسل إليك مرة أخرى، وهو نفس الرمز ولا تنتهي صلاحيته، ويصلك بالبريد أو من مشرفك. المعلمون والموظفون: اطلبوا رمزًا جديدًا من مشرفكم.';

  @override
  String get conversationObservedTag =>
      'للقراءة فقط · محادثة خاصة بين شخصين آخرين';

  @override
  String get conversationObservedBanner =>
      'أنت تقرأ هذه المحادثة الخاصة وهي ليست لك: وحدهما عضواها يمكنهما الكتابة فيها.';

  @override
  String get messageNotMember =>
      'لم تُرسل: وحدهم أعضاء هذه المحادثة الخاصة يمكنهم الكتابة فيها';

  @override
  String get reportNoneOwed =>
      'لا توجد حصة تنتظر تقريرًا الآن. بعد أن تبدأ الحصة يمكنك كتابة تقريرها من هنا (ومن جدولك).';

  @override
  String get groupChildRequestedWaiting =>
      'مطلوبة عند التسجيل. تُثبَّت فور أن يتوفر لها وقت خالٍ لدى المعلم.';

  @override
  String get notificationSettingsOpenPhone =>
      'افتح إعدادات إشعارات هذا التطبيق في هاتفك';

  @override
  String get pushIssueNotificationsOff =>
      'الإشعارات متوقفة لتطبيق جوّد، لذلك لن تصلك رسائل ومكالمات المعلّم. فعّلها من الإعدادات.';

  @override
  String get pushIssueCallChannelMuted =>
      'رنين المكالمات في جوّد متوقف من الإعدادات، لذلك لن ترنّ المكالمات.';

  @override
  String get pushIssueCallChannelLowered =>
      'رنين المكالمات في جوّد منخفض من الإعدادات، لذلك ستصل المكالمات بصمت.';

  @override
  String get pushIssueOpenSettings => 'فتح الإعدادات';

  @override
  String get cardApologyRequestTitle => 'طلب اعتذار';

  @override
  String get cardApologyRequestTeacherTitle => 'طلب المعلم الاعتذار عن الحصة';

  @override
  String get cardApologyRejectedTitle => 'لم يُقبل طلب الاعتذار';

  @override
  String get apologyRequestStatusLabel => 'الحالة';

  @override
  String get apologyRequestStatusPending => 'بانتظار موافقة الإدارة';

  @override
  String get apologyRequestStatusApproved => 'تمت الموافقة';

  @override
  String get apologyRequestStatusRejected => 'لم يُقبل';

  @override
  String get apologyRequestApprove => 'موافقة';

  @override
  String get apologyRequestReject => 'رفض';

  @override
  String get apologyRequestApproved => 'تمت الموافقة على الطلب';

  @override
  String get apologyRequestRejected => 'تم رفض الطلب';

  @override
  String get cardCountedNoMakeup => 'احتُسبت هذه الحصة من الباقة ولن تُعوَّض.';

  @override
  String apologyRequestApproveWarning(String n, String max) {
    return 'الموافقة على هذا الطلب تجعله الاعتذار $n من $max: ستُحتسب الحصة من الباقة ولن تُعوَّض.';
  }

  @override
  String get reasonsLoadFailed => 'تعذّر تحميل الأسباب.';

  @override
  String get ticketAbsenceReasonOptional => 'السبب (اختياري)';

  @override
  String get cardApologyPositionLabel => 'الاعتذار هذا الشهر';

  @override
  String get staffGroupNew => 'جروب جديد';

  @override
  String get staffGroupNameLabel => 'اسم الجروب';

  @override
  String get staffGroupNameRequired => 'اكتب اسم الجروب';

  @override
  String get staffGroupAddPeople => 'إضافة أشخاص';

  @override
  String get staffGroupPickerTitle => 'اختر شخصاً';

  @override
  String get staffGroupTeachersHeading => 'المعلمون';

  @override
  String get staffGroupOtherStaff => 'موظفون آخرون';

  @override
  String get staffGroupCreate => 'إنشاء الجروب';

  @override
  String get staffGroupNeedMembers => 'أضف شخصاً واحداً على الأقل';

  @override
  String get staffGroupCreateFailed => 'تعذر إنشاء الجروب. حاول مرة أخرى.';

  @override
  String get staffGroupInfoTitle => 'معلومات الجروب';

  @override
  String get staffGroupAdminBadge => 'مشرف الجروب';

  @override
  String get staffGroupRename => 'تغيير اسم الجروب';

  @override
  String get staffGroupRemoveMember => 'إزالة من الجروب';

  @override
  String get staffGroupLeave => 'مغادرة الجروب';

  @override
  String get staffGroupLeaveConfirm =>
      'هل تريد مغادرة هذا الجروب؟ لن يظهر لك بعد ذلك في محادثاتك.';

  @override
  String get staffGroupActionFailed => 'لم تتم العملية. حاول مرة أخرى.';

  @override
  String staffGroupMembersHeading(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count عضو',
      many: '$count عضوًا',
      few: '$count أعضاء',
      two: 'عضوان',
      one: 'عضو واحد',
      zero: 'لا أعضاء',
    );
    return '$_temp0';
  }

  @override
  String staffGroupRemoveConfirm(String name) {
    return 'هل تريد إزالة $name من هذا الجروب؟';
  }

  @override
  String get shieldHeldFallback => 'رسالتك قيد المراجعة قبل وصولها';

  @override
  String get shieldRefusedFallback => 'لم يتم إرسال هذه الرسالة';

  @override
  String get shieldStaffHeldLabel => 'رسالة محجوبة بانتظار قرارك';

  @override
  String get shieldActionSend => 'إرسال';

  @override
  String get shieldActionReject => 'رفض';

  @override
  String get shieldActionRejectWarn => 'رفض مع تحذير';

  @override
  String get shieldStatusReleased => 'تم الإرسال';

  @override
  String get shieldStatusRejected => 'تم الرفض';

  @override
  String get shieldStatusRejectedWarned => 'تم الرفض مع تحذير';

  @override
  String get shieldDecideFailed => 'تعذر حفظ القرار، حاول مرة أخرى';

  @override
  String get shieldAlreadyDecided => 'سبقك زميل بالقرار في هذه الرسالة';

  @override
  String get lessonLinkCopied => 'تم نسخ الرابط';

  @override
  String get lessonLinkOpenFailed => 'تعذر فتح الرابط';

  @override
  String get lessonLinkOverrideAction => 'تغيير رابط الحصة';

  @override
  String get lessonLinkOverrideHint => 'رابط الحصة';

  @override
  String get lessonLinkOverrideReset => 'استخدام رابط الأكاديمية';

  @override
  String get lessonLinkSaveFailed => 'تعذر حفظ الرابط';

  @override
  String get chatRecordingBubble => 'بيسجّل…';

  @override
  String get chatTypingBubbleLabel => 'بيكتب…';

  @override
  String get chatTypingDirect => 'يكتب الآن…';

  @override
  String get chatRecordingDirect => 'يسجّل رسالة صوتية…';

  @override
  String chatRecordingOne(String name) {
    return '$name: يسجّل رسالة صوتية…';
  }

  @override
  String chatRecordingMany(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count شخص يسجّلون رسائل صوتية…',
      many: '$count شخصًا يسجّلون رسائل صوتية…',
      few: '$count أشخاص يسجّلون رسائل صوتية…',
      two: 'شخصان يسجّلان رسالة صوتية…',
      one: 'شخص واحد يسجّل رسالة صوتية…',
      zero: 'لا أحد يسجّل رسالة صوتية…',
    );
    return '$_temp0';
  }

  @override
  String get presenceOnline => 'متصل الآن';

  @override
  String presenceLastSeenToday(String time) {
    return 'آخر ظهور اليوم الساعة $time';
  }

  @override
  String presenceLastSeenYesterday(String time) {
    return 'آخر ظهور أمس الساعة $time';
  }

  @override
  String presenceLastSeenOn(String date) {
    return 'آخر ظهور $date';
  }

  @override
  String get editMessageAction => 'تعديل';

  @override
  String get editingMessageBanner => 'تعديل الرسالة';

  @override
  String get editingMessageCancel => 'إلغاء التعديل';

  @override
  String get editMessageFailed => 'تعذّر حفظ التعديل. ربما انقضت ١٥ دقيقة.';

  @override
  String get scheduleSendLater => 'إرسال لاحقًا';

  @override
  String get scheduleSendLaterHint => 'اضغط مطولًا على إرسال للإرسال لاحقًا';

  @override
  String get scheduleTimeZoneNote => 'بتوقيت القاهرة';

  @override
  String get scheduleRespectQuiet => 'احترام ساعات الهدوء (الانتظار حتى تنتهي)';

  @override
  String get scheduleConfirm => 'جدولة';

  @override
  String get scheduleDone => 'تمت الجدولة';

  @override
  String get scheduledListTitle => 'رسائل مجدولة';

  @override
  String get scheduledListEmpty => 'لا توجد رسائل مجدولة في هذه المحادثة.';

  @override
  String get scheduledSendNow => 'إرسال الآن';

  @override
  String get scheduledSentNow => 'تم الإرسال';

  @override
  String get scheduledHeldNow => 'الرسالة مستنية مراجعة الإدارة قبل ما توصل';

  @override
  String get scheduledEdit => 'تعديل';

  @override
  String get scheduledEditTitle => 'تعديل رسالة مجدولة';

  @override
  String get scheduledMessageLabel => 'الرسالة';

  @override
  String get scheduledCancel => 'إلغاء الرسالة';

  @override
  String get scheduledDismiss => 'إخفاء';

  @override
  String get scheduledWaitsQuiet => 'تنتظر انتهاء ساعات الهدوء';

  @override
  String get scheduledFailed =>
      'لم تُرسَل: المحادثة أو صلاحيتك فيها لم تعد تسمح بالإرسال.';

  @override
  String get scheduledMissed => 'لم تُرسَل: فات وقتها أثناء توقف الخدمة.';

  @override
  String scheduledAttachments(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count مرفقًا',
      few: '$count مرفقات',
      two: 'مرفقان',
      one: 'مرفق واحد',
    );
    return '$_temp0';
  }

  @override
  String scheduledWhen(String when) {
    return '$when · بتوقيت القاهرة';
  }

  @override
  String settingsVersionLine(String version) {
    return 'الإصدار $version';
  }

  @override
  String get appUpdateBarText => 'نسخة جديدة من جَوِّد متاحة';

  @override
  String get appUpdateAction => 'حدّث';

  @override
  String get appUpdateClose => 'إغلاق';

  @override
  String get appUpdateRequiredTitle => 'لازم تحدّث التطبيق عشان تكمل';

  @override
  String get hiringStageClose => 'إغلاق';

  @override
  String get hiringStageContinue => 'متابعة';

  @override
  String get occasionCelebrationClose => 'إغلاق';

  @override
  String get myBirthDateTitle => 'تاريخ ميلادي';

  @override
  String get myBirthDateNotSet => 'غير محدد';

  @override
  String get myBirthDateHelp => 'اختر تاريخ ميلادك';

  @override
  String get myBirthDateSaved => 'تم حفظ تاريخ الميلاد';

  @override
  String get myBirthDateSaveFailed => 'تعذّر حفظ تاريخ الميلاد. حاول مرة أخرى.';

  @override
  String subscriptionSubjectLessonsLeft(String subject, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'بقيت $count حصة',
      many: 'بقيت $count حصة',
      few: 'بقيت $count حصص',
      two: 'بقيت حصتان',
      one: 'بقيت حصة واحدة',
      zero: 'لم تبقَ حصص',
    );
    return '$subject: $_temp0';
  }

  @override
  String subscriptionSubjectStopped(String subject) {
    return '$subject: متوقفة بانتظار الباقة التالية';
  }

  @override
  String subscriptionSubjectNone(String subject) {
    return '$subject: لا توجد باقة بعد';
  }

  @override
  String lessonStoppedSubject(String subject) {
    return '$subject: متوقفة لحين التجديد';
  }

  @override
  String get studentProfileSubject => 'المادة';

  @override
  String get lessonStoppedUntilRenewal => 'متوقف لحين التجديد';

  @override
  String get stickerLabel => 'ستيكر';

  @override
  String get composerSticker => 'ستيكرات';

  @override
  String get stickerSaveAction => 'حفظ الستيكر';

  @override
  String get stickerSaved => 'تم حفظ الستيكر في ستيكراتي';

  @override
  String get stickerSaveFailed => 'تعذّر حفظ الستيكر. حاول مرة أخرى.';

  @override
  String get stickerAddFavourite => 'أضف للمفضلة';

  @override
  String get stickerRemoveFavourite => 'إزالة من المفضلة';

  @override
  String get stickerRemoveMine => 'حذف من ستيكراتي';

  @override
  String get stickerActionFailed => 'تعذّر تنفيذ ذلك. حاول مرة أخرى.';

  @override
  String get stickerTabFavourites => 'المفضلة';

  @override
  String get stickerTabMostUsed => 'الأكثر استخدامًا';

  @override
  String get stickerTabMine => 'ستيكراتي';

  @override
  String get stickerEmptyFavourites =>
      'اضغط مطولًا على أي ستيكر ثم اختر «أضف للمفضلة».';

  @override
  String get stickerEmptyMostUsed => 'الستيكرات التي ترسلها كثيرًا تظهر هنا.';

  @override
  String get stickerEmptyMine => 'الستيكرات التي تصنعها أو تحفظها تظهر هنا.';

  @override
  String get stickerEmptySection => 'لا توجد ستيكرات هنا بعد.';

  @override
  String get stickerLoadFailed => 'تعذّر تحميل الستيكرات.';

  @override
  String get stickerRetry => 'حاول مرة أخرى';

  @override
  String get stickerCreateButton => 'اصنع ستيكر';

  @override
  String get stickerCreateTitle => 'اصنع ستيكرك';

  @override
  String get stickerFromPhoto => 'من صورة';

  @override
  String get stickerWordsOnly => 'كلام بس';

  @override
  String get stickerFromFile => 'من ملف (ستيكر جاهز)';

  @override
  String get stickerChooseGallery => 'اختر من الصور';

  @override
  String get stickerTakePhoto => 'التقط صورة';

  @override
  String get stickerTextOptionalHint => 'اكتب كلامًا على الستيكر (اختياري)';

  @override
  String get stickerWordsHint => 'اكتب كلامك هنا';

  @override
  String get stickerShapeLabel => 'الشكل';

  @override
  String get stickerFontLabel => 'الخط';

  @override
  String get stickerSendNow => 'إرسال';

  @override
  String get stickerMoveHint => 'حرّك الصورة بإصبعك وكبّرها بإصبعين إن أردت';

  @override
  String get stickerRemovingBackground => 'جارٍ إزالة الخلفية…';

  @override
  String get stickerBackgroundKept =>
      'لم نتمكن من إزالة الخلفية، فاستخدمنا الصورة بحواف مدوّرة.';

  @override
  String get stickerPreparing => 'جارٍ تجهيز الستيكر…';

  @override
  String get stickerExportFailed =>
      'تعذّر تجهيز الستيكر. جرّب صورة أخرى أو كلامًا أقصر.';

  @override
  String get stickerFileNotSupported => 'اختر ملفًا بصيغة WebP أو PNG.';

  @override
  String get stickerPickFailed => 'تعذّر فتح الصورة. جرّب صورة أخرى.';

  @override
  String get stickerPreviewLabel => 'معاينة الستيكر';

  @override
  String get stickerSoundTitle => 'إضافة صوت';

  @override
  String get stickerSoundOptional =>
      'اختياري. الصوت لا يعمل إلا عند الضغط على الستيكر.';

  @override
  String get stickerSoundRecord => 'اضغط للتسجيل';

  @override
  String get stickerSoundStop => 'اضغط للإيقاف';

  @override
  String stickerSoundRecording(String duration) {
    return 'جارٍ التسجيل… $duration';
  }

  @override
  String get stickerSoundListen => 'استمع';

  @override
  String get stickerSoundPause => 'إيقاف';

  @override
  String get stickerSoundRedo => 'إعادة';

  @override
  String get stickerSoundRemove => 'إزالة';

  @override
  String stickerSoundAdded(String duration) {
    return 'تمت إضافة صوت ($duration)';
  }

  @override
  String get stickerSoundTooShort => 'سجّل ثانية على الأقل.';

  @override
  String get stickerSoundPermission =>
      'اسمح بالوصول إلى الميكروفون من إعدادات الجهاز لتسجيل صوت.';

  @override
  String get stickerSoundUnsupported => 'لا يمكن لهذا الجهاز تسجيل الصوت.';

  @override
  String get stickerSoundFailed => 'تعذّر التسجيل. حاول مرة أخرى.';

  @override
  String get stickerWithSound => 'ستيكر بصوت، اضغط للاستماع';

  @override
  String get stickerSoundStopPlaying => 'ستيكر بصوت، اضغط لإيقاف الصوت';

  @override
  String get stickerHasSoundMark => 'بصوت';

  @override
  String get stickerFromVideo => 'فيديو';

  @override
  String get stickerVideoTitle => 'ستيكر فيديو';

  @override
  String get stickerVideoRecord => 'سجّل الآن';

  @override
  String get stickerVideoPickGallery => 'اختر من الجهاز';

  @override
  String get stickerVideoUpToSix => 'الستيكر لا يزيد عن ٦ ثوانٍ.';

  @override
  String get stickerVideoTrimTitle => 'اختر الجزء الذي يعجبك (٦ ثوانٍ)';

  @override
  String stickerVideoTrimRange(String from, String to) {
    return 'من $from إلى $to';
  }

  @override
  String get stickerVideoTrimSlider => 'بداية الجزء المختار';

  @override
  String get stickerVideoWholeClip => 'الفيديو قصير، سيُستخدم كله.';

  @override
  String get stickerVideoPreviewLabel => 'معاينة ستيكر الفيديو';

  @override
  String get stickerVideoMaking => 'جارٍ تجهيز الفيديو… قد يستغرق ثوانيَ.';

  @override
  String get stickerVideoFailed =>
      'تعذّر تجهيز الفيديو. اضغط إرسال للمحاولة مرة أخرى.';

  @override
  String get stickerVideoTooLarge => 'الفيديو كبير جدًا. اختر فيديو أقصر.';

  @override
  String get stickerVideoOffline =>
      'تحقق من اتصالك بالإنترنت ثم اضغط إرسال مرة أخرى.';

  @override
  String get stickerVideoOpenFailed => 'تعذّر فتح هذا الفيديو. جرّب فيديو آخر.';

  @override
  String get stickerVideoChange => 'اختر فيديو آخر';

  @override
  String get stickerVideoSoundPlay => 'ستيكر فيديو، اضغط لتشغيل الصوت';

  @override
  String get stickerVideoSoundMute => 'ستيكر فيديو، اضغط لكتم الصوت';

  @override
  String get stickerVideoLabel => 'ستيكر فيديو';

  @override
  String get stickerVideoTapToPlay => 'اضغط لتشغيل الستيكر';

  @override
  String get notificationPermissionContinue => 'متابعة';

  @override
  String get composerModeMessage => 'رسالة';

  @override
  String get composerModeNote => 'ملاحظة داخلية';

  @override
  String get composerNoteStaffOnly =>
      'للفريق فقط. لا تصل الأسرة إلى هذه الملاحظة.';

  @override
  String get composerNoteHint => 'اكتب ملاحظة للفريق';

  @override
  String get composerSpeakAsLabel => 'تُرسَل باسم';

  @override
  String get composerSpeakAsSelf => 'أنا';

  @override
  String composerSpeakAsSupervisor(String name) {
    return 'المشرف $name';
  }

  @override
  String get quickRepliesTitle => 'الردود السريعة';

  @override
  String get quickRepliesHint =>
      'نصوص جاهزة. الإدراج يضع النص في خانة الرسالة ولا يرسل شيئاً.';

  @override
  String get quickTeam => 'الفريق';

  @override
  String get quickMine => 'ردودي';

  @override
  String get quickNone => 'لا توجد ردود سريعة هنا بعد.';

  @override
  String get quickNoMatch => 'لا يوجد رد سريع يبدأ بهذا.';

  @override
  String get quickInsert => 'إدراج';

  @override
  String get quickEdit => 'تعديل';

  @override
  String get quickDelete => 'حذف';

  @override
  String get quickAdd => 'رد سريع جديد';

  @override
  String get quickShortcut => 'الاختصار (اكتب / ثم الاختصار)';

  @override
  String get quickBody => 'النص';

  @override
  String get quickSave => 'حفظ';

  @override
  String get quickCancel => 'إلغاء';

  @override
  String get quickSaveFailed => 'تعذّر حفظ الرد السريع.';

  @override
  String get hideLastSeenTitle => 'إخفاء آخر ظهور لي';

  @override
  String get hideLastSeenHint =>
      'عند التشغيل لا يرى أحد متى كنت متصلاً آخر مرة، ولا ترى آخر ظهور غيرك. حالة «متصل الآن» تبقى ظاهرة.';

  @override
  String get composerEmoji => 'إيموجي';

  @override
  String get emojiPickerRegion => 'اختيار الإيموجي';

  @override
  String get emojiSearchHint => 'ابحث عن إيموجي';

  @override
  String get emojiRecent => 'المستخدمة مؤخرًا';

  @override
  String get emojiNoMatch => 'مفيش إيموجي بالاسم ده';

  @override
  String get emojiLoading => 'جارٍ التحميل…';

  @override
  String get emojiLoadFailed => 'مقدرناش نحمّل الإيموجي. جرّب تاني.';

  @override
  String get emojiRetry => 'جرّب تاني';

  @override
  String get emojiTones => 'درجة البشرة';

  @override
  String get emojiDefaultTone => 'الأصفر الافتراضي';

  @override
  String get emojiGroupSmileys => 'الوجوه والمشاعر';

  @override
  String get emojiGroupPeople => 'الناس والجسم';

  @override
  String get emojiGroupAnimals => 'الحيوانات والطبيعة';

  @override
  String get emojiGroupFood => 'الطعام والشراب';

  @override
  String get emojiGroupTravel => 'السفر والأماكن';

  @override
  String get emojiGroupActivities => 'الأنشطة';

  @override
  String get emojiGroupObjects => 'الأشياء';

  @override
  String get emojiGroupSymbols => 'الرموز';

  @override
  String get emojiGroupFlags => 'الأعلام';

  @override
  String systemSeatAdded(String name, String department) {
    return 'تم إضافة $name من فريق $department';
  }

  @override
  String systemSeatAddedNoDepartment(String name) {
    return 'تم إضافة $name';
  }

  @override
  String get systemSeatAddedNoName => 'تم إضافة أحد أعضاء الفريق';

  @override
  String systemSeatLeftGroup(String name) {
    return 'غادر $name المجموعة';
  }

  @override
  String get addStaffToGroupAction => 'إضافة عضو من الفريق';

  @override
  String get addStaffToGroupPickerTitle => 'إضافة عضو من الفريق';

  @override
  String get addStaffToGroupReasonLabel => 'سبب الإضافة';

  @override
  String get addStaffToGroupDefaultReason => 'لمعالجة موضوع';

  @override
  String get addStaffToGroupConfirm => 'إضافة';

  @override
  String get addStaffToGroupHint => 'سيراها كل أعضاء المجموعة.';

  @override
  String get addedStaffSeatBar =>
      'تمت إضافتك إلى هذه المجموعة لمعالجة موضوع. يراك الأعضاء، ويمكنك المغادرة في أي وقت.';

  @override
  String get leaveAddedGroupAction => 'مغادرة المجموعة';

  @override
  String get leaveAddedGroupConfirm =>
      'هل تريد مغادرة هذه المجموعة؟ ستختفي من محادثاتك.';

  @override
  String get tabManagement => 'الإدارة';

  @override
  String get manageUnavailableTitle => 'صفحات الإدارة غير متاحة';

  @override
  String get manageUnavailableBody =>
      'النسخة دي مش عارفة عنوان موقع الإدارة. حدّث التطبيق أو استخدم الويب.';

  @override
  String chatDraftFromLabel(String name) {
    return 'مسودة من $name:';
  }

  @override
  String get draftPhotoMark => '📷 صورة';

  @override
  String get draftRecordingMark => '🎤 تسجيل صوتي';

  @override
  String draftStripTitle(String name) {
    return 'مسودة من $name';
  }

  @override
  String get draftSend => 'إرسال';

  @override
  String get draftEdit => 'تعديل';

  @override
  String get draftDelete => 'حذف';

  @override
  String get draftDeleteConfirmTitle => 'حذف هذه المسودة؟';

  @override
  String get draftDeleteConfirmBody => 'ستُحذف المسودة من عند الجميع.';

  @override
  String get draftEditTitle => 'تعديل المسودة';

  @override
  String get draftEditSave => 'حفظ';

  @override
  String get draftStale => 'تغيّرت المسودة. راجعها ثم حاول مرة أخرى.';

  @override
  String get draftBusy => 'شخص آخر يرسل هذه المسودة الآن.';

  @override
  String get draftGone => 'هذه المسودة لم تعد موجودة.';

  @override
  String get draftFailed => 'تعذّر تنفيذ ذلك. حاول مرة أخرى.';

  @override
  String get draftSaveForLater => 'حفظ كمسودة';

  @override
  String get draftPhotoLabel => 'صورة في المسودة';

  @override
  String get draftRecordingLabel => 'تسجيل صوتي في المسودة';

  @override
  String get draftRemoveMedia => 'إزالة من المسودة';

  @override
  String groupLessonLabel(String name, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$name، $count طالب',
      many: '$name، $count طالبًا',
      few: '$name، $count طلاب',
      two: '$name، طالبان',
      one: '$name، طالب واحد',
      zero: '$name',
    );
    return '$_temp0';
  }

  @override
  String groupStudentCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count طالب',
      many: '$count طالبًا',
      few: '$count طلاب',
      two: 'طالبان',
      one: 'طالب واحد',
      zero: 'لا يوجد طلاب',
    );
    return '$_temp0';
  }

  @override
  String get calendarLegendGroup => 'جروب / كورس (درس واحد لعدة طلاب)';

  @override
  String get groupReportTitle => 'تقرير درس الجروب';

  @override
  String get groupReportOneForAll => 'تقرير واحد يوصل لكل أولياء أمور الجروب.';

  @override
  String get groupAttendanceHeader => 'الحضور';

  @override
  String get groupAttendanceHint => 'الكل حاضر. شيل العلامة عن اللي غاب.';

  @override
  String groupAbsentCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'غاب $count طالب',
      many: 'غاب $count طالبًا',
      few: 'غاب $count طلاب',
      two: 'غاب طالبان',
      one: 'غاب طالب واحد',
      zero: 'الكل حاضر',
    );
    return '$_temp0';
  }

  @override
  String get groupAbsentCounted => 'الدرس بيتحسب للغايب، ومفيش تعويض.';

  @override
  String get groupCoveredLabel => 'اللي اتشرح في الدرس';

  @override
  String get groupHomeworkLabel => 'الواجب';

  @override
  String get groupPrivateNoteLabel => 'ملاحظة خاصة (يراها ولي أمر الطالب فقط)';

  @override
  String get groupPrivateNoteToggle => 'ملاحظة خاصة';

  @override
  String get groupReportSubmit => 'إرسال التقرير للجروب';

  @override
  String get groupStudentsLoadFailed =>
      'مقدرناش نحمّل قائمة الطلاب. حاول تاني.';

  @override
  String get groupLessonSheetTitle => 'درس جروب';

  @override
  String groupMyChildPresent(String name) {
    return '$name: حضر الدرس';
  }

  @override
  String groupMyChildAbsent(String name) {
    return '$name: غاب عن الدرس';
  }

  @override
  String groupTeacherNoteFor(String name) {
    return 'ملاحظة المعلم عن $name';
  }

  @override
  String get tabHome => 'الرئيسية';

  @override
  String get tabPayroll => 'المرتبات';

  @override
  String get tabAcademy => 'الأكاديمية';

  @override
  String get tabOperations => 'العمليات';

  @override
  String get tabSales => 'المبيعات';

  @override
  String get tabTeachers => 'المعلمون';

  @override
  String get tabMyStudents => 'طلابي';

  @override
  String get tabMyTasks => 'مهامي';

  @override
  String get manageSoonTitle => 'قريباً';

  @override
  String get manageSoonBody => 'هذه الصفحة قيد الإعداد وستصل قريباً.';

  @override
  String get newChatTooltip => 'محادثة جديدة';

  @override
  String get newChatDirect => 'محادثة مع شخص';

  @override
  String get newChatDirectHint =>
      'محادثة فردية مع معلم أو زميل أو ولي أمر. اكتب جزءًا من الاسم للعثور على ولي أمر.';

  @override
  String get newChatDirectSearch => 'ابحث بالاسم';

  @override
  String get newChatDirectNone => 'لا يوجد أحد بهذا الاسم.';

  @override
  String get newChatKindTeacher => 'معلم';

  @override
  String get newChatKindStaff => 'زميل';

  @override
  String get newChatKindParent => 'ولي أمر';

  @override
  String get newChatFamilyGroup => 'مجموعة عائلة جديدة';

  @override
  String get newChatFamilyHint =>
      'مجموعة عن طفل أو أكثر من أسرة واحدة يشرف عليهم المشرف نفسه، مع من تختار من أولياء الأمور ومعلمي هؤلاء الأطفال.';

  @override
  String get newChatFamilyPick => 'الأسرة';

  @override
  String get newChatFamilyChildren => 'الأطفال';

  @override
  String get newChatFamilyParents => 'أولياء الأمور';

  @override
  String get newChatFamilyTeachers => 'المعلمون';

  @override
  String get newChatFamilyTitle => 'اسم المجموعة (اختياري)';

  @override
  String get newChatFamilyOtherSupervisor => 'مشرف مختلف — مجموعة منفصلة';

  @override
  String get newChatFamilyNone => 'لا يوجد أطفال ضمن إشرافك لإنشاء مجموعة.';

  @override
  String get newChatFamilyNoParents =>
      'لا يوجد ولي أمر مسموح له بالمراسلة في هذه الأسرة.';

  @override
  String get newChatFamilyNoTeachers => 'لا يوجد معلم نشط للأطفال المختارين.';

  @override
  String get newChatFamilyPickChild => 'اختر طفلًا واحدًا على الأقل.';

  @override
  String get newChatFamilyCreate => 'إنشاء المجموعة';

  @override
  String get newChatFamilyPickTitle => 'اختر أسرة';

  @override
  String get newChatJoinGroup => 'الانضمام إلى مجموعة';

  @override
  String get newChatJoinHint =>
      'مجموعات طلاب معلميك. ينضم اسمك إلى المجموعة ويراه الأعضاء.';

  @override
  String get newChatJoinSearch => 'ابحث باسم الطالب أو المعلم';

  @override
  String get newChatJoinEmpty =>
      'لا توجد مجموعات لمعلميك. اطلب من مدير المعلمين.';

  @override
  String get newChatJoinAction => 'انضمام';

  @override
  String get newChatJoinOpen => 'فتح';

  @override
  String get newChatJoinJoined => 'منضم';

  @override
  String get newChatJoinMember => 'عضو';

  @override
  String newChatJoinTeacher(String name) {
    return 'المعلم: $name';
  }

  @override
  String get supervisionSeatBar =>
      'انضممت إلى هذه المحادثة للمساندة. يراك الأعضاء.';

  @override
  String get supervisionSeatLeave => 'مغادرة';

  @override
  String get familyGroupRenameLabel => 'اسم المجموعة';

  @override
  String get familyGroupRenameAction => 'تغيير الاسم';

  @override
  String get ciActionFailed => 'تعذّر تنفيذ الإجراء. حاول مرة أخرى.';

  @override
  String get ciTabFamily => 'العائلة';

  @override
  String get ciTabConversation => 'المحادثة';

  @override
  String get ciFamilyMoney => 'المال';

  @override
  String get ciDueNow => 'المستحق الآن';

  @override
  String get ciNothingDue => 'لا مستحقات';

  @override
  String ciOverdue(String amount) {
    return '$amount متأخر';
  }

  @override
  String ciDaysLate(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'متأخر $days يومًا',
      few: 'متأخر $days أيام',
      two: 'متأخر يومين',
      one: 'متأخر يومًا',
    );
    return '$_temp0';
  }

  @override
  String ciNextDue(String date) {
    return 'الاستحقاق القادم $date';
  }

  @override
  String get ciLastPayment => 'آخر دفعة';

  @override
  String get ciOpenRequest => 'طلب دفع مفتوح';

  @override
  String get ciPackage => 'الباقة';

  @override
  String ciPlanMonths(int months) {
    String _temp0 = intl.Intl.pluralLogic(
      months,
      locale: localeName,
      other: '$months شهرًا',
      few: '$months أشهر',
      two: 'شهران',
      one: 'شهر',
    );
    return '$_temp0';
  }

  @override
  String get ciPlanNone => 'غير محددة';

  @override
  String get ciPlan => 'مدة الباقة';

  @override
  String get ciRecordPayment => 'تسجيل دفعة';

  @override
  String get ciRequestPayment => 'طلب دفعة';

  @override
  String get ciChildren => 'الأبناء';

  @override
  String get ciParent => 'ولي الأمر';

  @override
  String ciNextLesson(String when) {
    return 'الحصة القادمة $when';
  }

  @override
  String get ciMethodBank => 'تحويل بنكي';

  @override
  String get ciMethodCard => 'بطاقة';

  @override
  String get ciMethodCash => 'نقدًا';

  @override
  String get ciMethodInvoice => 'فاتورة';

  @override
  String get ciRecordTitle => 'تسجيل دفعة';

  @override
  String get ciRecordHint =>
      'سجّل تحويلًا بنكيًا قامت به العائلة. يتحقق الخادم منه ويحفظه مرة واحدة حتى لو أُرسل مرتين.';

  @override
  String get ciTowards => 'عن';

  @override
  String get ciTowardsNothing => 'لا شيء محدد';

  @override
  String ciTowardsRequest(String label, String remaining) {
    return 'طلب: $label (المتبقي $remaining)';
  }

  @override
  String ciTowardsInstalment(String label, String remaining) {
    return 'قسط: $label (المتبقي $remaining)';
  }

  @override
  String get ciAmount => 'المبلغ';

  @override
  String get ciAmountInvalid => 'أدخل مبلغًا بعدد الكسور المسموح لهذه العملة.';

  @override
  String get ciCurrency => 'العملة';

  @override
  String get ciPaidOn => 'تاريخ الدفع';

  @override
  String get ciChild => 'الابن';

  @override
  String get ciNoChild => 'بلا ابن محدد';

  @override
  String get ciReference => 'مرجع (اختياري)';

  @override
  String get ciSaving => 'جارٍ الحفظ…';

  @override
  String get ciRecordSave => 'تسجيل';

  @override
  String get ciRequestTitle => 'طلب دفعة';

  @override
  String get ciRequestHint =>
      'ينشئ رابط دفع للعائلة. يظهر الرابط بعد إنشائه ويمكن نسخه.';

  @override
  String get ciPurpose => 'الغرض';

  @override
  String get ciPurposeSubscription => 'اشتراك';

  @override
  String get ciPurposeRenewal => 'تجديد';

  @override
  String get ciPurposeInstalment => 'قسط';

  @override
  String get ciPurposeBalance => 'رصيد';

  @override
  String get ciPurposeOther => 'أخرى';

  @override
  String get ciLabel => 'الوصف';

  @override
  String get ciLabelHint => 'ما يراه ولي الأمر بجانب المبلغ.';

  @override
  String get ciRequired => 'مطلوب.';

  @override
  String get ciLessonsIncluded => 'عدد الحصص (اختياري)';

  @override
  String get ciPeriodStart => 'الفترة من';

  @override
  String get ciPeriodEnd => 'الفترة إلى';

  @override
  String get ciPeriodOrder => 'يجب ألا تسبق النهاية البداية.';

  @override
  String get ciValidDays => 'مدة صلاحية الرابط (بالأيام)';

  @override
  String get ciDaysInvalid => 'أدخل من 1 إلى 90 يومًا.';

  @override
  String get ciRequestCreate => 'إنشاء الرابط';

  @override
  String get ciRequestCreated => 'تم إنشاء طلب الدفع.';

  @override
  String get ciCopyLink => 'نسخ الرابط';

  @override
  String get ciLinkCopied => 'تم نسخ الرابط';

  @override
  String get ciDone => 'تم';

  @override
  String get ciMembers => 'الأعضاء';

  @override
  String get ciRoleParent => 'ولي أمر';

  @override
  String get ciRoleTeacher => 'معلم';

  @override
  String get ciRoleStaff => 'إدارة';

  @override
  String get ciNotifications => 'هذه المحادثة لي';

  @override
  String get ciListNotLoaded =>
      'افتح قائمة المحادثات مرة لتغيير الكتم والتثبيت والأرشفة.';

  @override
  String get ciPin => 'تثبيت';

  @override
  String get ciUnpin => 'إلغاء التثبيت';

  @override
  String get ciArchive => 'أرشفة';

  @override
  String get ciUnarchive => 'إلغاء الأرشفة';

  @override
  String get ciGroupDetails => 'تفاصيل المجموعة';

  @override
  String get ciGroupDetailsHint => 'الصورة وإضافة عضو وبطاقة كل ابن';

  @override
  String get ciLessonsTitle => 'الباقة والحصص';

  @override
  String get ciNoPackage => 'لا توجد باقة';

  @override
  String ciPackageLeft(String left, int total) {
    String _temp0 = intl.Intl.pluralLogic(
      total,
      locale: localeName,
      other: '$total حصة',
      few: '$total حصص',
      two: 'حصتين',
      one: 'حصة',
    );
    return 'متبقي $left من $_temp0';
  }

  @override
  String ciPackageFinished(int total) {
    String _temp0 = intl.Intl.pluralLogic(
      total,
      locale: localeName,
      other: '$total حصة',
      few: '$total حصص',
      two: 'حصتان',
      one: 'حصة',
    );
    return 'انتهت الباقة ($_temp0)';
  }

  @override
  String ciPackageEnds(String date) {
    return 'تنتهي $date';
  }

  @override
  String ciApologies(String used, String allowance) {
    return 'الاعتذارات هذا الشهر: $used من $allowance';
  }

  @override
  String ciPausedUntil(String date) {
    return 'متوقفة حتى $date';
  }

  @override
  String ciPausedNoReturn(String date) {
    return 'متوقفة منذ $date';
  }

  @override
  String get ciPause => 'إيقاف الباقة مؤقتًا';

  @override
  String get ciPauseTitle => 'إيقاف الباقة مؤقتًا';

  @override
  String get ciPauseHint =>
      'تتوقف الحصص في هذه الفترة ويتأخر آخر يوم في الباقة بعدد الأيام نفسه.';

  @override
  String get ciPauseReason => 'السبب';

  @override
  String get ciPauseFrom => 'من';

  @override
  String get ciPauseUntil => 'العودة في';

  @override
  String get ciPauseSave => 'إيقاف مؤقت';

  @override
  String get ciPauseDatesInvalid => 'اختر تاريخ عودة بعد تاريخ البدء.';

  @override
  String get ciPauseMove => 'تغيير تاريخ العودة';

  @override
  String get ciPauseEnd => 'إنهاء الإيقاف الآن';

  @override
  String get ciPauseExams => 'امتحانات';

  @override
  String get ciPauseTeacherEmergency => 'ظرف طارئ للمعلم';

  @override
  String get ciPauseTravel => 'سفر';

  @override
  String get ciPauseHealth => 'صحة';

  @override
  String get ciPauseHoliday => 'إجازة';

  @override
  String get ciPauseOther => 'أخرى';

  @override
  String get ciNote => 'ملاحظة (اختياري)';

  @override
  String get ciLessonActions => 'إجراءات الحصة';

  @override
  String get ciLengthChange => 'تغيير مدة الحصة';

  @override
  String get ciLengthUndo => 'التراجع عن تغيير المدة';

  @override
  String ciLengthNow(int minutes) {
    String _temp0 = intl.Intl.pluralLogic(
      minutes,
      locale: localeName,
      other: 'مدة الحصة الآن $minutes دقيقة.',
      few: 'مدة الحصة الآن $minutes دقائق.',
      two: 'مدة الحصة الآن دقيقتان.',
      one: 'مدة الحصة الآن دقيقة.',
    );
    return '$_temp0';
  }

  @override
  String get ciLengthMerge => 'دمج مع الحصة التالية';

  @override
  String get ciLengthExtend => 'زيادة الوقت';

  @override
  String get ciLengthMinutes => 'المدة الجديدة (بالدقائق)';

  @override
  String ciMinutesInvalid(String min, String max) {
    return 'أدخل عددًا صحيحًا من الدقائق بين $min و$max يختلف عن الحالي.';
  }

  @override
  String get ciScopeThis => 'هذه الحصة فقط';

  @override
  String get ciScopeRest => 'كل الحصص المتبقية في الباقة';

  @override
  String get ciLengthConfirm => 'تغيير المدة';

  @override
  String get ciCountAction => 'احتساب هذه الحصة';

  @override
  String get ciNotCountAction => 'عدم احتساب هذه الحصة';

  @override
  String get ciRewriteAction => 'تغيير طريقة احتساب هذه الحصة';

  @override
  String get ciReason => 'السبب';

  @override
  String get ciReasonRequired => 'اختر سببًا (واكتب ملاحظة حيث يلزم).';

  @override
  String get ciSave => 'حفظ';

  @override
  String get ciStateUpcoming => 'قادمة';

  @override
  String get ciStateWaitingReport => 'بانتظار التقرير';

  @override
  String get ciStateCounted => 'محتسبة';

  @override
  String get ciStateNotCounted => 'غير محتسبة';

  @override
  String get ciStateReturned => 'أُعيدت للباقة';

  @override
  String get ciStateMakeupOwed => 'تعويض مستحق';

  @override
  String get ciStateMadeUp => 'تم تعويضها';

  @override
  String get ciStatePaused => 'متوقفة';

  @override
  String get ciStateMoved => 'نُقلت';

  @override
  String get ciStateCancelled => 'أُلغيت';

  @override
  String get ciStateVoided => 'ملغاة';

  @override
  String get ciTimesSection => 'مواعيد الحصص';

  @override
  String get ciTimesChange => 'تغيير المواعيد';

  @override
  String ciTimesTitle(String name) {
    return 'تغيير المواعيد: $name';
  }

  @override
  String get ciTimesHint =>
      'علّم ما سيتغير. تتغير الحصص القادمة فقط؛ الحصص المنتهية وتقاريرها كما هي. كل ما علّمت عليه يُحفظ معًا أو لا يُحفظ شيء.';

  @override
  String get ciTimesNothing => 'علّم مادة واحدة على الأقل لتغييرها.';

  @override
  String ciTimesClash(String a, String timeA, String b, String timeB) {
    return 'موعد «$a» الساعة $timeA يتعارض مع «$b» الساعة $timeB: لا يمكن للطالب حضور حصتين في وقت واحد.';
  }

  @override
  String get ciTimesFrom => 'اعتبارًا من';

  @override
  String get ciTimesFromNow => 'من الآن';

  @override
  String get ciMainSubject => 'المادة الأساسية';

  @override
  String get ciWeekday => 'اليوم';

  @override
  String get ciTime => 'الوقت';

  @override
  String get ciAddTime => 'إضافة موعد';

  @override
  String get ciRemoveTime => 'حذف هذا الموعد';

  @override
  String get ciDurationMinutes => 'مدة الحصة (بالدقائق)';

  @override
  String get ciDurationInvalid => 'أدخل من 15 إلى 240 دقيقة.';

  @override
  String get ciTimesIncomplete => 'كل موعد يحتاج يومًا وساعة.';

  @override
  String get ciTimesDone =>
      'تغيّرت المواعيد في كل النظام: الجدول وحساب العائلة والمعلم والتقارير القادمة.';

  @override
  String get ciTeacherSection => 'المعلم';

  @override
  String get ciChangeTeacher => 'تغيير المعلم';

  @override
  String ciTeacherTitle(String name) {
    return 'تغيير المعلم: $name';
  }

  @override
  String get ciTeacherHint =>
      'ينتقل كل ابن يدرّسه المعلم الحالي معًا في خطوة واحدة. تبقى المجموعة وأعضاؤها ورسائلها وملفاتها.';

  @override
  String get ciNewTeacher => 'المعلم الجديد';

  @override
  String get ciTeacherInactive => 'غير نشط';

  @override
  String ciTeacherSuspended(String date) {
    return 'موقوف حتى $date';
  }

  @override
  String ciTeacherOnLeave(String date) {
    return 'في إجازة حتى $date';
  }

  @override
  String get ciTeacherLocked =>
      'هؤلاء الأبناء مقفلون بسبب الدفع، فلا يمكن نقل شيء الآن.';

  @override
  String get ciWhichReplaced => 'أي معلم سيُستبدل';

  @override
  String get ciWhichReplacedHint => 'في المجموعة أكثر من معلم: اختر واحدًا.';

  @override
  String get ciNoTeacher => 'بلا معلم';

  @override
  String ciFutureLessons(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n حصة قادمة',
      few: '$n حصص قادمة',
      two: 'حصتان قادمتان',
      one: 'حصة قادمة',
    );
    return '$_temp0';
  }

  @override
  String get ciSlotFree => 'متاح';

  @override
  String get ciSlotBusy => 'مشغول عند المعلم الجديد';

  @override
  String get ciChangeTime => 'تغيير';

  @override
  String get ciPickReplacement => 'اختر موعدًا بديلًا';

  @override
  String get ciResolveBusy =>
      'استبدل كل موعد مشغول بموعد متاح عند المعلم الجديد.';

  @override
  String get ciChooseNewTeacher => 'اختر المعلم الجديد.';

  @override
  String get ciHandoverNote => 'ملاحظة تسليم (اختياري)';

  @override
  String get ciConfirmChange => 'تأكيد التغيير';

  @override
  String get ciTeacherDone => 'تم تغيير معلم المجموعة.';

  @override
  String get ciReasonFamilyRequest => 'طلب الأسرة';

  @override
  String get ciReasonTeacherRequest => 'طلب المعلم';

  @override
  String get ciReasonScheduleFit => 'مواعيد أنسب';

  @override
  String get ciReasonLevelFit => 'مستوى أنسب';

  @override
  String get ciReasonQuality => 'الجودة';

  @override
  String get ciReasonTeacherLeaving => 'مغادرة المعلم';

  @override
  String get ciReasonOther => 'أخرى';

  @override
  String get ciSupervisorSection => 'المشرف';

  @override
  String get ciChangeSupervisor => 'تغيير المشرف';

  @override
  String ciSupervisorTitle(String name) {
    return 'تغيير المشرف: $name';
  }

  @override
  String get ciSupervisorHint =>
      'تبقى المحادثة نفسها بكل أعضائها ورسائلها وملفاتها. وينتقل كل ابن في المجموعة إلى المشرف الجديد.';

  @override
  String ciCurrentSupervisor(String name) {
    return 'المشرف الحالي: $name';
  }

  @override
  String get ciAssignTo => 'تسليم إلى';

  @override
  String ciLearnerCount(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n طالبًا',
      few: '$n طلاب',
      two: 'طالبان',
      one: 'طالب واحد',
    );
    return '$_temp0';
  }

  @override
  String ciSupervisorMoved(String names, String supervisor) {
    return 'انتقل $names إلى $supervisor.';
  }

  @override
  String get ciSupervisorUnchanged =>
      'لم يتغير شيء: المجموعة عند هذا المشرف بالفعل.';

  @override
  String get reactionsWhoAction => 'من تفاعل';

  @override
  String get reactionsWhoYou => 'أنت';

  @override
  String get reactionsWhoUnknown => 'شخص';

  @override
  String get mentionBannerLead => 'إشارة إليك من';

  @override
  String get mentionJoinAction => 'انضمام';

  @override
  String get mentionStepInAction => 'دخول المحادثة';

  @override
  String get mentionDismissAction => 'ليست لي';

  @override
  String get mentionJoinHint => 'الانضمام يتيح الرد هنا، ويظهر للعائلة.';

  @override
  String get mentionStepInHint =>
      'الدخول إلى المحادثة يتيح الرد، ويظهر للعائلة.';

  @override
  String chatHeaderMembers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count عضوًا',
      few: '$count أعضاء',
      two: 'عضوان',
      one: 'عضو واحد',
    );
    return '$_temp0';
  }

  @override
  String chatHeaderLate(String amount) {
    return '$amount متأخرة';
  }

  @override
  String chatHeaderDue(String amount) {
    return 'المستحق $amount';
  }

  @override
  String packageExtrasLeft(int count, String name) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'متبقي $count حصة استثنائية لـ $name',
      few: 'متبقي $count حصص استثنائية لـ $name',
      two: 'متبقي حصتان استثنائيتان لـ $name',
      one: 'متبقي حصة استثنائية واحدة لـ $name',
    );
    return '$_temp0';
  }

  @override
  String caseEscalatedBy(String name) {
    return 'صعّد $name حالة إلى هذا القسم.';
  }

  @override
  String caseEscalatedOwner(String name) {
    return 'المسؤول: $name.';
  }

  @override
  String get exportChatAction => 'تصدير المحادثة';

  @override
  String get exportChatBody =>
      'سيتم تنزيل ملف zip يحتوي على نص المحادثة كاملًا مع الصور والملفات والرسائل الصوتية، بما فيها الملاحظات الداخلية. يحتوي على بيانات الأسر والأطفال، لذا احفظه في مكان آمن.';

  @override
  String get exportChatLogged => 'يُسجَّل كل تصدير في سجل التدقيق باسمك.';

  @override
  String get exportChatConfirm => 'حفظ ملف zip';

  @override
  String get exportChatWorking => 'جارٍ التجهيز…';

  @override
  String get exportChatDone => 'تم حفظ التصدير';

  @override
  String get exportChatFailed => 'تعذّر تجهيز التصدير. حاول مرة أخرى.';

  @override
  String get fullRecordAction => 'السجل الكامل';

  @override
  String get fullRecordTitle => 'السجل الكامل للمحادثة';

  @override
  String get fullRecordHint =>
      'للمدير العام فقط: كل الرسائل كما هي محفوظة، ومنها المرفوضة والمحذوفة عند صاحبها والملاحظات الداخلية.';

  @override
  String fullRecordLatest(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'تُعرض آخر $count رسالة.',
      few: 'تُعرض آخر $count رسائل.',
      two: 'تُعرض آخر رسالتين.',
      one: 'تُعرض آخر رسالة.',
    );
    return '$_temp0';
  }

  @override
  String get fullRecordEmpty => 'لا توجد رسائل في هذه المحادثة بعد.';

  @override
  String get fullRecordUnknownAuthor => 'مرسل غير معروف';

  @override
  String get fullRecordDeleted => 'تم حذف هذه الرسالة.';

  @override
  String get fullRecordAwaiting => 'بانتظار الموافقة';

  @override
  String get fullRecordRejected => 'مرفوضة';

  @override
  String get fullRecordKindFamily => 'العائلة';

  @override
  String get fullRecordKindStaff => 'موظف';

  @override
  String get fullRecordKindTeacher => 'معلم';

  @override
  String get fullRecordKindSystem => 'النظام';

  @override
  String fullRecordAttachments(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count مرفقًا',
      few: '$count مرفقات',
      two: 'مرفقان',
      one: 'مرفق واحد',
    );
    return '$_temp0';
  }

  @override
  String sentByForYou(String name) {
    return 'أرسلتها $name نيابةً عنكِ';
  }

  @override
  String sentByYouCovering(String supervisor) {
    return 'أنتِ، بدلًا من $supervisor';
  }

  @override
  String sentByCoveringNoSupervisor(String name) {
    return '$name، تغطية';
  }

  @override
  String get forwardMaxMessages =>
      'يمكن إعادة توجيه ٣٠ رسالة كحد أقصى في المرة الواحدة.';

  @override
  String get deleteForEveryoneRefused => 'لا يمكنك حذف هذه الرسالة للجميع.';

  @override
  String get pfTitle => 'ملف الأسرة';

  @override
  String get pfOpen => 'فتح ملف الأسرة';

  @override
  String get pfTabOverview => 'نظرة عامة';

  @override
  String get pfTabMoney => 'المال';

  @override
  String get pfTabChildren => 'الأبناء';

  @override
  String get pfContact => 'بيانات التواصل';

  @override
  String get pfPhone => 'الهاتف';

  @override
  String get pfEmail => 'البريد الإلكتروني';

  @override
  String get pfLocation => 'الموقع';

  @override
  String get pfOldRegion => 'ملاحظة قديمة عن المنطقة';

  @override
  String get pfNoteTitle => 'ملاحظة داخلية';

  @override
  String get pfNoteHint => 'للفريق فقط. لا يراها ولي الأمر.';

  @override
  String get pfNotSet => 'غير مسجّل';

  @override
  String get pfEdit => 'تعديل';

  @override
  String get pfEditContact => 'تعديل بيانات التواصل';

  @override
  String get pfEditNote => 'تعديل الملاحظة';

  @override
  String get pfName => 'الاسم';

  @override
  String get pfSave => 'حفظ';

  @override
  String get pfInactive => 'غير نشط';

  @override
  String get pfNoChildren => 'لا يوجد أبناء في هذه الأسرة.';

  @override
  String get pfOpenInstalments => 'الأقساط المفتوحة';

  @override
  String get pfMoneyNone => 'لا يوجد مستحق.';

  @override
  String get pfStaffOnly => 'للفريق فقط';

  @override
  String get lrOpen => 'سجل الحصة';

  @override
  String get lrTitle => 'سجل الحصة';

  @override
  String lrTitleFor(String name) {
    return 'سجل الحصة — $name';
  }

  @override
  String get lrUnavailable => 'لا يمكنك فتح سجل هذه الحصة.';

  @override
  String get lrLesson => 'الحصة';

  @override
  String get lrOutcome => 'النتيجة';

  @override
  String get lrNoOutcome => 'لم تُسجَّل نتيجة بعد';

  @override
  String get lrExcuseReason => 'السبب';

  @override
  String get lrNoteStaffTeacher => 'ملاحظة (للإدارة والمعلم فقط)';

  @override
  String get lrReasonStaffTeacher => 'السبب (للإدارة والمعلم فقط)';

  @override
  String get lrReportHeading => 'التقرير';

  @override
  String lrVersion(String n) {
    return 'النسخة $n';
  }

  @override
  String get lrDeletedReport => 'حُذف هذا التقرير.';

  @override
  String get lrCorrect => 'تصحيح النتيجة';

  @override
  String get lrCorrectTo => 'تصحيح إلى';

  @override
  String get lrCorrectHint =>
      'تُحفظ النتيجة السابقة والجديدة وسببك والوقت. تتحدّث الإحصائيات تلقائيًا.';

  @override
  String get lrChoose => 'اختر…';

  @override
  String get lrRequestCorrection => 'طلب تصحيح';

  @override
  String get lrRequestReport => 'طلب التقرير';

  @override
  String get lrRequestHint =>
      'يصل سببك إلى المعلم في محادثة الإشراف ويعدّل التقرير بنفسه. تُحفظ كل النسخ.';

  @override
  String get lrRequestReason => 'ما الذي يحتاج إلى تصحيح';

  @override
  String get lrRequested => 'أُرسل الطلب إلى المعلم.';

  @override
  String get lrDeleteReport => 'حذف التقرير';

  @override
  String get lrDeleteHow => 'بعد الحذف';

  @override
  String get lrResend => 'إرسال نسخة مصحّحة';

  @override
  String get lrResendHint =>
      'تُحذف البطاقة القديمة من المحادثة وتُنشر المصحّحة. تبقى الحصة محسوبة مرة واحدة.';

  @override
  String get lrLeaveUnsent => 'عدم الإرسال';

  @override
  String get lrLeaveUnsentHint =>
      'تُحذف البطاقة من المحادثة وتُزال هذه الحصة من كل الإحصائيات. لا يمكن التراجع عن ذلك.';

  @override
  String get lrHistory => 'السجل';

  @override
  String get lrNoHistory => 'لا توجد تغييرات مسجلة.';

  @override
  String lrHistoryCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count تغيير',
      many: '$count تغييرًا',
      few: '$count تغييرات',
      two: 'تغييران',
      one: 'تغيير واحد',
      zero: 'لا تغييرات',
    );
    return '$_temp0';
  }

  @override
  String get lrReasonInternal => 'السبب (للإدارة فقط)';

  @override
  String get lrRequired => 'مطلوب';

  @override
  String get lrSave => 'حفظ';

  @override
  String get lrSaving => 'جارٍ الحفظ…';

  @override
  String get lrBack => 'رجوع';

  @override
  String get lrCorrectionSaved => 'تم تصحيح النتيجة.';

  @override
  String get lrReportDeletedDone => 'حُذف التقرير.';

  @override
  String get lrOutcomeHeld => 'حضر الطالب';

  @override
  String get lrOutcomeStudentNoShow => 'لم يحضر الطالب';

  @override
  String get lrOutcomeStudentApology => 'عذر الطالب';

  @override
  String get lrOutcomeTeacherApology => 'عذر المعلم';

  @override
  String get lrOutcomeTeacherNoShow => 'غياب المعلم';

  @override
  String get lrOutcomeAdminCancelled => 'ملغاة';

  @override
  String get lrOutcomeRescheduled => 'نُقلت';

  @override
  String get lrOutcomeSuspended => 'موقوفة';

  @override
  String get lrOutcomeVoided => 'محذوفة من السجل';

  @override
  String get lrTimingBefore => 'قبل بداية الحصة';

  @override
  String get lrTimingAfter => 'بعد بداية الحصة';

  @override
  String get lrRevEdit => 'عُدّل التقرير';

  @override
  String get lrRevDelete => 'حُذف التقرير';

  @override
  String get lrRevResend => 'حُذف التقرير وأُعيد إرساله';

  @override
  String get lrRevRestore => 'استُعيد التقرير';

  @override
  String get pfEditLocation => 'تعديل الموقع';

  @override
  String get pfCountry => 'الدولة';

  @override
  String get pfSubdivision => 'المنطقة';

  @override
  String get pfPickCountry => 'اختر الدولة';

  @override
  String get pfPickSubdivision => 'اختر';

  @override
  String get pfNone => 'بدون';

  @override
  String get pfOwnership => 'الدخول والمسؤولية';

  @override
  String get pfSignIn => 'تسجيل الدخول';

  @override
  String get pfHasSignIn => 'لديه بريد لتسجيل الدخول';

  @override
  String get pfNoSignIn => 'لا يوجد بريد لتسجيل الدخول';

  @override
  String get pfSetSignIn => 'تعيين بريد الدخول';

  @override
  String get pfSupervisor => 'مشرف العمليات';

  @override
  String get pfSalesOwner => 'مسؤول المبيعات';

  @override
  String get pfNeedsSupervisor => 'بانتظار مشرف';

  @override
  String pfSuggestedName(String name) {
    return 'المقترح: $name';
  }

  @override
  String get pfChoose => 'اختيار';

  @override
  String get pfSuggest => 'اقتراح';

  @override
  String get pfChangeOwner => 'تغيير المسؤول';

  @override
  String get pfReason => 'السبب';

  @override
  String get pfReasonRequired => 'اكتب السبب.';

  @override
  String get pfTabHistory => 'السجل';

  @override
  String get pfHistoryTitle => 'سجل الأسرة';

  @override
  String get pfHistoryEmpty => 'لا شيء مسجّل بعد.';

  @override
  String get pfSystem => 'النظام';

  @override
  String get pfFeedbackTitle => 'ما أرسلته الأسرة عن المعلمين';

  @override
  String get pfFeedbackEmpty => 'لم ترسل هذه الأسرة شيئًا.';

  @override
  String get pfPraise => 'شكر';

  @override
  String get pfSuggestion => 'اقتراح';

  @override
  String get pfComplaint => 'شكوى';

  @override
  String get pfChat => 'محادثة';

  @override
  String get pfCall => 'اتصال';

  @override
  String get pfBillingTerms => 'شروط الدفع';

  @override
  String get pfEditTerms => 'تعديل شروط الدفع';

  @override
  String get pfPlan => 'الاشتراك';

  @override
  String get pfMethod => 'طريقة الدفع المعتادة';

  @override
  String get pfCurrency => 'العملة';

  @override
  String get pfInstalments => 'الأقساط';

  @override
  String pfInstalmentsCount(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n قسط',
      many: '$n قسطًا',
      few: '$n أقساط',
      two: 'قسطان',
      one: 'قسط واحد',
      zero: 'لا أقساط',
    );
    return '$_temp0';
  }

  @override
  String get pfRequests => 'طلبات الدفع';

  @override
  String get pfReceived => 'المدفوعات المستلمة';

  @override
  String get pfInvoices => 'الفواتير';

  @override
  String get pfReceipts => 'إيصالات الأسرة';

  @override
  String get pfNothingHere => 'لا شيء هنا.';

  @override
  String get pfPaymentLink => 'رابط الدفع';

  @override
  String get pfCreateLink => 'إنشاء الرابط';

  @override
  String get pfExpiresDays => 'ينتهي بعد (أيام)';

  @override
  String get pfInvalidDays => 'أدخل من 1 إلى 90 يومًا.';

  @override
  String get pfVoid => 'إلغاء';

  @override
  String get pfVoidInstalment => 'إلغاء هذا القسط';

  @override
  String get pfVoidPayment => 'إلغاء هذه الدفعة';

  @override
  String get pfCancelRequest => 'إلغاء هذا الطلب';

  @override
  String get pfConfirm => 'تأكيد';

  @override
  String get pfRefund => 'استرداد';

  @override
  String get pfRefundAmount => 'المبلغ المسترد';

  @override
  String get pfRefundTooMuch => 'أكثر من المبلغ القابل للاسترداد.';

  @override
  String get pfInvalidAmount => 'أدخل مبلغًا صحيحًا.';

  @override
  String pfRefunded(String amount) {
    return 'المسترد $amount';
  }

  @override
  String get pfPaidOn => 'تاريخ الدفع';

  @override
  String get pfReference => 'المرجع';

  @override
  String get pfRecordInstalment => 'تسجيل دفعة';

  @override
  String get pfInstalmentMethod => 'طريقة الدفع';

  @override
  String get pfStatusOverdue => 'متأخر';

  @override
  String get pfStatusDue => 'مستحق';

  @override
  String get pfStatusUpcoming => 'قادم';

  @override
  String get pfStatusPaid => 'مدفوع';

  @override
  String get pfStatusVoided => 'ملغى';

  @override
  String get pfStatusOpen => 'مفتوح';

  @override
  String get pfStatusCancelled => 'ملغى';

  @override
  String get pfStatusExpired => 'منتهي';

  @override
  String get pfStatusPending => 'بانتظار المراجعة';

  @override
  String get pfStatusApproved => 'مقبول';

  @override
  String get pfStatusRejected => 'مرفوض';

  @override
  String pfDueOn(String date) {
    return 'يستحق $date';
  }

  @override
  String get pfLinkReady => 'الرابط';

  @override
  String get pfDone => 'تم';

  @override
  String get pfHistEntered => 'أدخل الأسرة';

  @override
  String get pfHistChildren => 'أضاف أطفالًا';

  @override
  String get pfHistOwnerSet => 'عيّن مسؤول المبيعات';

  @override
  String get pfHistOwnerChanged => 'غيّر مسؤول المبيعات';

  @override
  String get pfHistSuggested => 'اقترح مشرف عمليات';

  @override
  String get pfHistSupervisorSet => 'اختار مشرف العمليات';

  @override
  String get pfHistPlaced => 'أسند طفلًا إلى مشرف';

  @override
  String get pfHistImported => 'أُدخل المشرف عبر استيراد';

  @override
  String get pfHistEnrolled => 'سُجّلت من حصة تجريبية';

  @override
  String get pfHistCarried => 'رحّل الباقة';

  @override
  String get pfHistPackageVoided => 'أزال باقة';

  @override
  String get pfHistSignInSet => 'عيّن بريد تسجيل الدخول';

  @override
  String get pfSignInLogin => 'بريد تسجيل الدخول';

  @override
  String get pfAddInstalments => 'إضافة أقساط';

  @override
  String get pfEqualMode => 'أقساط متساوية';

  @override
  String get pfCustomMode => 'جدول مخصص';

  @override
  String get pfLabel => 'الوصف';

  @override
  String get pfAmountEach => 'مبلغ كل قسط';

  @override
  String get pfFirstDue => 'تاريخ أول استحقاق';

  @override
  String get pfCountN => 'عدد الأقساط';

  @override
  String get pfEveryMonths => 'كل (أشهر)';

  @override
  String pfRowAmount(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: 'المبلغ $n',
    );
    return '$_temp0';
  }

  @override
  String pfRowDue(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: 'تاريخ الاستحقاق $n',
    );
    return '$_temp0';
  }

  @override
  String get pfAddRow => 'إضافة صف';

  @override
  String get pfRemoveRow => 'حذف الصف';

  @override
  String pfScheduleTotal(String amount) {
    return 'الإجمالي: $amount';
  }

  @override
  String get pfWholeFamily => 'الأسرة كلها';

  @override
  String get pfChild => 'الطفل';

  @override
  String get pfLessonsIncluded => 'عدد الحصص في الباقة';

  @override
  String get pfLessonsPlan => 'مدة الباقة';

  @override
  String get pfRequired => 'مطلوب.';

  @override
  String get pfCreate => 'إنشاء';

  @override
  String get pfInvalidLessons => 'عدد صحيح من 1 إلى 1000.';

  @override
  String get pfDownload => 'تنزيل';

  @override
  String get pfOpenFile => 'فتح الملف';

  @override
  String get pfReviewReceipts => 'مراجعة في المدفوعات';

  @override
  String get pfAttention => 'يحتاج متابعة الآن';

  @override
  String get pfCalm => 'لا شيء ينتظر هذه الأسرة.';

  @override
  String get pfComingUp => 'القادم';

  @override
  String get pfAllInstalments => 'كل الأقساط';

  @override
  String get pfOpenRequest => 'طلب مفتوح';

  @override
  String pfLateDays(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: 'متأخر $n يوم',
      many: 'متأخر $n يومًا',
      few: 'متأخر $n أيام',
      two: 'متأخر يومين',
      one: 'متأخر يومًا',
    );
    return '$_temp0';
  }

  @override
  String get pfSendLink => 'إرسال رابط دفع';

  @override
  String pfCalloutLateOne(String amount) {
    return 'متأخر على الأسرة $amount في قسط واحد.';
  }

  @override
  String pfCalloutLate(String amount, int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: 'متأخر على الأسرة $amount في $n قسط.',
      many: 'متأخر على الأسرة $amount في $n قسطًا.',
      few: 'متأخر على الأسرة $amount في $n أقساط.',
      two: 'متأخر على الأسرة $amount في قسطين.',
    );
    return '$_temp0';
  }

  @override
  String pfCalloutOldest(String label, String late) {
    return 'أقدمها $label، $late.';
  }

  @override
  String get pfCalloutLocked => 'الاشتراك مقفل: تتوقف الحصص حتى تسدد الأسرة.';

  @override
  String get pfCalloutGrace => 'الاشتراك في فترة السماح.';

  @override
  String get pfCalloutGraceBody =>
      'تتوقف الحصص عند انتهائها ما لم تسدد الأسرة.';

  @override
  String get pfCalloutReceipt => 'إيصال رفعته الأسرة ينتظر المراجعة.';

  @override
  String pfCalloutReceipts(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n إيصال رفعته الأسرة ينتظر المراجعة.',
      many: '$n إيصالًا رفعته الأسرة ينتظر المراجعة.',
      few: '$n إيصالات رفعتها الأسرة تنتظر المراجعة.',
      two: 'إيصالان رفعتهما الأسرة ينتظران المراجعة.',
      one: 'إيصال رفعته الأسرة ينتظر المراجعة.',
    );
    return '$_temp0';
  }

  @override
  String get pfCalloutNoSupervisor => 'لا يتابع هذه الأسرة مشرف عمليات بعد.';

  @override
  String get pfAssignSupervisor => 'إسناد مشرف';

  @override
  String get pfHlOutstanding => 'متبقٍ';

  @override
  String get pfHlNothingDue => 'لا شيء مستحق';

  @override
  String get pfHlNextInstalment => 'القسط القادم';

  @override
  String get pfHlNone => 'لا شيء مجدول';

  @override
  String get pfHlLastContact => 'آخر تواصل';

  @override
  String get pfHlNoChat => 'لا محادثة بعد';

  @override
  String get pfHlOpenRequests => 'طلبات مفتوحة';

  @override
  String get pfHlSignedIn => 'بريد مسجّل';

  @override
  String get pfHlNoSignIn => 'لم يُعدّ بعد';

  @override
  String pfOverdueOf(String amount) {
    return 'متأخر $amount';
  }

  @override
  String pfLessonsUsed(String lessons, String used) {
    return '$used من $lessons';
  }

  @override
  String pfLessonsLeft(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: 'المتبقي $n',
    );
    return '$_temp0';
  }

  @override
  String get pfStateOpen => 'نشط';

  @override
  String get pfStateGrace => 'فترة سماح';

  @override
  String get pfStateLocked => 'اشتراك مقفل';

  @override
  String get pfEditDates => 'تاريخا الميلاد والانضمام';

  @override
  String get pfBirthDate => 'تاريخ الميلاد';

  @override
  String get pfJoinedOn => 'تاريخ الانضمام';

  @override
  String get pfPickDate => 'اختر تاريخًا';

  @override
  String get pfClearDate => 'مسح';

  @override
  String get pfTimeZone => 'المنطقة الزمنية';

  @override
  String pfZoneEstimate(String city) {
    return '≈ توقيت $city (حسب الموقع)';
  }

  @override
  String pfZoneHint(String city, String country) {
    return 'الموقع: $country · ساعة التطبيق: $city';
  }

  @override
  String get pfAddChild => 'إضافة طفل';

  @override
  String get pfChildName => 'اسم الطفل';

  @override
  String get pfTeacher => 'المعلم';

  @override
  String get pfNoTeacher => 'بدون معلم بعد';

  @override
  String get pfAge => 'العمر';

  @override
  String get pfOrigin => 'عربي أو أعجمي';

  @override
  String get pfOriginArab => 'عربي';

  @override
  String get pfOriginNonArab => 'أعجمي';

  @override
  String get pfCourse => 'المقرر';

  @override
  String get pfSchedule => 'المواعيد الأسبوعية';

  @override
  String get pfAddTime => 'إضافة موعد';

  @override
  String get pfWeekday => 'اليوم';

  @override
  String get pfTimeOfDay => 'الوقت';

  @override
  String get pfDuration => 'مدة الحصة (بالدقائق)';

  @override
  String get pfCarried => 'الباقة المرحّلة';

  @override
  String get pfCarriedTotal => 'إجمالي الحصص';

  @override
  String get pfCarriedDone => 'الحصص المنجزة';

  @override
  String get pfConfirmTwin => 'هذا طفل آخر بنفس الاسم';

  @override
  String get pfConfirmOver => 'أؤكد أن المنجز أكثر من الباقة';

  @override
  String get pfAddedDone => 'تمت الإضافة.';

  @override
  String get pfNeedsSupervisorHint => 'لا يزال يلزم اختيار مشرف لهذه الأسرة.';

  @override
  String get pfTimesNotSet => 'تعذّر ضبط بعض المواعيد';

  @override
  String get pfValid => 'أدخل تاريخًا صحيحًا.';

  @override
  String get prTitleNotAvailable => 'المرتبات غير متاحة لك.';

  @override
  String get prNotAvailableBody =>
      'المرتبات غير مفتوحة لهذا الحساب. لا يظهر هنا شيء.';

  @override
  String get prMonth => 'الشهر';

  @override
  String get prMonthPrev => 'الشهر السابق';

  @override
  String get prMonthNext => 'الشهر التالي';

  @override
  String get prDepts => 'الأقسام';

  @override
  String get prDeptTeaching => 'المعلمون';

  @override
  String get prDeptSales => 'المبيعات';

  @override
  String get prDeptOperations => 'العمليات';

  @override
  String get prDeptSupervision => 'إشراف المعلمين';

  @override
  String get prDeptMarketing => 'التسويق';

  @override
  String get prViews => 'العرض';

  @override
  String get prViewSlips => 'القسائم';

  @override
  String get prViewSummary => 'ملخص';

  @override
  String get prDraft => 'مسودة';

  @override
  String get prSubmittedStatus => 'عند المالك';

  @override
  String get prApprovedStatus => 'معتمد';

  @override
  String get prPaidStatus => 'مدفوع';

  @override
  String prCounts(
    String draft,
    String submitted,
    String approved,
    String paid,
  ) {
    return 'مسودة $draft · عند المالك $submitted · معتمد $approved · مدفوع $paid';
  }

  @override
  String get prLocked => 'هذا الشهر مقفل: لا شيء يتغير فيه.';

  @override
  String get prEmpty => 'لم يُضف أحد في هذا القسم بعد.';

  @override
  String get prEmptyWeb => 'يُضاف الأشخاص إلى المرتبات من الموقع.';

  @override
  String get prNet => 'الصافي';

  @override
  String get prBlocked => 'يحتاج إعدادًا';

  @override
  String get prFormer => 'حساب محذوف';

  @override
  String prOpenSlip(String name) {
    return 'فتح القسيمة: $name';
  }

  @override
  String get prSentLists => 'الإرسال';

  @override
  String get prNotSent => 'لم يُرسل';

  @override
  String get prSent => 'تم الإرسال';

  @override
  String get prSentEmpty => 'لم تُرسل أي قسيمة هذا الشهر بعد.';

  @override
  String get prAllSentEmpty => 'تم إرسال كل قسائم هذا الشهر.';

  @override
  String get prTeacherTypes => 'نوع المعلم';

  @override
  String get prTypeHourly => 'بالساعة';

  @override
  String get prTypePart => 'بارت تايم';

  @override
  String get prTypeFull => 'فول تايم';

  @override
  String get prTypeSetup => 'يحتاج إعدادًا';

  @override
  String get prEmptyFilter => 'لا أحد هنا.';

  @override
  String get prLoadFailed => 'تعذّر تحميل المرتبات.';

  @override
  String get prSubTitle => 'التسليم للمالك';

  @override
  String get prSubOpen => 'قيد الإدخال';

  @override
  String get prSubSubmitted => 'مُرسل، بانتظار المالك';

  @override
  String get prSubApproved => 'اعتمده المالك';

  @override
  String get prSubmitToOwner => 'إرسال للمالك';

  @override
  String get prSubmitHint =>
      'أدخل كل الـ KPI والمكافآت والخصومات والسلف أولًا. بعد الإرسال تُقفل البنود حتى يعتمد المالك أو تسحب الإرسال.';

  @override
  String get prWithdraw => 'سحب الإرسال';

  @override
  String get prSubmittedNote =>
      'تم الإرسال للمالك. البنود مقفلة، اسحب الإرسال لتعديلها.';

  @override
  String prSubmittedOwnerNote(String name) {
    return 'أرسلها $name. اعتمد القسم أو أعده للمدير.';
  }

  @override
  String get prApproveDept => 'اعتماد القسم';

  @override
  String prDeptApproved(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: 'تم اعتماد $n قسيمة.',
      many: 'تم اعتماد $n قسيمة.',
      few: 'تم اعتماد $n قسائم.',
      two: 'تم اعتماد قسيمتين.',
      one: 'تم اعتماد قسيمة واحدة.',
      zero: 'لم تُعتمد أي قسيمة.',
    );
    return '$_temp0';
  }

  @override
  String prDeptSkipped(String names) {
    return 'لم تُعتمد (أصلحها ثم اعتمد كل واحدة): $names';
  }

  @override
  String get prReturnDept => 'إرجاع القسم للمدير';

  @override
  String get prReturnSlip => 'إرجاع هذا الموظف للمدير';

  @override
  String get prReturnDeptTitle => 'إرجاع القسم للمدير';

  @override
  String get prReturnSlipTitle => 'إرجاع القسيمة للمدير';

  @override
  String get prReturnLabel => 'ملاحظة للمدير (سيقرؤها)';

  @override
  String get prReturnConfirm => 'إرجاع';

  @override
  String prReturnedBanner(String note) {
    return 'أعاده المالك: $note';
  }

  @override
  String get prReturnedHint => 'عدّل ما لزم ثم اضغط «إرسال للمالك» مرة أخرى.';

  @override
  String get prSlipTitle => 'قسيمة المرتب';

  @override
  String get prLines => 'بنود القسيمة';

  @override
  String get prEarnings => 'إجمالي المستحقات';

  @override
  String get prDeductionsTotal => 'إجمالي الخصومات';

  @override
  String get prNetPay => 'صافي المرتب';

  @override
  String prUsdNet(String usd, String rate) {
    return 'ما يعادل $usd بسعر $rate';
  }

  @override
  String prRateLine(String rate, String date, String source) {
    return '١ دولار = $rate جنيه · $date · $source';
  }

  @override
  String prRateFrozen(String rate) {
    return '١ دولار = $rate جنيه، محفوظ مع الإرسال';
  }

  @override
  String get prSrcAuto => 'تلقائي';

  @override
  String get prSrcManual => 'عدّله المالك';

  @override
  String get prSrcFixed => 'ثابت';

  @override
  String prApprovedOn(String date) {
    return 'اعتُمدت $date';
  }

  @override
  String prPaidOn(String date) {
    return 'دُفعت $date';
  }

  @override
  String get prFrozen => 'معتمدة: الأرقام مثبّتة.';

  @override
  String get prHistory => 'سجل إلغاء الاعتماد';

  @override
  String prHistoryLine(String name, String reason) {
    return '$name: $reason';
  }

  @override
  String get prNoBase => 'لم يُسجَّل مرتب لهذا الشخص بعد.';

  @override
  String get prNoRate => 'لا يوجد سعر صرف لهذا الشهر.';

  @override
  String get prTimeMissing =>
      'حدّد دوام كامل أو جزئي من إعدادات المرتب (من الموقع).';

  @override
  String get prNegativeNet => 'الخصومات أكبر من المستحقات.';

  @override
  String prWarnNoReport(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n حصة بلا تقرير مكتوب: لا تُحتسب في المرتب.',
      many: '$n حصة بلا تقرير مكتوب: لا تُحتسب في المرتب.',
      few: '$n حصص بلا تقرير مكتوب: لا تُحتسب في المرتب.',
      two: 'حصتان بلا تقرير مكتوب: لا تُحتسبان في المرتب.',
      one: 'حصة واحدة بلا تقرير مكتوب: لا تُحتسب في المرتب.',
      zero: 'لا حصص بلا تقرير.',
    );
    return '$_temp0';
  }

  @override
  String prWarnRateNotSet(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n اشتراك مدفوع يستحق مكافأة لكن معدلها غير محدد: يُحتسب صفرًا.',
      many:
          '$n اشتراكًا مدفوعًا يستحق مكافأة لكن معدلها غير محدد: يُحتسب صفرًا.',
      few: '$n اشتراكات مدفوعة تستحق مكافأة لكن معدلها غير محدد: تُحتسب صفرًا.',
      two: 'اشتراكان مدفوعان يستحقان مكافأة لكن معدلها غير محدد: يُحتسبان صفرًا.',
      one: 'اشتراك مدفوع واحد يستحق مكافأة لكن معدلها غير محدد: يُحتسب صفرًا.',
      zero: 'لا اشتراكات بلا معدل.',
    );
    return '$_temp0';
  }

  @override
  String prWarnUnpriced(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n خصم تقرر بلا مبلغ في إعدادات الخصم: لا يُحتسب.',
      many: '$n خصمًا تقرر بلا مبلغ في إعدادات الخصم: لا يُحتسب.',
      few: '$n خصومات تقررت بلا مبلغ في إعدادات الخصم: لا تُحتسب.',
      two: 'خصمان تقررا بلا مبلغ في إعدادات الخصم: لا يُحتسبان.',
      one: 'خصم واحد تقرر بلا مبلغ في إعدادات الخصم: لا يُحتسب.',
      zero: 'لا خصومات بلا مبلغ.',
    );
    return '$_temp0';
  }

  @override
  String get prLineBase => 'المرتب الثابت';

  @override
  String get prLineBaseCalc => 'ثابت كل شهر مهما كان عدد الحصص';

  @override
  String prLineBaseOriginal(String original) {
    return 'مرتب الملف $original، يُدفع بالجنيه';
  }

  @override
  String get prLineHours => 'الحصص التي لها تقرير مكتوب';

  @override
  String prLineHoursCalc(
    String rate,
    String hours,
    int lessons,
    String trials,
  ) {
    String _temp0 = intl.Intl.pluralLogic(
      lessons,
      locale: localeName,
      other: '$lessons حصة',
      many: '$lessons حصة',
      few: '$lessons حصص',
      two: 'حصتان',
      one: 'حصة واحدة',
      zero: 'لا حصص',
    );
    return '$rate للساعة × $hours ساعة ($_temp0$trials)';
  }

  @override
  String prHoursTrials(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '، منها $n حصة تجريبية اشترك طلابها',
      many: '، منها $n حصة تجريبية اشترك طلابها',
      few: '، منها $n حصص تجريبية اشترك طلابها',
      two: '، منهما حصتان تجريبيتان اشترك طلابهما',
      one: '، منها حصة تجريبية واحدة اشترك طلابها',
      zero: '',
    );
    return '$_temp0';
  }

  @override
  String get prLineGroupHours => 'ساعات الجروب';

  @override
  String prGroupHoursCalc(
    String rate,
    String hours,
    int lessons,
    String trials,
  ) {
    String _temp0 = intl.Intl.pluralLogic(
      lessons,
      locale: localeName,
      other: '$lessons حصة جروب',
      many: '$lessons حصة جروب',
      few: '$lessons حصص جروب',
      two: 'حصتا جروب',
      one: 'حصة جروب واحدة',
      zero: 'لا حصص جروب',
    );
    return '$rate للساعة × $hours ساعة ($_temp0$trials)، تُدفع مرة واحدة لكل حصة';
  }

  @override
  String prGroupHoursMixed(String hours, int lessons, String trials) {
    String _temp0 = intl.Intl.pluralLogic(
      lessons,
      locale: localeName,
      other: '$lessons حصة جروب',
      many: '$lessons حصة جروب',
      few: '$lessons حصص جروب',
      two: 'حصتا جروب',
      one: 'حصة جروب واحدة',
      zero: 'لا حصص جروب',
    );
    return 'كل جروب بسعره × $hours ساعة ($_temp0$trials)، تُدفع مرة واحدة لكل حصة';
  }

  @override
  String get prTierHours => 'ساعات حسب عدد الطلاب';

  @override
  String prTierReason(int students, String price) {
    String _temp0 = intl.Intl.pluralLogic(
      students,
      locale: localeName,
      other: '$students طالب',
      many: '$students طالبًا',
      few: '$students طلاب',
      two: 'طالبان',
      one: 'طالب واحد',
      zero: 'لا طلاب',
    );
    return '$_temp0، الساعة بـ $price';
  }

  @override
  String prTierReasonHours(String reason, String hours, int lessons) {
    String _temp0 = intl.Intl.pluralLogic(
      lessons,
      locale: localeName,
      other: '$lessons حصة',
      many: '$lessons حصة',
      few: '$lessons حصص',
      two: 'حصتان',
      one: 'حصة واحدة',
      zero: 'لا حصص',
    );
    return '$reason · $hours ساعة · $_temp0';
  }

  @override
  String get prLineKpi => 'مكافأة KPI';

  @override
  String get prKpiFull => 'دوام كامل';

  @override
  String get prKpiPart => 'دوام جزئي';

  @override
  String prKpiHourly(String rate, String hours) {
    return '$rate للساعة × $hours ساعة';
  }

  @override
  String get prNameRequest => 'طلب المعلم بالاسم';

  @override
  String prNameRequestCalc(String rate, int lessons) {
    String _temp0 = intl.Intl.pluralLogic(
      lessons,
      locale: localeName,
      other: '$lessons حصة',
      many: '$lessons حصة',
      few: '$lessons حصص',
      two: 'حصتان',
      one: 'حصة واحدة',
      zero: 'لا حصص',
    );
    return '$rate × $_temp0';
  }

  @override
  String get prSalesCommission => 'عمولة المبيعات (مشتركون جدد دفعوا)';

  @override
  String get prRenewal3m => 'تجديدات ٣ شهور';

  @override
  String get prRenewal6m => 'تجديدات ٦ شهور';

  @override
  String get prCrossSell => 'بيع دورة أخرى';

  @override
  String prAwardCalcUsd(String times, String rate, String usd) {
    return '$times × $rate (بالدولار $usd)';
  }

  @override
  String prAwardUnset(String times) {
    return 'المحسوب $times، والمعدل غير محدد: صفر';
  }

  @override
  String get prBonus => 'مكافأة';

  @override
  String get prDeduction => 'خصم';

  @override
  String get prFromDiscipline => 'من صفحة التأخير والاعتذار';

  @override
  String get prFromFile => 'من ملف المعلم';

  @override
  String get prLineAdvance => 'قسط سلفة';

  @override
  String prAdvanceSummary(String amount, String taken, String remaining) {
    return 'سلفة $amount، اتخصم $taken، باقي $remaining';
  }

  @override
  String prItemCalc(String times, String unit, String conv) {
    return '$times × $unit$conv';
  }

  @override
  String prConvTo(String egp) {
    return ' = $egp';
  }

  @override
  String prOriginalAmount(String original, String egp) {
    return '$original = $egp';
  }

  @override
  String get prKpiAdded => 'تم إضافة KPIs';

  @override
  String get prGrantAdded => 'تم إضافة منحة';

  @override
  String get prInputs => 'المدخلات';

  @override
  String get prKpiHit => 'تحقق الـ KPI هذا الشهر';

  @override
  String get prKpiHint =>
      'بلا غياب أو تأخير أو اعتذار، وكل التقارير مكتوبة، ولا شكوى.';

  @override
  String get prCountsTitle => 'بنود هذا الشهر';

  @override
  String get prCountsHint =>
      'اكتب عدد مرات كل بند. النظام يحسب المبلغ ويحوله إلى الجنيه.';

  @override
  String get prCountsEmpty =>
      'لا توجد بنود لهذا القسم بعد. تُضاف البنود من الموقع.';

  @override
  String prPerUnit(String amount) {
    return '$amount للوحدة';
  }

  @override
  String prCountOf(String name) {
    return 'العدد: $name';
  }

  @override
  String prCountMore(String name) {
    return 'زيادة واحد: $name';
  }

  @override
  String prCountLess(String name) {
    return 'نقص واحد: $name';
  }

  @override
  String get prAddLineStaff => 'بند لهذا الموظف فقط';

  @override
  String prAddLineTitle(String name) {
    return 'بند لـ $name فقط';
  }

  @override
  String get prAddBonus => 'إضافة مكافأة';

  @override
  String get prAddDeduction => 'إضافة خصم';

  @override
  String get prLineName => 'اسم البند';

  @override
  String get prLineKind => 'النوع';

  @override
  String get prKindKpi => 'KPI';

  @override
  String get prAmount => 'المبلغ';

  @override
  String get prCurrency => 'العملة';

  @override
  String get prReason => 'السبب';

  @override
  String get prAmountBad => 'اكتب مبلغًا أكبر من صفر بخانتين عشريتين كحد أقصى.';

  @override
  String prRemoveLine(String name) {
    return 'حذف: $name';
  }

  @override
  String get prSave => 'حفظ';

  @override
  String get prApprove => 'اعتماد';

  @override
  String get prMarkPaid => 'تم الدفع';

  @override
  String get prUnapprove => 'إلغاء الاعتماد';

  @override
  String get prUnapproveHint => 'تعود القسيمة مسودة ويُحفظ السبب في سجلها.';

  @override
  String get prSendWebHint => 'إرسال القسيمة للشخص كصورة يتم من الموقع.';

  @override
  String get prStatsLabel => 'حصص هذا الشهر';

  @override
  String get prStLessons => 'حصص بتقارير';

  @override
  String get prStHours => 'الساعات';

  @override
  String get prStTrialYes => 'تجريبية اشترك';

  @override
  String get prStTrialNo => 'تجريبية لم يشترك';

  @override
  String get prStAbsences => 'غياب';

  @override
  String get prStLateness => 'تأخير';

  @override
  String get prStApologies => 'اعتذارات';

  @override
  String get prStDeductions => 'خصومات الانضباط';

  @override
  String prStUnpriced(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n خصم تقرر ولم يُحدَّد له مبلغ، فلا يدخل في هذا المرتب.',
      many: '$n خصمًا تقرر ولم يُحدَّد له مبلغ، فلا يدخل في هذا المرتب.',
      few: '$n خصومات تقررت ولم يُحدَّد لها مبلغ، فلا تدخل في هذا المرتب.',
      two: 'خصمان تقررا ولم يُحدَّد لهما مبلغ، فلا يدخلان في هذا المرتب.',
      one: 'خصم واحد تقرر ولم يُحدَّد له مبلغ، فلا يدخل في هذا المرتب.',
      zero: 'لا خصومات بلا مبلغ.',
    );
    return '$_temp0';
  }

  @override
  String get prActivityTitle => 'من غيّر ماذا';

  @override
  String prActCount(String name, String item, String from, String to) {
    return '$name غيّر عدد «$item» من $from إلى $to';
  }

  @override
  String prActLineAdded(String name, String line, String amount) {
    return '$name أضاف بندًا: $line ($amount)';
  }

  @override
  String prActLineRemoved(String name, String line) {
    return '$name حذف بندًا: $line';
  }

  @override
  String prActBase(String name, String from, String to) {
    return '$name غيّر المرتب الأساسي من $from إلى $to';
  }

  @override
  String prActKpi(String name) {
    return '$name غيّر علامة الـ KPI';
  }

  @override
  String prActSubmitted(String name) {
    return '$name أرسل القسم للمالك';
  }

  @override
  String prActResubmitted(String name) {
    return '$name أرسله للمالك مرة أخرى';
  }

  @override
  String prActWithdrawn(String name) {
    return '$name سحب إرسال القسم';
  }

  @override
  String prActReturnedDept(String name, String note) {
    return '$name أرجع القسم: $note';
  }

  @override
  String prActReturned(String name, String note) {
    return '$name أرجع هذه القسيمة: $note';
  }

  @override
  String prActApproved(String name) {
    return '$name اعتمدها';
  }

  @override
  String prActUnapproved(String name, String reason) {
    return '$name ألغى الاعتماد: $reason';
  }

  @override
  String prActPaid(String name) {
    return '$name سجّل الدفع';
  }

  @override
  String prActItem(String name) {
    return '$name غيّر بنود القسم';
  }

  @override
  String prActOther(String name) {
    return '$name غيّر شيئًا';
  }

  @override
  String get prAdvTitle => 'السلف';

  @override
  String get prAdvHint =>
      'سلفة بمبلغ وقسط شهري. يُخصم القسط تلقائيًا من قسيمة كل شهر عند اعتمادها.';

  @override
  String get prAdvEmpty => 'لا توجد سلف.';

  @override
  String get prAdvAdd => 'إضافة سلفة';

  @override
  String get prAdvAmount => 'مبلغ السلفة';

  @override
  String get prAdvInstallmentEgp => 'القسط الشهري (بالجنيه)';

  @override
  String get prAdvStartMonth => 'أول شهر للخصم (سنة-شهر)';

  @override
  String get prAdvNote => 'ملاحظة';

  @override
  String get prAdvTotal => 'الباقي من السلف';

  @override
  String get prAdvPaidOff => 'سُدّدت بالكامل';

  @override
  String prAdvInstallmentLine(String amount, String month) {
    return 'القسط $amount شهريًا من $month';
  }

  @override
  String prAdvTakenIn(String month, String amount) {
    return 'خُصم في $month: $amount';
  }

  @override
  String get prAdvChangeInstallment => 'تعديل القسط';

  @override
  String get prAdvNeedsSalary =>
      'سجّل المرتب الأول: السلفة تُخصم من قسيمة المرتب.';

  @override
  String get prAdvDelete => 'حذف السلفة';

  @override
  String get prAdvAmountHint =>
      'أرقام حتى خانتين عشريتين. القسط لا يزيد على السلفة.';

  @override
  String get prAdvMonthBad => 'اكتب الشهر بصيغة سنة-شهر، مثل 2027-01.';

  @override
  String get prAcademyTitle => 'إجمالي مرتبات الأكاديمية';

  @override
  String get prPeople => 'عدد الموظفين';

  @override
  String get prTotalPayroll => 'إجمالي المرتبات';

  @override
  String get prDeptTotal => 'إجمالي مرتبات القسم';

  @override
  String get prBaseTotal => 'المرتبات الأساسية';

  @override
  String get prItemsTotal => 'البنود والبنود الإضافية';

  @override
  String get prOtherTotal => 'أخرى (جوائز، سلف…)';

  @override
  String get prItemsTitle => 'بنود هذا الشهر';

  @override
  String get prItemsEmpty => 'لا توجد بنود لهذا القسم بعد.';

  @override
  String get prCountWord => 'العدد';

  @override
  String get prAmountEgp => 'المبلغ (ج.م)';

  @override
  String get prAdhoc => 'بند لشخص واحد';

  @override
  String get prHoursTitle => 'ساعات التدريس';

  @override
  String get prHoursTaught => 'ساعات التدريس الفعلية';

  @override
  String get prHoursPaid => 'الساعات المدفوعة (دروس لها تقرير)';

  @override
  String get prAdvOutstanding => 'السلف المتبقية';

  @override
  String get prAdvDeducted => 'اتخصم من السلف الشهر ده';

  @override
  String prNoRateWarn(int n) {
    String _temp0 = intl.Intl.pluralLogic(
      n,
      locale: localeName,
      other: '$n قسيمة خارج الإجمالي: لا يوجد سعر صرف.',
      many: '$n قسيمة خارج الإجمالي: لا يوجد سعر صرف.',
      few: '$n قسائم خارج الإجمالي: لا يوجد سعر صرف.',
      two: 'قسيمتان خارج الإجمالي: لا يوجد سعر صرف.',
      one: 'قسيمة واحدة خارج الإجمالي: لا يوجد سعر صرف.',
      zero: 'لا قسائم خارج الإجمالي.',
    );
    return '$_temp0';
  }

  @override
  String get prByDept => 'حسب القسم';

  @override
  String get prHoursUnit => 'س';

  @override
  String mgTaskTplLessonReport(String learner, String when) {
    return 'اكتب تقرير الحصة: $learner، $when';
  }

  @override
  String mgTaskTplReportCorrection(String learner, String when) {
    return 'صحّح تقرير الحصة: $learner، $when';
  }

  @override
  String mgTaskTplLessonRuling(String learner, String when) {
    return 'قرّر بشأن حصة: $learner، $when';
  }

  @override
  String mgTaskTplLeaveDecision(String teacher, String first, String last) {
    return 'قرّر بشأن إجازة: $teacher، من $first إلى $last';
  }

  @override
  String mgTaskTplViolationDecision(String teacher) {
    return 'قرّر بشأن مخالفة: $teacher';
  }

  @override
  String mgTaskTplCase(String title) {
    return 'تصعيد: $title';
  }

  @override
  String mgTaskTplInstalment(String family, String label, String amount) {
    return 'قسط مستحق: $family، $label، $amount';
  }

  @override
  String mgTaskTplPackageLow(String learner, String balance) {
    return 'رصيد الحصص ينفد: $learner، المتبقي $balance';
  }

  @override
  String mgTaskTplRenewalRequest(String learner) {
    return 'طلب تجديد: $learner';
  }

  @override
  String mgTaskTplReceiptReview(String family, String amount) {
    return 'راجع إيصال تحويل: $family، $amount';
  }

  @override
  String mgTaskTplCheckoutFailed(String family, String label, String amount) {
    return 'فشل الدفع بالبطاقة: $family، $label، $amount';
  }

  @override
  String mgTaskTplFamilyUnsupervised(String family, String count) {
    return 'اختر مشرف عمليات: $family، بانتظار $count';
  }

  @override
  String mgTaskTplTeacherSetup(String teacher, String count) {
    return 'أكمل إعداد $teacher: المتبقي $count';
  }

  @override
  String mgTaskTplNewStudentAssign(String prospect, String when) {
    return 'أسند العائلة الجديدة: $prospect، تجربة $when';
  }

  @override
  String mgTaskTplNewStudentGroup(String family) {
    return 'افتح مجموعة العائلة: $family';
  }

  @override
  String mgTaskTplTeacherUnsupervised(String teacher) {
    return 'اختر مشرفًا لـ$teacher';
  }

  @override
  String mgTaskTplTrialAttendance(String prospect, String when) {
    return 'سجّل الحضور: $prospect، تجربة $when';
  }

  @override
  String mgTaskTplTrialOutcome(String prospect, String when) {
    return 'سجّل نتيجة التجربة: $prospect، تجربة $when';
  }

  @override
  String mgTaskTplCertificateAccept(String name) {
    return 'قرّر بشأن شهادة مقترحة: $name';
  }

  @override
  String mgTaskTplCertificateDesign(String name) {
    return 'صمّم الشهادة: $name';
  }

  @override
  String mgTaskTplCertificateResubmit(String name) {
    return 'عدّل طلب الشهادة: $name';
  }

  @override
  String mgTaskTplCertificateReview(String name) {
    return 'راجع تصميم الشهادة: $name';
  }

  @override
  String mgTaskTplCertificateSend(String name) {
    return 'أرسل الشهادة: $name';
  }

  @override
  String mgTaskTplComplaint(String teacher) {
    return 'عالج شكوى بشأن $teacher';
  }

  @override
  String mgTaskTplFeedback(String teacher, String learner) {
    return 'أجب وليّ الأمر بشأن $teacher: $learner';
  }

  @override
  String mgTaskTplScheduleChange(String learner) {
    return 'قرّر بشأن المواعيد الجديدة: $learner';
  }

  @override
  String mgTaskTplMakeupOwed(String learner, String when) {
    return 'تأكّد من تعويض الحصة: $learner، $when';
  }

  @override
  String mgTaskTplFamilyWithoutAccount(String family, String count) {
    return 'عائلة بلا أحد يمكنه تسجيل الدخول: $family، $count من الأبناء';
  }

  @override
  String get mgTaskTplTeacherAccountDeleted => 'معلم حذف حسابه: سجّل مغادرته';

  @override
  String mgTaskTplTeacherDeletionRequest(String teacher) {
    return 'أغلق حصص $teacher ورواتبه، فقد طلب حذف حسابه';
  }

  @override
  String mgTaskTplLearnerNeedsTeacher(String learner, String count) {
    return 'اختر معلمًا جديدًا لـ$learner: حُذف حساب معلمه ($count من الحصص القادمة لنقلها أو إلغائها)';
  }

  @override
  String get mgTaskTplErasedTeacherPayroll =>
      'رواتب ما زالت مفتوحة لمعلم محذوف: ادفع المستحق (تُحذف بياناته المصرفية بعد تسويتها)';

  @override
  String mgTaskTplGroupAdminAbsent(String group) {
    return 'أضف مشرفًا إلى المجموعة: $group (لا يستطيع المعلم وأولياء الأمور الكتابة حتى ذلك الحين)';
  }

  @override
  String get mgTaskTplContactShieldHold => 'رسالة محجوزة تحتاج قرارك';

  @override
  String get mgHomeDecisionsTitle => 'محتاج قرارك';

  @override
  String get mgHomeDecisionsEmpty => 'لا شيء بانتظار قرارك.';

  @override
  String get mgHomePayroll => 'كشوف رواتب بانتظار اعتمادك';

  @override
  String get mgHomeHiring => 'موظفون جدد في الخطوة الأخيرة';

  @override
  String get mgHomeUnmanaged => 'مهام لا يحرّكها غيرك';

  @override
  String get mgHomeDecisionTasks => 'مهام بانتظار قرار';

  @override
  String get mgHomeFamiliesTitle => 'عائلات بانتظار الرد';

  @override
  String get mgHomeAll => 'الكل';

  @override
  String get mgHomeFamiliesEmpty => 'لا توجد عائلة بانتظار الرد.';

  @override
  String get mgHomeNoSupervisor => 'بلا مشرف';

  @override
  String mgHomeOldest(String wait) {
    return 'الأقدم: $wait';
  }

  @override
  String get mgHomeTodayTitle => 'اليوم';

  @override
  String get mgHomeTileLessons => 'حصص اليوم';

  @override
  String get mgHomeTileNoResult => 'حصص بلا نتيجة';

  @override
  String get mgHomeTileTeacherAbsent => 'معلمون غائبون';

  @override
  String get mgHomeTileOverdue => 'أقساط متأخرة';

  @override
  String get mgHomeTileReceipts => 'إيصالات بانتظار المراجعة';

  @override
  String get mgHomeTileUnsupervised => 'طلاب بلا مشرف';

  @override
  String mgHomeTileCount(String label, String count) {
    return '$label: $count';
  }

  @override
  String get mgHomeLoadFailed => 'تعذّر تحميل هذا الجزء. حاول مرة أخرى.';

  @override
  String get mgHomeWebBanner =>
      'صفحة مؤقتة. شاشة التطبيق الخاصة بهذا القسم قادمة.';

  @override
  String get mgTasksTitleDecisions => 'القرارات';

  @override
  String get mgTasksTitleUnmanaged => 'لا يحرّكها غيرك';

  @override
  String get mgTasksTitleOverdue => 'مهام متأخرة';

  @override
  String get mgTasksTitleTeam => 'مهام الفريق';

  @override
  String get mgTasksTitleAll => 'كل المهام';

  @override
  String get mgTasksDecisionsRow => 'بانتظار قرارك';

  @override
  String get mgTasksOverdueRow => 'متأخرة';

  @override
  String get mgTasksMineTitle => 'مهامي ومواعيدها';

  @override
  String get mgTasksMineEmpty => 'ليس لديك مهام مفتوحة.';

  @override
  String get mgTasksListEmpty => 'لا مهام هنا.';

  @override
  String get mgTasksMore => 'توجد مهام أكثر مما تعرضه القائمة.';

  @override
  String mgTaskAssignedTo(String name) {
    return 'مُسنَدة إلى $name';
  }

  @override
  String get mgTaskUnmanagedFlag => 'لا يحرّكها غيرك';

  @override
  String get mgTaskGoneFlag => 'صاحبها غادر';

  @override
  String get mgTaskReturn => 'إعادة مع تعليمات';

  @override
  String get mgTaskRemove => 'إزالة';

  @override
  String get mgTaskReassign => 'إسناد لشخص آخر';

  @override
  String get mgTaskInstructionsLabel => 'التعليمات';

  @override
  String get mgTaskReasonLabel => 'السبب';

  @override
  String get mgTaskChoosePerson => 'اختر من يتولاها';

  @override
  String mgTaskDepartmentOf(String name) {
    return 'قسم: $name';
  }

  @override
  String get mgTaskNobody => 'لا يوجد من يمكنه تولّيها الآن.';

  @override
  String get mgTaskReturned => 'أُعيدت.';

  @override
  String get mgTaskRemoved => 'أُزيلت.';

  @override
  String get mgTaskHandedOn => 'أُسندت.';

  @override
  String get mgTaskNoActions => 'لا يمكن فعل شيء بهذه المهمة من هنا.';

  @override
  String get deptTempMark => 'مؤقتة';

  @override
  String get deptGroupPeople => 'الناس';

  @override
  String get deptGroupWork => 'العمل';

  @override
  String get deptGroupMoney => 'المال';

  @override
  String get deptEntryTeam => 'الفريق والبدلاء';

  @override
  String get deptEntryTeamSub => 'المشرفون وطلابهم وبدلاؤهم';

  @override
  String get deptEntryNewStudents => 'الطلاب الجدد';

  @override
  String get deptEntryNewStudentsSub =>
      'الأسر التي اشتركت عند المبيعات ومن يستلمها';

  @override
  String get deptEntryFamilyPayments => 'مدفوعات الأسر';

  @override
  String get deptEntryFamilyPaymentsSub => 'ابحث عن أسرة وأقساطها وسجّل دفعة';

  @override
  String get deptEntrySupervisorMonth => 'حصيلة المشرفات';

  @override
  String get deptEntrySupervisorMonthSub => 'هذا الشهر، لمشرفاتك';

  @override
  String get deptEntryStaffApplicants => 'المتقدمون للوظائف';

  @override
  String get deptEntryStaffApplicantsSub => 'المتقدمون لقسمك';

  @override
  String get deptEntryLeads => 'العملاء المحتملون';

  @override
  String get deptEntryLeadsSub => 'كل عميل حسب مرحلته ومن يُتابَع اليوم';

  @override
  String get deptEntryTrials => 'الحصص التجريبية';

  @override
  String get deptEntryTrialsSub => 'المحجوزة والتي تنتظر نتيجة والمنتهية';

  @override
  String get deptEntryTeacherFiles => 'ملفات المعلمين';

  @override
  String get deptEntryTeacherFilesSub => 'كل معلم وطلابه وما عليه من شكاوى';

  @override
  String get deptEntryTeacherRecords => 'سجلات المعلمين';

  @override
  String get deptEntryTeacherRecordsSub => 'الحضور والشكاوى والإجازات';

  @override
  String get deptEntryTeacherSupervision => 'متابعة المعلمين';

  @override
  String get deptEntryTeacherSupervisionSub => 'قوائم معلميك';

  @override
  String get deptEntryNewTeachers => 'المعلمون الجدد';

  @override
  String get deptEntryNewTeachersSub => 'المتقدمون والمقابلات والتدريب';

  @override
  String get deptEntryTeachersPay => 'مرتبات المعلمين';

  @override
  String get deptEntryTeachersPaySub => 'تفتح في المرتبات';

  @override
  String get deptTeamTitle => 'الفريق والبدلاء';

  @override
  String get deptTeamEmpty => 'لا يوجد فريق لعرضه.';

  @override
  String deptTeamManager(String name) {
    return 'المدير: $name';
  }

  @override
  String get deptTeamNoManager => 'لم يُعيَّن مدير';

  @override
  String get deptTeamSupervisors => 'المشرفون';

  @override
  String get deptTeamBackups => 'البدلاء';

  @override
  String get deptTeamBackupPosition => 'مشرف بديل';

  @override
  String get deptTeamInactive => 'غير نشط';

  @override
  String get deptTeamNoBackups => 'لا توجد روابط بدلاء.';

  @override
  String deptTeamCovers(String backup, String primary) {
    return '$backup يغطي $primary';
  }

  @override
  String deptTeamUntil(String date) {
    return 'حتى $date';
  }

  @override
  String get deptBackupDormant => 'غير مفعّل';

  @override
  String get deptBackupActive => 'مفعّل';

  @override
  String get deptBackupExpired => 'منتهي المدة';

  @override
  String get deptBackupDeactivated => 'موقوف';

  @override
  String get deptBackupEnded => 'منتهٍ';

  @override
  String deptStudentsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count طالب',
      many: '$count طالبًا',
      few: '$count طلاب',
      two: 'طالبان',
      one: 'طالب واحد',
      zero: 'لا طلاب',
    );
    return '$_temp0';
  }

  @override
  String get deptNsTitle => 'الطلاب الجدد';

  @override
  String get deptNsEmpty => 'لا طلاب جدد الآن.';

  @override
  String get deptNsUnassigned => 'بلا مشرف بعد';

  @override
  String deptNsSupervisor(String name) {
    return 'المشرف: $name';
  }

  @override
  String deptNsChildren(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count طفل',
      many: '$count طفلًا',
      few: '$count أطفال',
      two: 'طفلان',
      one: 'طفل واحد',
      zero: 'لا أطفال',
    );
    return '$_temp0';
  }

  @override
  String deptNsRecordedBy(String name) {
    return 'سجّلها $name';
  }

  @override
  String get deptNsParent => 'ولي الأمر';

  @override
  String get deptNsCall => 'اتصال';

  @override
  String deptNsTeacher(String name) {
    return 'المعلم: $name';
  }

  @override
  String deptNsSubjects(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count مادة',
      many: '$count مادة',
      few: '$count مواد',
      two: 'مادتان',
      one: 'مادة واحدة',
    );
    return '$_temp0';
  }

  @override
  String get deptNsSignupNotStarted => 'لم يبدأ ولي الأمر التسجيل';

  @override
  String get deptNsSignupCode => 'كود التسجيل ينتظر ولي الأمر';

  @override
  String get deptNsSignupDone => 'سجّل ولي الأمر';

  @override
  String get deptNsOpenGroup => 'فتح مجموعة الأسرة';

  @override
  String get deptNsAssign => 'تعيين المشرف (على السيستم، مؤقتًا)';

  @override
  String get deptLeadsTitle => 'العملاء المحتملون';

  @override
  String get deptLeadsSearch => 'ابحث في العملاء';

  @override
  String get deptLeadsAll => 'الكل';

  @override
  String get deptLeadsDue => 'متابعة مستحقة';

  @override
  String get deptLeadsEmpty => 'لا عملاء هنا.';

  @override
  String get deptLeadsTruncated => 'تُعرض أول ٥٠ فقط. استخدم البحث للتضييق.';

  @override
  String get deptStageNew_lead => 'عميل جديد';

  @override
  String get deptStageContacted => 'تم التواصل';

  @override
  String get deptStageTrial_booked => 'تم حجز تجربة';

  @override
  String get deptStageTrial_completed => 'اكتملت التجربة';

  @override
  String get deptStageConverted => 'تم التحويل';

  @override
  String get deptStageLost => 'خسارة';

  @override
  String deptLeadOwner(String name) {
    return 'المسؤول: $name';
  }

  @override
  String deptLeadFollowUp(String date) {
    return 'المتابعة: $date';
  }

  @override
  String deptLeadLastContact(String date) {
    return 'آخر تواصل: $date';
  }

  @override
  String get deptLeadNote => 'ملاحظة';

  @override
  String deptLeadTrial(String when) {
    return 'التجربة: $when';
  }

  @override
  String get deptLeadPhone => 'الهاتف';

  @override
  String get deptLeadWhatsapp => 'واتساب';

  @override
  String get deptLeadEmail => 'البريد';

  @override
  String get deptLeadMarkContacted => 'تواصلت معهم';

  @override
  String get deptLeadContactedDone => 'تم الحفظ.';

  @override
  String get deptLeadConvert => 'تحويل إلى أسرة';

  @override
  String get deptLeadConvertIntake => 'يلزم أن تُدخل العمليات الأسرة أولًا.';

  @override
  String get deptLeadConvertAwaiting =>
      'اشترك بعد التجربة؛ بانتظار تسجيل العمليات للأسرة.';

  @override
  String get deptLeadOpenFamily => 'فتح الأسرة';

  @override
  String get deptLeadNoContact => 'لا بيانات تواصل محفوظة.';

  @override
  String get deptTrialsTitle => 'الحصص التجريبية';

  @override
  String get deptTrialsEmpty => 'لا حصص تجريبية في هذه الفترة.';

  @override
  String get deptTrialUpcoming => 'قادمة';

  @override
  String get deptTrialAwaiting => 'بانتظار النتيجة';

  @override
  String get deptTrialNoShow => 'لم يحضر';

  @override
  String get deptTrialSubscribed => 'اشترك';

  @override
  String get deptTrialNotSubscribed => 'لم يشترك';

  @override
  String get deptTrialCancelled => 'لم تُعقد';

  @override
  String deptTrialWith(String teacher) {
    return 'مع $teacher';
  }

  @override
  String deptTrialDuration(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count دقيقة',
      many: '$count دقيقة',
      few: '$count دقائق',
      two: 'دقيقتان',
      one: 'دقيقة واحدة',
    );
    return '$_temp0';
  }

  @override
  String deptTrialCovered(String text) {
    return 'ما تم: $text';
  }

  @override
  String get deptTrialOpenSchedule => 'فتح الجدول';

  @override
  String get deptTrialOpenWeb =>
      'تسجيل النتيجة أو تغييرها (على السيستم، مؤقتًا)';

  @override
  String get deptTfTitle => 'ملفات المعلمين';

  @override
  String get deptTfEmpty => 'لا معلمين لعرضهم.';

  @override
  String get deptTfInactive => 'غير نشط';

  @override
  String deptTfComplaints(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count شكوى مفتوحة',
      many: '$count شكوى مفتوحة',
      few: '$count شكاوى مفتوحة',
      two: 'شكويان مفتوحتان',
      one: 'شكوى مفتوحة واحدة',
      zero: 'لا شكاوى مفتوحة',
    );
    return '$_temp0';
  }

  @override
  String deptTfSetup(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count خطوة إعداد ناقصة',
      many: '$count خطوة إعداد ناقصة',
      few: '$count خطوات إعداد ناقصة',
      two: 'خطوتا إعداد ناقصتان',
      one: 'خطوة إعداد ناقصة',
      zero: 'الإعداد مكتمل',
    );
    return '$_temp0';
  }

  @override
  String deptTfAwayLeave(String date) {
    return 'في إجازة حتى $date';
  }

  @override
  String deptTfAwaySuspended(String date) {
    return 'موقوف حتى $date';
  }

  @override
  String deptTfAwayDayOff(String date) {
    return 'يوم راحة حتى $date';
  }

  @override
  String get deptTfOpenFile => 'فتح الملف كاملًا (على السيستم، مؤقتًا)';

  @override
  String get deptTfOpenRecords => 'الحضور والشكاوى (على السيستم، مؤقتًا)';

  @override
  String get deptTfOpenPay => 'المرتب في المرتبات';

  @override
  String get deptTfOpenSchedule => 'فتح الجدول';

  @override
  String get deptWebTitle => 'صفحة مؤقتة';

  @override
  String get mgsTitle => 'الجدول';

  @override
  String get mgsRange => 'اختر تاريخًا';

  @override
  String get mgsToday => 'اليوم';

  @override
  String get mgsPrevious => 'السابق';

  @override
  String get mgsNext => 'التالي';

  @override
  String get mgsDate => 'التاريخ';

  @override
  String get mgsViewLabel => 'طريقة العرض';

  @override
  String get mgsTeacher => 'المعلم';

  @override
  String get mgsNoTeachers => 'لا يوجد معلم يطابق عوامل التصفية هذه.';

  @override
  String get mgsNoTeachersHint => 'امسح أحد العوامل لرؤية الآخرين.';

  @override
  String get mgsFilters => 'عوامل التصفية';

  @override
  String get mgsMoreFilters => 'المزيد من عوامل التصفية';

  @override
  String get mgsWeekStartsOn => 'يبدأ الأسبوع يوم';

  @override
  String get mgsClearAll => 'مسح الكل';

  @override
  String get mgsSearch => 'بحث';

  @override
  String get mgsNoOptions => 'لا خيارات';

  @override
  String get mgsFTeacher => 'المعلم';

  @override
  String get mgsFCategory => 'الفئة';

  @override
  String get mgsFSupervisor => 'المشرف';

  @override
  String get mgsFStudent => 'الطالب';

  @override
  String get mgsFStatus => 'الحالة';

  @override
  String get mgsFKind => 'نوع الحصة';

  @override
  String get mgsFDays => 'الأيام';

  @override
  String get mgsFHours => 'الساعات';

  @override
  String get mgsFUtilization => 'إشغال الشيفت';

  @override
  String get mgsFEmpty => 'الوقت الفارغ';

  @override
  String get mgsNoSupervisor => 'بدون مشرف';

  @override
  String get mgsFrom => 'من';

  @override
  String get mgsTo => 'إلى';

  @override
  String get mgsAny => 'أي';

  @override
  String mgsEmptyAtLeast(String h) {
    return '$h ساعة فارغة على الأقل';
  }

  @override
  String get mgsOnlyMatching => 'المعلمون الذين لديهم حصص مطابقة فقط';

  @override
  String get mgsLt50 => 'أقل من ٥٠٪';

  @override
  String get mgsTo80 => '٥٠–٨٠٪';

  @override
  String get mgsGte80 => '٨٠٪ فأكثر';

  @override
  String get mgsMineDefault => 'تُعرض طلابك. امسح عامل المشرف لرؤية الجميع.';

  @override
  String get mgsStatsLabel => 'أرقام هذا العرض';

  @override
  String get mgsTeachingHours => 'الساعات المحجوزة';

  @override
  String mgsHeldSoFar(String h) {
    return '$h منعقدة';
  }

  @override
  String get mgsStudents => 'الطلاب';

  @override
  String mgsStudentsHint(String trial, String paused) {
    return '+$trial تجريبي · $paused متوقف';
  }

  @override
  String mgsTrialCount(String n) {
    return '+$n تجريبي';
  }

  @override
  String mgsPausedCount(String n) {
    return '$n متوقف';
  }

  @override
  String get mgsUtilization => 'إشغال الشيفت';

  @override
  String mgsUtilizationHint(String booked, String base) {
    return '$booked من $base ساعة شيفت';
  }

  @override
  String get mgsEmptyHours => 'فارغ داخل الشيفت';

  @override
  String get mgsOutsideHours => 'خارج الشيفت';

  @override
  String get mgsLeaveHours => 'إجازة';

  @override
  String get mgsPausedHours => 'متوقف';

  @override
  String get mgsFreeHours => 'متاح (بالساعة)';

  @override
  String get mgsCapacityNote =>
      'الشيفت والفارغ والإجازة تحتسب كل حصص المعلمين المعروضين؛ الساعات المحجوزة والطلاب تحتسب الحصص المطابقة فقط.';

  @override
  String get mgsByTeacher => 'أرقام كل معلم';

  @override
  String get mgsHoursPeriod => 'الفترة';

  @override
  String get mgsColTotal => 'كل المعلمين';

  @override
  String get mgsColShift => 'الشيفت';

  @override
  String get mgsColBooked => 'محجوز';

  @override
  String get mgsColUsed => 'الإشغال';

  @override
  String get mgsColRemaining => 'فارغ';

  @override
  String get mgsColOutside => 'خارج';

  @override
  String get mgsColLeave => 'إجازة';

  @override
  String mgsHours(String h) {
    return '$h س';
  }

  @override
  String get mgsDash => '—';

  @override
  String get mgsViewStudents => 'الطلاب';

  @override
  String get mgsSearchPlaceholder => 'ابحث عن معلم أو طالب أو عائلة';

  @override
  String get mgsSearchTeacher => 'معلم';

  @override
  String get mgsSearchStudent => 'طالب';

  @override
  String get mgsSearchFamily => 'عائلة';

  @override
  String get mgsSearchNone => 'لا نتائج';

  @override
  String get mgsSavedViews => 'فلاتر محفوظة';

  @override
  String get mgsSavedViewsHint => 'احفظ الفلتر الحالي باسم وارجعله بدوسة';

  @override
  String mgsShowAllN(String n) {
    return 'عرض الكل ($n)';
  }

  @override
  String get mgsWeekDays => 'أيام الأسبوع';

  @override
  String get mgsShowFewer => 'عرض أقل';

  @override
  String get mgsViewAll => 'الجميع، اليوم';

  @override
  String get mgsViewMine => 'طلابي اليوم';

  @override
  String get mgsViewSave => 'احفظ الفلتر';

  @override
  String get mgsViewDelete => 'احذف الفلتر المحفوظ';

  @override
  String get mgsViewNamePlaceholder => 'اسم الفلتر';

  @override
  String get mgsFiltersButton => 'عوامل التصفية';

  @override
  String get mgsDone => 'تم';

  @override
  String get mgsGroupLesson => 'حصة جروب';

  @override
  String get mgsLegendGroup => 'حصة جروب أو كورس (بلوك واحد لكل طلابه)';

  @override
  String get mgsStudentClash => 'أحد طلاب الجروب عنده حصة تانية في نفس الوقت.';

  @override
  String get mgsAvailableSlot => 'متاح بدون طالب';

  @override
  String get mgsOnLeave => 'في إجازة';

  @override
  String get mgsNoLessonsDay => 'لا حصص';

  @override
  String mgsDayTotals(String lessons, String empty) {
    return 'الحصص: $lessons، الفارغ: $empty';
  }

  @override
  String get mgsAllTeachers => 'كل المعلمين';

  @override
  String get mgsLegend => 'دليل الرموز';

  @override
  String get mgsLegendButton => 'معنى الأشكال والألوان';

  @override
  String get mgsLegendLessons => 'الحصص';

  @override
  String get mgsLegendLane => 'يوم المعلم';

  @override
  String get mgsScheduled => 'محجوزة';

  @override
  String get mgsPastLesson => 'انتهت';

  @override
  String get mgsNotHappening => 'نُقلت أو أُلغيت';

  @override
  String get mgsClash => 'حصتان في وقت واحد';

  @override
  String get mgsNeedsSubstitute => 'المعلم في إجازة: تحتاج معلمًا بديلًا';

  @override
  String get mgsNowLine => 'الآن';

  @override
  String get mgsSupervisorsLegend => 'المشرفون';

  @override
  String get mgsSupervisorsFilter => 'المشرفون';

  @override
  String get mgsSupervisorsHint => 'اختر مشرفًا لعرض طلابه فقط.';

  @override
  String get mgsOffHours => 'خارج ساعات العمل (لا حصص متوقعة)';

  @override
  String mgsHourlyBooked(String h) {
    return '$h س محجوزة';
  }

  @override
  String mgsBookedOf(String booked, String base) {
    return '$booked من $base س';
  }

  @override
  String get mgsStatusLegend => 'الحالة';

  @override
  String get mgsNoColor => 'بلا لون بعد';

  @override
  String get mgsEmptySlot => 'وقت متاح بدون طالب';

  @override
  String get mgsOutsideShift => 'خارج ساعات العمل';

  @override
  String get mgsShiftBand => 'الشيفت';

  @override
  String get mgsWorkBand => 'ساعات العمل';

  @override
  String get mgsLeaveBand => 'إجازة';

  @override
  String get mgsOtherBooking => 'حجز آخر';

  @override
  String get mgsBooked => 'محجوز';

  @override
  String get mgsOutsideMark => 'خارج ساعات العمل';

  @override
  String get mgsLessonTitle => 'الحصة';

  @override
  String get mgsWhen => 'الموعد';

  @override
  String get mgsStudent => 'الطالب';

  @override
  String get mgsStatus => 'الحالة';

  @override
  String get mgsOutcome => 'النتيجة';

  @override
  String get mgsOpenStudent => 'افتح ملف الطالب';

  @override
  String get mgsAnonymousLesson => 'طالب لدى مشرف آخر';

  @override
  String get mgsMovedHere => 'نُقلت إلى هذا الموعد';

  @override
  String get mgsPaymentHold => 'معلّقة حتى تدفع الأسرة';

  @override
  String get mgsClose => 'إغلاق';

  @override
  String get mgsMoveThisLesson => 'نقل هذه الحصة فقط';

  @override
  String get mgsChangeWeekly => 'تغيير المواعيد الأسبوعية من الآن';

  @override
  String get mgsReturning => 'عودة من الإيقاف';

  @override
  String get mgsReturningNote => 'أول حصة بعد انتهاء الإيقاف';

  @override
  String get mgsFreeWord => 'فارغ';

  @override
  String mgsFreeOf(String h) {
    return 'فارغ $h';
  }

  @override
  String get mgsNoHoursWarn =>
      'لم تُحدَّد ساعات العمل: لا يمكن عرض الوقت الفارغ قبل تحديدها';

  @override
  String get mgsLegendFree => 'وقت فارغ داخل ساعات العمل';

  @override
  String get mgsLegendClash => 'تعارض (حصتان في وقت واحد)';

  @override
  String get mgsLegendSubstitute => 'تحتاج معلمًا بديلًا';

  @override
  String get mgsLegendPaused => 'طالب موقوف (وعليها تاريخ العودة)';

  @override
  String get mgsLegendReturning => 'عودة: أول حصة بعد الإيقاف';

  @override
  String get mgsLegendTrial => 'حصة تجريبية (حافة متقطعة)';

  @override
  String get mgsLegendMakeup => 'حصة تعويضية';

  @override
  String get mgsLegendSupervisorFill => 'تُلوَّن بلون المشرفة';

  @override
  String get mgsPauseStudent => 'إيقاف الطالب مؤقتاً';

  @override
  String get mgsMoveTrial => 'نقل الحصة التجريبية';

  @override
  String get mgsCancelTrial => 'إلغاء الحصة التجريبية';

  @override
  String mgsCancelTrialFor(String name) {
    return 'إلغاء الحصة التجريبية — $name';
  }

  @override
  String get mgsCancelTrialReason => 'السبب';

  @override
  String get mgsCancelTrialSubmit => 'إلغاء الحصة';

  @override
  String get mgsReadOnlyNote =>
      'يمكنك عرض هذه الحصة. التعديل من اختصاص مشرف الطالب وقسم المعلمين.';

  @override
  String mgsPauseStudentFor(String name) {
    return 'إيقاف الطالب مؤقتاً: $name';
  }

  @override
  String get mgsPauseFromDate => 'من تاريخ';

  @override
  String get mgsPauseReturnDate => 'تاريخ العودة (أول يوم بعد الإيقاف)';

  @override
  String get mgsPauseNoteOptional => 'ملاحظة (اختيارية)';

  @override
  String get mgsPauseReasonLabel => 'السبب';

  @override
  String get mgsPauseHint =>
      'تُوقف الحصص من تاريخ البداية حتى تاريخ العودة، وتُعلَّم أول حصة بعد العودة بـ «عودة من الإيقاف».';

  @override
  String get mgsPauseSubmit => 'أوقف';

  @override
  String get mgsReturnNow => 'عودة الآن';

  @override
  String mgsReturnNowFor(String name) {
    return 'عودة الآن: $name';
  }

  @override
  String get mgsReturnNowHint =>
      'ينتهي الإيقاف اليوم وتعود الحصص الموقوفة من اليوم فصاعداً، ويُسجَّل ذلك في سجل المراجعة.';

  @override
  String get mgsReturnNowSubmit => 'عودة الآن';

  @override
  String mgsBackOn(String date) {
    return 'يعود $date';
  }

  @override
  String mgsPausedNow(String date) {
    return 'موقوف حتى $date';
  }

  @override
  String mgsPausedUntil(String date) {
    return 'موقوفة حتى $date';
  }

  @override
  String get mgsPausedNoReturn => 'موقوفة';

  @override
  String get mgsPauseLabel => 'الإيقاف';

  @override
  String get mgsPauseNote => 'ملاحظة الإيقاف';

  @override
  String get mgsFindButton => 'ابحث عن معلم متاح';

  @override
  String get mgsFindTitle => 'البحث عن معلم متاح';

  @override
  String get mgsFindDays => 'الأيام';

  @override
  String get mgsFindStart => 'وقت البدء';

  @override
  String get mgsFindLength => 'مدة الحصة (بالدقائق)';

  @override
  String mgsFindMinutes(String n) {
    return '$n د';
  }

  @override
  String get mgsFindGo => 'ابحث';

  @override
  String get mgsFindAll => 'متاحون في كل الأيام المختارة';

  @override
  String get mgsFindSome => 'متاحون في بعض الأيام';

  @override
  String get mgsFindNone =>
      'لا يوجد معلم متاح في هذا الوقت في أي من هذه الأيام.';

  @override
  String get mgsFindNoneAll => 'لا يوجد معلم متاح في كل الأيام.';

  @override
  String mgsFindLeave(String days) {
    return 'في إجازة: $days';
  }

  @override
  String mgsFindBusy(String days) {
    return 'غير متاح: $days';
  }

  @override
  String mgsFindMost(String n, String total) {
    return 'متاح $n من $total مرات';
  }

  @override
  String get mgsFindOpen => 'افتح جدوله';

  @override
  String mgsFindWindow(String weeks, String from) {
    return 'كل أسبوع خلال الأسابيع $weeks القادمة، ابتداءً من $from. المتاح: داخل ساعات العمل ولا توجد حصة أو إيقاف في هذا الوقت؛ الإجازة تُذكر كملاحظة فقط.';
  }

  @override
  String get mgsOpenDesk => 'افتح جداول المعلمين';

  @override
  String get mgsOpenLesson => 'افتح الحصة';

  @override
  String get mgsReviewLesson => 'راجع الحصة';

  @override
  String get mgsReviewLessons => 'راجع الحصص';

  @override
  String get mgsChangeTeacher => 'افتح جداول المعلمين';

  @override
  String get mgsChangeTeacherHint =>
      'في مكتب جداول المعلمين، حيث يُغيَّر معلم الطالب';

  @override
  String get mgsOpenWeek => 'افتح هذا الأسبوع';

  @override
  String mgsWithoutTeacher(String n) {
    return '$n بلا معلم';
  }

  @override
  String mgsOutsideDays(String n) {
    return 'خارج الدوام $n أيام';
  }

  @override
  String get mgsNoColorLesson => 'محجوزة، بلا لون مشرف';

  @override
  String get mgsHeatLess => 'وقت فارغ أقل';

  @override
  String get mgsHeatMore => 'وقت فارغ أكثر';

  @override
  String get mgsShowOnGrid => 'أظهرها في الجدول';

  @override
  String get mgsAttnTitle => 'يحتاج انتباهك';

  @override
  String get mgsAttnNone => 'لا شيء يحتاج انتباهك هنا';

  @override
  String get mgsAttnNoneHint =>
      'ستظهر هنا الحصص المتداخلة، والمعلم في إجازة ولديه حصص، والحصة المعلّقة للدفع أو المحجوزة خارج ساعات العمل.';

  @override
  String get mgsAttnFold => 'إخفاء ما يحتاج انتباهك';

  @override
  String get mgsAttnOpen => 'عرض ما يحتاج انتباهك';

  @override
  String mgsAttnConflict(String teacher, String time, String a, String b) {
    return 'لدى $teacher حصتان في $time: $a و$b.';
  }

  @override
  String mgsAttnConflictMany(String teacher, String n, String time) {
    return 'لدى $teacher $n في وقت واحد من $time.';
  }

  @override
  String mgsAttnStudentClash(String group, String teacher, String time) {
    return 'أحد طلاب $group (مع $teacher، $time) عنده حصة تانية في نفس الوقت.';
  }

  @override
  String mgsAttnAbsent(String teacher, String n, String time) {
    return 'إجازة $teacher تشمل $n تحتاج معلمًا بديلًا، أولها $time.';
  }

  @override
  String mgsAttnPayment(String student, String teacher, String time) {
    return 'حصة $student مع $teacher في $time معلّقة حتى تدفع الأسرة.';
  }

  @override
  String mgsAttnConflictAt(String teacher, String time) {
    return 'لدى $teacher حصتان في $time، إحداهما لطالب لدى مشرف آخر.';
  }

  @override
  String get mgsAttnMonth =>
      'افتح أسبوعًا أو يومًا لرؤية التعارضات والمعلمين في إجازة ولديهم حصص والحصص المعلّقة للدفع.';

  @override
  String get mgsEarlier => 'الساعات الأبكر';

  @override
  String get mgsLater => 'الساعات الأحدث';

  @override
  String mgsPastLessons(String n) {
    return 'عرض $n انتهت';
  }

  @override
  String mgsAttnOutside(String teacher, String n, String time) {
    return 'لدى $teacher $n خارج ساعات العمل، أولها $time.';
  }

  @override
  String mgsAttnOutsideOne(String teacher, String time) {
    return 'لدى $teacher حصة خارج ساعات العمل في $time.';
  }

  @override
  String mgsAttnAbsentOne(String teacher, String time) {
    return 'إجازة $teacher تشمل حصة في $time تحتاج معلمًا بديلًا.';
  }

  @override
  String mgsOfHours(String base) {
    return '/ $base س';
  }

  @override
  String get mgsNoWorkingHours => 'بلا ساعات عمل';

  @override
  String get mgsMarkConflict => 'تعارض';

  @override
  String get mgsMarkAbsent => 'إجازة';

  @override
  String get mgsMarkPayment => 'معلّقة';

  @override
  String get mgsMarkOutside => 'خارج الدوام';

  @override
  String get mgsTodayMark => 'اليوم';

  @override
  String get mgsBoardLabel => 'لوحة اليوم: المعلمون حسب الوقت';

  @override
  String get mgsBoardTools => 'أدوات اللوحة';

  @override
  String get mgsBoardCorner => 'المعلم';

  @override
  String get mgsStudentsBoardLabel => 'لوحة الطلاب: الطلاب حسب الوقت';

  @override
  String get mgsStudentsBoardCorner => 'الطالب';

  @override
  String get mgsNoStudents => 'لا يوجد طالب يطابق عوامل التصفية هذه.';

  @override
  String mgsStudentLessonWith(String name, String teacher) {
    return '$name مع $teacher';
  }

  @override
  String get mgsBoardCount => 'الحصص';

  @override
  String mgsBoardCountAt(String time, String n) {
    return 'الحصص عند $time: $n';
  }

  @override
  String mgsBoardCountNone(String time) {
    return 'لا حصص عند $time';
  }

  @override
  String mgsBoardCountTitle(String time) {
    return 'الحصص عند $time';
  }

  @override
  String get mgsHideEmpty => 'إخفاء المعلمين بلا حصص';

  @override
  String get mgsHideEmptyShort => 'إخفاء الفارغ';

  @override
  String get mgsZoom => 'التكبير';

  @override
  String get mgsZoomCompact => 'مضغوط';

  @override
  String get mgsZoomDetailed => 'مفصّل';

  @override
  String get mgsDaySummary => 'ملخص اليوم';

  @override
  String get mgsSummaryTitleDay => 'ملخص اليوم';

  @override
  String get mgsSummaryTitleRange => 'ملخص الفترة';

  @override
  String get mgsSumLessons => 'الحصص';

  @override
  String get mgsSumHours => 'ساعات الجدول';

  @override
  String get mgsSumDelivered => 'الساعات الفعلية';

  @override
  String get mgsSumDeliveredHint =>
      'ساعات الجدول بعد خصم الاعتذارات والغياب والإلغاء.';

  @override
  String mgsSumHoursUnit(String n) {
    return '$n س';
  }

  @override
  String get mgsSumStates => 'الحصص حسب الحالة';

  @override
  String get mgsSumStateActive => 'مجدولة';

  @override
  String get mgsSumMakeup => 'منها تعويضية';

  @override
  String mgsSumHeldBack(String n) {
    return 'متوقفة أو منقولة ولا تدخل في العدد: $n';
  }

  @override
  String get mgsSumSupervisors => 'حسب المشرف';

  @override
  String get mgsSumTeachers => 'حسب المعلم';

  @override
  String get mgsSumNoSupervisor => 'بلا مشرف';

  @override
  String mgsSumShowAll(String n) {
    return 'عرض الكل ($n)';
  }

  @override
  String get mgsSumShowLess => 'عرض أقل';

  @override
  String get mgsSumBusiestFirst => 'الأكثر ضغطاً أولاً';

  @override
  String get mgsSumMore => 'أيضاً';

  @override
  String get mgsSumPeak => 'أكثر نصف ساعة ازدحاماً';

  @override
  String mgsSumPeakValue(String time, String n) {
    return '$time، $n معاً';
  }

  @override
  String get mgsSumWorking => 'المعلمون العاملون';

  @override
  String mgsSumWorkingValue(String n, String idle) {
    return '$n يعمل، $idle بلا حصص';
  }

  @override
  String get mgsSumPassed => 'سير اليوم';

  @override
  String mgsSumPassedValue(String done, String left) {
    return '$done انتهت، $left قادمة';
  }

  @override
  String get mgsSumEmpty => 'لا توجد حصص في هذا العرض.';

  @override
  String get mgsSumScope => 'يتبع اليوم وعوامل التصفية في الصفحة.';

  @override
  String get mgsZoneLabel => 'المنطقة الزمنية';

  @override
  String get mgsZoneDisplayOnly => 'للعرض فقط: الحصص لا تتغير';

  @override
  String mgsNowAt(String time) {
    return 'الآن، $time';
  }

  @override
  String get mgsAtCairo => 'بتوقيت القاهرة';

  @override
  String mgsInZone(String zone) {
    return 'بتوقيت $zone';
  }

  @override
  String get mgsDayStrip => 'أيام الأسبوع';

  @override
  String get mgsViewDay => 'يوم';

  @override
  String get mgsViewWeek => 'أسبوع';

  @override
  String get mgsViewMonth => 'شهر';

  @override
  String get mgsGroupFullShift => 'دوام كامل';

  @override
  String get mgsGroupPartShift => 'دوام جزئي';

  @override
  String get mgsGroupHourly => 'بالساعة';

  @override
  String get mgsGroupUnset => 'بلا ساعات عمل';

  @override
  String get mgsCategoryFullShift => 'شيفت كامل';

  @override
  String get mgsCategoryPartShift => 'شيفت جزئي';

  @override
  String get mgsCategoryHourly => 'بالساعة';

  @override
  String get mgsCategoryUnset => 'غير محدد';

  @override
  String get mgsStatusActive => 'نشط';

  @override
  String get mgsStatusTrial => 'تجريبي';

  @override
  String get mgsStatusPaused => 'متوقف مؤقتاً';

  @override
  String get mgsStatusMoved => 'نُقلت';

  @override
  String get mgsKindRegular => 'أساسية';

  @override
  String get mgsKindMakeup => 'تعويضية';

  @override
  String get mgsKindTrial => 'تجريبية';

  @override
  String get mgsKindGroup => 'حصة جروب';

  @override
  String get mgsOutcomeHeld => 'انعقدت';

  @override
  String get mgsOutcomeStudentApology => 'اعتذر الطالب';

  @override
  String get mgsOutcomeTeacherApology => 'اعتذر المعلم';

  @override
  String get mgsOutcomeStudentNoShow => 'غاب الطالب';

  @override
  String get mgsOutcomeTeacherNoShow => 'غاب المعلم';

  @override
  String get mgsOutcomeAdminCancelled => 'أُلغيت';

  @override
  String get mgsOutcomeRescheduled => 'نُقلت';

  @override
  String get mgsOutcomeSuspended => 'متوقفة';

  @override
  String get mgsWeekdayD6 => 'السبت';

  @override
  String get mgsWeekdayD7 => 'الأحد';

  @override
  String get mgsWeekdayD1 => 'الاثنين';

  @override
  String get mgsWeekdayD2 => 'الثلاثاء';

  @override
  String get mgsWeekdayD3 => 'الأربعاء';

  @override
  String get mgsWeekdayD4 => 'الخميس';

  @override
  String get mgsWeekdayD5 => 'الجمعة';

  @override
  String get mgsWeekdayShortD6 => 'سبت';

  @override
  String get mgsWeekdayShortD7 => 'أحد';

  @override
  String get mgsWeekdayShortD1 => 'اثنين';

  @override
  String get mgsWeekdayShortD2 => 'ثلاثاء';

  @override
  String get mgsWeekdayShortD3 => 'أربعاء';

  @override
  String get mgsWeekdayShortD4 => 'خميس';

  @override
  String get mgsWeekdayShortD5 => 'جمعة';

  @override
  String get mgsZoneCairo => 'القاهرة';

  @override
  String get mgsZoneDubai => 'الإمارات';

  @override
  String get mgsZoneRiyadh => 'السعودية';

  @override
  String get mgsZoneQatar => 'قطر';

  @override
  String get mgsZoneLondon => 'بريطانيا';

  @override
  String get mgsZoneNewYork => 'شرق أمريكا';

  @override
  String get mgsZoneChicago => 'وسط أمريكا';

  @override
  String get mgsZoneLosAngeles => 'غرب أمريكا';

  @override
  String mgsLessonsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count حصة',
      many: '$count حصة',
      few: '$count حصص',
      two: 'حصتان',
      one: 'حصة واحدة',
      zero: 'لا حصص',
    );
    return '$_temp0';
  }

  @override
  String mgsStudentsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count طالب',
      many: '$count طالبًا',
      few: '$count طلاب',
      two: 'طالبان',
      one: 'طالب واحد',
      zero: 'لا طلاب',
    );
    return '$_temp0';
  }

  @override
  String get mgaMove => 'نقل هذه الحصة فقط';

  @override
  String mgaMoveTitle(String name) {
    return 'نقل: $name';
  }

  @override
  String get mgaMoveHint =>
      'تنتقل هذه الحصة وحدها وتبقى المواعيد الأسبوعية. ليس اعتذارًا ولا يُحتسب على أحد.';

  @override
  String get mgaMoveSave => 'نقل الحصة';

  @override
  String mgaMoveSummary(String from, String to) {
    return '$from ← $to';
  }

  @override
  String get mgaChooseTime => 'اختر وقتًا متاحًا.';

  @override
  String get mgaJustTaken =>
      'حُجز هذا الوقت للتو. حُدّثت الأوقات المتاحة: اختر وقتًا آخر.';

  @override
  String get mgaLeaveDayNote => 'المعلم في إجازة هذا اليوم.';

  @override
  String get mgaRefusalStarted => 'بدأت هذه الحصة؛ لا يمكن نقلها الآن.';

  @override
  String get mgaRefusalNotMovable =>
      'لا يمكن نقل هذه الحصة (مغلقة أو ملغاة أو نُقلت من قبل).';

  @override
  String get mgaRefusalFamilyMoved => 'نقلت الأسرة هذه الحصة مرة من قبل.';

  @override
  String get mgaRefusalFamilyLimit => 'استنفدت الأسرة مرات النقل لهذا الشهر.';

  @override
  String get mgaRefusalTooLate => 'الوقت قريب جدًا من بداية الحصة للنقل.';

  @override
  String get mgaCancelLesson => 'إلغاء الحصة';

  @override
  String mgaCancelTitle(String name) {
    return 'إلغاء الحصة: $name';
  }

  @override
  String get mgaCancelSubmit => 'إلغاء الحصة';

  @override
  String get mgaReason => 'السبب';

  @override
  String get mgaReasonRequired => 'اكتب السبب.';

  @override
  String get mgaTeacherAbsent => 'غياب المعلم';

  @override
  String mgaTeacherAbsentTitle(String name) {
    return 'غياب المعلم: $name';
  }

  @override
  String get mgaTeacherAbsentSubmit => 'تسجيل غياب المعلم';

  @override
  String get mgaNote => 'ملاحظة';

  @override
  String get mgaNoteRequired => 'اكتب ملاحظة.';

  @override
  String get mgaMakeup => 'حجز حصة التعويض';

  @override
  String get mgaDaysOff => 'إجازة المعلم';

  @override
  String mgaDaysOffTitle(String name) {
    return 'إجازة: $name';
  }

  @override
  String get mgaDaysOffNone => 'لا توجد أيام إجازة مسجلة.';

  @override
  String get mgaAddDayOff => 'إضافة يوم إجازة';

  @override
  String get mgaDayOffDay => 'اليوم';

  @override
  String get mgaDayOffReason => 'السبب (اختياري)';

  @override
  String get mgaDayOffReturn => 'العودة من الإجازة';

  @override
  String get mgaPauseStudent => 'إيقاف الطالب مؤقتًا';

  @override
  String get mgaReturnNow => 'عودة الآن';

  @override
  String mgaReturnNowTitle(String name) {
    return 'عودة الآن: $name';
  }

  @override
  String get mgaReturnNowHint =>
      'ينتهي الإيقاف اليوم وتعود الحصص الموقوفة من اليوم فصاعدًا، ويُسجَّل ذلك في سجل المراجعة.';

  @override
  String get mgaMoveTrial => 'نقل الحصة التجريبية';

  @override
  String get mgaCancelTrial => 'إلغاء الحصة التجريبية';

  @override
  String mgaCancelTrialTitle(String name) {
    return 'إلغاء الحصة التجريبية: $name';
  }

  @override
  String get mgaCancelTrialSubmit => 'إلغاء الحصة التجريبية';

  @override
  String mgaEditTrialTitle(String name) {
    return 'نقل الحصة التجريبية: $name';
  }

  @override
  String mgaNowBooked(String when) {
    return 'الموعد الحالي: $when';
  }

  @override
  String get mgaBookTrial => 'حجز حصة تجريبية';

  @override
  String get mgaStudentName => 'اسم الطالب';

  @override
  String get mgaStudentLevel => 'المستوى (اختياري)';

  @override
  String get mgaAddStudent => 'إضافة طالب آخر';

  @override
  String get mgaRemoveStudent => 'إزالة';

  @override
  String get mgaTeacher => 'المعلم';

  @override
  String get mgaLength => 'المدة (بالدقائق)';

  @override
  String get mgaLengthHint => 'من 15 إلى 120 دقيقة.';

  @override
  String get mgaMissingStudent => 'اكتب اسم الطالب.';

  @override
  String get mgaMissingTeacher => 'اختر المعلم.';

  @override
  String get mgaMissingLength => 'اكتب مدة من 15 إلى 120 دقيقة.';

  @override
  String get mgaBook => 'احجز';

  @override
  String get mgaOtherTime => 'وقت آخر';

  @override
  String get mgaGroupStudents => 'طلاب هذه الحصة';

  @override
  String get mgaPresent => 'حاضر';

  @override
  String get mgaAbsent => 'غائب';

  @override
  String get mgaStudentsHidden => 'قائمة الطلاب غير متاحة لك.';

  @override
  String get mgaPostpone => 'تأجيل الحصة للمجموعة كلها';

  @override
  String get mgaPostponeHint => 'لا يخسر أي طالب حصة.';

  @override
  String get mgaSubstitute => 'معلم بديل';

  @override
  String get mgaSubstitutePick => 'المعلم البديل لهذه الحصة';

  @override
  String get mgaSubstituteConfirm => 'تعيين البديل';

  @override
  String get mgaSubstituteSuggested => 'مقترح: البديل الثابت للمادة.';

  @override
  String get mgaSaving => 'جارٍ الحفظ…';

  @override
  String get mgaClose => 'إغلاق';

  @override
  String get mgaNoTeachersToPick => 'لا يوجد معلمون للاختيار.';

  @override
  String get smTitle => 'الطالب';

  @override
  String get smStudentsTitle => 'الطلاب';

  @override
  String get smTabOverview => 'نظرة عامة';

  @override
  String get smTabSubscription => 'الاشتراك';

  @override
  String get smTabSchedule => 'المواعيد الأسبوعية';

  @override
  String get smTabFamily => 'العائلة';

  @override
  String smLineIn(String family) {
    return 'طالب في عائلة $family';
  }

  @override
  String smTaughtBy(String name) {
    return 'يدرّس له $name';
  }

  @override
  String get smNoTeacherYet => 'بلا معلم بعد';

  @override
  String get smNoSchedule => 'لا مواعيد منتظمة بعد';

  @override
  String get smNextLesson => 'الحصة القادمة';

  @override
  String get smLessonsLeft => 'الحصص المتبقية';

  @override
  String get smLessonsBought => 'الحصص المشتراة';

  @override
  String get smLessonsUsed => 'الحصص المستخدمة';

  @override
  String get smCalloutLocked => 'الاشتراك مقفل';

  @override
  String get smCalloutGrace => 'حصص في مهلة السماح';

  @override
  String get smSeeSubscription => 'عرض الاشتراك';

  @override
  String get smSeeSchedule => 'عرض المواعيد';

  @override
  String get smAttention => 'يحتاج متابعة';

  @override
  String get smCalm => 'لا شيء ينتظر هذا الطالب.';

  @override
  String get smInfo => 'عن الطالب';

  @override
  String get smBirthDate => 'تاريخ الميلاد';

  @override
  String get smJoinedOn => 'انضم إلى جَوِّد';

  @override
  String get smJoinedNote => 'لم يُدخل أحد يوم الانضمام.';

  @override
  String get smParents => 'أولياء الأمور';

  @override
  String get smParentsHint =>
      'كلٌّ منهم يفتح ملف الأسرة، وهو يقرر بقاعدته الخاصة.';

  @override
  String get smReasonBalance => 'انتهى رصيد الحصص';

  @override
  String get smReasonOverdue => 'قسط متأخر';

  @override
  String smOverdueRow(String label, String day) {
    return '$label، مستحق $day';
  }

  @override
  String smGraceLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'بقيت $count حصة سماح',
      many: 'بقيت $count حصة سماح',
      few: 'بقيت $count حصص سماح',
      two: 'بقيت حصتا سماح',
      one: 'بقيت حصة سماح واحدة',
    );
    return '$_temp0';
  }

  @override
  String get smLedger => 'الاشتراكات';

  @override
  String get smExceptions => 'الاستثناءات';

  @override
  String get smVoided => 'ملغى';

  @override
  String get smActiveNow => 'ساري';

  @override
  String smSubLessons(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count حصة',
      many: '$count حصة',
      few: '$count حصص',
      two: 'حصتان',
      one: 'حصة واحدة',
    );
    return '$_temp0';
  }

  @override
  String smStartsOn(String day) {
    return 'من $day';
  }

  @override
  String smUntil(String day) {
    return 'حتى $day';
  }

  @override
  String get smNotEnforced => 'القفل غير مفعّل بعد؛ الحالة للعرض فقط.';

  @override
  String get smOnHold => 'الحصص موقوفة مؤقتًا.';

  @override
  String get smNoSubscription => 'لا يرسل الخادم اشتراكًا لهذا الطالب إليك.';

  @override
  String get smTimesWaiting => 'مواعيد طُلبت عند التسجيل ولم تصبح منتظمة بعد';

  @override
  String smFamilyClock(String time) {
    return 'عند الأسرة: $time';
  }

  @override
  String smNextOn(String when) {
    return 'القادمة: $when';
  }

  @override
  String get smSearch => 'ابحث باسم الطالب أو العائلة';

  @override
  String get smAll => 'الكل';

  @override
  String get smActive => 'نشط';

  @override
  String get smPaused => 'متوقف مؤقتًا';

  @override
  String get smStopped => 'متوقف نهائيًا';

  @override
  String get smStatus => 'الحالة';

  @override
  String get smTeacherFilter => 'المعلم';

  @override
  String get smAllTeachers => 'كل المعلمين';

  @override
  String get smNoTeacherFilter => 'بلا معلم بعد';

  @override
  String get smSupervisorFilter => 'المشرف';

  @override
  String get smAllSupervisors => 'كل المشرفين';

  @override
  String get smNoSupervisor => 'بلا مشرف';

  @override
  String get smNoTeacher => 'بلا معلم';

  @override
  String smBackOn(String day) {
    return 'يعود $day';
  }

  @override
  String get smNone => 'لا يوجد طلاب مطابقون.';

  @override
  String get smNoneHint => 'امسح البحث أو أحد عوامل التصفية لتوسيع القائمة.';

  @override
  String smTotal(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count طالب',
      many: '$count طالبًا',
      few: '$count طلاب',
      two: 'طالبان',
      one: 'طالب واحد',
    );
    return '$_temp0';
  }

  @override
  String smWeekly(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count موعد أسبوعي',
      many: '$count موعدًا أسبوعيًا',
      few: '$count مواعيد أسبوعية',
      two: 'موعدان أسبوعيان',
      one: 'موعد أسبوعي واحد',
    );
    return '$_temp0';
  }

  @override
  String get smNoWeekly => 'لا مواعيد بعد';

  @override
  String get smLoadMore => 'عرض المزيد';

  @override
  String get smFilters => 'التصفية';

  @override
  String get smChangeTeacher => 'تغيير المعلم';

  @override
  String get smPause => 'إيقاف الطالب مؤقتًا';

  @override
  String get smReturnNow => 'عودة الآن';

  @override
  String smPausedNow(String date) {
    return 'موقوف مؤقتًا حتى $date';
  }

  @override
  String smReturnTitle(String name) {
    return 'عودة الآن: $name';
  }

  @override
  String get smReturnHint => 'ينتهي الإيقاف اليوم وتستأنف الحصص.';

  @override
  String get smEditDates => 'تعديل التواريخ';

  @override
  String get smClear => 'مسح';

  @override
  String get smJoinedFuture => 'لا يمكن أن يكون تاريخ الانضمام في المستقبل.';

  @override
  String get smBirthFuture => 'لا يمكن أن يكون تاريخ الميلاد في المستقبل.';

  @override
  String get smSave => 'حفظ';

  @override
  String get smSaving => 'جارٍ الحفظ…';

  @override
  String get smConfirm => 'تأكيد';

  @override
  String get smRequired => 'مطلوب.';

  @override
  String get smReason => 'السبب';

  @override
  String get smLessons => 'عدد الحصص';

  @override
  String get smInvalidLessons => 'عدد صحيح من 1 إلى 1000.';

  @override
  String get smPlanMonths => 'المدة (بالأشهر)';

  @override
  String get smStartsOnField => 'يبدأ في';

  @override
  String get smAddSubscription => 'إضافة اشتراك';

  @override
  String get smAddSubscriptionHint =>
      'لحصص بلا دفعة خلفها. الخادم يتحقق من نافذة التاريخ.';

  @override
  String get smVoid => 'إلغاء';

  @override
  String get smVoidTitle => 'إلغاء هذا الاشتراك';

  @override
  String get smGrantException => 'منح استثناء';

  @override
  String get smRevoke => 'إلغاء الاستثناء';

  @override
  String get smRevokeTitle => 'إلغاء هذا الاستثناء';

  @override
  String get smKindLabel => 'يسمح بالاستمرار رغم';

  @override
  String get smKindBalance => 'انتهاء الحصص';

  @override
  String get smKindOverdue => 'قسط متأخر';

  @override
  String get smKindBoth => 'كلاهما';

  @override
  String get smValidUntil => 'صالح حتى';

  @override
  String get smExtraLessons => 'منح حصص استثنائية';

  @override
  String get smExtraLessonsInvalid => 'عدد صحيح من 1 إلى 100.';

  @override
  String get smNoLedger => 'لم يُسجَّل اشتراك بعد.';

  @override
  String get smNoExceptions => 'لا توجد استثناءات.';

  @override
  String get smRevoked => 'أُلغي';

  @override
  String get smEnded => 'منتهٍ';

  @override
  String smBy(String name) {
    return 'بواسطة $name';
  }

  @override
  String smPlanOf(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count شهر',
      many: '$count شهرًا',
      few: '$count أشهر',
      two: 'شهران',
      one: 'شهر واحد',
    );
    return '$_temp0';
  }

  @override
  String get smSubjects => 'المواد';

  @override
  String get smPrimary => 'الأساسية';

  @override
  String get smPkgOpen => 'الباقة سارية';

  @override
  String get smPkgClosed => 'الباقة منتهية';

  @override
  String get smPkgNone => 'بلا باقة';

  @override
  String get smSubjectTeacher => 'المعلم';

  @override
  String get smSubjectPackage => 'الباقة';

  @override
  String smPackageCounter(String used, String included, String left) {
    return '$used من $included، المتبقي $left';
  }

  @override
  String smExtrasLeft(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'بقيت $count حصة استثنائية',
      many: 'بقيت $count حصة استثنائية',
      few: 'بقيت $count حصص استثنائية',
      two: 'بقيت حصتان استثنائيتان',
      one: 'بقيت حصة استثنائية واحدة',
    );
    return '$_temp0';
  }

  @override
  String get smAddPackage => 'إضافة باقة';

  @override
  String get smSubjectChange => 'تغيير المعلم أو المشرف';

  @override
  String get smSetTimes => 'تحديد المواعيد';

  @override
  String get smSubjectNoTimesYet =>
      'هذه المادة بلا مواعيد أسبوعية بعد. أضفها مع الباقة.';

  @override
  String get smSubjectTimes => 'المواعيد الأسبوعية';

  @override
  String get smSubjectTimesHint =>
      'الحصص والمجموعة وتقارير المعلم تتبع هذه الأيام والساعات. لا تُحفظ الباقة بدون موعد واحد على الأقل.';

  @override
  String get smAddSubject => 'إضافة مادة';

  @override
  String get smAddSubjectHint =>
      'لكل مادة مقررها ومعلمها وباقتها وحصصها. لا تُحتسب عمولة على المادة المضافة.';

  @override
  String get smSubjectCourse => 'المقرر';

  @override
  String get smChoose => 'اختر…';

  @override
  String get smSubjectSameChat => 'استخدام محادثة الطالب الحالية (نفس المعلم)';

  @override
  String get smSubjectSameChatHint =>
      'لمعلم الطالب نفسه فقط. وإلا تُنشأ للمادة محادثتها الخاصة.';

  @override
  String get smNoCourse => 'بلا مقرر';

  @override
  String get smCarriedTitle => 'الباقة الحالية';

  @override
  String get smCarriedTotal => 'إجمالي الحصص';

  @override
  String get smCarriedCompleted => 'الحصص المكتملة';

  @override
  String get smCarriedRemaining => 'المتبقي';

  @override
  String get smPackageActive => 'نشطة';

  @override
  String get smPackageUsedUp => 'مستنفدة';

  @override
  String smEnteredBy(String name) {
    return 'أدخلها $name';
  }

  @override
  String get smEnterPackage => 'إدخال الباقة';

  @override
  String get smCorrect => 'تصحيح';

  @override
  String get smCorrectTitle => 'تصحيح الباقة';

  @override
  String get smCorrectHint =>
      'تُزال الباقة المُدخلة مع ذكر السبب، ثم تُدخل من جديد.';

  @override
  String get smRemove => 'إزالة';

  @override
  String get smNoPackage => 'لم تُدخل باقة';

  @override
  String get smOverConfirm => 'تأكيد أن الحصص المكتملة أكثر من الإجمالي';

  @override
  String smWalkPosition(String at, String of) {
    return '$at من $of';
  }

  @override
  String get smWalkPrev => 'الطالب السابق';

  @override
  String get smWalkNext => 'الطالب التالي';

  @override
  String get pdTabReceipts => 'الإيصالات';

  @override
  String get pdTabInstalments => 'الأقساط';

  @override
  String get pdTabFamilies => 'العائلات';

  @override
  String get pdReceiptsEmpty => 'لا توجد إيصالات تنتظر المراجعة.';

  @override
  String get pdReceiptsEmptyDecided => 'لا شيء هنا بعد.';

  @override
  String get pdInstalmentsEmpty => 'لا توجد أقساط في هذه القائمة.';

  @override
  String get pdDecideOnly => 'قرار الإيصالات لمن يسجّل المدفوعات فقط.';

  @override
  String get pdApprove => 'اعتماد';

  @override
  String get pdReject => 'رفض';

  @override
  String get pdAmountSent => 'المبلغ الذي أرسله ولي الأمر';

  @override
  String pdTransferredOn(String date) {
    return 'حُوِّل بتاريخ $date';
  }

  @override
  String get pdForWhat => 'لأجل';

  @override
  String get pdUploadedAt => 'وصل';

  @override
  String pdUploadedBy(String name) {
    return 'من $name';
  }

  @override
  String pdReviewedBy(String status, String name) {
    return '$status بواسطة $name';
  }

  @override
  String get pdNote => 'كتب ولي الأمر';

  @override
  String get pdHasNote => 'فيه ملاحظة';

  @override
  String get pdRejectReason => 'السبب المكتوب';

  @override
  String get pdOpenFile => 'فتح ملف الإيصال';

  @override
  String get pdFileFailed => 'تعذّر فتح الملف.';

  @override
  String get pdOpenFamily => 'فتح مدفوعات الأسرة';

  @override
  String pdApproveTitle(String label) {
    return 'اعتماد $label';
  }

  @override
  String get pdApproveHint =>
      'الاعتماد يسجّل الدفعة على الأسرة. غيّر المبلغ أو اليوم فقط إذا وصل المال على نحو مختلف.';

  @override
  String get pdCorrectedAmount => 'المبلغ الواصل (اختياري)';

  @override
  String get pdInvalidAmount => 'اكتب مبلغًا صحيحًا.';

  @override
  String get pdPaidOn => 'يوم الوصول';

  @override
  String pdRejectTitle(String label) {
    return 'رفض $label';
  }

  @override
  String get pdRejectHint => 'يقرأ ولي الأمر هذا السبب.';

  @override
  String get pdApprovedDone => 'تم اعتماد الإيصال.';

  @override
  String get pdRejectedDone => 'تم رفض الإيصال.';

  @override
  String get pdFilterMine => 'الخاصة بي';

  @override
  String get pdFilterAll => 'الكل';

  @override
  String get pdFilterNone => 'بلا مشرفة';

  @override
  String pdDueOn(String date) {
    return 'الاستحقاق $date';
  }

  @override
  String pdDaysLate(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'متأخر $days يوم',
      many: 'متأخر $days يومًا',
      few: 'متأخر $days أيام',
      two: 'متأخر يومين',
      one: 'متأخر يومًا',
    );
    return '$_temp0';
  }

  @override
  String pdSupervisorLine(String name) {
    return 'المشرفة: $name';
  }

  @override
  String pdFilterCount(String label, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$label ($count)',
    );
    return '$_temp0';
  }

  @override
  String get apNewTeachersTitle => 'المعلمون الجدد';

  @override
  String get apNewStaffTitle => 'الموظفون الجدد';

  @override
  String get apSearchHint => 'ابحث بالاسم أو البريد أو الهاتف';

  @override
  String get apFilterAll => 'الكل';

  @override
  String get apEmpty => 'لا يوجد متقدمون هنا.';

  @override
  String get apNotAvailableTitle => 'غير متاح';

  @override
  String get apNotAvailableBody => 'هذا الحساب لا يرى المتقدمين.';

  @override
  String get apStageReceived => 'في انتظار المراجعة';

  @override
  String get apStagePracticalTask => 'المهمة العملية';

  @override
  String get apStageFirstInterview => 'الانترفيو الأول';

  @override
  String get apStageSecondInterview => 'الانترفيو الثاني';

  @override
  String get apStageTraining => 'تحت التدريب';

  @override
  String get apStageManagementMeeting => 'لقاء الإدارة';

  @override
  String get apStageProbation => 'تحت الاختبار';

  @override
  String get apStageContract => 'العقد';

  @override
  String get apStageRejected => 'لم يتم القبول';

  @override
  String apAppliedOn(String date) {
    return 'قدّم في $date';
  }

  @override
  String apInterviewOn(String when) {
    return 'المقابلة: $when';
  }

  @override
  String get apSectionActions => 'الخطوة التالية';

  @override
  String get apSectionContact => 'التواصل';

  @override
  String get apSectionForm => 'الاستمارة';

  @override
  String get apSectionVideo => 'الفيديو والتسجيلات';

  @override
  String get apSectionTask => 'المهمة العملية';

  @override
  String get apSectionEvaluation => 'الرأي وتقييم التدريب';

  @override
  String get apSectionMeeting => 'لقاء الإدارة';

  @override
  String get apSectionNotes => 'ملاحظات داخلية';

  @override
  String get apSectionHistory => 'السجل';

  @override
  String get apNoActions => 'لا يوجد إجراء لك في هذه المرحلة.';

  @override
  String apMoveTitle(String stage) {
    return 'النقل إلى: $stage';
  }

  @override
  String get apRejectTitle => 'رفض الطلب';

  @override
  String get apConfirmMove => 'نقل';

  @override
  String get apConfirmReject => 'رفض';

  @override
  String get apInterviewDate => 'موعد المقابلة';

  @override
  String get apPickDate => 'اختر اليوم';

  @override
  String get apPickTime => 'اختر الوقت';

  @override
  String get apTimeZone => 'المنطقة الزمنية';

  @override
  String get apZoneCairo => 'القاهرة';

  @override
  String get apZoneRiyadh => 'الرياض';

  @override
  String get apZoneDubai => 'دبي';

  @override
  String get apZoneKuwait => 'الكويت';

  @override
  String get apZoneDoha => 'الدوحة';

  @override
  String get apZoneLondon => 'لندن';

  @override
  String get apMeetingLink => 'رابط اللقاء (اختياري)';

  @override
  String get apNeedDate => 'حدد يوم المقابلة وساعتها أولًا.';

  @override
  String get apVisibleReason => 'سبب يظهر للمتقدم (اختياري)';

  @override
  String get apInternalReason => 'سبب داخلي للإدارة فقط (اختياري)';

  @override
  String get apDisableQuestion =>
      'هل يُعطَّل الحساب الموجود لهذا المتقدم أيضًا؟';

  @override
  String get apDisableYes => 'نعم، عطّله';

  @override
  String get apDisableNo => 'لا، أبقه';

  @override
  String get apNeedDisableChoice => 'اختر هل يُعطَّل الحساب.';

  @override
  String get apSendByEmail => 'إرسال رسالة المرحلة بالبريد';

  @override
  String get apMailOff => 'إرسال البريد غير مفعّل. أرسل الرسالة بواتساب.';

  @override
  String get apWillCreateAccount => 'يُنشأ حساب لهذا المتقدم في هذه الخطوة.';

  @override
  String get apTaskDue => 'آخر موعد لتسليم المهمة العملية';

  @override
  String get apNeedTaskDue => 'حدد آخر موعد لتسليم المهمة.';

  @override
  String apTasksWillSend(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'سترسل $count مهمة محفوظة.',
      many: 'سترسل $count مهمة محفوظة.',
      few: 'سترسل $count مهام محفوظة.',
      two: 'ستُرسل مهمتان محفوظتان.',
      one: 'ستُرسل مهمة محفوظة واحدة.',
      zero: 'لا توجد مهمة محفوظة لهذه الوظيفة. أضفها من الويب.',
    );
    return '$_temp0';
  }

  @override
  String apMoved(String stage) {
    return 'تم النقل إلى: $stage';
  }

  @override
  String get apEmailSent => 'وأُرسل البريد.';

  @override
  String get apEmailNotSent => 'لم يُرسل البريد. استخدم واتساب.';

  @override
  String get apChangeInterview => 'تغيير موعد المقابلة';

  @override
  String get apInterviewSaved => 'تم حفظ موعد المقابلة.';

  @override
  String get apFileOpen => 'فتح';

  @override
  String get apFileFailed => 'تعذّر فتح الملف.';

  @override
  String get apLinkOpen => 'فتح الرابط';

  @override
  String get apYes => 'نعم';

  @override
  String get apNo => 'لا';

  @override
  String get apNoAnswer => 'لا توجد إجابة';

  @override
  String get apNothingHere => 'لا شيء هنا.';

  @override
  String get apNoteHint => 'ملاحظة داخلية (لا يراها المتقدم)';

  @override
  String get apAddNote => 'إضافة ملاحظة';

  @override
  String get apNoNotes => 'لا توجد ملاحظات بعد.';

  @override
  String get apOpinion => 'رأي المدير';

  @override
  String get apTrainingRating => 'تقييم التدريب';

  @override
  String apRatingOutOf(String n) {
    return '$n من 5';
  }

  @override
  String get apTrainingNote => 'ملاحظة التدريب';

  @override
  String get apEvaluationHint => 'يقرأهما المالك قبل لقاء الإدارة.';

  @override
  String apMeetingHeldBy(String name) {
    return 'يعقده: $name';
  }

  @override
  String get apMeetingOwner => 'المالك';

  @override
  String get apMeetingAssign => 'تكليف شخص آخر بإجراء اللقاء';

  @override
  String get apMeetingNote => 'ملاحظة اللقاء';

  @override
  String apTaskDueAt(String when) {
    return 'آخر موعد: $when';
  }

  @override
  String get apTaskNotYet => 'لم يُسلَّم بعد.';

  @override
  String apTaskSubmitted(String when) {
    return 'سُلّمت $when';
  }

  @override
  String get apTaskLate => 'بعد الموعد';

  @override
  String get apTaskEdited => 'معدّلة لهذا المتقدم';

  @override
  String get apRejectedVisible => 'السبب الظاهر للمتقدم';

  @override
  String get apRejectedInternal => 'السبب الداخلي (للإدارة فقط)';

  @override
  String apHistoryMoved(String from, String to) {
    return 'من $from إلى $to';
  }

  @override
  String apBy(String name) {
    return 'بواسطة $name';
  }

  @override
  String get apWhatsapp => 'واتساب';

  @override
  String get apEmail => 'البريد';

  @override
  String get apCountry => 'البلد';

  @override
  String get apMeetingLinkOpen => 'فتح رابط اللقاء';

  @override
  String get apLoadFailed => 'تعذّر التحميل. حاول مرة أخرى.';

  @override
  String get apFirstLoginTitle => 'بيانات دخول المعلم الجديد';

  @override
  String get apFirstLoginHint =>
      'سلّمها للمعلم الآن. الكود يظهر مرة واحدة فقط.';

  @override
  String get apSignInLabel => 'اسم المستخدم';

  @override
  String get apCodeLabel => 'كود أول دخول';

  @override
  String apCodeValidUntil(String when) {
    return 'صالح حتى $when';
  }

  @override
  String get apCodeEmailed => 'وأُرسل أيضًا بالبريد.';

  @override
  String get apCodeNotEmailed => 'لم يُرسل بالبريد.';

  @override
  String get apCodeAlreadyIssued =>
      'صدر كود من قبل. اسأل مدير المعلمين إن ضاع.';

  @override
  String get apCodeAskManager =>
      'الكود لا يظهر لك. اسأل مدير المعلمين إن لم يصل بالبريد.';

  @override
  String get apDone => 'تم';

  @override
  String get acPeople => 'الناس والأقسام';

  @override
  String get acPeopleBody => 'الموظفون والمعلمون والأقسام';

  @override
  String get acSupervisorMonthBody => 'الفلوس والطلاب لكل مشرفة';

  @override
  String get acNewTeachers => 'المعلمون الجدد';

  @override
  String get acNewTeachersBody => 'المتقدمون للتدريس';

  @override
  String get acNewStaff => 'الموظفون الجدد';

  @override
  String get acNewStaffBody => 'المتقدمون لوظائف الإدارة';

  @override
  String get acFinance => 'المالية';

  @override
  String get acMoneyIn => 'الداخل';

  @override
  String get acExpenses => 'إجمالي المصاريف';

  @override
  String get acMonthResult => 'نتيجة الشهر';

  @override
  String acMoneyInCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count دفعة',
      many: '$count دفعة',
      few: '$count دفعات',
      two: 'دفعتان',
      one: 'دفعة واحدة',
      zero: 'لا مدفوعات',
    );
    return '$_temp0';
  }

  @override
  String acExpensesCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count مصروف',
      many: '$count مصروفًا',
      few: '$count مصاريف',
      two: 'مصروفان',
      one: 'مصروف واحد',
      zero: 'لا مصاريف',
    );
    return '$_temp0';
  }

  @override
  String get acWebOnlyNote =>
      'تسجيل المصاريف وإغلاق الشهر يتمان من موقع الإدارة.';

  @override
  String get acBooksNotStarted =>
      'الدفاتر لم تبدأ بعد، لذلك لا توجد أرقام لهذا الشهر.';

  @override
  String get acBeforeBooks =>
      'هذا الشهر قبل بدء الدفاتر، لذلك لا توجد له أرقام.';

  @override
  String get acLocked => 'الشهر مُغلق';

  @override
  String get acProfit => 'فائض';

  @override
  String get acLoss => 'خسارة';

  @override
  String get acResult => 'النتيجة (الداخل ناقص الخارج)';

  @override
  String get acByDepartment => 'حسب القسم';

  @override
  String get acTotal => 'الإجمالي';

  @override
  String get acSalaries => 'المرتبات';

  @override
  String get acAds => 'الإعلانات';

  @override
  String get acTools => 'الأدوات';

  @override
  String get acOtherExpenses => 'مصاريف أخرى';

  @override
  String get acSales => 'المبيعات';

  @override
  String get acOperations => 'العمليات';

  @override
  String get acCostPerStudent => 'تكلفة الطالب الجديد';

  @override
  String get acNoNewStudents => 'لا يوجد طلاب جدد هذا الشهر';

  @override
  String get acNoRows => 'لا يوجد شيء مسجل في هذا الشهر.';

  @override
  String get acVoided => 'ملغاة';

  @override
  String get acReversed => 'معكوس';

  @override
  String get acMethodCard => 'بطاقة';

  @override
  String get acMethodBank => 'تحويل بنكي';

  @override
  String get acMethodCash => 'نقدًا';

  @override
  String get acMethodInvoice => 'فاتورة';

  @override
  String get acKindAds => 'إعلانات';

  @override
  String get acKindReversal => 'عكس';

  @override
  String get acFinanceFailed => 'تعذر تحميل هذا الرقم.';

  @override
  String get svmTitle => 'حصيلة المشرفات';

  @override
  String get svmIntro =>
      'الفلوس والطلاب لكل مشرفة في الشهر. أرقام فقط: المرتبات والعمولات والمكافآت لا تتغير من هنا.';

  @override
  String get svmUnavailable => 'حصيلة المشرفات غير متاحة لك.';

  @override
  String get svmTotalAll => 'إجمالي كل المشرفات';

  @override
  String get svmTotalEgp => 'الإجمالي (جنيه)';

  @override
  String get svmAsPaid => 'كما دُفع';

  @override
  String get svmRateLabel => 'سعر الدولار للشهر';

  @override
  String svmRateValue(String rate) {
    return '1 دولار = $rate جنيه';
  }

  @override
  String get svmNoRate =>
      'لا يوجد سعر دولار لهذا الشهر بعد: لا يمكن عرض الإجمالي بالجنيه، فتظهر كل عملة كما دُفعت.';

  @override
  String get svmEmpty => 'لا توجد فلوس أو طلاب لأي مشرفة في هذا الشهر.';

  @override
  String get svmNew => 'جدد';

  @override
  String get svmRenewal => 'تجديد';

  @override
  String get svmReturning => 'طالب رجوع';

  @override
  String get svmAdded => 'مادة إضافية';

  @override
  String svmOpenSupervisor(String name) {
    return 'فتح $name';
  }

  @override
  String svmFamilies(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count أسرة',
      many: '$count أسرة',
      few: '$count أسر',
      two: 'أسرتان',
      one: 'أسرة واحدة',
      zero: 'لا أسر',
    );
    return '$_temp0';
  }

  @override
  String svmStudents(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count طالب',
      many: '$count طالبًا',
      few: '$count طلاب',
      two: 'طالبان',
      one: 'طالب واحد',
      zero: 'لا طلاب',
    );
    return '$_temp0';
  }

  @override
  String get svmStudentLabel => 'الطالب';

  @override
  String get svmByType => 'حسب النوع';

  @override
  String get svmType => 'النوع';

  @override
  String get svmMoney => 'الفلوس';

  @override
  String get svmBySubject => 'حسب المادة والمدة';

  @override
  String get svmSubject => 'المادة';

  @override
  String get svmUnknownSubject => 'غير محددة';

  @override
  String get svmLength => 'المدة';

  @override
  String get svmM1 => 'شهر';

  @override
  String get svmM2 => 'شهرين';

  @override
  String get svmM3 => '3 شهور';

  @override
  String get svmM6 => '6 شهور';

  @override
  String get svmM12 => 'سنة';

  @override
  String get svmMOther => 'مدة أخرى';

  @override
  String svmLessonsCount(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count حصة',
      many: '$count حصة',
      few: '$count حصص',
      two: 'حصتان',
      one: 'حصة واحدة',
      zero: 'لا حصص',
    );
    return '$_temp0';
  }

  @override
  String get svmInstalments => 'الأقساط';

  @override
  String get svmCollected => 'اتحصّل هذا الشهر (جزء من الإجمالي)';

  @override
  String get svmOverdue => 'متأخر (مستحق ولم يُحصَّل)';

  @override
  String svmDueOn(String date) {
    return 'الاستحقاق $date';
  }

  @override
  String get svmNothingOverdue => 'لا يوجد متأخر.';

  @override
  String get svmAddedSection => 'المواد الإضافية';

  @override
  String get svmCommission => 'عليها عمولة';

  @override
  String get svmNoCommission => 'من غير عمولة';

  @override
  String get svmCommissionUnknown => 'المدة غير مسجلة';

  @override
  String get svmEveryStudent => 'كل طالب على حدة';

  @override
  String get svmFromEarlier => 'قسط من شهر سابق';

  @override
  String get svmInstalmentTag => 'قسط';

  @override
  String get svmUndecided => 'محتاجة تحديد';

  @override
  String get svmUndecidedNote =>
      'فلوس لا يمكن نسبتها لمشرفة بشكل مؤكد. هي داخلة في إجمالي الصفحة، ولا يتم التخمين.';

  @override
  String get svmReasonNoSupervisor => 'لا توجد مشرفة مسجلة معها';

  @override
  String get svmReasonNewOrMoved =>
      'لا يمكن معرفة إن كان جديدًا أو منقولًا من النظام القديم';

  @override
  String get svmReasonStripe => 'خصم بطاقة بدون طالب مرتبط';

  @override
  String svmRecordedSupervisor(String name) {
    return 'المشرفة المسجلة: $name';
  }

  @override
  String get acNotAvailable => 'هذا غير متاح لك.';

  @override
  String get mgsHeaderFold => 'إخفاء أدوات الجدول';

  @override
  String get mgsHeaderOpen => 'عرض أدوات الجدول';

  @override
  String get mgsSearchClear => 'مسح البحث';
}
