/// PD-38 `/calendar/*`, mirrored from `apps/admin-web/src/features/schedule/api.ts` and `apps/api/src/calendar`.
/// Every number (shift, booked, empty, utilization...) is computed by the server from one SQL definition; the app only
/// lays them out. Parsing is tolerant: a missing field is its empty value, never a crash on a phone.
library;

import '../../../shared/utils/cairo_time.dart';

/// A teacher's working-hours category (the board's groups, in this order).
enum ScheduleCategory {
  fullShift('full_shift'),
  partShift('part_shift'),
  hourly('hourly'),
  unset('unset');

  const ScheduleCategory(this.wire);
  final String wire;

  static ScheduleCategory parse(Object? raw) {
    for (final c in values) {
      if (c.wire == raw) return c;
    }
    return unset;
  }

  /// Full or part shift: there are working windows and so "empty in shift".
  bool get hasShift => this == fullShift || this == partShift;
}

enum CalendarStatus {
  active,
  trial,
  paused,
  moved;

  static CalendarStatus parse(Object? raw) {
    for (final c in values) {
      if (c.name == raw) return c;
    }
    return active;
  }
}

enum LessonKind {
  regular,
  makeup,
  trial,
  group;

  static LessonKind parse(Object? raw) {
    for (final c in values) {
      if (c.name == raw) return c;
    }
    return regular;
  }
}

int _int(Object? v) => v is num ? v.round() : 0;
String? _str(Object? v) => v is String && v.isNotEmpty ? v : null;
List<Object?> _list(Object? v) => v is List ? v : const [];
Map<String, Object?> _map(Object? v) => v is Map ? v.cast<String, Object?>() : const {};

/// An instant on the academy's (Cairo) wall clock: its day and the minute of that day. Cached per ISO string, because a
/// month holds thousands of lessons and each is read by several views.
class CairoStamp {
  const CairoStamp(this.day, this.minute);
  final String day;
  final int minute;

  static final Map<String, CairoStamp> _cache = {};

  static CairoStamp of(String iso) {
    final hit = _cache[iso];
    if (hit != null) return hit;
    final parsed = DateTime.tryParse(iso);
    final CairoStamp stamp;
    if (parsed == null) {
      stamp = const CairoStamp('', 0);
    } else {
      final w = CairoTime.view(parsed.toUtc());
      stamp = CairoStamp(
        '${w.year.toString().padLeft(4, '0')}-${w.month.toString().padLeft(2, '0')}-${w.day.toString().padLeft(2, '0')}',
        w.hour * 60 + w.minute,
      );
    }
    if (_cache.length > 20000) _cache.clear();
    return _cache[iso] = stamp;
  }

  /// Minutes since the academy day's midnight of [iso], on [day] (clamped to it): the web's `minuteOfDay`.
  static int minuteOn(String iso, String day) {
    final s = of(iso);
    if (s.day.compareTo(day) < 0) return 0;
    if (s.day.compareTo(day) > 0) return 1440;
    return s.minute;
  }
}

/// `[from, to)` instants as ISO strings.
class CalendarInterval {
  const CalendarInterval(this.from, this.to);
  final String from;
  final String to;

  static List<CalendarInterval> parseList(Object? raw) => [
    for (final e in _list(raw))
      if (e is List && e.length >= 2 && e[0] is String && e[1] is String) CalendarInterval(e[0] as String, e[1] as String),
  ];
}

class CalendarTotals {
  const CalendarTotals({
    this.shiftMinutes = 0,
    this.workMinutes = 0,
    this.leaveMinutes = 0,
    this.bookedMinutes = 0,
    this.pausedMinutes = 0,
    this.inShiftBookedMinutes = 0,
    this.inShiftPausedMinutes = 0,
    this.inShiftLeaveMinutes = 0,
    this.emptyMinutes = 0,
    this.freeMinutes = 0,
    this.outsideMinutes = 0,
  });

  final int shiftMinutes;
  final int workMinutes;
  final int leaveMinutes;
  final int bookedMinutes;
  final int pausedMinutes;
  final int inShiftBookedMinutes;
  final int inShiftPausedMinutes;
  final int inShiftLeaveMinutes;
  final int emptyMinutes;
  final int freeMinutes;
  final int outsideMinutes;

  factory CalendarTotals.fromWire(Object? raw) {
    final m = _map(raw);
    return CalendarTotals(
      shiftMinutes: _int(m['shiftMinutes']),
      workMinutes: _int(m['workMinutes']),
      leaveMinutes: _int(m['leaveMinutes']),
      bookedMinutes: _int(m['bookedMinutes']),
      pausedMinutes: _int(m['pausedMinutes']),
      inShiftBookedMinutes: _int(m['inShiftBookedMinutes']),
      inShiftPausedMinutes: _int(m['inShiftPausedMinutes']),
      inShiftLeaveMinutes: _int(m['inShiftLeaveMinutes']),
      emptyMinutes: _int(m['emptyMinutes']),
      freeMinutes: _int(m['freeMinutes']),
      outsideMinutes: _int(m['outsideMinutes']),
    );
  }
}

class CalendarTeacher {
  const CalendarTeacher({
    required this.id,
    required this.name,
    this.isActive = true,
    this.category = ScheduleCategory.unset,
    this.zone,
    this.lessons = 0,
    this.matching = 0,
    this.totals = const CalendarTotals(),
    this.utilization,
  });

  final String id;
  final String name;
  final bool isActive;
  final ScheduleCategory category;
  final String? zone;
  final int lessons;
  final int matching;
  final CalendarTotals totals;
  final double? utilization;

  static CalendarTeacher? fromWire(Object? raw) {
    final m = _map(raw);
    final id = _str(m['id']);
    if (id == null) return null;
    return CalendarTeacher(
      id: id,
      name: _str(m['name']) ?? '',
      isActive: m['isActive'] != false,
      category: ScheduleCategory.parse(m['category']),
      zone: _str(m['zone']),
      lessons: _int(m['lessons']),
      matching: _int(m['matching']),
      totals: CalendarTotals.fromWire(m['totals']),
      utilization: m['utilization'] is num ? (m['utilization'] as num).toDouble() : null,
    );
  }
}

/// One teacher's one day: the server's intervals.
class CalendarDay {
  const CalendarDay({
    required this.teacherId,
    required this.day,
    this.shift = const [],
    this.work = const [],
    this.leave = const [],
    this.empty = const [],
    this.free = const [],
  });

  final String teacherId;
  final String day;
  final List<CalendarInterval> shift;
  final List<CalendarInterval> work;
  final List<CalendarInterval> leave;
  final List<CalendarInterval> empty;
  final List<CalendarInterval> free;

  static CalendarDay? fromWire(Object? raw) {
    final m = _map(raw);
    final t = _str(m['teacherId']);
    final d = _str(m['day']);
    if (t == null || d == null) return null;
    return CalendarDay(
      teacherId: t,
      day: d,
      shift: CalendarInterval.parseList(m['shift']),
      work: CalendarInterval.parseList(m['work']),
      leave: CalendarInterval.parseList(m['leave']),
      empty: CalendarInterval.parseList(m['empty']),
      free: CalendarInterval.parseList(m['free']),
    );
  }
}

class LessonPause {
  const LessonPause({this.id, this.active = false, this.returnOn, this.note});
  final String? id;
  final bool active;
  final String? returnOn;
  final String? note;
}

/// One lesson block. Another supervisor's child is [anonymous]: time and colour only, never a name.
class CalendarLesson {
  CalendarLesson({
    required this.id,
    required this.teacherId,
    required this.startsAt,
    required this.endsAt,
    required this.kind,
    required this.status,
    this.colorKey,
    this.matches = true,
    this.outsideShift = false,
    this.canEdit,
    this.anonymous = false,
    this.learnerId,
    this.learnerName,
    this.subjectName,
    this.prospectName,
    this.outcome,
    this.suspendedForPayment = false,
    this.movedFrom,
    this.returning = false,
    this.pause,
    this.isGroup = false,
    this.groupId,
    this.groupName,
    this.studentCount,
    this.title,
    this.studentClash = false,
  }) : start = CairoStamp.of(startsAt),
       end = CairoStamp.of(endsAt),
       startMs = DateTime.tryParse(startsAt)?.millisecondsSinceEpoch ?? 0,
       endMs = DateTime.tryParse(endsAt)?.millisecondsSinceEpoch ?? 0;

  final String id;
  final String teacherId;
  final String startsAt;
  final String endsAt;
  final LessonKind kind;
  final CalendarStatus status;
  final String? colorKey;
  final bool matches;
  final bool outsideShift;

  /// Whether THIS viewer may change the lesson. Null = the server did not say (read as yes, the server decides).
  final bool? canEdit;
  final bool anonymous;
  final String? learnerId;
  final String? learnerName;

  /// PD-97: only for a student who has added subjects.
  final String? subjectName;
  final String? prospectName;
  final String? outcome;
  final bool suspendedForPayment;
  final String? movedFrom;
  final bool returning;
  final LessonPause? pause;

  /// PD-94: ONE lesson for a whole group, with no learner.
  final bool isGroup;
  final String? groupId;
  final String? groupName;
  final int? studentCount;
  final String? title;
  final bool studentClash;

  final CairoStamp start;
  final CairoStamp end;
  final int startMs;
  final int endMs;

  /// The academy day the lesson starts on.
  String get day => start.day;

  bool get isPrivate => !anonymous && !isGroup;

  /// `true` when the lesson can still be changed: named, no outcome, not moved away, not over.
  bool isOpen(DateTime now) => !anonymous && outcome == null && status != CalendarStatus.moved && endMs > now.millisecondsSinceEpoch;

  static CalendarLesson? fromWire(Object? raw) {
    final m = _map(raw);
    final id = _str(m['id']);
    final teacher = _str(m['teacherId']);
    final a = _str(m['startsAt']);
    final b = _str(m['endsAt']);
    if (id == null || teacher == null || a == null || b == null) return null;
    final anonymous = m['anonymous'] == true;
    final learner = _map(m['learner']);
    final subject = _map(m['subject']);
    final prospect = _map(m['prospect']);
    final pause = _map(m['pause']);
    final g = m['group'];
    final groupObj = g is Map ? g.cast<String, Object?>() : const <String, Object?>{};
    final kind = LessonKind.parse(m['kind']);
    final isGroup = !anonymous && (kind == LessonKind.group || g == true || g is Map);
    return CalendarLesson(
      id: id,
      teacherId: teacher,
      startsAt: a,
      endsAt: b,
      kind: kind,
      status: CalendarStatus.parse(m['status']),
      colorKey: _str(m['colorKey']),
      matches: m['matches'] != false,
      outsideShift: m['outsideShift'] == true,
      canEdit: m['canEdit'] is bool ? m['canEdit'] as bool : null,
      anonymous: anonymous,
      learnerId: _str(learner['id']),
      learnerName: _str(learner['name']),
      subjectName: _str(subject['name']),
      prospectName: _str(prospect['name']),
      outcome: anonymous ? null : _str(m['outcome']),
      suspendedForPayment: !anonymous && m['suspendedFor'] == 'payment',
      movedFrom: anonymous ? null : _str(m['movedFrom']),
      returning: !anonymous && m['returning'] == true,
      pause: pause.isEmpty
          ? null
          : LessonPause(id: _str(pause['id']), active: pause['active'] == true, returnOn: _str(pause['returnOn']), note: _str(pause['note'])),
      isGroup: isGroup,
      groupId: _str(groupObj['id']) ?? _str(m['groupId']),
      groupName: _str(groupObj['name']) ?? _str(m['groupName']),
      studentCount: groupObj['studentCount'] is num ? (groupObj['studentCount'] as num).round() : (m['studentCount'] is num ? (m['studentCount'] as num).round() : null),
      title: _str(m['title']),
      studentClash: !anonymous && m['studentClash'] == true,
    );
  }
}

class CalendarWindow {
  const CalendarWindow({
    required this.zone,
    required this.from,
    required this.to,
    required this.lessonFilter,
    required this.teachers,
    required this.days,
    required this.lessons,
  });

  final String zone;
  final String from;
  final String to;
  final bool lessonFilter;
  final List<CalendarTeacher> teachers;
  final List<CalendarDay> days;
  final List<CalendarLesson> lessons;

  factory CalendarWindow.fromWire(Object? raw) {
    final m = _map(raw);
    return CalendarWindow(
      zone: _str(m['zone']) ?? CairoTime.zoneName,
      from: _str(m['from']) ?? '',
      to: _str(m['to']) ?? '',
      lessonFilter: m['lessonFilter'] == true,
      teachers: [for (final t in _list(m['teachers'])) ?CalendarTeacher.fromWire(t)],
      days: [for (final d in _list(m['days'])) ?CalendarDay.fromWire(d)],
      lessons: [for (final l in _list(m['lessons'])) ?CalendarLesson.fromWire(l)],
    );
  }
}

class SummaryCell {
  const SummaryCell({
    required this.teacherId,
    required this.day,
    this.lessons = 0,
    this.matching = 0,
    this.emptyMinutes = 0,
    this.utilization,
  });
  final String teacherId;
  final String day;
  final int lessons;
  final int matching;
  final int emptyMinutes;
  final double? utilization;
}

class CalendarSummary {
  const CalendarSummary({required this.zone, required this.from, required this.to, required this.lessonFilter, required this.teachers, required this.cells});
  final String zone;
  final String from;
  final String to;
  final bool lessonFilter;
  final List<CalendarTeacher> teachers;
  final List<SummaryCell> cells;

  factory CalendarSummary.fromWire(Object? raw) {
    final m = _map(raw);
    return CalendarSummary(
      zone: _str(m['zone']) ?? CairoTime.zoneName,
      from: _str(m['from']) ?? '',
      to: _str(m['to']) ?? '',
      lessonFilter: m['lessonFilter'] == true,
      teachers: [for (final t in _list(m['teachers'])) ?CalendarTeacher.fromWire(t)],
      cells: [
        for (final c in _list(m['cells']))
          if (c is Map && c['teacherId'] is String && c['day'] is String)
            SummaryCell(
              teacherId: c['teacherId'] as String,
              day: c['day'] as String,
              lessons: _int(c['lessons']),
              matching: _int(c['matching']),
              emptyMinutes: _int(c['emptyMinutes']),
              utilization: c['utilization'] is num ? (c['utilization'] as num).toDouble() : null,
            ),
      ],
    );
  }
}

class CalendarStats {
  const CalendarStats({
    required this.lessonFilter,
    required this.bookedMinutes,
    required this.heldMinutes,
    required this.teachingLessons,
    required this.shiftMinutes,
    required this.inShiftBookedMinutes,
    required this.inShiftLeaveMinutes,
    required this.emptyMinutes,
    required this.utilization,
    required this.teachers,
  });

  final bool lessonFilter;
  final int teachingLessons;
  final int bookedMinutes;
  final int heldMinutes;
  final int shiftMinutes;
  final int inShiftBookedMinutes;
  final int inShiftLeaveMinutes;
  final int emptyMinutes;
  final double? utilization;
  final List<CalendarTeacher> teachers;

  /// The base the utilization is measured on: shift time less leave.
  int get base => shiftMinutes - inShiftLeaveMinutes;

  factory CalendarStats.fromWire(Object? raw) {
    final m = _map(raw);
    final teaching = _map(m['teaching']);
    final cap = _map(m['capacity']);
    return CalendarStats(
      lessonFilter: m['lessonFilter'] == true,
      teachingLessons: _int(teaching['lessons']),
      bookedMinutes: _int(teaching['bookedMinutes']),
      heldMinutes: _int(teaching['heldMinutes']),
      shiftMinutes: _int(cap['shiftMinutes']),
      inShiftBookedMinutes: _int(cap['inShiftBookedMinutes']),
      inShiftLeaveMinutes: _int(cap['inShiftLeaveMinutes']),
      emptyMinutes: _int(cap['emptyMinutes']),
      utilization: cap['utilization'] is num ? (cap['utilization'] as num).toDouble() : null,
      teachers: [for (final t in _list(m['teachers'])) ?CalendarTeacher.fromWire(t)],
    );
  }
}

class ScheduleSupervisor {
  const ScheduleSupervisor({required this.id, required this.name, required this.role, this.colorKey});
  final String id;
  final String name;
  final String role;
  final String? colorKey;
}

class OptionTeacher {
  const OptionTeacher({required this.id, required this.name, required this.category});
  final String id;
  final String name;
  final ScheduleCategory category;
}

class OptionLearner {
  const OptionLearner({required this.id, required this.name, this.teacherId, this.familyName});
  final String id;
  final String name;
  final String? teacherId;
  final String? familyName;
}

/// `GET /calendar/options`: the filter panel's choices and who the viewer is. `scope` is the SERVER's word for the
/// viewer: `supervisor` opens on own students, `teachers` is a teachers' supervisor, `academy` is everyone.
class CalendarOptions {
  const CalendarOptions({
    required this.zone,
    required this.staffId,
    required this.scope,
    required this.canEditShifts,
    required this.canEditColors,
    required this.teachers,
    required this.supervisors,
    required this.learners,
  });

  final String zone;
  final String staffId;
  final String scope;
  final bool canEditShifts;
  final bool canEditColors;
  final List<OptionTeacher> teachers;
  final List<ScheduleSupervisor> supervisors;
  final List<OptionLearner> learners;

  bool get isSupervisorScope => scope == 'supervisor';

  factory CalendarOptions.fromWire(Object? raw) {
    final m = _map(raw);
    final viewer = _map(m['viewer']);
    return CalendarOptions(
      zone: _str(m['zone']) ?? CairoTime.zoneName,
      staffId: _str(viewer['staffId']) ?? '',
      scope: _str(viewer['scope']) ?? 'academy',
      canEditShifts: viewer['canEditShifts'] == true,
      canEditColors: viewer['canEditColors'] == true,
      teachers: [
        for (final t in _list(m['teachers']))
          if (t is Map && t['id'] is String) OptionTeacher(id: t['id'] as String, name: (t['name'] as String?) ?? '', category: ScheduleCategory.parse(t['category'])),
      ],
      supervisors: [
        for (final s in _list(m['supervisors']))
          if (s is Map && s['id'] is String)
            ScheduleSupervisor(id: s['id'] as String, name: (s['name'] as String?) ?? '', role: (s['role'] as String?) ?? 'supervisor', colorKey: _str(s['colorKey'])),
      ],
      learners: [
        for (final l in _list(m['learners']))
          if (l is Map && l['id'] is String)
            OptionLearner(id: l['id'] as String, name: (l['name'] as String?) ?? '', teacherId: _str(l['teacherId']), familyName: _str(l['familyName'])),
      ],
    );
  }
}

class FoundTeacher {
  const FoundTeacher({
    required this.id,
    required this.name,
    required this.category,
    required this.freeAll,
    required this.freeCount,
    required this.total,
    required this.freeWeekdays,
    required this.busyDates,
    required this.leaveDates,
  });
  final String id;
  final String name;
  final ScheduleCategory category;
  final bool freeAll;
  final int freeCount;
  final int total;
  final List<int> freeWeekdays;
  final List<String> busyDates;
  final List<String> leaveDates;
}

class FindFreeResult {
  const FindFreeResult({required this.start, required this.minutes, required this.weeks, required this.weekdays, required this.occurrences, required this.teachers});
  final String start;
  final int minutes;
  final int weeks;
  final List<int> weekdays;

  /// ISO weekday -> its dates searched.
  final Map<String, List<String>> occurrences;
  final List<FoundTeacher> teachers;

  factory FindFreeResult.fromWire(Object? raw) {
    final m = _map(raw);
    List<String> strs(Object? v) => [for (final x in _list(v)) if (x is String) x];
    List<int> ints(Object? v) => [for (final x in _list(v)) if (x is num) x.round()];
    final occ = <String, List<String>>{};
    for (final e in _map(m['occurrences']).entries) {
      occ[e.key] = strs(e.value);
    }
    return FindFreeResult(
      start: _str(m['start']) ?? '',
      minutes: _int(m['minutes']),
      weeks: _int(m['weeks']),
      weekdays: ints(m['weekdays']),
      occurrences: occ,
      teachers: [
        for (final t in _list(m['teachers']))
          if (t is Map && t['id'] is String)
            FoundTeacher(
              id: t['id'] as String,
              name: (t['name'] as String?) ?? '',
              category: ScheduleCategory.parse(t['category']),
              freeAll: t['freeAll'] == true,
              freeCount: _int(t['freeCount']),
              total: _int(t['total']),
              freeWeekdays: ints(t['freeWeekdays']),
              busyDates: strs(t['busyDates']),
              leaveDates: strs(t['leaveDates']),
            ),
      ],
    );
  }
}
