import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/app_clock.dart';
import '../../lessons/presentation/lesson_record_sheet.dart';
import '../domain/calendar_models.dart';
import 'schedule_text.dart';

/// A lesson opened from the board. The buttons come from what the server said about THIS lesson (`canEdit`, a named
/// student, still open), never from the viewer's role. A lesson that belongs to another supervisor's student shows only
/// its time and that it is taken (anonymous), with no buttons.
Future<bool> showScheduleLessonDetails(BuildContext context, CalendarLesson lesson, {required String teacherName}) async {
  final changed = await showModalBottomSheet<bool>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (sheet) => _Details(lesson: lesson, teacherName: teacherName),
  );
  return changed ?? false;
}

class _Details extends StatelessWidget {
  const _Details({required this.lesson, required this.teacherName});
  final CalendarLesson lesson;
  final String teacherName;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final t = ScheduleText.of(context);
    final theme = Theme.of(context);
    final canAct = lesson.canEdit != false && !lesson.anonymous;
    final open = lesson.isOpen(AppClock.now());
    final learnerId = lesson.learnerId;
    Widget line(IconData icon, String text) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(children: [Icon(icon, size: 18, color: theme.colorScheme.onSurfaceVariant), const SizedBox(width: 10), Expanded(child: Text(text))]),
    );
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing5),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(t.name(lesson), style: theme.textTheme.titleMedium),
            const SizedBox(height: 8),
            line(Icons.schedule, '${t.dayLabel(lesson.day, 'EEEE d MMMM')}  ${t.lessonTime(lesson)}'),
            line(Icons.school_outlined, teacherName),
            line(Icons.circle_outlined, t.statusOf(lesson)),
            line(Icons.menu_book_outlined, t.kind(lesson.kind)),
            if (lesson.isGroup && lesson.studentCount != null) line(Icons.groups_outlined, t.studentsCount(lesson.studentCount!)),
            if (lesson.suspendedForPayment) line(Icons.lock_outline, l10n.mgsPaymentHold),
            const SizedBox(height: 12),
            if (learnerId != null && canAct)
              OutlinedButton.icon(
                onPressed: () {
                  Navigator.of(context).pop(false);
                  context.push(Routes.studentProfile(learnerId));
                },
                icon: const Icon(Icons.person_outline),
                label: Text(l10n.mgsOpenStudent),
              ),
            if (canAct && learnerId != null && !open)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: FilledButton.icon(
                  onPressed: () async {
                    final nav = Navigator.of(context);
                    final changed = await showLessonRecordSheet(context, lesson.id);
                    if (nav.mounted) nav.pop(changed);
                  },
                  icon: const Icon(Icons.fact_check_outlined),
                  label: Text(l10n.mgsOutcome),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
