import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/lesson.dart';
import '../../../shared/models/user_role.dart';
import '../../../shared/utils/app_clock.dart';
import '../../../shared/utils/clock_time.dart';
import '../../../shared/utils/text_direction.dart';
import '../../materials/data/materials_repository.dart';
import '../../rewards/presentation/lesson_rewards_row.dart';
import '../domain/excuse_category.dart';
import '../domain/report_vocab.dart';
import '../application/lesson_record_providers.dart';
import 'lesson_record_sheet.dart' show showLessonRecordSheet;
import 'lesson_report_sheet.dart' show showEditReportSheet;
import 'lesson_ticket_sheet.dart' show lessonWhen, weeklyLabel;

/// RQA-F4: a card's name for a chat-list row, from its kind alone -- the bubble's own
/// title where the kind settles it, null where the title depends on the card's payload
/// (the row then says it is an update).
String? cardPreviewTitle(String kind, L10n l10n) => switch (kind) {
      'lesson_report' => l10n.cardReportTitle,
      'lesson_absence' => l10n.cardAbsenceTitle,
      'lesson_apology' => l10n.cardApologyTitle,
      'lesson_corrected' => l10n.cardCorrectedTitle,
      'lesson_teacher_apology' => l10n.cardTeacherApologyTitle,
      'lesson_late_apology' => l10n.cardLateApologyTitle,
      'lesson_apology_requested' => l10n.cardApologyRequestTitle,
      'lesson_apology_rejected' => l10n.cardApologyRejectedTitle,
      'lesson_makeup_booked' => l10n.cardMakeupBookedTitle,
      'lesson_moved' => l10n.cardMovedTitle,
      'lesson_makeup_resolved' => l10n.cardMakeupResolvedTitle,
      'schedule_change_requested' => l10n.cardScheduleRequestedTitle,
      'learner_transferred' => l10n.cardTransferredTitle,
      'learner_handover' => l10n.cardHandoverTitle,
      'learner_return_soon' => l10n.cardReturnSoonTitle,
      'learner_resumed' => l10n.cardResumedTitle,
      'teacher_bonus' => l10n.cardBonusTitle,
      'lessons_paused' => l10n.cardLessonsPausedTitle,
      'subscription_locked' => l10n.cardSubscriptionLockedTitle,
      'subscription_unlocked' => l10n.cardSubscriptionUnlockedTitle,
      _ => null,
    };

/// PD-11: a ticket's card, drawn inside its message bubble.
///
/// Returns null for a card kind this build does not know, so the bubble falls back
/// to the plain-text body the server always sends alongside -- a new kind is never
/// an empty bubble. [conversationId] lets a card that announced a time say where
/// its lesson stands now (CHATSCHED-002).
Widget? lessonCardView(BuildContext context, MessageCard card, Color foreground, {String? conversationId}) {
  final l10n = L10n.of(context);
  final title = switch (card.kind) {
    'lesson_report' => (Icons.menu_book_outlined, l10n.cardReportTitle),
    'lesson_absence' => (Icons.event_busy_outlined, l10n.cardAbsenceTitle),
    'lesson_apology' => card.text('timing') == 'after_start'
        ? (Icons.front_hand_outlined, l10n.cardExcusedAfterTitle)
        : (Icons.front_hand_outlined, l10n.cardApologyTitle),
    'lesson_corrected' => (Icons.edit_note_outlined, l10n.cardCorrectedTitle),
    'lesson_teacher_apology' => (Icons.front_hand_outlined, l10n.cardTeacherApologyTitle),
    'lesson_cancelled' => card.text('outcome') == 'teacher_no_show'
        ? (Icons.person_off_outlined, l10n.cardTeacherAbsentTitle)
        : (Icons.event_busy_outlined, l10n.cardCancelledTitle),
    'lesson_late_apology' => (Icons.schedule_outlined, l10n.cardLateApologyTitle),
    // PD-70: a request is not an apology -- it asks, and supervision answers.
    'lesson_apology_requested' => (
        Icons.forward_to_inbox_outlined,
        card.text('side') == 'teacher' ? l10n.cardApologyRequestTeacherTitle : l10n.cardApologyRequestTitle,
      ),
    'lesson_apology_rejected' => (Icons.info_outline, l10n.cardApologyRejectedTitle),
    'lesson_ruling' => card.text('decision') == 'excused'
        ? (Icons.check_circle_outline, l10n.cardRulingExcusedTitle)
        : (Icons.info_outline, l10n.cardRulingCreditedTitle),
    'lesson_makeup_booked' => (Icons.event_available_outlined, l10n.cardMakeupBookedTitle),
    'lesson_moved' => (Icons.event_repeat_outlined, l10n.cardMovedTitle),
    'lesson_scheduled' => (Icons.event_outlined, l10n.cardScheduledTitle),
    'lesson_makeup_resolved' => (Icons.task_alt_outlined, l10n.cardMakeupResolvedTitle),
    'schedule_change_requested' => (Icons.edit_calendar_outlined, l10n.cardScheduleRequestedTitle),
    'schedule_change_decided' => card.text('decision') == 'approved'
        ? (Icons.event_repeat_outlined, l10n.cardScheduleApprovedTitle)
        : (Icons.info_outline, l10n.cardScheduleRejectedTitle),
    'learner_transferred' => (Icons.swap_horiz, l10n.cardTransferredTitle),
    'learner_handover' => (Icons.person_add_alt_outlined, l10n.cardHandoverTitle),
    'learner_suspended' => card.text('kind') == 'temporary'
        ? (Icons.pause_circle_outline, l10n.cardPausedTitle)
        : (Icons.stop_circle_outlined, l10n.cardStoppedTitle),
    'learner_return_soon' => (Icons.notifications_active_outlined, l10n.cardReturnSoonTitle),
    'learner_resumed' => (Icons.play_circle_outline, l10n.cardResumedTitle),
    'teacher_bonus' => (Icons.military_tech_outlined, l10n.cardBonusTitle),
    // PD-30: a child's lessons paused for payment (the group: no reason), why and where
    // to pay (the family's direct chat), and back on. Grace and renewal-request cards
    // keep the server's plain text.
    'lessons_paused' => (Icons.pause_circle_outline, l10n.cardLessonsPausedTitle),
    'subscription_locked' => (Icons.pause_circle_outline, l10n.cardSubscriptionLockedTitle),
    'subscription_unlocked' => (Icons.play_circle_outline, l10n.cardSubscriptionUnlockedTitle),
    _ => null,
  };
  if (title == null) return null;
  return _LessonCard(
    icon: title.$1,
    title: title.$2,
    card: card,
    foreground: foreground,
    conversationId: conversationId,
  );
}

/// CHATSCHED-002: where each lesson this conversation's time cards announced stands now,
/// by the card's lesson id. Refetched when a `lesson.changed` reaches the conversation
/// (chat_realtime.dart). Empty on any failure: a missing footer is never an error on a card.
/// Bound to the principal so one account's answer is never served to the next.
final lessonNowProvider = FutureProvider.autoDispose.family<Map<String, LessonNow>, String>((ref, conversationId) async {
  ref.watch(principalIdProvider);
  try {
    return await ref.watch(lessonRepositoryProvider).lessonNow(conversationId);
  } catch (_) {
    return const {};
  }
});

/// PD-70: where the apology request a card announced stands now (pending, approved, rejected) -- a request card is
/// history, so the live answer is read from the lesson. Null on any failure: a missing status is never an error on a card.
/// Bound to the principal so one account's answer is never served to the next.
final apologyRequestProvider = FutureProvider.autoDispose.family<ApologyRequestView?, String>((ref, lessonId) async {
  ref.watch(principalIdProvider);
  try {
    return await ref.watch(lessonRepositoryProvider).apologyRequest(lessonId);
  } catch (_) {
    return null;
  }
});

/// The cards that are about one lesson, and so open its record (web `LESSON_CARD_KINDS`).
const _recordCardKinds = {
  'lesson_report', 'lesson_absence', 'lesson_apology', 'lesson_teacher_apology', 'lesson_cancelled',
  'lesson_late_apology', 'lesson_apology_requested', 'lesson_apology_rejected', 'lesson_ruling', 'lesson_corrected',
  'lesson_count_changed', 'lesson_makeup_booked', 'lesson_moved',
};

/// The cards that announce a time to come -- the only ones an old time could mislead.
const _timedCards = {'lesson_scheduled', 'lesson_moved', 'lesson_makeup_booked'};

/// What an old time card says about its lesson now, or null while it is still right:
/// moved since (the time it shows is not the lesson's any more), cancelled, or missed.
String? _nowFootnote(BuildContext context, L10n l10n, DateTime? shown, LessonNow? now) {
  if (now == null) return null;
  switch (now.status) {
    case LessonNowStatus.cancelled:
      return l10n.cardNowCancelled;
    case LessonNowStatus.merged:
      return l10n.cardNowMerged;
    case LessonNowStatus.missed:
      return l10n.cardNowMissed;
    case LessonNowStatus.upcoming:
    case LessonNowStatus.held:
      if (shown != null && shown.isAtSameMomentAs(now.startsAt)) return null;
      final when = _dayWhen(context, now.startsAt);
      return now.status == LessonNowStatus.held ? l10n.cardNowHeldAt(when) : l10n.cardNowAt(when);
  }
}

/// PD-15 / PD-50: what a staff or teacher reader sees of an excuse beyond its card --
/// the internal reason, a teacher apology's category, a family's late-apology words.
/// The card payload never carries them; the server's `GET /lessons/:id` decides who
/// reads each. Null on any failure: missing details are never an error on a chat card.
/// Bound to the principal so one account's details are never served to the next.
/// NEVER watched for a parent (see [_LessonCard]).
final lessonStaffDetailsProvider = FutureProvider.autoDispose.family<LessonStaffDetails?, String>((ref, lessonId) async {
  ref.watch(principalIdProvider);
  try {
    return await ref.watch(lessonRepositoryProvider).staffDetails(lessonId);
  } catch (_) {
    return null;
  }
});

/// A lesson's weekday, date and time -- "Sat, Oct 31, 2026 · 6:30 PM" / "السبت، ٣١
/// أكتوبر ٢٠٢٦ · ٦:٣٠ م" -- in the reader's locale; [t] is already in the reader's zone
/// ([MessageCard.time]).
String _dayWhen(BuildContext context, DateTime t) {
  final locale = Localizations.localeOf(context).toLanguageTag();
  return '${DateFormat.yMMMEd(locale).format(t)} · ${formatClockTime(context, TimeOfDay.fromDateTime(t))}';
}

/// A corrected lesson's outcome, as a family reads it (PD-15).
String? _outcomeLabel(L10n l10n, String? outcome, String? timing) => switch (outcome) {
      'held' => l10n.cardOutcomeHeld,
      'student_no_show' => l10n.cardOutcomeStudentNoShow,
      'student_apology' => timing == 'after_start' ? l10n.cardOutcomeExcusedAfter : l10n.cardOutcomeExcusedBefore,
      'teacher_apology' => l10n.cardOutcomeTeacherApology,
      'teacher_no_show' => l10n.cardOutcomeTeacherNoShow,
      'admin_cancelled' => l10n.cardOutcomeCancelled,
      _ => null,
    };

class _LessonCard extends ConsumerWidget {
  const _LessonCard({
    required this.icon,
    required this.title,
    required this.card,
    required this.foreground,
    this.conversationId,
  });

  final IconData icon;
  final String title;
  final MessageCard card;
  final Color foreground;
  final String? conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final muted = foreground.withValues(alpha: 0.75);
    // PD-15: the teacher edits their own report from its card; the server decides
    // whether it is theirs, and the card is rewritten in place.
    final lessonId = card.lessonId ?? card.text('lessonId');
    final editable = card.kind == 'lesson_report' && lessonId != null && ref.watch(currentRoleProvider) == UserRole.teacher;
    List<String> codes(String key) => [for (final c in (card.payload[key] as List?) ?? const []) if (c is String) c];
    final topics = [for (final c in codes('coveredTopics')) topicLabel(l10n, c)];
    final lockReasons = codes('reasons');
    final tasks = [for (final c in codes('nextTasks')) taskLabel(l10n, c)];
    final level = performanceLabel(l10n, card.integer('rating'));
    final corrected = card.kind == 'lesson_corrected' ? _outcomeLabel(l10n, card.text('outcome'), card.text('apologyTiming')) : null;
    final subject = card.text('subjectName') ?? subjectNameOf(card.payload['subject']);
    final learnerBase = card.text('learnerName');
    final learner = learnerBase == null ? null : (subject == null ? learnerBase : '$learnerBase · $subject');
    final makeupCard = card.kind == 'lesson_makeup_booked';
    // A make-up card's own time is its main line ("Make-up lesson"), with the lesson it
    // replaces beneath; the header then names the child only.
    final starts = makeupCard ? null : card.time('startsAt');
    final makeupStarts = makeupCard ? card.time('startsAt') : card.time('makeupStartsAt');
    final missedStarts = makeupCard ? card.time('missedStartsAt') : null;
    final teacherApology = card.kind == 'lesson_teacher_apology';
    // PD-50: a family's excuse category, which everyone reading the card sees -- the family
    // included. With one, the family's free text is not on the card; staff fetch it. A
    // teacher's apology is never categorised on the card: its reason, category included,
    // is staff data (an old payload's category is ignored).
    final categoryCode = switch (card.kind) {
      'lesson_apology' || 'lesson_late_apology' || 'lesson_ruling' || 'lesson_absence' => card.text('reasonCategory'),
      _ => null,
    };
    // PD-63 stage 2: the reasons are the server's table; a card carries the words in both languages.
    // An older card carries only the code, which the build still knows for the original five.
    final category = categoryCode == null
        ? null
        : (card.text(l10n.localeName.startsWith('ar') ? 'reasonLabelAr' : 'reasonLabelEn') ??
            excuseCategoryLabel(l10n, categoryCode));
    // PD-15: what the card leaves out, for staff and the teacher -- never fetched, never
    // shown for a parent (or an unknown role). An older card carries the family's own
    // reason; a PD-50 card carries its category instead, and the rest is fetched here.
    // The role is read only for a card that could leave such details out.
    final staffNoteCard = lessonId != null &&
        switch (card.kind) {
          // PD-68: staff also read which apology of the month this was ("2 of 2"), which a card never carries.
          'lesson_apology' || 'lesson_late_apology' => true,
          'lesson_teacher_apology' => true,
          'lesson_cancelled' => card.text('outcome') == 'teacher_no_show',
          _ => false,
        };
    final role = staffNoteCard ? ref.watch(currentRoleProvider) : null;
    final wantsStaffNote = staffNoteCard && role != null && role != UserRole.parent;
    final staff = wantsStaffNote ? ref.watch(lessonStaffDetailsProvider(lessonId)).value : null;
    // A late apology's fetched details are the family's words; its outcome note (set by
    // a ruling, from those same words) is not repeated.
    final lateApology = card.kind == 'lesson_late_apology';
    // An older card that already carries the family's own reason is fetched ONLY for the apology position (PD-68): the words
    // are on the card, so the fetched note and details are not shown a second time.
    final reasonOnCard = (card.kind == 'lesson_apology' || lateApology) && card.text('reason') != null;
    final staffNote = lateApology || reasonOnCard ? null : staff?.note;
    final familyWords = lateApology && !reasonOnCard ? staff?.familyWords : null;
    final staffCategory = teacherApology ? excuseCategoryLabel(l10n, staff?.category) : null;
    final position = staff?.apologyOrdinal != null && staff?.apologyAllowance != null
        ? l10n.cardLessonNumberOf(staff!.apologyOrdinal!, staff.apologyAllowance!)
        : null;
    // PD-70: the request this card announced, where it stands now, and -- for supervision -- the means to answer it.
    final requestCard = card.kind == 'lesson_apology_requested' && lessonId != null;
    final request = requestCard ? ref.watch(apologyRequestProvider(lessonId)).value : null;
    final requestStatus = switch (request?.status) {
      ApologyRequestStatus.pending => l10n.apologyRequestStatusPending,
      ApologyRequestStatus.approved => l10n.apologyRequestStatusApproved,
      ApologyRequestStatus.rejected => l10n.apologyRequestStatusRejected,
      null => null,
    };
    // After approval the lesson is an apology: made up (the line below) or, past the allowance, counted.
    final madeUpFlag = card.payload['madeUp'];
    final excusedCard = card.kind == 'lesson_apology' || (card.kind == 'lesson_ruling' && card.text('decision') == 'excused');
    final makeupLine = card.flag('makeupOwed') || (excusedCard && madeUpFlag == true);
    final countedLine = excusedCard && madeUpFlag == false;
    final rating = card.integer('rating');
    // CHATSCHED-002: a card is history; under it, where the lesson stands now when that
    // is no longer what the card says. The time it showed: the make-up's, else the lesson's.
    final conversation = conversationId;
    final timed = conversation != null && lessonId != null && _timedCards.contains(card.kind);
    final now = timed
        ? _nowFootnote(context, l10n, makeupCard ? card.time('startsAt') : starts,
            ref.watch(lessonNowProvider(conversation)).value?[lessonId])
        : null;
    // PD-31: a moved lesson reads "previous -> new", both in the reader's own clock.
    final previous = card.kind == 'lesson_moved' ? card.time('previousStartsAt') : null;
    final movedBy = card.kind == 'lesson_moved'
        ? switch (card.text('movedBy')) {
            'family' => l10n.cardMovedByFamily,
            'teacher' => l10n.cardMovedByTeacher,
            'staff' => l10n.cardMovedByStaff,
            _ => null,
          }
        : null;

    final action = switch (card.text('action')) {
      'substitute_teacher' => l10n.cardMakeupActionSubstitute,
      'family_credit' => l10n.cardMakeupActionCredit,
      'package_extension' => l10n.cardMakeupActionExtension,
      'waived' => l10n.cardMakeupActionWaived,
      _ => null,
    };
    // A requested change lists the asked-for times in the reader's own clock.
    final weekly = <String>[
      for (final raw in (card.payload['slots'] as List?) ?? const [])
        if (raw is Map && raw['nextStartsAt'] is String && DateTime.tryParse(raw['nextStartsAt'] as String) != null)
          l10n.cardEveryWeek(weeklyLabel(context, AppClock.view(DateTime.parse(raw['nextStartsAt'] as String)))),
    ];
    // Dates the server sends as calendar days (YYYY-MM-DD), shown in the reader's format.
    String? day(String key) {
      final raw = card.text(key);
      final parsed = raw == null ? null : DateTime.tryParse(raw);
      return parsed == null ? null : MaterialLocalizations.of(context).formatMediumDate(parsed);
    }
    // PD-29: the report's practice this week -- ayah ranges (named from the surah list)
    // and library items. The list is fetched only for a card that carries practice.
    final practiceRaw = [for (final p in (card.payload['practice'] as List?) ?? const []) if (p is Map) p];
    final surahs = practiceRaw.isEmpty ? null : ref.watch(surahsProvider).value;
    final arabic = Localizations.localeOf(context).languageCode == 'ar';
    final practice = <String>[
      for (final p in practiceRaw)
        if (p['kind'] == 'item' && p['title'] is String)
          p['title'] as String
        else if (p['surah'] is num)
          () {
            final n = (p['surah'] as num).toInt();
            final s = surahs?.where((x) => x.number == n).firstOrNull;
            final name = s == null ? '$n' : s.name(arabic);
            final whole = s != null && p['ayahFrom'] == 1 && p['ayahTo'] == s.ayahCount;
            return whole ? l10n.materialsWholeSurah(name) : l10n.materialsAyahRange(name, '${p['ayahFrom']}', '${p['ayahTo']}');
          }(),
    ];
    // PD-79: a merged ("حصة مدموجة: الحصة 5 و6 من 20") or extended ("مدة الحصة: 60 دقيقة بدل 30") lesson says so at the top of its
    // report. The server writes the words in both languages; an older build ignores the field and still shows the card's text.
    final lengthLabel = switch (card.payload['lengthMarker']) {
      final Map m => m[l10n.localeName.startsWith('ar') ? 'labelAr' : 'labelEn'] as String?,
      _ => null,
    };
    final rows = <(String, String)>[
      if (lengthLabel != null && lengthLabel.isNotEmpty) ('', lengthLabel),
      if (makeupStarts != null) (l10n.cardMakeupLesson, _dayWhen(context, makeupStarts)),
      if (missedStarts != null) (l10n.cardMakeupInsteadOf, _dayWhen(context, missedStarts)),
      if (previous != null && starts != null)
        ('', l10n.changeTimeSummary(lessonWhen(context, previous), lessonWhen(context, starts))),
      ?action == null ? null : (l10n.cardMakeupResolvedTitle, action),
      if (card.kind == 'learner_transferred' && card.text('teacherName') != null)
        ('', l10n.cardTransferredBody(card.text('teacherName')!)),
      if (card.kind == 'learner_handover' && card.text('fromTeacherName') != null)
        (l10n.cardHandoverFrom, card.text('fromTeacherName')!),
      if (card.kind == 'learner_handover' && card.text('handoverNote') != null)
        (l10n.cardHandoverNote, card.text('handoverNote')!),
      if (card.kind == 'learner_suspended' && day('returnOn') != null) ('', l10n.cardPausedUntil(day('returnOn')!)),
      if (card.kind == 'learner_return_soon' && day('returnOn') != null) ('', l10n.cardReturnOn(day('returnOn')!)),
      // PD-30 D-3: the group card -- nothing financial, the teacher reads it.
      if (card.kind == 'lessons_paused') ('', l10n.cardLessonsPausedBody),
      if (card.kind == 'subscription_locked') ...[
        if (lockReasons.contains('balance')) ('', l10n.subscriptionLessonsUsedUp),
        if (lockReasons.contains('overdue') && day('overdueSince') != null)
          ('', l10n.subscriptionOverdueSince(card.text('instalmentLabel') ?? '', day('overdueSince')!)),
        ('', l10n.cardSubscriptionLockedHint),
      ],
      for (final w in weekly) ('', w),
      ?corrected == null ? null : (l10n.cardCorrectedNow, corrected),
      if (card.integer('lessonNumber') case final n?)
        (l10n.cardLessonNumber, switch (card.integer('lessonTotal')) {
          final total? => l10n.cardLessonNumberOf(n, total),
          null => '$n',
        }),
      if ([...topics, ?card.text('covered')] case final c when c.isNotEmpty) (l10n.cardCovered, c.join('، ')),
      ?level == null ? null : (l10n.cardPerformance, level),
      if (tasks.isNotEmpty) (l10n.cardNextLesson, tasks.join('، ')),
      if (card.text('homework') case final v?) (l10n.cardHomework, v),
      if (practice.isNotEmpty) (l10n.materialsTabPractice, practice.join('، ')),
      ?category == null ? null : (l10n.cardReason, category),
      if (card.text('reason') case final v?) (l10n.cardReason, v),
      ?staffCategory == null ? null : (l10n.cardStaffReason, staffCategory),
      ?familyWords == null ? null : (l10n.cardFamilyDetails, familyWords),
      if (staffNote != null)
        (categoryCode != null || staffCategory != null ? l10n.cardStaffNote : l10n.cardStaffReason, staffNote),
      if (card.text('note') case final v?) (l10n.cardNote, v),
      ?position == null ? null : (l10n.cardApologyPositionLabel, position),
      ?requestStatus == null ? null : (l10n.apologyRequestStatusLabel, requestStatus),
    ];

    return Semantics(
      container: true,
      label: title,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              Icon(icon, size: 20, color: foreground),
              const SizedBox(width: Spacing.spacing2),
              Flexible(
                child: Text(
                  title,
                  style: theme.textTheme.titleSmall?.copyWith(
                    color: foreground,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          if (learner != null || starts != null)
            Padding(
              padding: const EdgeInsets.only(top: Spacing.spacing1),
              child: Text(
                [
                  ?learner,
                  if (starts != null)
                    '${MaterialLocalizations.of(context).formatMediumDate(starts)} · '
                        '${formatClockTime(context, TimeOfDay.fromDateTime(starts))}',
                ].join(' — '),
                style: theme.textTheme.labelMedium?.copyWith(color: muted),
              ),
            ),
          for (final (label, value) in rows)
            Padding(
              padding: const EdgeInsets.only(top: Spacing.spacing2),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (label.isNotEmpty) Text(label, style: theme.textTheme.labelSmall?.copyWith(color: muted)),
                  ContentText(value, style: theme.textTheme.bodyMedium?.copyWith(color: foreground)),
                ],
              ),
            ),
          if (rating != null && rating >= 1 && rating <= 5)
            Padding(
              padding: const EdgeInsets.only(top: Spacing.spacing2),
              child: Semantics(
                label: '${l10n.cardRating}: $rating/5',
                excludeSemantics: true,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    for (var i = 1; i <= 5; i++)
                      Icon(i <= rating ? Icons.star : Icons.star_border, size: 18, color: foreground),
                  ],
                ),
              ),
            ),
          // PD-55 PR-5: the child's rewards in this lesson -- shown only when there are any.
          if (card.kind == 'lesson_report' && lessonId != null) LessonRewardsRow(lessonId: lessonId, color: foreground),
          if (card.kind == 'lesson_late_apology' || card.kind == 'schedule_change_requested' ||
              (requestCard && (request == null || request.status == ApologyRequestStatus.pending)))
            _Footnote(text: l10n.cardUnderReview, color: muted),
          if (request != null && request.canDecide && lessonId != null)
            _ApologyRequestActions(request: request, lessonId: lessonId, foreground: foreground),
          if (movedBy != null) _Footnote(text: movedBy, color: muted),
          ?now == null ? null : _Footnote(key: const ValueKey('lesson-now'), text: now, color: muted),
          // Owed until booked: every read of the card carries its live make-up (makeupStartsAt).
          if (makeupLine && makeupStarts == null) _Footnote(text: l10n.cardMakeupOwed, color: muted),
          // The apology was past the month's allowance: the lesson counts and is not made up -- say so, never leave it blank.
          if (countedLine) _Footnote(text: l10n.cardCountedNoMakeup, color: muted),
          if (card.flag('corrected'))
            _Footnote(text: l10n.cardReportCorrected, color: muted),
          if (editable)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton.icon(
                key: ValueKey('report-edit-$lessonId'),
                style: TextButton.styleFrom(foregroundColor: foreground, padding: EdgeInsets.zero),
                onPressed: () async {
                  final saved = await showEditReportSheet(context, lessonId);
                  if (saved && context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(l10n.reportUpdated)));
                  }
                },
                icon: const Icon(Icons.edit_outlined, size: 16),
                label: Text(l10n.reportEdit),
              ),
            ),
          // PD-15, management app: the full lesson record (web LessonRecordDialog). The server decides each action.
          if (lessonId != null && _recordCardKinds.contains(card.kind) && ref.watch(lessonRecordOfferedProvider))
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton.icon(
                key: ValueKey('lesson-record-$lessonId'),
                style: TextButton.styleFrom(foregroundColor: foreground, padding: EdgeInsets.zero),
                onPressed: () => showLessonRecordSheet(context, lessonId),
                icon: const Icon(Icons.fact_check_outlined, size: 16),
                label: Text(l10n.lrOpen),
              ),
            ),
        ],
      ),
    );
  }
}

class _Footnote extends StatelessWidget {
  const _Footnote({super.key, required this.text, required this.color});

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: Spacing.spacing2),
      child: Text(
        text,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(color: color, fontStyle: FontStyle.italic),
      ),
    );
  }
}

/// PD-70: supervision's two answers to an apology request, on the request's own card. The server decides who may (`canDecide`
/// is true only for the child's supervisor, the Teachers department and the super admin) and decides again on submit. When
/// approving would make this the apology that counts, the card says so before the button is pressed.
class _ApologyRequestActions extends ConsumerStatefulWidget {
  const _ApologyRequestActions({required this.request, required this.lessonId, required this.foreground});

  final ApologyRequestView request;
  final String lessonId;
  final Color foreground;

  @override
  ConsumerState<_ApologyRequestActions> createState() => _ApologyRequestActionsState();
}

class _ApologyRequestActionsState extends ConsumerState<_ApologyRequestActions> {
  bool _busy = false;

  Future<void> _decide(bool approve) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    try {
      await ref.read(lessonRepositoryProvider).decideApologyRequest(widget.request.id, approve: approve);
      ref.invalidate(apologyRequestProvider(widget.lessonId));
      ref.invalidate(lessonStaffDetailsProvider(widget.lessonId));
      messenger.showSnackBar(SnackBar(content: Text(approve ? l10n.apologyRequestApproved : l10n.apologyRequestRejected)));
    } catch (_) {
      messenger.showSnackBar(SnackBar(content: Text(l10n.ticketFailed)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final warning = widget.request.warning;
    return Padding(
      padding: const EdgeInsets.only(top: Spacing.spacing2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (warning != null && warning.willCount)
            Container(
              key: const ValueKey('apology-request-approve-warning'),
              padding: const EdgeInsets.all(Spacing.spacing2),
              margin: const EdgeInsets.only(bottom: Spacing.spacing2),
              decoration: BoxDecoration(color: theme.colorScheme.errorContainer, borderRadius: BorderRadius.circular(8)),
              child: Text(
                l10n.apologyRequestApproveWarning('${warning.ordinal}', '${warning.allowance}'),
                style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onErrorContainer),
              ),
            ),
          Wrap(
            spacing: Spacing.spacing2,
            children: [
              FilledButton(
                key: const ValueKey('apology-request-approve'),
                onPressed: _busy ? null : () => _decide(true),
                child: Text(l10n.apologyRequestApprove),
              ),
              OutlinedButton(
                key: const ValueKey('apology-request-reject'),
                style: OutlinedButton.styleFrom(foregroundColor: widget.foreground),
                onPressed: _busy ? null : () => _decide(false),
                child: Text(l10n.apologyRequestReject),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
