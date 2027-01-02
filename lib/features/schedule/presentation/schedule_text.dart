import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../domain/calendar_models.dart';
import '../domain/lesson_style.dart';

/// The schedule's words, in the academy's own terms (`copy.ts`), in both languages through [L10n].
///
/// A name in a sentence is always an isolated run (a bidi mark pair), so an Arabic name inside an English line (and the
/// other way round) never reorders the words around it.
class ScheduleText {
  ScheduleText(this.l10n, this.locale);

  factory ScheduleText.of(BuildContext context) => ScheduleText(L10n.of(context), Localizations.localeOf(context).toLanguageTag());

  final L10n l10n;
  final String locale;

  bool get isArabic => locale.startsWith('ar');

  String joinList(Iterable<String> parts) => parts.join(isArabic ? '، ' : ', ');

  /// A name kept whole inside a sentence.
  static String isolate(String s) => '\u2068$s\u2069';

  String category(ScheduleCategory c) => switch (c) {
    ScheduleCategory.fullShift => l10n.mgsCategoryFullShift,
    ScheduleCategory.partShift => l10n.mgsCategoryPartShift,
    ScheduleCategory.hourly => l10n.mgsCategoryHourly,
    ScheduleCategory.unset => l10n.mgsCategoryUnset,
  };

  String group(ScheduleCategory c) => switch (c) {
    ScheduleCategory.fullShift => l10n.mgsGroupFullShift,
    ScheduleCategory.partShift => l10n.mgsGroupPartShift,
    ScheduleCategory.hourly => l10n.mgsGroupHourly,
    ScheduleCategory.unset => l10n.mgsGroupUnset,
  };

  String status(CalendarStatus s) => switch (s) {
    CalendarStatus.active => l10n.mgsStatusActive,
    CalendarStatus.trial => l10n.mgsStatusTrial,
    CalendarStatus.paused => l10n.mgsStatusPaused,
    CalendarStatus.moved => l10n.mgsStatusMoved,
  };

  String kind(LessonKind k) => switch (k) {
    LessonKind.regular => l10n.mgsKindRegular,
    LessonKind.makeup => l10n.mgsKindMakeup,
    LessonKind.trial => l10n.mgsKindTrial,
    LessonKind.group => l10n.mgsKindGroup,
  };

  String outcome(String code) => switch (code) {
    'held' => l10n.mgsOutcomeHeld,
    'student_apology' => l10n.mgsOutcomeStudentApology,
    'teacher_apology' => l10n.mgsOutcomeTeacherApology,
    'student_no_show' => l10n.mgsOutcomeStudentNoShow,
    'teacher_no_show' => l10n.mgsOutcomeTeacherNoShow,
    'admin_cancelled' => l10n.mgsOutcomeAdminCancelled,
    'rescheduled' => l10n.mgsOutcomeRescheduled,
    'suspended' => l10n.mgsOutcomeSuspended,
    _ => code,
  };

  /// What a block says it is: the outcome for a lesson nobody teaches, else its calendar status.
  String statusOf(CalendarLesson l) => notTaught(l) ? outcome(l.outcome!) : status(l.status);

  String weekday(int iso) => switch (iso) {
    6 => l10n.mgsWeekdayD6,
    7 => l10n.mgsWeekdayD7,
    1 => l10n.mgsWeekdayD1,
    2 => l10n.mgsWeekdayD2,
    3 => l10n.mgsWeekdayD3,
    4 => l10n.mgsWeekdayD4,
    _ => l10n.mgsWeekdayD5,
  };

  String weekdayShort(int iso) => switch (iso) {
    6 => l10n.mgsWeekdayShortD6,
    7 => l10n.mgsWeekdayShortD7,
    1 => l10n.mgsWeekdayShortD1,
    2 => l10n.mgsWeekdayShortD2,
    3 => l10n.mgsWeekdayShortD3,
    4 => l10n.mgsWeekdayShortD4,
    _ => l10n.mgsWeekdayShortD5,
  };

  String zoneName(String zone) => switch (zone) {
    'Africa/Cairo' => l10n.mgsZoneCairo,
    'Asia/Dubai' => l10n.mgsZoneDubai,
    'Asia/Riyadh' => l10n.mgsZoneRiyadh,
    'Asia/Qatar' => l10n.mgsZoneQatar,
    'Europe/London' => l10n.mgsZoneLondon,
    'America/New_York' => l10n.mgsZoneNewYork,
    'America/Chicago' => l10n.mgsZoneChicago,
    'America/Los_Angeles' => l10n.mgsZoneLosAngeles,
    _ => zone,
  };

  // Building a DateFormat parses its pattern; a board labels hundreds of lessons on every build, so each format is made
  // once per locale and pattern (the largest single cost of a rebuild before this cache existed).
  static final Map<String, DateFormat> _formats = {};
  static final Map<String, String> _clocks = {};

  DateFormat _format(String key, DateFormat Function() make) => _formats.putIfAbsent('$locale|$key', make);

  /// A calendar day ("2026-10-26") as words. A day, not an instant: no zone can move it.
  String dayLabel(String day, String pattern) {
    final d = DateTime.utc(int.parse(day.substring(0, 4)), int.parse(day.substring(5, 7)), int.parse(day.substring(8, 10)), 12);
    return _format('d:$pattern', () => DateFormat(pattern, locale)).format(d);
  }

  /// "1:00 PM": a minute of a day on a 12-hour clock (owner, 2026-12-12: every time in the app is 12-hour).
  String clock(int minute) {
    final m = ((minute % 1440) + 1440) % 1440;
    return _clocks.putIfAbsent('$locale|$m', () => _format('jm', () => DateFormat.jm(locale)).format(DateTime(2000, 1, 1, m ~/ 60, m % 60)).replaceAll('\u202F', ' '));
  }

  /// "1:30": the clock without its AM / PM, for a column's head.
  String clockBare(int minute) => clock(minute).replaceAll(_trailingWord, '');

  static final _trailingWord = RegExp(r'[\s\u202f\u00a0]+\S+$');

  /// "1 PM" on the hour.
  String hourLabel(int hour) => _clocks.putIfAbsent('$locale|h${hour % 24}', () => _format('j', () => DateFormat.j(locale)).format(DateTime(2000, 1, 1, hour % 24)).replaceAll('\u202F', ' '));

  /// A lesson's start or end on the academy's (Cairo) clock.
  String cairoClock(String iso) => clock(CairoStamp.of(iso).minute);

  String lessonTime(CalendarLesson l) => '${cairoClock(l.startsAt)} – ${cairoClock(l.endsAt)}';

  String studentsCount(int n) => l10n.mgsStudentsCount(n);

  String lessonsCount(int n) => l10n.mgsLessonsCount(n);

  /// The label of a group's block: "فقه، 6 طلاب" (the name, then the count).
  String groupLabel(CalendarLesson l) => joinList([l.groupName ?? l10n.mgsGroupLesson, studentsCount(l.studentCount ?? 0)]);

  String name(CalendarLesson l) {
    if (l.anonymous) return l10n.mgsBooked;
    if (l.isGroup) return groupLabel(l);
    final base = l.learnerName ?? l.prospectName ?? l10n.mgsBooked;
    // PD-97: a student with added subjects shows the subject beside the name.
    return l.subjectName == null ? base : '$base · ${l.subjectName}';
  }

  /// The name a narrow block has room for: the first name ("Abd al-", "Abu" keep the word after them).
  static String shortName(String name) {
    final parts = name.trim().split(RegExp(r'\s+'));
    if (parts.length < 2) return name;
    final joined = RegExp(r'^(عبد|عبدال|أبو|ابو|abd|abu|el|al)$', caseSensitive: false).hasMatch(parts.first) ? 2 : 1;
    return parts.take(joined).join(' ');
  }

  /// "Back 22 Dec": on a paused lesson, the day the student returns (null when there is none or the viewer may not know).
  String? backLabel(CalendarLesson l) {
    if (l.anonymous || l.status != CalendarStatus.paused || l.pause?.returnOn == null) return null;
    return l10n.mgsBackOn(dayLabel(l.pause!.returnOn!, 'd MMM'));
  }

  /// What a lesson block says to a screen reader: who, when, its state.
  String lessonLabel(CalendarLesson l, {bool miss = false, bool clash = false, bool uncovered = false}) {
    final parts = <String>[name(l), lessonTime(l), statusOf(l)];
    if (l.isGroup) parts.add(l10n.mgsGroupLesson);
    if (l.kind == LessonKind.makeup) parts.add(l10n.mgsKindMakeup);
    if (!l.anonymous && l.suspendedForPayment) parts.add(l10n.mgsPaymentHold);
    final back = backLabel(l);
    if (back != null) parts.add(back);
    if (!l.anonymous && l.returning) parts.add(l10n.mgsReturning);
    if (l.outsideShift) parts.add(l10n.mgsOutsideMark);
    if (clash) parts.add(l10n.mgsClash);
    if (clash && !l.anonymous && l.studentClash) parts.add(l10n.mgsStudentClash);
    if (uncovered) parts.add(l10n.mgsNeedsSubstitute);
    if (miss) parts.add(l10n.mgsOtherBooking);
    return joinList(parts);
  }

  /// Minutes as hours with one decimal: 90 -> "1.5".
  String hours(int minutes) => _numbers.putIfAbsent('$locale|h', () => NumberFormat('#.#', locale)).format(minutes / 60);

  static final Map<String, NumberFormat> _numbers = {};

  String hoursUnit(int minutes) => l10n.mgsHours(hours(minutes));

  String percent(double? ratio) => ratio == null ? '—' : _numbers.putIfAbsent('$locale|p', () => NumberFormat.percentPattern(locale)).format(ratio);
}
