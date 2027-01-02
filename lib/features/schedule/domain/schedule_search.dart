/// The schedule's search box (web `SearchBox.tsx`): pure client-side matching over the options the page already loaded,
/// so it is instant and needs no endpoint. A teacher or a student narrows the calendar to them; a family narrows it to all
/// of that family's students.
library;

import '../../../shared/utils/search_text.dart';
import 'calendar_models.dart';
import 'schedule_view_state.dart';

enum SearchHitKind { teacher, student, family }

class ScheduleSearchHit {
  const ScheduleSearchHit({required this.key, required this.kind, required this.label, this.sub, required this.filterKey, required this.ids});
  final String key;
  final SearchHitKind kind;
  final String label;

  /// A student's teacher, or a family's student count.
  final String? sub;

  /// The filter this hit adds to: `teacherIds` or `learnerIds`.
  final String filterKey;
  final List<String> ids;

  /// The view with this hit added to its filters (nothing already chosen is dropped).
  ScheduleViewState applyTo(ScheduleViewState s) => s.withList(filterKey, {...s.list(filterKey), ...ids}.toList());
}

const searchHitLimit = 12;

List<ScheduleSearchHit> searchHits(CalendarOptions? options, String query) {
  final needle = SearchText.fold(query.trim());
  if (options == null || needle.isEmpty) return const [];
  final out = <ScheduleSearchHit>[];
  final teacherName = {for (final t in options.teachers) t.id: t.name};
  for (final t in options.teachers) {
    if (SearchText.fold(t.name).contains(needle)) {
      out.add(ScheduleSearchHit(key: 't-${t.id}', kind: SearchHitKind.teacher, label: t.name, filterKey: 'teacherIds', ids: [t.id]));
    }
  }
  final families = <String, List<String>>{};
  for (final l in options.learners) {
    if (l.familyName != null) (families[l.familyName!] ??= []).add(l.id);
    if (SearchText.fold(l.name).contains(needle)) {
      out.add(ScheduleSearchHit(key: 'l-${l.id}', kind: SearchHitKind.student, label: l.name, sub: teacherName[l.teacherId], filterKey: 'learnerIds', ids: [l.id]));
    }
  }
  for (final e in families.entries) {
    if (SearchText.fold(e.key).contains(needle)) {
      out.add(ScheduleSearchHit(key: 'f-${e.key}', kind: SearchHitKind.family, label: e.key, sub: '${e.value.length}', filterKey: 'learnerIds', ids: e.value));
    }
  }
  return out.take(searchHitLimit).toList();
}
