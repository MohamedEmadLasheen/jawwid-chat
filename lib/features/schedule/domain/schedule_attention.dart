/// The needs-attention panel's own rules (web `Attention.tsx`): what is urgent and how the week is grouped. The issues
/// themselves are `findIssues`.
library;

import 'schedule_issues.dart';

/// Clashes, a teacher on leave with lessons and a payment hold turn the count red; lessons after hours do not.
const urgentKinds = <IssueKind>{IssueKind.conflict, IssueKind.absent, IssueKind.payment};

int urgentCount(List<ScheduleIssue> issues) => issues.where((i) => urgentKinds.contains(i.kind)).length;

/// A day reads by kind (one group, no heading); a week reads by day, each under its own heading.
List<(String?, List<ScheduleIssue>)> groupIssues(List<ScheduleIssue> issues, {required bool byDay}) {
  if (!byDay) return [(null, issues)];
  final sorted = [...issues]..sort((a, b) => a.day.compareTo(b.day));
  final out = <String, List<ScheduleIssue>>{};
  for (final i in sorted) {
    (out[i.day] ??= []).add(i);
  }
  return [for (final e in out.entries) (e.key, e.value)];
}
