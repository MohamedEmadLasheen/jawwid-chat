/// The day board's arithmetic (web `boardModel.ts`), kept out of the widgets so every rule is unit-tested.
///
/// The board is one academy day (Cairo midnight to midnight) as 48 half-hour columns. A position is a minute of that
/// day, so a lesson at 5:15 PM for 40 minutes sits exactly there, not snapped to a column.
library;

import 'calendar_models.dart';
import 'lesson_style.dart';

const dayMinutes = 1440;
const slotMinutes = 30;
const slotCount = dayMinutes ~/ slotMinutes;

/// `[from, to)` in minutes of the academy day.
typedef Span = (int, int);

/// The order the board's groups read in.
const groupOrder = <ScheduleCategory>[ScheduleCategory.fullShift, ScheduleCategory.partShift, ScheduleCategory.hourly, ScheduleCategory.unset];

List<Span> mergeSpans(Iterable<Span> spans) {
  final sorted = spans.where((s) => s.$2 > s.$1).toList()..sort((x, y) => x.$1.compareTo(y.$1));
  final out = <Span>[];
  for (final s in sorted) {
    if (out.isNotEmpty && s.$1 <= out.last.$2) {
      final last = out.removeLast();
      out.add((last.$1, s.$2 > last.$2 ? s.$2 : last.$2));
    } else {
      out.add(s);
    }
  }
  return out;
}

/// What is left of [base] when [cut] is taken out of it.
List<Span> subtractSpans(List<Span> base, List<Span> cut) {
  final holes = mergeSpans(cut);
  final out = <Span>[];
  for (final b in mergeSpans(base)) {
    var from = b.$1;
    for (final h in holes) {
      if (h.$2 <= from || h.$1 >= b.$2) continue;
      if (h.$1 > from) out.add((from, h.$1));
      if (h.$2 > from) from = h.$2;
    }
    if (from < b.$2) out.add((from, b.$2));
  }
  return out;
}

/// Server intervals as minutes of [day], merged.
List<Span> spansOf(List<CalendarInterval>? list, String day) =>
    mergeSpans([for (final i in list ?? const <CalendarInterval>[]) (CairoStamp.minuteOn(i.from, day), CairoStamp.minuteOn(i.to, day))]);

/// A lesson as minutes of [day] (a lesson that straddles midnight is cut to the day).
Span lessonSpan(CalendarLesson l, String day) => (CairoStamp.minuteOn(l.startsAt, day), CairoStamp.minuteOn(l.endsAt, day));

const List<Span> _wholeDay = [(0, dayMinutes)];

/// Free time, the red (owner, 2026-12-19):
///   hourly       the whole day, less what is booked, paused or on leave
///   full / part  the shift (the work pattern's windows), less the same -- the server's own `empty`
///   unset        none: with no working hours there is nothing to call free
List<Span> freeSpans(ScheduleCategory category, CalendarDay? intervals, List<CalendarLesson> lessons, String day) {
  if (category == ScheduleCategory.unset) return const [];
  if (category != ScheduleCategory.hourly) return spansOf(intervals?.empty, day);
  final taken = <Span>[
    for (final l in lessons)
      if (l.status != CalendarStatus.moved) lessonSpan(l, day),
    ...spansOf(intervals?.leave, day),
  ];
  return subtractSpans(_wholeDay, taken);
}

/// The grey: time outside working hours. Hourly teachers have none (their whole day is bookable).
List<Span> outsideSpans(ScheduleCategory category, CalendarDay? intervals, String day) {
  if (category == ScheduleCategory.hourly) return const [];
  if (category == ScheduleCategory.unset) return subtractSpans(_wholeDay, spansOf(intervals?.work, day));
  return subtractSpans(_wholeDay, spansOf(intervals?.shift, day));
}

class TeacherGroup {
  const TeacherGroup(this.category, this.teachers);
  final ScheduleCategory category;
  final List<CalendarTeacher> teachers;
}

/// Teachers grouped full-time, part-time, hourly, unset (by name inside a group); [hideEmpty] drops those with no lesson.
List<TeacherGroup> groupTeachers(List<CalendarTeacher> teachers, List<CalendarLesson> lessons, bool hideEmpty) {
  final busy = <String>{
    for (final l in lessons)
      if (l.status != CalendarStatus.moved) l.teacherId,
  };
  return [
    for (final c in groupOrder)
      if (teachers.any((t) => t.category == c && (!hideEmpty || busy.contains(t.id))))
        TeacherGroup(c, [
          for (final t in teachers)
            if (t.category == c && (!hideEmpty || busy.contains(t.id))) t,
        ]..sort((a, b) => a.name.compareTo(b.name))),
  ];
}

/// The lessons that hold each half-hour column (an overlapping lesson counts in every column it touches).
List<List<CalendarLesson>> slotLessons(List<CalendarLesson> lessons, String day) {
  final out = List.generate(slotCount, (_) => <CalendarLesson>[]);
  for (final l in lessons) {
    if (!isLive(l)) continue;
    final (a, b) = lessonSpan(l, day);
    if (b <= a) continue;
    for (var i = a ~/ slotMinutes; i * slotMinutes < b && i < slotCount; i++) {
      out[i].add(l);
    }
  }
  return out;
}

/// Minutes of the academy day -> a clock minute on a display zone's wall (0..1439).
int displayMinute(int academyMinute, int shift) => (((academyMinute + shift) % dayMinutes) + dayMinutes) % dayMinutes;

class Lane {
  const Lane(this.lane, this.of);
  final int lane;
  final int of;
}

/// Sub-lanes inside one teacher-day: lessons that overlap share the row's height (two clashing lessons sit in
/// half-height lanes); every other lesson keeps the full height.
Map<String, Lane> laneMap(List<CalendarLesson> lessons) {
  final sorted = [...lessons]..sort((a, b) => a.startsAt != b.startsAt ? a.startsAt.compareTo(b.startsAt) : a.endsAt.compareTo(b.endsAt));
  final out = <String, Lane>{};
  var cluster = <(String, int)>[];
  var ends = <String>[];
  var clusterEnd = '';
  void close() {
    final of = ends.isEmpty ? 1 : ends.length;
    for (final c in cluster) {
      out[c.$1] = Lane(c.$2, of);
    }
    cluster = [];
    ends = [];
  }

  for (final l in sorted) {
    if (cluster.isNotEmpty && l.startsAt.compareTo(clusterEnd) >= 0) close();
    var lane = ends.indexWhere((e) => e.compareTo(l.startsAt) <= 0);
    if (lane == -1) {
      lane = ends.length;
      ends.add(l.endsAt);
    } else {
      ends[lane] = l.endsAt;
    }
    cluster.add((l.id, lane));
    if (cluster.length == 1 || l.endsAt.compareTo(clusterEnd) > 0) clusterEnd = l.endsAt;
  }
  close();
  return out;
}

/// The phone week's lanes: lessons that overlap stack inside the day's row (greedy, by start).
Map<String, int> layLanes(List<CalendarLesson> list) {
  final ends = <String>[];
  final out = <String, int>{};
  for (final l in list) {
    var lane = ends.indexWhere((e) => e.compareTo(l.startsAt) <= 0);
    if (lane == -1) {
      lane = ends.length;
      ends.add(l.endsAt);
    } else {
      ends[lane] = l.endsAt;
    }
    out[l.id] = lane;
  }
  return out;
}

/// The hours shown on the phone week: the earliest working hour (or lesson) to the latest end plus 30 minutes.
({int lo, int hi}) hourRange(List<CalendarDay> days, List<CalendarLesson> lessons) {
  var lo = 1 << 30;
  var hi = -1;
  void see(String from, String to, String day) {
    final a = CairoStamp.minuteOn(from, day);
    final b = CairoStamp.minuteOn(to, day);
    if (a < lo) lo = a;
    if (b > hi) hi = b;
  }

  for (final d in days) {
    for (final i in [...d.shift, ...d.work]) {
      see(i.from, i.to, d.day);
    }
  }
  for (final l in lessons) {
    see(l.startsAt, l.endsAt, l.day);
  }
  // Nothing to place: the academy's usual afternoon and evening.
  if (hi < 0) return (lo: 12 * 60, hi: 21 * 60);
  final top = ((hi + 30) / 30).ceil() * 30;
  return (lo: (lo ~/ 60) * 60, hi: top > 1440 ? 1440 : top);
}
