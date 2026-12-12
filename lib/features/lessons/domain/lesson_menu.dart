import '../../../shared/models/lesson.dart';

/// What the "+" menu's Lesson section shows in one chat (owner 2026-10-24; final rules 2026-12-13).
///
/// The server offers every ticket the clock allows -- an apology for each of a child's
/// lessons in the next two weeks, a report for each lesson still open. Listing them all
/// made the section a column of "I can't teach this lesson" / "Apologise for the lesson"
/// for every date, so the menu shows THE relevant lesson here:
///
/// * teacher: a lesson that started (in progress or ended) and has no report gets
///   "Write lesson report" -- the most recent one when several are owed; the rest are
///   counted in [otherUnreported] and reached from the Schedule. Otherwise "I can't
///   teach this lesson";
/// * ONE apology entry per group chat, whoever asks (parent or teacher). It stands for the chat's next upcoming
///   lesson; [apologyChoices] is each child's own next lesson, so that a group of several children opens a student
///   picker (one student, one request) and a group of one child opens straight in. Every later lesson's apology is
///   simply not offered;
/// * no "Change lesson time" and no make-up booking: a parent or a teacher does neither from the app (the supervisor,
///   the manager and staff do, in the Admin Web), so those tickets never reach this menu -- see
///   [LessonTicketKind.parse] -- and there is no "Other lessons" entry to hold them.
///
/// A late apology passes through as offered. This decides what is drawn, never what is
/// allowed -- the server decides each ticket again on submit.
class LessonMenu {
  const LessonMenu({this.tickets = const [], this.otherUnreported = 0, this.apologyChoices = const []});

  final List<LessonTicket> tickets;

  /// Lessons still owed a report beyond the one offered, across the children here.
  final int otherUnreported;

  /// Each child's own next apology (or "I can't teach") ticket, soonest first -- the picker's rows. The first of them
  /// is the one in [tickets]. One element: the group has one child with a lesson to apologise for.
  final List<LessonTicket> apologyChoices;
}

LessonMenu lessonMenu(List<LessonTicket> offered) {
  // The same lesson offered twice is one entry.
  final seen = <String>{};
  final unique = [
    for (final t in offered)
      if (t.lessonId == null || seen.add('${t.kind.name}:${t.lessonId}')) t,
  ];

  int byStart(LessonTicket a, LessonTicket b) => (a.startsAt ?? DateTime(0)).compareTo(b.startsAt ?? DateTime(0));

  // The most recent report still owed, per child.
  final reports = <String, LessonTicket>{};
  for (final t in unique.where((t) => t.kind == LessonTicketKind.report)) {
    final seenOne = reports[t.learnerId];
    if (seenOne == null || byStart(t, seenOne) > 0) reports[t.learnerId] = t;
  }
  final keptReports = reports.values.toSet();

  // A child still owed a report is asked for it, not offered "I can't teach".
  // One apology per CHILD: its next lesson -- the rows of the student picker.
  final nextPerChild = <String, LessonTicket>{};
  for (final t in [...unique]..sort(byStart)) {
    final isApology =
        t.kind == LessonTicketKind.apology || (t.kind == LessonTicketKind.teacherApology && !reports.containsKey(t.learnerId));
    if (isApology) nextPerChild.putIfAbsent(t.learnerId, () => t);
  }
  final choices = nextPerChild.values.toList()..sort(byStart);
  final entry = choices.isEmpty ? null : choices.first;

  bool shown(LessonTicket t) => switch (t.kind) {
        LessonTicketKind.apology || LessonTicketKind.teacherApology => identical(t, entry),
        LessonTicketKind.report => keptReports.contains(t),
        // PD-15: an absence is reached from inside its lesson's report entry; a teacher
        // is offered one only together with that report.
        LessonTicketKind.absence => !reports.containsKey(t.learnerId),
        LessonTicketKind.lateApology => true,
      };

  return LessonMenu(
    tickets: [for (final t in unique) if (shown(t)) t],
    otherUnreported: unique.where((t) => t.kind == LessonTicketKind.report).length - keptReports.length,
    apologyChoices: choices,
  );
}
