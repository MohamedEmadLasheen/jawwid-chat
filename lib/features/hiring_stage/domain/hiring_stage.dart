/// What the server says this account's top-of-app shows about the hiring stage.
///
/// `GET /hiring-stage/me` -> `{ "bar": { stage, type, textAr, textEn } | null, "celebration": { titleAr, titleEn } | null }`.
/// The answer is for the signed-in account only; the app never asks about anyone else. Anything malformed is "nothing":
/// a bar that cannot be read must never get in the way.
enum HiringBarType { normal, important }

/// The two stages that show a bar.
enum HiringBarStage { training, probation }

class HiringStageBar {
  const HiringStageBar({
    required this.stage,
    required this.type,
    required this.textAr,
    required this.textEn,
  });

  final HiringBarStage stage;
  final HiringBarType type;
  final String textAr;
  final String textEn;

  String text({required bool arabic}) => arabic ? textAr : textEn;

  @override
  bool operator ==(Object other) =>
      other is HiringStageBar &&
      other.stage == stage &&
      other.type == type &&
      other.textAr == textAr &&
      other.textEn == textEn;

  @override
  int get hashCode => Object.hash(stage, type, textAr, textEn);
}

class HiringCelebration {
  const HiringCelebration({required this.titleAr, required this.titleEn});

  final String titleAr;
  final String titleEn;

  String title({required bool arabic}) => arabic ? titleAr : titleEn;

  @override
  bool operator ==(Object other) =>
      other is HiringCelebration &&
      other.titleAr == titleAr &&
      other.titleEn == titleEn;

  @override
  int get hashCode => Object.hash(titleAr, titleEn);
}

class HiringStageAnswer {
  const HiringStageAnswer({this.bar, this.celebration});

  static const nothing = HiringStageAnswer();

  final HiringStageBar? bar;
  final HiringCelebration? celebration;

  static HiringStageAnswer tryParse(Object? raw) {
    if (raw is! Map) return nothing;
    return HiringStageAnswer(
      bar: _bar(raw['bar']),
      celebration: _celebration(raw['celebration']),
    );
  }

  static HiringStageBar? _bar(Object? raw) {
    if (raw is! Map) return null;
    final stage = switch (raw['stage']) {
      'training' => HiringBarStage.training,
      'probation' => HiringBarStage.probation,
      _ => null,
    };
    // An unknown type is the closable one: never an unremovable bar by accident.
    final type = raw['type'] == 'important'
        ? HiringBarType.important
        : HiringBarType.normal;
    final ar = raw['textAr'];
    final en = raw['textEn'];
    if (stage == null ||
        ar is! String ||
        en is! String ||
        ar.trim().isEmpty ||
        en.trim().isEmpty) {
      return null;
    }
    return HiringStageBar(stage: stage, type: type, textAr: ar, textEn: en);
  }

  static HiringCelebration? _celebration(Object? raw) {
    if (raw is! Map) return null;
    final ar = raw['titleAr'];
    final en = raw['titleEn'];
    if (ar is! String || en is! String || ar.trim().isEmpty || en.trim().isEmpty) {
      return null;
    }
    return HiringCelebration(titleAr: ar, titleEn: en);
  }
}
