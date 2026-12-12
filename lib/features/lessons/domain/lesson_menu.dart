import '../../../shared/models/lesson.dart';

/// What the "+" menu's Lesson section shows in one chat (owner 2026-10-24; narrowed 2026-12-12).
///
/// The server offers every ticket the clock allows -- an apology for each of a child's
/// lessons in the next two weeks, a report for each lesson still open, a make-up for
/// each lesson still owed one. Listing them all made the section a column of
/// "I can't teach this lesson" / "Apologise for the lesson" for every date, so the menu
/// shows THE relevant lesson here:
///
/// * teacher: a lesson that started (in progress or ended) and has no report gets
///   "Write lesson report" -- the most recent one when several are owed; the rest are
///   counted in [otherUnreported] and reached from the Schedule. Otherwise "I can't
///   teach this lesson";
/// * parent: "Apologise for the lesson", and one "Book the make-up lesson" per child (the
///   oldest lesson still owed one);
/// * ONE apology entry in all (owner 2026-12-12): for the next upcoming lesson of THIS chat,
///   whichever of its children it belongs to. Every other lesson's apology is simply not
///   offered here -- not even behind "Other lessons", which holds make-ups only;
/// * "Change lesson time" is not in this menu at all (it stays on the child's Schedule).
///
/// A late apology passes through as offered. This decides what is drawn, never what is
/// allowed -- the server decides each ticket again on submit.
class LessonMenu {
  const LessonMenu({this.tickets = const [], this.otherUnreported = 0, this.more = const []});

  final List<LessonTicket> tickets;

  /// Lessons still owed a report beyond the one offered, across the children here.
  final int otherUnreported;

  /// The owed make-ups not shown in [tickets], soonest first. Make-ups only: no apology is ever here.
  final List<LessonTicket> more;
}

/// The kinds narrowed to one per child, and which end of the dates is "the" one.
const _oneEach = {
  LessonTicketKind.report: _Pick.latest,
  LessonTicketKind.bookMakeup: _Pick.earliest,
};

enum _Pick { earliest, latest }

LessonMenu lessonMenu(List<LessonTicket> offered) {
  // The same lesson offered twice is one entry (a make-up ticket names its lesson).
  // "Change lesson time" is not a composer entry (owner 2026-12-12): it is dropped here.
  final seen = <String>{};
  final unique = [
    for (final t in offered)
      if (t.kind != LessonTicketKind.changeLessonTime && (t.lessonId == null || seen.add('${t.kind.name}:${t.lessonId}'))) t,
  ];

  final byChild = <(LessonTicketKind, String), List<LessonTicket>>{};
  for (final t in unique) {
    if (_oneEach.containsKey(t.kind)) (byChild[(t.kind, t.learnerId)] ??= []).add(t);
  }
  int byStart(LessonTicket a, LessonTicket b) => (a.startsAt ?? DateTime(0)).compareTo(b.startsAt ?? DateTime(0));

  final keep = <LessonTicket>{};
  for (final MapEntry(key: (kind, _), value: group) in byChild.entries) {
    group.sort(byStart);
    keep.add(_oneEach[kind] == _Pick.latest ? group.last : group.first);
  }
  // A child still owed a report is asked for it, not offered "I can't teach".
  final reported = {for (final t in keep) if (t.kind == LessonTicketKind.report) t.learnerId};

  // ONE apology entry for this chat: the earliest upcoming lesson among those that may be apologised for here.
  final apologies = [
    for (final t in unique)
      if (t.kind == LessonTicketKind.apology || (t.kind == LessonTicketKind.teacherApology && !reported.contains(t.learnerId))) t,
  ]..sort(byStart);
  final apology = apologies.isEmpty ? null : apologies.first;

  bool shown(LessonTicket t) => switch (t.kind) {
        LessonTicketKind.apology || LessonTicketKind.teacherApology => identical(t, apology),
        LessonTicketKind.report || LessonTicketKind.bookMakeup => keep.contains(t),
        // PD-15: an absence is reached from inside its lesson's report entry; a teacher
        // is offered one only together with that report.
        LessonTicketKind.absence => !byChild.containsKey((LessonTicketKind.report, t.learnerId)),
        _ => true,
      };

  return LessonMenu(
    tickets: [for (final t in unique) if (shown(t)) t],
    otherUnreported: unique.where((t) => t.kind == LessonTicketKind.report).length -
        keep.where((t) => t.kind == LessonTicketKind.report).length,
    more: [
      for (final t in unique)
        if (t.kind == LessonTicketKind.bookMakeup && !keep.contains(t)) t,
    ]..sort(byStart),
  );
}
