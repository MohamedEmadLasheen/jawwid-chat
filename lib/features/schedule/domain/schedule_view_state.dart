/// PD-38: what the schedule shows. Pure; mirrors `apps/admin-web/src/features/schedule/viewState.ts`.
///
/// Days are the academy's calendar days ("2026-10-26"), never the phone's (PD-22). The week runs Saturday to Friday by
/// default, as the academy's working week does; a person may start it on Sunday or Monday instead.
library;

import '../../schedule_views/domain/saved_schedule_view.dart';
import 'calendar_models.dart';

enum ScheduleViewMode { day, week, month, students }

/// The filters that reach the server, by the API's own query names (`calendar-filters.ts`).
const scheduleListKeys = scheduleListFilters;
const scheduleScalarKeys = scheduleScalarFilters;

/// The first day of the week, as an ISO weekday: Saturday, the academy's own week.
const scheduleWeekStart = 6;

/// The days a person may start their week on.
const scheduleWeekStarts = <int>[6, 7, 1];

final _dayRe = RegExp(r'^\d{4}-\d{2}-\d{2}$');

DateTime _parseDay(String day) => DateTime.utc(int.parse(day.substring(0, 4)), int.parse(day.substring(5, 7)), int.parse(day.substring(8, 10)));

String formatDay(DateTime d) => '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

String addDays(String day, int n) => formatDay(_parseDay(day).add(Duration(days: n)));

/// ISO weekday of a calendar day: 1 = Monday ... 7 = Sunday.
int isoWeekday(String day) => _parseDay(day).weekday;

String weekStartOf(String day, [int start = scheduleWeekStart]) => addDays(day, -((isoWeekday(day) - start + 7) % 7));

String monthStartOf(String day) => '${day.substring(0, 7)}-01';

String addMonths(String day, int n) {
  final d = _parseDay(monthStartOf(day));
  return formatDay(DateTime.utc(d.year, d.month + n, 1));
}

/// Today on the academy's clock.
String academyToday([DateTime? now]) {
  final w = CairoStamp.of((now ?? DateTime.now()).toUtc().toIso8601String());
  return w.day;
}

/// Every day of `[from, to)`.
List<String> daysOf(String from, String to) {
  final out = <String>[];
  for (var d = from; d.compareTo(to) < 0; d = addDays(d, 1)) {
    out.add(d);
  }
  return out;
}

class ScheduleRange {
  const ScheduleRange(this.from, this.to);
  final String from;
  final String to;
}

class ScheduleViewState {
  const ScheduleViewState({
    this.view = ScheduleViewMode.day,
    required this.date,
    this.lists = const {},
    this.scalars = const {},
  });

  final ScheduleViewMode view;
  final String date;

  /// Only the lists that are set.
  final Map<String, List<String>> lists;
  final Map<String, String> scalars;

  List<String> list(String key) => lists[key] ?? const [];

  ScheduleViewState copyWith({ScheduleViewMode? view, String? date, Map<String, List<String>>? lists, Map<String, String>? scalars}) =>
      ScheduleViewState(view: view ?? this.view, date: date ?? this.date, lists: lists ?? this.lists, scalars: scalars ?? this.scalars);

  ScheduleViewState withList(String key, List<String> values) {
    final next = {...lists};
    if (values.isEmpty) {
      next.remove(key);
    } else {
      next[key] = values;
    }
    return copyWith(lists: next);
  }

  ScheduleViewState withScalar(String key, String? value) {
    final next = {...scalars};
    if (value == null || value.isEmpty) {
      next.remove(key);
    } else {
      next[key] = value;
    }
    return copyWith(scalars: next);
  }

  ScheduleViewState cleared() => copyWith(lists: const {}, scalars: const {});

  /// The calendar view for a server read. Students mode reads nothing from the calendar.
  ScheduleViewMode get calendarView => view == ScheduleViewMode.students ? ScheduleViewMode.day : view;

  ScheduleRange range([int weekStart = scheduleWeekStart]) => switch (calendarView) {
    ScheduleViewMode.week => () {
      final from = weekStartOf(date, weekStart);
      return ScheduleRange(from, addDays(from, 7));
    }(),
    ScheduleViewMode.month => ScheduleRange(monthStartOf(date), addMonths(date, 1)),
    _ => ScheduleRange(date, addDays(date, 1)),
  };

  /// The API query: the range plus every filter set (nothing is filtered in the app).
  Map<String, String> apiQuery([int weekStart = scheduleWeekStart]) {
    final r = range(weekStart);
    final q = <String, String>{'from': r.from, 'to': r.to};
    for (final k in scheduleListKeys) {
      final v = list(k);
      if (v.isNotEmpty) q[k] = v.join(',');
    }
    for (final k in scheduleScalarKeys) {
      final v = scalars[k];
      if (v != null && v.isNotEmpty) q[k] = v;
    }
    return q;
  }

  /// How many filters are set (the "only matching" switch is a setting, not a filter).
  int get activeFilterCount =>
      scheduleListKeys.where((k) => list(k).isNotEmpty).length + scheduleScalarKeys.where((k) => k != 'onlyMatching' && (scalars[k] ?? '').isNotEmpty).length;

  String step(int dir) => switch (calendarView) {
    ScheduleViewMode.week => addDays(date, 7 * dir),
    ScheduleViewMode.month => addMonths(date, dir),
    _ => addDays(date, dir),
  };

  @override
  bool operator ==(Object other) =>
      other is ScheduleViewState && other.view == view && other.date == date && _listsEq(other.lists, lists) && _mapEq(other.scalars, scalars);

  @override
  int get hashCode => Object.hash(view, date, Object.hashAll(lists.entries.map((e) => Object.hash(e.key, Object.hashAll(e.value)))), Object.hashAll(scalars.entries.map((e) => Object.hash(e.key, e.value))));

  static bool _listsEq(Map<String, List<String>> a, Map<String, List<String>> b) {
    if (a.length != b.length) return false;
    for (final e in a.entries) {
      final o = b[e.key];
      if (o == null || o.length != e.value.length) return false;
      for (var i = 0; i < o.length; i++) {
        if (o[i] != e.value[i]) return false;
      }
    }
    return true;
  }

  static bool _mapEq(Map<String, String> a, Map<String, String> b) {
    if (a.length != b.length) return false;
    for (final e in a.entries) {
      if (b[e.key] != e.value) return false;
    }
    return true;
  }
}

bool isValidDay(String? s) => s != null && _dayRe.hasMatch(s);

/// A saved view applied: its kind and filters, on today (a saved view never holds a date).
ScheduleViewState applySavedView(SavedScheduleView v, String today) => ScheduleViewState(
  view: switch (v.kind) {
    ScheduleViewKind.week => ScheduleViewMode.week,
    ScheduleViewKind.month => ScheduleViewMode.month,
    ScheduleViewKind.day => ScheduleViewMode.day,
  },
  date: today,
  lists: {
    for (final e in v.lists.entries)
      if (scheduleListKeys.contains(e.key) && e.value.isNotEmpty) e.key: e.value,
  },
  scalars: {
    for (final e in v.scalars.entries)
      if (scheduleScalarKeys.contains(e.key) && e.value.isNotEmpty) e.key: e.value,
  },
);

/// The current filters as a view to save (the students mode saves as a day).
SavedScheduleView viewToSave(ScheduleViewState s, String name) => SavedScheduleView(
  id: '',
  name: name,
  kind: switch (s.view) {
    ScheduleViewMode.week => ScheduleViewKind.week,
    ScheduleViewMode.month => ScheduleViewKind.month,
    _ => ScheduleViewKind.day,
  },
  lists: {
    for (final k in scheduleListKeys)
      if (s.list(k).isNotEmpty) k: s.list(k),
  },
  scalars: {
    for (final k in scheduleScalarKeys)
      if ((s.scalars[k] ?? '').isNotEmpty) k: s.scalars[k]!,
  },
);
