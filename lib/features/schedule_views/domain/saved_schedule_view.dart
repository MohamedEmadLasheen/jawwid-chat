/// A saved schedule filter ("saved view"): a name, the view kind and the filters, kept on the SERVER per person so the Admin Web
/// and this app show the same list (`apps/api/src/schedule-views`, contract in `docs/product/schedule-saved-views.md`).
/// Never a date: a saved view always opens on today.
library;

/// The most views one person keeps, and the longest name (the server's, the web's `maxLength`).
const scheduleViewsMax = 50;
const scheduleViewNameMaxLength = 40;

/// The filter names, by the schedule API's own query names (`apps/api/src/calendar/calendar-filters.ts`).
const scheduleListFilters = <String>[
  'teacherIds',
  'categories',
  'supervisorIds',
  'learnerIds',
  'statuses',
  'kinds',
  'weekdays',
  'utilization', //
];
const scheduleScalarFilters = <String>[
  'timeFrom',
  'timeTo',
  'emptyMinutesGte',
  'onlyMatching',
];

enum ScheduleViewKind {
  day,
  week,
  month;

  static ScheduleViewKind? fromWire(Object? raw) {
    for (final k in values) {
      if (k.name == raw) return k;
    }
    return null;
  }
}

class SavedScheduleView {
  const SavedScheduleView({
    required this.id,
    required this.name,
    required this.kind,
    this.lists = const {},
    this.scalars = const {},
    this.clientKey,
  });

  final String id;
  final String name;
  final ScheduleViewKind kind;

  /// Only the filters that are set (a missing filter filters nothing).
  final Map<String, List<String>> lists;
  final Map<String, String> scalars;

  /// The key a browser used to move this view up; null for a view made on the server.
  final String? clientKey;

  /// The body the server takes for a new view / one entry of an import (name trimmed and cut to the limit).
  Map<String, Object?> toWire({String? clientKey}) => {
    'name': _clean(name),
    'view': kind.name,
    'lists': {
      for (final e in lists.entries)
        if (scheduleListFilters.contains(e.key) && e.value.isNotEmpty)
          e.key: e.value,
    },
    'scalars': {
      for (final e in scalars.entries)
        if (scheduleScalarFilters.contains(e.key)) e.key: e.value,
    },
    'clientKey': ?(clientKey ?? this.clientKey),
  };

  static String _clean(String n) {
    final t = n.trim();
    return t.length <= scheduleViewNameMaxLength
        ? t
        : t.substring(0, scheduleViewNameMaxLength);
  }

  static SavedScheduleView? fromWire(Object? raw) {
    if (raw is! Map || raw['id'] is! String || raw['name'] is! String) {
      return null;
    }
    final kind = ScheduleViewKind.fromWire(raw['view']);
    if (kind == null) return null;
    final lists = <String, List<String>>{};
    final rawLists = raw['lists'];
    if (rawLists is Map) {
      for (final e in rawLists.entries) {
        if (e.key is String && e.value is List) {
          lists[e.key as String] = [
            for (final x in e.value as List)
              if (x is String) x,
          ];
        }
      }
    }
    final scalars = <String, String>{};
    final rawScalars = raw['scalars'];
    if (rawScalars is Map) {
      for (final e in rawScalars.entries) {
        if (e.key is String && e.value is String) {
          scalars[e.key as String] = e.value as String;
        }
      }
    }
    return SavedScheduleView(
      id: raw['id'] as String,
      name: raw['name'] as String,
      kind: kind,
      lists: lists,
      scalars: scalars,
      clientKey: raw['clientKey'] is String ? raw['clientKey'] as String : null,
    );
  }
}

/// What the server answers to the move-up of a browser's list (`POST /me/schedule-views/import`).
class ScheduleViewsImportResult {
  const ScheduleViewsImportResult({
    required this.imported,
    required this.existing,
    required this.skipped,
    required this.views,
  });

  /// Keys now on the server as new views.
  final List<String> imported;

  /// Keys the server already held (same key, or the same name and filters): nothing was added.
  final List<String> existing;

  /// Keys refused: `limit` (keep it where it is) or `invalid` (can never be stored).
  final Map<String, String> skipped;

  /// The person's whole list after the move.
  final List<SavedScheduleView> views;

  static List<String> _keys(Object? raw) => [
    if (raw is List)
      for (final k in raw)
        if (k is String) k,
  ];

  static ScheduleViewsImportResult fromWire(Object? raw) {
    final m = raw is Map ? raw : const {};
    return ScheduleViewsImportResult(
      imported: _keys(m['imported']),
      existing: _keys(m['existing']),
      skipped: {
        if (m['skipped'] is List)
          for (final s in m['skipped'] as List)
            if (s is Map && s['clientKey'] is String && s['reason'] is String)
              s['clientKey'] as String: s['reason'] as String,
      },
      views: [
        if (m['views'] is List)
          for (final v in m['views'] as List) ?SavedScheduleView.fromWire(v),
      ],
    );
  }
}
