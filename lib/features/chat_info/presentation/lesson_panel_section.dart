import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../application/chat_info_providers.dart';
import '../data/chat_info_repository.dart';
import '../domain/chat_info_models.dart';
import 'info_common.dart';

/// Each child's package, lessons and apologies (the Admin Web's `LessonPanel`), with the changes the server
/// offers: pause the package, change a lesson's length, change how a lesson counts. Nothing is drawn unless the
/// server answered the panel; the action buttons follow the server's own `canAct` and per-lesson `acts`.
class LessonPanelSection extends ConsumerWidget {
  const LessonPanelSection({super.key, required this.conversationId});

  final String conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final panel = ref.watch(infoLessonPanelProvider(conversationId));
    final l10n = L10n.of(context);
    return switch (panel) {
      AsyncData(:final value) when value.children.isNotEmpty => InfoSection(
          title: l10n.ciLessonsTitle,
          children: [for (final c in value.children) _ChildCard(conversationId: conversationId, child: c, canAct: value.canAct)],
        ),
      _ => const SizedBox.shrink(),
    };
  }
}

const _pauseReasons = ['exams', 'teacher_emergency', 'travel', 'health', 'holiday', 'other'];

String pauseReasonName(L10n l10n, String code) => switch (code) {
      'exams' => l10n.ciPauseExams,
      'teacher_emergency' => l10n.ciPauseTeacherEmergency,
      'travel' => l10n.ciPauseTravel,
      'health' => l10n.ciPauseHealth,
      'holiday' => l10n.ciPauseHoliday,
      _ => l10n.ciPauseOther,
    };

String lessonStateName(L10n l10n, String state) => switch (state) {
      'upcoming' => l10n.ciStateUpcoming,
      'waiting_report' => l10n.ciStateWaitingReport,
      'counted' => l10n.ciStateCounted,
      'not_counted' => l10n.ciStateNotCounted,
      'returned' => l10n.ciStateReturned,
      'makeup_owed' => l10n.ciStateMakeupOwed,
      'made_up' => l10n.ciStateMadeUp,
      'paused' => l10n.ciStatePaused,
      'moved' => l10n.ciStateMoved,
      'cancelled' => l10n.ciStateCancelled,
      'voided' => l10n.ciStateVoided,
      _ => state,
    };

class _ChildCard extends ConsumerWidget {
  const _ChildCard({required this.conversationId, required this.child, required this.canAct});

  final String conversationId;
  final PanelChild child;
  final bool canAct;

  void _refresh(WidgetRef ref) => ref.invalidate(infoLessonPanelProvider(conversationId));

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final repo = ref.watch(chatInfoRepositoryProvider);
    final now = DateTime.now();
    // A short window: what is coming and what just happened, never the whole history of a long package.
    final lessons = child.lessons.where((l) => l.startsAt.isAfter(now.subtract(const Duration(days: 14)))).take(8).toList();
    final pause = child.pause;
    final title = child.subjectName == null ? child.learnerName : '${child.learnerName} · ${child.subjectName}';

    return Card(
      key: ValueKey('ci-panel-${child.learnerId}-${child.subjectName ?? ''}'),
      margin: const EdgeInsets.only(bottom: Spacing.spacing3),
      child: Padding(
        padding: const EdgeInsets.all(Spacing.spacing4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: theme.textTheme.titleMedium),
            const SizedBox(height: Spacing.spacing2),
            if (child.lessonsIncluded == null)
              Text(l10n.ciNoPackage)
            else
              Text(
                child.finished
                    ? l10n.ciPackageFinished(child.lessonsIncluded!)
                    : l10n.ciPackageLeft('${child.lessonsLeft ?? 0}', child.lessonsIncluded!),
                key: ValueKey('ci-package-${child.learnerId}'),
                style: theme.textTheme.bodyLarge?.copyWith(color: child.finished ? tokens.colorStatusDangerFg : null),
              ),
            if (child.endsOn != null) Text(l10n.ciPackageEnds(dayLabel(context, child.endsOn))),
            Text(l10n.ciApologies('${child.apologiesUsed}', '${child.apologyAllowance}'), key: ValueKey('ci-apologies-${child.learnerId}')),
            if (pause != null) ...[
              const SizedBox(height: Spacing.spacing2),
              Text(
                pause.returnOn == null ? l10n.ciPausedNoReturn(dayLabel(context, pause.startsOn)) : l10n.ciPausedUntil(dayLabel(context, pause.returnOn)),
                key: ValueKey('ci-pause-${child.learnerId}'),
                style: theme.textTheme.bodyMedium?.copyWith(color: tokens.colorStatusWarningFg, fontWeight: FontWeight.w600),
              ),
            ],
            if (canAct && child.lessonsIncluded != null)
              Wrap(
                spacing: Spacing.spacing2,
                children: [
                  if (pause == null)
                    TextButton.icon(
                      key: ValueKey('ci-pause-open-${child.learnerId}'),
                      onPressed: () async {
                        final done = await showInfoSheet<bool>(context, (_) => PauseSheet(learnerId: child.learnerId, learnerName: child.learnerName, repository: repo));
                        if (done == true) _refresh(ref);
                      },
                      icon: const Icon(Icons.pause_circle_outline),
                      label: Text(l10n.ciPause),
                    )
                  else ...[
                    TextButton(
                      key: ValueKey('ci-pause-move-${child.learnerId}'),
                      onPressed: () async {
                        final until = await showDatePicker(
                          context: context,
                          initialDate: (parseDay(pause.returnOn) ?? DateTime.now()).add(const Duration(days: 1)),
                          firstDate: DateTime.now(),
                          lastDate: DateTime.now().add(const Duration(days: 730)),
                        );
                        if (until == null || !context.mounted) return;
                        await _guarded(context, () => repo.movePause(pause.id, calendarDay(until)));
                        _refresh(ref);
                      },
                      child: Text(l10n.ciPauseMove),
                    ),
                    TextButton(
                      key: ValueKey('ci-pause-end-${child.learnerId}'),
                      onPressed: () async {
                        await _guarded(context, () => repo.endPause(pause.id));
                        _refresh(ref);
                      },
                      child: Text(l10n.ciPauseEnd),
                    ),
                  ],
                ],
              ),
            if (lessons.isNotEmpty) ...[
              const Divider(),
              for (final lesson in lessons)
                ListTile(
                  key: ValueKey('ci-lesson-${lesson.id}'),
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: Text(DateFormat.MMMEd(locale).add_jm().format(lesson.startsAt.toLocal())),
                  subtitle: Text([
                    lessonStateName(l10n, lesson.state),
                    if (lesson.marker != null) (Localizations.localeOf(context).languageCode == 'ar' ? lesson.marker!.ar : lesson.marker!.en),
                  ].where((s) => s.isNotEmpty).join(' · ')),
                  trailing: (lesson.mayChangeLength || lesson.mayUndoLength || lesson.mayCount || lesson.mayNotCount || lesson.mayRewrite)
                      ? IconButton(
                          key: ValueKey('ci-lesson-actions-${lesson.id}'),
                          tooltip: l10n.ciLessonActions,
                          icon: const Icon(Icons.more_horiz),
                          onPressed: () => _lessonActions(context, ref, repo, lesson),
                        )
                      : null,
                ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _lessonActions(BuildContext context, WidgetRef ref, ChatInfoRepository repo, PanelLesson lesson) async {
    final l10n = L10n.of(context);
    final picked = await showSearchablePicker<String>(
      context,
      title: l10n.ciLessonActions,
      options: [
        if (lesson.mayChangeLength) PickerOption(value: 'length', label: l10n.ciLengthChange),
        if (lesson.mayUndoLength) PickerOption(value: 'undo', label: l10n.ciLengthUndo),
        if (lesson.mayCount) PickerOption(value: 'count', label: l10n.ciCountAction),
        if (lesson.mayNotCount) PickerOption(value: 'not_count', label: l10n.ciNotCountAction),
        if (lesson.mayRewrite) PickerOption(value: 'rewrite', label: l10n.ciRewriteAction),
      ],
    );
    if (picked == null || !context.mounted) return;
    switch (picked.value) {
      case 'length':
        final done = await showInfoSheet<bool>(context, (_) => _LengthSheet(lesson: lesson, repository: repo));
        if (done == true) _refresh(ref);
      case 'undo':
        await _guarded(context, () => repo.undoLength(lesson.id));
        _refresh(ref);
      default:
        final done = await showInfoSheet<bool>(context, (_) => _CountingSheet(lesson: lesson, action: picked.value, repository: repo));
        if (done == true) _refresh(ref);
    }
  }
}

/// Runs a one-tap write and says the server's refusal if it gives one.
Future<void> _guarded(BuildContext context, Future<void> Function() run) async {
  final l10n = L10n.of(context);
  final messenger = ScaffoldMessenger.of(context);
  try {
    await run();
  } catch (error) {
    messenger.showSnackBar(SnackBar(content: Text(refusalText(error, l10n))));
  }
}

/// Pause one student (`POST /learners/:id/suspensions`, temporary). Also used by the management student page.
class PauseSheet extends StatefulWidget {
  const PauseSheet({super.key, required this.learnerId, required this.learnerName, required this.repository});

  final String learnerId;
  final String learnerName;
  final ChatInfoRepository repository;

  @override
  State<PauseSheet> createState() => _PauseSheetState();
}

class _PauseSheetState extends State<PauseSheet> {
  String _reason = 'exams';
  DateTime _from = DateTime.now();
  DateTime? _until;
  final _note = TextEditingController();
  bool _busy = false;
  bool _tried = false;
  String? _error;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _save(L10n l10n) async {
    setState(() {
      _tried = true;
      _error = null;
    });
    final until = _until;
    if (until == null || !until.isAfter(_from)) return;
    setState(() => _busy = true);
    try {
      await widget.repository.pause(widget.learnerId,
          reason: _reason, note: _note.text, startsOn: calendarDay(_from), returnOn: calendarDay(until));
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(error, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final invalid = _tried && (_until == null || !_until!.isAfter(_from));
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('${l10n.ciPauseTitle}: ${widget.learnerName}', style: Theme.of(context).textTheme.titleLarge),
          InfoNote(l10n.ciPauseHint),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.ciPauseReason),
            subtitle: Text(pauseReasonName(l10n, _reason)),
            trailing: const Icon(Icons.arrow_drop_down),
            onTap: () async {
              final p = await showSearchablePicker<String>(context,
                  title: l10n.ciPauseReason, selected: _reason, options: [for (final r in _pauseReasons) PickerOption(value: r, label: pauseReasonName(l10n, r))]);
              if (p != null) setState(() => _reason = p.value);
            },
          ),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.ciPauseFrom),
            subtitle: Text(dayLabel(context, calendarDay(_from))),
            trailing: const Icon(Icons.event_outlined),
            onTap: () async {
              final d = await showDatePicker(context: context, initialDate: _from, firstDate: DateTime.now().subtract(const Duration(days: 1)), lastDate: DateTime.now().add(const Duration(days: 730)));
              if (d != null) setState(() => _from = d);
            },
          ),
          ListTile(
            key: const ValueKey('ci-pause-until'),
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.ciPauseUntil),
            subtitle: Text(_until == null ? '—' : dayLabel(context, calendarDay(_until!))),
            trailing: const Icon(Icons.event_outlined),
            onTap: () async {
              final d = await showDatePicker(
                  context: context, initialDate: _from.add(const Duration(days: 7)), firstDate: _from, lastDate: DateTime.now().add(const Duration(days: 1095)));
              if (d != null) setState(() => _until = d);
            },
          ),
          if (invalid) InfoNote(l10n.ciPauseDatesInvalid, error: true),
          TextField(controller: _note, maxLength: 1000, minLines: 1, maxLines: 3, decoration: InputDecoration(labelText: l10n.ciNote)),
          if (_error != null) InfoNote(_error!, error: true),
          const SizedBox(height: Spacing.spacing3),
          FilledButton(key: const ValueKey('ci-pause-save'), onPressed: _busy ? null : () => _save(l10n), child: Text(_busy ? l10n.ciSaving : l10n.ciPauseSave)),
        ],
      ),
    );
  }
}

class _LengthSheet extends StatefulWidget {
  const _LengthSheet({required this.lesson, required this.repository});

  final PanelLesson lesson;
  final ChatInfoRepository repository;

  @override
  State<_LengthSheet> createState() => _LengthSheetState();
}

class _LengthSheetState extends State<_LengthSheet> {
  late final Future<LengthOptions> _options = widget.repository.lengthOptions(widget.lesson.id);
  String _mode = 'merge';
  String _scope = 'this';
  final _minutes = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _minutes.dispose();
    super.dispose();
  }

  Future<void> _save(L10n l10n, LengthOptions o) async {
    final minutes = int.tryParse(_minutes.text.trim());
    if (_mode == 'extend' && (minutes == null || minutes < o.minMinutes || minutes > o.maxMinutes || minutes == o.minutes)) {
      setState(() => _error = l10n.ciMinutesInvalid('${o.minMinutes}', '${o.maxMinutes}'));
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.repository.changeLength(widget.lesson.id, mode: _mode, minutes: minutes, scope: _scope);
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(error, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return FutureBuilder<LengthOptions>(
      future: _options,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: InfoNote(refusalText(snapshot.error!, l10n), error: true));
        }
        final o = snapshot.data;
        if (o == null) return const Padding(padding: EdgeInsets.all(Spacing.spacing6), child: Center(child: CircularProgressIndicator()));
        // The server says which of the two it offers on this lesson, and why not.
        if (_mode == 'merge' && !o.mergeAvailable && o.extendAvailable) _mode = 'extend';
        return SingleChildScrollView(
          padding: const EdgeInsets.all(Spacing.spacing4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(l10n.ciLengthChange, style: Theme.of(context).textTheme.titleLarge),
              InfoNote(l10n.ciLengthNow(o.minutes)),
              RadioGroup<String>(
                groupValue: _mode,
                onChanged: (v) => setState(() => _mode = v ?? _mode),
                child: Column(
                  children: [
                    RadioListTile<String>(
                      key: const ValueKey('ci-length-merge'),
                      value: 'merge',
                      enabled: o.mergeAvailable,
                      title: Text(l10n.ciLengthMerge),
                      subtitle: o.mergeAvailable || o.mergeRefusal == null ? null : Text(o.mergeRefusal!),
                    ),
                    RadioListTile<String>(
                      key: const ValueKey('ci-length-extend'),
                      value: 'extend',
                      enabled: o.extendAvailable,
                      title: Text(l10n.ciLengthExtend),
                      subtitle: o.extendAvailable || o.extendRefusal == null ? null : Text(o.extendRefusal!),
                    ),
                  ],
                ),
              ),
              if (_mode == 'extend') ...[
                TextField(
                  key: const ValueKey('ci-length-minutes'),
                  controller: _minutes,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(labelText: l10n.ciLengthMinutes),
                ),
                RadioGroup<String>(
                  groupValue: _scope,
                  onChanged: (v) => setState(() => _scope = v ?? _scope),
                  child: Column(children: [
                    RadioListTile<String>(value: 'this', title: Text(l10n.ciScopeThis)),
                    RadioListTile<String>(value: 'rest', title: Text(l10n.ciScopeRest)),
                  ]),
                ),
              ],
              if (_error != null) InfoNote(_error!, error: true),
              const SizedBox(height: Spacing.spacing3),
              FilledButton(
                key: const ValueKey('ci-length-save'),
                onPressed: _busy || (!o.mergeAvailable && !o.extendAvailable) ? null : () => _save(l10n, o),
                child: Text(_busy ? l10n.ciSaving : l10n.ciLengthConfirm),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _CountingSheet extends StatefulWidget {
  const _CountingSheet({required this.lesson, required this.action, required this.repository});

  final PanelLesson lesson;
  final String action;
  final ChatInfoRepository repository;

  @override
  State<_CountingSheet> createState() => _CountingSheetState();
}

class _CountingSheetState extends State<_CountingSheet> {
  late final Future<List<CountingReason>> _reasons = widget.repository.countingReasons(widget.action);
  CountingReason? _reason;
  final _note = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _save(L10n l10n) async {
    final r = _reason;
    if (r == null || (r.requiresText && _note.text.trim().isEmpty)) {
      setState(() => _error = l10n.ciReasonRequired);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.repository.decide(widget.lesson.id, action: widget.action, reasonCode: r.code, note: _note.text);
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(error, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final ar = Localizations.localeOf(context).languageCode == 'ar';
    final title = switch (widget.action) {
      'count' => l10n.ciCountAction,
      'not_count' => l10n.ciNotCountAction,
      _ => l10n.ciRewriteAction,
    };
    return FutureBuilder<List<CountingReason>>(
      future: _reasons,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: InfoNote(refusalText(snapshot.error!, l10n), error: true));
        }
        final reasons = snapshot.data;
        if (reasons == null) return const Padding(padding: EdgeInsets.all(Spacing.spacing6), child: Center(child: CircularProgressIndicator()));
        return SingleChildScrollView(
          padding: const EdgeInsets.all(Spacing.spacing4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(title, style: Theme.of(context).textTheme.titleLarge),
              ListTile(
                key: const ValueKey('ci-count-reason'),
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.ciReason),
                subtitle: Text(_reason == null ? '—' : (ar ? _reason!.labelAr : _reason!.labelEn)),
                trailing: const Icon(Icons.arrow_drop_down),
                onTap: () async {
                  final p = await showSearchablePicker<CountingReason>(context,
                      title: l10n.ciReason, options: [for (final r in reasons) PickerOption(value: r, label: ar ? r.labelAr : r.labelEn)]);
                  if (p != null) setState(() => _reason = p.value);
                },
              ),
              TextField(controller: _note, maxLength: 1000, minLines: 1, maxLines: 3, decoration: InputDecoration(labelText: l10n.ciNote)),
              if (_error != null) InfoNote(_error!, error: true),
              FilledButton(key: const ValueKey('ci-count-save'), onPressed: _busy ? null : () => _save(l10n), child: Text(_busy ? l10n.ciSaving : l10n.ciSave)),
            ],
          ),
        );
      },
    );
  }
}
