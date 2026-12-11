import '../../../l10n/app_localizations.dart';

/// PD-50: the words for an excuse reason on a card that carries only its CODE -- a card posted
/// before PD-63 stage 2, which put both languages' words on the card itself. The reasons a person
/// can PICK are the server's (`GET /lesson-reasons`, lesson_ticket_sheet.dart): this build holds
/// no list to pick from, only these words for the five original codes so an old card still reads.
/// Null for any other code: the card then shows no reason row rather than a raw code.
String? excuseCategoryLabel(L10n l10n, String? code) => switch (code) {
      'travel' => l10n.excuseCategoryTravel,
      'illness' => l10n.excuseCategoryIllness,
      'exams' => l10n.excuseCategoryExams,
      'emergency' => l10n.excuseCategoryEmergency,
      'other' => l10n.excuseCategoryOther,
      _ => null,
    };
