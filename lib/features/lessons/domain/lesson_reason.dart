/// PD-63 stage 2 / PD-68: a reason an absence or an apology is filed under. The list is the
/// SERVER's (`GET /lesson-reasons?side=student|teacher`, the table `chat.lesson_reason`): the app
/// holds no list of codes, so a reason added, retired or reworded there reaches every phone
/// without a release. The words arrive in both languages; [label] picks the reader's.
class LessonReason {
  const LessonReason({required this.code, required this.labelAr, required this.labelEn, required this.requiresText});

  final String code;
  final String labelAr;
  final String labelEn;

  /// `other`: the person must also write words.
  final bool requiresText;

  String label(String languageCode) => languageCode.startsWith('ar') ? labelAr : labelEn;

  static LessonReason? parse(Object? raw) {
    if (raw is! Map) return null;
    final code = raw['code'];
    final ar = raw['labelAr'];
    final en = raw['labelEn'];
    if (code is! String || code.isEmpty || ar is! String || en is! String) return null;
    return LessonReason(code: code, labelAr: ar, labelEn: en, requiresText: raw['requiresText'] == true);
  }
}

/// Which side of a lesson files the reason: the student's family, or the teacher.
enum LessonReasonSide { student, teacher }
