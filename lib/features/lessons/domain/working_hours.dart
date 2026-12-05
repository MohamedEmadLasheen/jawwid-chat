/// A teacher's weekly working hours, as the server keeps them (`chat.teacher_availability`).
///
/// A window is one stretch of one weekday, in the teacher's own time zone. Lessons and trial lessons are only ever
/// booked inside these windows, so a teacher with none can be given nothing.
class HoursWindow {
  const HoursWindow({required this.weekday, required this.start, required this.end});

  /// ISO weekday: 1 = Monday ... 7 = Sunday.
  final int weekday;

  /// 24-hour "HH:MM".
  final String start;

  /// 24-hour "HH:MM" ("24:00" is the end of the day).
  final String end;

  int get startMinute => minuteOf(start);
  int get endMinute => minuteOf(end);

  @override
  bool operator ==(Object other) => other is HoursWindow && other.weekday == weekday && other.start == start && other.end == end;

  @override
  int get hashCode => Object.hash(weekday, start, end);

  Map<String, Object?> toJson() => {'weekday': weekday, 'start': start, 'end': end};
}

class WorkingHours {
  const WorkingHours({required this.timezone, required this.windows});

  /// The zone the windows are in; null while the teacher has none.
  final String? timezone;
  final List<HoursWindow> windows;

  bool get isEmpty => windows.isEmpty;
}

int minuteOf(String hhmm) {
  final parts = hhmm.split(':');
  return int.parse(parts[0]) * 60 + int.parse(parts[1]);
}

String hhmmOf(int minute) =>
    '${(minute ~/ 60).toString().padLeft(2, '0')}:${(minute % 60).toString().padLeft(2, '0')}';

/// Why a set of windows cannot be saved, or null when they can. Checked on the phone so the teacher is told at once;
/// the server checks again.
enum HoursProblem { endBeforeStart, overlap }

HoursProblem? problemWith(List<HoursWindow> windows) {
  for (final w in windows) {
    if (w.endMinute <= w.startMinute) return HoursProblem.endBeforeStart;
  }
  for (final a in windows) {
    for (final b in windows) {
      if (!identical(a, b) && a.weekday == b.weekday && a.startMinute < b.endMinute && b.startMinute < a.endMinute) {
        return HoursProblem.overlap;
      }
    }
  }
  return null;
}
