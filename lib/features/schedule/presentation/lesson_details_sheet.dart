import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/app_clock.dart';
import '../../lessons/presentation/lesson_record_sheet.dart';
import '../../chat_info/presentation/info_common.dart' show InfoNote;
import '../application/schedule_actions_providers.dart';
import '../domain/calendar_models.dart';
import 'lesson_action_sheets.dart';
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

class _Details extends ConsumerStatefulWidget {
  const _Details({required this.lesson, required this.teacherName});
  final CalendarLesson lesson;
  final String teacherName;

  @override
  ConsumerState<_Details> createState() => _DetailsState();
}

/// Outcomes that owe the family a make-up lesson; the server still decides (it refuses a lesson that owes none).
const _owesMakeup = {'student_apology', 'teacher_apology', 'teacher_no_show', 'admin_cancelled'};

class _DetailsState extends ConsumerState<_Details> {
  String? _notice;

  CalendarLesson get lesson => widget.lesson;
  String get teacherName => widget.teacherName;

  Future<void> _run(Future<bool> Function() action) async {
    final nav = Navigator.of(context);
    final done = await action();
    if (done && nav.mounted) nav.pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final t = ScheduleText.of(context);
    final theme = Theme.of(context);
    final canAct = lesson.canEdit != false && !lesson.anonymous;
    final open = lesson.isOpen(AppClock.now());
    final learnerId = lesson.learnerId;
    final access = ref.watch(scheduleActionAccessProvider);
    final now = AppClock.now();
    final future = lesson.endMs > now.millisecondsSinceEpoch;
    final started = lesson.startMs <= now.millisecondsSinceEpoch;
    final isTrial = lesson.kind == LessonKind.trial;
    final named = canAct && learnerId != null && !lesson.isGroup;
    // Every flag below is the server's: `canEdit` of THIS lesson, the account's own `/lessons/access`, the pause the calendar sent.
    final canMove = named && open && !isTrial;
    final canTrial = canAct && isTrial && open;
    final canPause = named && !isTrial && lesson.pause == null && lesson.status != CalendarStatus.paused && lesson.status != CalendarStatus.moved && future;
    final pauseId = canAct && lesson.pause?.active == true ? lesson.pause?.id : null;
    final canCancel = named && access.desk && open && !isTrial;
    final canAbsent = canCancel && started;
    final canMakeup = named && !isTrial && lesson.outcome != null && _owesMakeup.contains(lesson.outcome);
    final canLeave = canAct && access.desk;
    final name = t.name(lesson);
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
            if (_notice != null) InfoNote(_notice!, error: true, key: const ValueKey('mga-notice')),
            if (lesson.isGroup && canAct)
              GroupLessonActions(lessonId: lesson.id, teacherId: lesson.teacherId, open: open, onChanged: () => Navigator.of(context).pop(true)),
            if (canMove) _act('mga-move', Icons.swap_horiz, l10n.mgaMove, () => _run(() => showMoveLessonSheet(context, lessonId: lesson.id, name: name))),
            if (canTrial) _act('mga-trial-move', Icons.swap_horiz, l10n.mgaMoveTrial, () => _run(() => showMoveTrialSheet(context, trialId: lesson.id))),
            if (canTrial) _act('mga-trial-cancel', Icons.event_busy_outlined, l10n.mgaCancelTrial, () => _run(() => showCancelTrialSheet(context, trialId: lesson.id, name: name))),
            if (canMakeup)
              _act('mga-makeup', Icons.history, l10n.mgaMakeup, () async {
                final r = await bookMakeupFor(context, ref, lessonId: lesson.id, learnerName: lesson.learnerName ?? '');
                if (r.refusal != null && mounted) setState(() => _notice = r.refusal);
                if (r.booked && mounted) Navigator.of(context).pop(true);
              }),
            if (canPause) _act('mga-pause', Icons.pause_circle_outline, l10n.mgaPauseStudent, () => _run(() => showPauseStudentSheet(context, ref, learnerId: learnerId, name: lesson.learnerName ?? ''))),
            if (pauseId != null && learnerId != null) _act('mga-return', Icons.play_circle_outline, l10n.mgaReturnNow, () => _run(() => showReturnNowSheet(context, pauseId: pauseId, name: lesson.learnerName ?? ''))),
            if (canCancel) _act('mga-cancel', Icons.event_busy_outlined, l10n.mgaCancelLesson, () => _run(() => showCancelLessonSheet(context, lessonId: lesson.id, name: name))),
            if (canAbsent) _act('mga-teacher-absent', Icons.person_off_outlined, l10n.mgaTeacherAbsent, () => _run(() => showTeacherAbsentSheet(context, lessonId: lesson.id, name: name))),
            if (canLeave) _act('mga-days-off', Icons.beach_access_outlined, l10n.mgaDaysOff, () => _run(() => showDaysOffSheet(context, teacherId: lesson.teacherId, teacherName: teacherName))),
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

Widget _act(String key, IconData icon, String label, VoidCallback onPressed) => Padding(
  padding: const EdgeInsets.only(bottom: 8),
  child: OutlinedButton.icon(key: ValueKey(key), onPressed: onPressed, icon: Icon(icon), label: Text(label)),
);
