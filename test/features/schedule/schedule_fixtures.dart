import 'package:jawwid_chat/features/schedule/domain/calendar_models.dart';

/// Synthetic schedule data only (no real people). 2026-11-28 is a Saturday; Cairo is UTC+2 then.
const day = '2026-11-28';

String at(String hhmm, {int utcPlus = 2, int d = 28}) {
  final p = hhmm.split(':');
  return DateTime.utc(2026, 11, d, int.parse(p[0]) - utcPlus, int.parse(p[1])).toIso8601String();
}

int _n = 0;

Map<String, Object?> lessonWire(
  String teacherId,
  String from,
  String to, {
  String? id,
  String kind = 'regular',
  String status = 'active',
  String? colorKey,
  bool outsideShift = false,
  bool anonymous = false,
  String? outcome,
  String? suspendedFor,
  bool? canEdit,
  Map<String, Object?> extra = const {},
  String name = 'Child',
  int d = 28,
}) {
  _n++;
  return {
    'id': id ?? 'l-$_n',
    'teacherId': teacherId,
    'startsAt': at(from, d: d),
    'endsAt': at(to, d: d),
    'kind': kind,
    'status': status,
    'colorKey': colorKey,
    'matches': true,
    'outsideShift': outsideShift,
    if (anonymous) 'anonymous': true,
    if (!anonymous) ...{
      'learner': {'id': 'k-$_n', 'name': '$name $_n'},
      'prospect': null,
      'outcome': outcome,
      'suspendedFor': suspendedFor,
      'movedFrom': null,
    },
    'canEdit': ?canEdit,
    ...extra,
  };
}

CalendarLesson lesson(String teacherId, String from, String to, {String? id, String kind = 'regular', String status = 'active', String? colorKey, bool outsideShift = false, bool anonymous = false, String? outcome, String? suspendedFor, bool? canEdit, Map<String, Object?> extra = const {}, int d = 28}) =>
    CalendarLesson.fromWire(lessonWire(teacherId, from, to, id: id, kind: kind, status: status, colorKey: colorKey, outsideShift: outsideShift, anonymous: anonymous, outcome: outcome, suspendedFor: suspendedFor, canEdit: canEdit, extra: extra, d: d))!;

CalendarDay dayOf(String teacherId, {List<List<String>>? shift, List<List<String>> leave = const [], List<List<String>> empty = const [], List<List<String>> work = const []}) {
  List<Object?> iv(List<List<String>> l) => [for (final p in l) [p[0], p[1]]];
  return CalendarDay.fromWire({
    'teacherId': teacherId,
    'day': day,
    'shift': iv(shift ?? [[at('13:00'), at('21:00')]]),
    'work': iv(work),
    'leave': iv(leave),
    'empty': iv(empty),
    'free': [],
  })!;
}

CalendarTeacher teacher(String id, String name, String category, {int booked = 0}) => CalendarTeacher.fromWire({
  'id': id,
  'name': name,
  'isActive': true,
  'category': category,
  'lessons': 0,
  'matching': 0,
  'totals': {'bookedMinutes': booked},
  'utilization': null,
})!;

CalendarWindow windowOf({List<CalendarTeacher> teachers = const [], List<CalendarDay> days = const [], List<CalendarLesson> lessons = const [], String from = day, String to = '2026-11-29', bool lessonFilter = false}) =>
    CalendarWindow(zone: 'Africa/Cairo', from: from, to: to, lessonFilter: lessonFilter, teachers: teachers, days: days, lessons: lessons);
