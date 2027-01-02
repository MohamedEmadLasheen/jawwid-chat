import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../domain/calendar_models.dart';
import '../domain/schedule_attention.dart';
import '../domain/schedule_issues.dart';
import 'day_board.dart';
import 'schedule_text.dart';

/// "Needs your attention" (web `Attention.tsx`): what the loaded days hold that a person must act on, each as one sentence
/// and one action. Choosing the sentence shows it on the schedule (the teacher's row is brought into view and lit); the
/// action opens the lesson, or the desk where a student's teacher is changed. On a phone it is a block under the board
/// that folds to one line.
class AttentionPanel extends StatelessWidget {
  const AttentionPanel({
    super.key,
    required this.issues,
    required this.teacherName,
    required this.showDay,
    required this.folded,
    required this.onFold,
    required this.onReveal,
    required this.onOpenLesson,
    required this.deskAccess,
    required this.onOpenDesk,
    required this.onOpenStudent,
    this.note,
    this.onOpenWeek,
  });

  final List<ScheduleIssue> issues;
  final String Function(String teacherId) teacherName;

  /// The week: each item sits under its day.
  final bool showDay;
  final bool folded;
  final void Function(bool folded) onFold;
  final void Function(ScheduleHighlight) onReveal;
  final void Function(CalendarLesson) onOpenLesson;

  /// The account may open the Teachers' schedules desk, where a student's teacher is changed.
  final bool deskAccess;
  final void Function(String teacherId) onOpenDesk;

  /// A student's own page (a lesson held for payment points at it).
  final void Function(String learnerId, CalendarLesson lesson) onOpenStudent;

  /// In place of the list (the month, which loads no lessons), with the way to a view that lists them.
  final String? note;
  final VoidCallback? onOpenWeek;

  @override
  Widget build(BuildContext context) {
    final t = ScheduleText.of(context);
    final l10n = t.l10n;
    final theme = Theme.of(context);
    final colors = ScheduleColors.of(context);
    final urgent = urgentCount(issues);
    Widget count() => Container(
      key: const ValueKey('attention-count'),
      margin: const EdgeInsetsDirectional.only(start: 8),
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
      decoration: BoxDecoration(color: urgent > 0 ? colors.alert : theme.colorScheme.surfaceContainerHighest, borderRadius: BorderRadius.circular(10)),
      child: Text('${issues.length}', style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w700, color: urgent > 0 ? ScheduleColors.onFill : theme.colorScheme.onSurface)),
    );

    final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(10), side: BorderSide(color: theme.dividerColor));
    if (folded) {
      return Material(
        color: theme.colorScheme.surface,
        shape: shape,
        clipBehavior: Clip.antiAlias,
        child: Semantics(
          button: true,
          expanded: false,
          label: l10n.mgsAttnOpen,
          child: InkWell(
            key: const ValueKey('attention-unfold'),
            onTap: () => onFold(false),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 46),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4),
                child: Row(
                  children: [
                    Icon(Icons.warning_amber_rounded, size: 18, color: urgent > 0 ? colors.alert : theme.colorScheme.onSurfaceVariant),
                    const SizedBox(width: 8),
                    Expanded(child: Text(l10n.mgsAttnTitle, style: theme.textTheme.labelLarge)),
                    if (issues.isNotEmpty) count(),
                    const Icon(Icons.expand_less, size: 20),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    }

    String who(String id) => ScheduleText.isolate(teacherName(id));
    String when(CalendarLesson l) => t.cairoClock(l.startsAt);
    String lessonWho(CalendarLesson l) => ScheduleText.isolate(t.name(l));
    String n(int x) => t.lessonsCount(x);

    String sentence(ScheduleIssue issue) {
      final first = issue.lessons.first;
      final second = issue.lessons.length > 1 ? issue.lessons[1] : null;
      final teacher = who(issue.teacherId);
      switch (issue.kind) {
        case IssueKind.conflict:
          if (issue.lessons.length == 1) return l10n.mgsAttnStudentClash(lessonWho(first), teacher, when(first));
          if (issue.lessons.length == 2 && second != null && (first.anonymous || second.anonymous)) return l10n.mgsAttnConflictAt(teacher, when(first));
          if (issue.lessons.length == 2 && second != null) return l10n.mgsAttnConflict(teacher, when(first), lessonWho(first), lessonWho(second));
          return l10n.mgsAttnConflictMany(teacher, n(issue.lessons.length), when(first));
        case IssueKind.absent:
          return issue.lessons.length == 1 ? l10n.mgsAttnAbsentOne(teacher, when(first)) : l10n.mgsAttnAbsent(teacher, n(issue.lessons.length), when(first));
        case IssueKind.payment:
          return l10n.mgsAttnPayment(lessonWho(first), teacher, when(first));
        case IssueKind.outside:
          return issue.lessons.length == 1 ? l10n.mgsAttnOutsideOne(teacher, when(first)) : l10n.mgsAttnOutside(teacher, n(issue.lessons.length), when(first));
      }
    }

    Widget action(ScheduleIssue issue) {
      final first = issue.lessons.first;
      final h = ScheduleHighlight(issue.teacherId, [for (final l in issue.lessons) l.id]);
      Widget button(String label, VoidCallback onTap, {Key? key}) => TextButton(key: key, style: TextButton.styleFrom(minimumSize: const Size(0, 40), padding: const EdgeInsets.symmetric(horizontal: 8)), onPressed: onTap, child: Text(label));
      final review = button(issue.lessons.length > 1 ? l10n.mgsReviewLessons : l10n.mgsReviewLesson, () => onOpenLesson(first), key: ValueKey('attention-review-${issue.key}'));
      return switch (issue.kind) {
        IssueKind.absent => deskAccess ? button(l10n.mgsChangeTeacher, () => onOpenDesk(issue.teacherId), key: ValueKey('attention-desk-${issue.key}')) : button(l10n.mgsShowOnGrid, () => onReveal(h), key: ValueKey('attention-show-${issue.key}')),
        IssueKind.payment => !first.anonymous && first.learnerId != null ? button(l10n.mgsOpenStudent, () => onOpenStudent(first.learnerId!, first), key: ValueKey('attention-student-${issue.key}')) : review,
        _ => review,
      };
    }

    final groups = groupIssues(issues, byDay: showDay);
    return Material(
      color: theme.colorScheme.surface,
      shape: shape,
      clipBehavior: Clip.antiAlias,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsetsDirectional.only(start: Spacing.spacing4, end: 4),
            child: Row(
              children: [
                Expanded(child: Row(children: [Flexible(child: Text(l10n.mgsAttnTitle, style: theme.textTheme.titleSmall)), if (issues.isNotEmpty) count()])),
                IconButton(key: const ValueKey('attention-fold'), tooltip: l10n.mgsAttnFold, onPressed: () => onFold(true), icon: const Icon(Icons.expand_more)),
              ],
            ),
          ),
          const Divider(height: 1),
          if (note != null)
            Padding(
              padding: const EdgeInsets.all(Spacing.spacing4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(note!, style: theme.textTheme.bodySmall),
                  if (onOpenWeek != null) Padding(padding: const EdgeInsets.only(top: 8), child: OutlinedButton(onPressed: onOpenWeek, child: Text(l10n.mgsOpenWeek))),
                ],
              ),
            )
          else if (issues.isEmpty)
            Padding(
              padding: const EdgeInsets.all(Spacing.spacing4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(l10n.mgsAttnNone, style: theme.textTheme.titleSmall),
                  const SizedBox(height: 4),
                  Text(l10n.mgsAttnNoneHint, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
                ],
              ),
            )
          else
            Flexible(
              child: ListView(
                shrinkWrap: true,
                padding: EdgeInsets.zero,
                children: [
                  for (final (day, list) in groups) ...[
                    if (day != null)
                      Padding(
                        padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing4, 10, Spacing.spacing4, 2),
                        child: Text(t.dayLabel(day, 'EEEE d MMMM'), style: theme.textTheme.labelLarge),
                      ),
                    for (final issue in list)
                      Container(
                        decoration: BoxDecoration(border: Border(bottom: BorderSide(color: theme.dividerColor.withValues(alpha: 0.5)))),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Padding(
                              padding: const EdgeInsetsDirectional.only(start: 12, top: 16, end: 8),
                              child: Container(width: 7, height: 7, decoration: BoxDecoration(shape: BoxShape.circle, color: issue.kind == IssueKind.outside ? theme.colorScheme.onSurfaceVariant : colors.alert)),
                            ),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Semantics(
                                    button: true,
                                    hint: l10n.mgsShowOnGrid,
                                    child: InkWell(
                                      key: ValueKey('attention-item-${issue.key}'),
                                      onTap: () => onReveal(ScheduleHighlight(issue.teacherId, [for (final l in issue.lessons) l.id])),
                                      child: Padding(padding: const EdgeInsetsDirectional.only(top: 10, end: Spacing.spacing4), child: Text(sentence(issue), style: theme.textTheme.bodyMedium?.copyWith(height: 1.5))),
                                    ),
                                  ),
                                  action(issue),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }
}
