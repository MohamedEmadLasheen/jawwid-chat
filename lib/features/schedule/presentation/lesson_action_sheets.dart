import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/lesson.dart';
import '../../../shared/utils/app_clock.dart';
import '../../../shared/utils/clock_time.dart';
import '../../chat_info/data/chat_info_repository.dart' show chatInfoRepositoryProvider;
import '../../chat_info/presentation/info_common.dart';
import '../../chat_info/presentation/lesson_panel_section.dart' show PauseSheet;
import '../../lessons/presentation/lesson_ticket_sheet.dart' show lessonWhen;
import '../../lessons/presentation/makeup_sheet.dart';
import '../../lessons/presentation/slot_chip_picker.dart';
import '../application/schedule_actions_providers.dart';
import '../data/schedule_actions_repository.dart';

/// The lesson actions of the management schedule (the Admin Web's `Panels`, `PauseActions`, `TrialActions` and the group
/// lesson panel). Every sheet asks the server and shows the server's own words when it refuses; a refused form stays open
/// with what the person typed. Each returns true when something changed, so the board reloads.

Future<bool> _open(BuildContext context, WidgetBuilder builder) async {
  final done = await showModalBottomSheet<bool>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (sheet) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(sheet).bottom),
      child: builder(sheet),
    ),
  );
  return done == true;
}

Future<bool> showMoveLessonSheet(BuildContext context, {required String lessonId, required String name}) =>
    _open(context, (_) => MoveLessonSheet(lessonId: lessonId, name: name));

Future<bool> showCancelLessonSheet(BuildContext context, {required String lessonId, required String name}) =>
    _open(context, (_) => _ReasonSheet.cancelLesson(lessonId: lessonId, name: name));

Future<bool> showTeacherAbsentSheet(BuildContext context, {required String lessonId, required String name}) =>
    _open(context, (_) => _ReasonSheet.teacherAbsent(lessonId: lessonId, name: name));

Future<bool> showCancelTrialSheet(BuildContext context, {required String trialId, required String name}) =>
    _open(context, (_) => _ReasonSheet.cancelTrial(trialId: trialId, name: name));

Future<bool> showPauseStudentSheet(BuildContext context, WidgetRef ref, {required String learnerId, required String name}) =>
    _open(context, (_) => PauseSheet(learnerId: learnerId, learnerName: name, repository: ref.read(chatInfoRepositoryProvider)));

Future<bool> showReturnNowSheet(BuildContext context, {required String pauseId, required String name}) =>
    _open(context, (_) => _ReturnNowSheet(pauseId: pauseId, name: name));

Future<bool> showDaysOffSheet(BuildContext context, {required String teacherId, required String teacherName}) =>
    _open(context, (_) => _DaysOffSheet(teacherId: teacherId, teacherName: teacherName));

Future<bool> showBookTrialSheet(BuildContext context) => _open(context, (_) => const TrialSheet());

Future<bool> showMoveTrialSheet(BuildContext context, {required String trialId}) => _open(context, (_) => TrialSheet(trialId: trialId));

Future<bool> showSubstituteSheet(BuildContext context, {required String lessonId, required String teacherId, String? suggestedId}) =>
    _open(context, (_) => _SubstituteSheet(lessonId: lessonId, teacherId: teacherId, suggestedId: suggestedId));

/// Book the make-up an apology or a teacher's absence owes. The server's refusal (nothing is owed) is said here, before any sheet.
/// Returns null when nothing is booked, or the server's words when it refused.
Future<({bool booked, String? refusal})> bookMakeupFor(BuildContext context, WidgetRef ref, {required String lessonId, required String learnerName}) async {
  final l10n = L10n.of(context);
  try {
    await ref.read(lessonRepositoryProvider).makeupSlots(lessonId);
  } catch (e) {
    return (booked: false, refusal: refusalText(e, l10n));
  }
  if (!context.mounted) return (booked: false, refusal: null);
  final booked = await showMakeupSheet(context, LessonTicket(kind: LessonTicketKind.bookMakeup, lessonId: lessonId, learnerName: learnerName));
  return (booked: booked, refusal: null);
}

class _Frame extends StatelessWidget {
  const _Frame({required this.title, required this.children});
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => SafeArea(
    child: SingleChildScrollView(
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing5),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(title, style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: Spacing.spacing3),
          ...children,
        ],
      ),
    ),
  );
}

class _Busy extends StatelessWidget {
  const _Busy();
  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.all(Spacing.spacing6),
    child: Center(child: CircularProgressIndicator()),
  );
}

/// The refused form's words: the server's own, never a raw code.
Widget _refusal(BuildContext context, String? text) => text == null
    ? const SizedBox.shrink()
    : Padding(
        padding: const EdgeInsets.only(top: Spacing.spacing2),
        child: InfoNote(text, error: true, key: const ValueKey('mga-error')),
      );

// ---------------------------------------------------------------------------------------------------------------------
// One reason (cancel a lesson, the teacher's absence, cancel a trial)
// ---------------------------------------------------------------------------------------------------------------------

enum _ReasonKind { cancelLesson, teacherAbsent, cancelTrial }

class _ReasonSheet extends ConsumerStatefulWidget {
  const _ReasonSheet._(this.kind, this.id, this.name);
  factory _ReasonSheet.cancelLesson({required String lessonId, required String name}) => _ReasonSheet._(_ReasonKind.cancelLesson, lessonId, name);
  factory _ReasonSheet.teacherAbsent({required String lessonId, required String name}) => _ReasonSheet._(_ReasonKind.teacherAbsent, lessonId, name);
  factory _ReasonSheet.cancelTrial({required String trialId, required String name}) => _ReasonSheet._(_ReasonKind.cancelTrial, trialId, name);

  final _ReasonKind kind;
  final String id;
  final String name;

  @override
  ConsumerState<_ReasonSheet> createState() => _ReasonSheetState();
}

class _ReasonSheetState extends ConsumerState<_ReasonSheet> {
  final _text = TextEditingController();
  bool _busy = false;
  bool _tried = false;
  String? _error;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _save(L10n l10n) async {
    setState(() {
      _tried = true;
      _error = null;
    });
    final text = _text.text.trim();
    if (text.isEmpty) return;
    setState(() => _busy = true);
    final repo = ref.read(scheduleActionsRepositoryProvider);
    try {
      await switch (widget.kind) {
        _ReasonKind.cancelLesson => repo.cancel(widget.id, text),
        _ReasonKind.teacherAbsent => repo.teacherNoShow(widget.id, text),
        _ReasonKind.cancelTrial => repo.cancelTrial(widget.id, text),
      };
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(e, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final (title, label, required, submit) = switch (widget.kind) {
      _ReasonKind.cancelLesson => (l10n.mgaCancelTitle(widget.name), l10n.mgaReason, l10n.mgaReasonRequired, l10n.mgaCancelSubmit),
      _ReasonKind.teacherAbsent => (l10n.mgaTeacherAbsentTitle(widget.name), l10n.mgaNote, l10n.mgaNoteRequired, l10n.mgaTeacherAbsentSubmit),
      _ReasonKind.cancelTrial => (l10n.mgaCancelTrialTitle(widget.name), l10n.mgaReason, l10n.mgaReasonRequired, l10n.mgaCancelTrialSubmit),
    };
    return _Frame(
      title: title,
      children: [
        TextField(
          key: const ValueKey('mga-reason'),
          controller: _text,
          maxLength: 1000,
          minLines: 2,
          maxLines: 4,
          decoration: InputDecoration(labelText: label, errorText: _tried && _text.text.trim().isEmpty ? required : null),
        ),
        _refusal(context, _error),
        const SizedBox(height: Spacing.spacing3),
        FilledButton(key: const ValueKey('mga-submit'), onPressed: _busy ? null : () => _save(l10n), child: Text(_busy ? l10n.mgaSaving : submit)),
      ],
    );
  }
}

class _ReturnNowSheet extends ConsumerStatefulWidget {
  const _ReturnNowSheet({required this.pauseId, required this.name});
  final String pauseId;
  final String name;

  @override
  ConsumerState<_ReturnNowSheet> createState() => _ReturnNowSheetState();
}

class _ReturnNowSheetState extends ConsumerState<_ReturnNowSheet> {
  bool _busy = false;
  String? _error;

  Future<void> _save(L10n l10n) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(chatInfoRepositoryProvider).endPause(widget.pauseId);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(e, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _Frame(
      title: l10n.mgaReturnNowTitle(widget.name),
      children: [
        InfoNote(l10n.mgaReturnNowHint),
        _refusal(context, _error),
        const SizedBox(height: Spacing.spacing3),
        FilledButton(key: const ValueKey('mga-submit'), onPressed: _busy ? null : () => _save(l10n), child: Text(_busy ? l10n.mgaSaving : l10n.mgaReturnNow)),
      ],
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Move one lesson
// ---------------------------------------------------------------------------------------------------------------------

String _moveRefusal(L10n l10n, String code) => switch (code) {
  'started' => l10n.mgaRefusalStarted,
  'family_already_moved' => l10n.mgaRefusalFamilyMoved,
  'family_monthly_limit' => l10n.mgaRefusalFamilyLimit,
  'too_late' => l10n.mgaRefusalTooLate,
  _ => l10n.mgaRefusalNotMovable,
};

/// "Move this lesson only": the lesson's free times (`GET /lessons/:id/move-slots`), the summary, then `POST /lessons/:id/move`.
class MoveLessonSheet extends ConsumerStatefulWidget {
  const MoveLessonSheet({super.key, required this.lessonId, required this.name});
  final String lessonId;
  final String name;

  @override
  ConsumerState<MoveLessonSheet> createState() => _MoveLessonSheetState();
}

class _MoveLessonSheetState extends ConsumerState<MoveLessonSheet> {
  MoveSlotsOffer? _offer;
  Object? _loadError;
  DateTime? _picked;
  bool _busy = false;
  bool _taken = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final offer = await ref.read(scheduleActionsRepositoryProvider).moveSlots(widget.lessonId);
      if (mounted)
        setState(() {
          _offer = offer;
          _loadError = null;
          _picked = null;
        });
    } catch (e) {
      if (mounted) setState(() => _loadError = e);
    }
  }

  Future<void> _save(L10n l10n) async {
    final at = _picked;
    if (at == null) {
      setState(() => _error = l10n.mgaChooseTime);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _taken = false;
    });
    try {
      await ref.read(scheduleActionsRepositoryProvider).move(widget.lessonId, at);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      final code = e is AppError ? e.code : null;
      setState(() {
        _busy = false;
        _taken = code == 'COMM.LESSON_TEACHER_BUSY';
        _error = refusalText(e, l10n);
      });
      // The time may have just been taken: show what is free now.
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final offer = _offer;
    final String title = l10n.mgaMoveTitle(widget.name);
    if (_loadError != null) return _Frame(title: title, children: [InfoNote(refusalText(_loadError!, l10n), error: true)]);
    if (offer == null) return _Frame(title: title, children: const [_Busy()]);
    if (offer.refusal != null)
      return _Frame(
        title: title,
        children: [InfoNote(_moveRefusal(l10n, offer.refusal!), key: const ValueKey('mga-move-refusal'))],
      );
    final picked = _picked;
    return _Frame(
      title: title,
      children: [
        InfoNote(l10n.mgaMoveHint),
        SlotChipPicker(
          keyPrefix: 'move',
          slots: offer.slots,
          locked: offer.locked != null,
          selected: picked,
          onSelected: (t) => setState(() {
            _picked = t;
            _error = null;
          }),
        ),
        if (picked != null) ...[
          const SizedBox(height: Spacing.spacing3),
          Text(
            l10n.mgaMoveSummary(lessonWhen(context, offer.startsAt), lessonWhen(context, picked)),
            key: const ValueKey('mga-summary'),
            style: const TextStyle(fontWeight: FontWeight.w700),
          ),
          if (offer.leaveSlots.contains(picked.millisecondsSinceEpoch)) InfoNote(l10n.mgaLeaveDayNote),
        ],
        if (_taken) InfoNote(l10n.mgaJustTaken),
        _refusal(context, _error),
        const SizedBox(height: Spacing.spacing3),
        FilledButton(
          key: const ValueKey('mga-submit'),
          onPressed: _busy || offer.locked != null ? null : () => _save(l10n),
          child: Text(_busy ? l10n.mgaSaving : l10n.mgaMoveSave),
        ),
      ],
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// A teacher's days off (absence) and the return from them
// ---------------------------------------------------------------------------------------------------------------------

class _DaysOffSheet extends ConsumerStatefulWidget {
  const _DaysOffSheet({required this.teacherId, required this.teacherName});
  final String teacherId;
  final String teacherName;

  @override
  ConsumerState<_DaysOffSheet> createState() => _DaysOffSheetState();
}

class _DaysOffSheetState extends ConsumerState<_DaysOffSheet> {
  List<TeacherDayOff>? _days;
  Object? _loadError;
  DateTime? _day;
  final _reason = TextEditingController();
  bool _busy = false;
  bool _changed = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final d = await ref.read(scheduleActionsRepositoryProvider).daysOff(widget.teacherId);
      if (mounted) setState(() => _days = d);
    } catch (e) {
      if (mounted) setState(() => _loadError = e);
    }
  }

  Future<void> _run(L10n l10n, Future<void> Function() write) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await write();
      _changed = true;
      _reason.clear();
      _day = null;
      await _load();
    } catch (e) {
      if (mounted) _error = refusalText(e, l10n);
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final repo = ref.read(scheduleActionsRepositoryProvider);
    final now = AppClock.now();
    final days = _days;
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.of(context).pop(_changed);
      },
      child: _Frame(
        title: l10n.mgaDaysOffTitle(widget.teacherName),
        children: [
          if (_loadError != null)
            InfoNote(refusalText(_loadError!, l10n), error: true)
          else if (days == null)
            const _Busy()
          else if (days.isEmpty)
            InfoNote(l10n.mgaDaysOffNone)
          else
            for (final d in days)
              ListTile(
                key: ValueKey('mga-dayoff-${d.date}'),
                contentPadding: EdgeInsets.zero,
                title: Text(dayLabel(context, d.date)),
                subtitle: d.reason == null ? null : Text(d.reason!),
                trailing: TextButton(
                  key: ValueKey('mga-dayoff-return-${d.date}'),
                  onPressed: _busy ? null : () => _run(l10n, () => repo.removeDayOff(widget.teacherId, d.date)),
                  child: Text(l10n.mgaDayOffReturn),
                ),
              ),
          const Divider(),
          Text(l10n.mgaAddDayOff, style: Theme.of(context).textTheme.titleSmall),
          ListTile(
            key: const ValueKey('mga-dayoff-pick'),
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.mgaDayOffDay),
            subtitle: Text(_day == null ? '—' : dayLabel(context, calendarDay(_day!))),
            trailing: const Icon(Icons.event_outlined),
            onTap: () async {
              final d = await showDatePicker(
                context: context,
                initialDate: _day ?? now,
                firstDate: DateTime(now.year, now.month, now.day),
                lastDate: now.add(const Duration(days: 730)),
              );
              if (d != null) setState(() => _day = d);
            },
          ),
          TextField(
            controller: _reason,
            maxLength: 500,
            decoration: InputDecoration(labelText: l10n.mgaDayOffReason),
          ),
          _refusal(context, _error),
          const SizedBox(height: Spacing.spacing2),
          FilledButton(
            key: const ValueKey('mga-dayoff-add'),
            onPressed: _busy || _day == null ? null : () => _run(l10n, () => repo.addDayOff(widget.teacherId, calendarDay(_day!), _reason.text)),
            child: Text(_busy ? l10n.mgaSaving : l10n.mgaAddDayOff),
          ),
          TextButton(onPressed: () => Navigator.of(context).pop(_changed), child: Text(l10n.mgaClose)),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// A group lesson (PD-94): postpone for everyone, a substitute teacher
// ---------------------------------------------------------------------------------------------------------------------

class _SubstituteSheet extends ConsumerStatefulWidget {
  const _SubstituteSheet({required this.lessonId, required this.teacherId, this.suggestedId});
  final String lessonId;
  final String teacherId;
  final String? suggestedId;

  @override
  ConsumerState<_SubstituteSheet> createState() => _SubstituteSheetState();
}

class _SubstituteSheetState extends ConsumerState<_SubstituteSheet> {
  List<PickTeacher>? _teachers;
  Object? _loadError;
  String? _chosen;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _chosen = widget.suggestedId;
    ref
        .read(scheduleActionsRepositoryProvider)
        .substituteTeachers()
        .then(
          (t) {
            if (mounted)
              setState(
                () => _teachers = [
                  for (final x in t)
                    if (x.id != widget.teacherId) x,
                ],
              );
          },
          onError: (Object e) {
            if (mounted) setState(() => _loadError = e);
          },
        );
  }

  Future<void> _save(L10n l10n) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(scheduleActionsRepositoryProvider).substitute(widget.lessonId, _chosen!);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(e, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final teachers = _teachers;
    final name = teachers?.where((t) => t.id == _chosen).map((t) => t.name).firstOrNull;
    return _Frame(
      title: l10n.mgaSubstitute,
      children: [
        if (_loadError != null)
          InfoNote(refusalText(_loadError!, l10n), error: true)
        else if (teachers == null)
          const _Busy()
        else ...[
          ListTile(
            key: const ValueKey('mga-sub-pick'),
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.mgaSubstitutePick),
            subtitle: Text(name ?? '—'),
            trailing: const Icon(Icons.arrow_drop_down),
            onTap: () async {
              final p = await showSearchablePicker<String>(
                context,
                title: l10n.mgaSubstitutePick,
                selected: _chosen,
                options: [for (final t in teachers) PickerOption(value: t.id, label: t.name)],
              );
              if (p != null) setState(() => _chosen = p.value);
            },
          ),
          if (_chosen != null && _chosen == widget.suggestedId) InfoNote(l10n.mgaSubstituteSuggested),
          _refusal(context, _error),
          const SizedBox(height: Spacing.spacing3),
          FilledButton(
            key: const ValueKey('mga-submit'),
            onPressed: _busy || _chosen == null ? null : () => _save(l10n),
            child: Text(_busy ? l10n.mgaSaving : l10n.mgaSubstituteConfirm),
          ),
        ],
      ],
    );
  }
}

/// The group's own part of a group lesson's details: who is in it, and (only when the server says `canManage`) postpone and
/// substitute. A student-private action is never offered here.
class GroupLessonActions extends ConsumerStatefulWidget {
  const GroupLessonActions({super.key, required this.lessonId, required this.teacherId, required this.open, required this.onChanged});
  final String lessonId;
  final String teacherId;
  final bool open;
  final VoidCallback onChanged;

  @override
  ConsumerState<GroupLessonActions> createState() => _GroupLessonActionsState();
}

class _GroupLessonActionsState extends ConsumerState<GroupLessonActions> {
  late final Future<GroupLessonInfo> _info = ref.read(scheduleActionsRepositoryProvider).group(widget.lessonId);
  bool _busy = false;
  String? _error;

  Future<void> _postpone(L10n l10n) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(scheduleActionsRepositoryProvider).postpone(widget.lessonId);
      widget.onChanged();
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(e, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return FutureBuilder<GroupLessonInfo>(
      future: _info,
      builder: (context, snap) {
        if (snap.hasError) return InfoNote(l10n.mgaStudentsHidden, key: const ValueKey('mga-students-hidden'));
        final info = snap.data;
        if (info == null) return const _Busy();
        final may = info.canManage && widget.open;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l10n.mgaGroupStudents, style: theme.textTheme.titleSmall),
            for (final s in info.students)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Row(
                  children: [
                    Expanded(child: Text(s.name)),
                    if (s.present != null) Text(s.present! ? l10n.mgaPresent : l10n.mgaAbsent, style: theme.textTheme.bodySmall),
                  ],
                ),
              ),
            if (may) ...[
              const SizedBox(height: Spacing.spacing2),
              InfoNote(l10n.mgaPostponeHint),
              OutlinedButton(key: const ValueKey('mga-postpone'), onPressed: _busy ? null : () => _postpone(l10n), child: Text(l10n.mgaPostpone)),
              const SizedBox(height: Spacing.spacing2),
              OutlinedButton(
                key: const ValueKey('mga-substitute'),
                onPressed: _busy
                    ? null
                    : () async {
                        final done = await showSubstituteSheet(
                          context,
                          lessonId: widget.lessonId,
                          teacherId: widget.teacherId,
                          suggestedId: info.suggestedSubstituteId,
                        );
                        if (done) widget.onChanged();
                      },
                child: Text(l10n.mgaSubstitute),
              ),
            ],
            _refusal(context, _error),
          ],
        );
      },
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Book a trial / move it
// ---------------------------------------------------------------------------------------------------------------------

/// A trial: new (students, teacher, length, time) or, with [trialId], moved (teacher, length, time). The server decides who may
/// and what is refused (`POST /trials`, `POST /trials/:id/reschedule`); Sales books trials only.
class TrialSheet extends ConsumerStatefulWidget {
  const TrialSheet({super.key, this.trialId});
  final String? trialId;

  @override
  ConsumerState<TrialSheet> createState() => _TrialSheetState();
}

class _TrialSheetState extends ConsumerState<TrialSheet> {
  TrialBrief? _editing;
  List<PickTeacher>? _teachers;
  Object? _loadError;
  final _names = [TextEditingController()];
  final _levels = [TextEditingController()];
  final _length = TextEditingController(text: '30');
  String? _teacherId;
  List<DateTime> _slots = const [];
  DateTime? _picked;
  bool _tried = false;
  bool _busy = false;
  String? _error;

  bool get _isEdit => widget.trialId != null;

  @override
  void initState() {
    super.initState();
    _init();
  }

  @override
  void dispose() {
    for (final c in [..._names, ..._levels, _length]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _init() async {
    final repo = ref.read(scheduleActionsRepositoryProvider);
    try {
      final teachers = await repo.trialTeachers();
      TrialBrief? editing;
      if (_isEdit) editing = await repo.trial(widget.trialId!);
      if (!mounted) return;
      setState(() {
        _teachers = teachers;
        _editing = editing;
        if (editing != null) {
          _teacherId = editing.teacherId;
          _length.text = '${editing.durationMinutes}';
        }
      });
      await _loadSlots();
    } catch (e) {
      if (mounted) setState(() => _loadError = e);
    }
  }

  int? get _minutes {
    final n = int.tryParse(_length.text.trim());
    return n != null && n >= 15 && n <= 120 ? n : null;
  }

  Future<void> _loadSlots() async {
    final teacher = _teacherId;
    final minutes = _minutes;
    if (teacher == null || minutes == null) {
      setState(() => _slots = const []);
      return;
    }
    try {
      final s = await ref.read(scheduleActionsRepositoryProvider).trialSlots(teacher, minutes);
      if (mounted) setState(() => _slots = s);
    } catch (e) {
      if (mounted) setState(() => _error = refusalText(e, L10n.of(context)));
    }
  }

  Future<void> _other() async {
    final now = AppClock.now();
    final day = await showDatePicker(
      context: context,
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: now.add(const Duration(days: 365)),
      initialDate: _picked ?? now,
    );
    if (day == null || !mounted) return;
    final time = await showTime12(context, initialTime: TimeOfDay.fromDateTime(now.add(const Duration(hours: 1))));
    if (time == null || !mounted) return;
    setState(() => _picked = AppClock.wallClock(day.year, day.month, day.day, time.hour, time.minute));
  }

  Future<void> _save(L10n l10n) async {
    setState(() {
      _tried = true;
      _error = null;
    });
    final minutes = _minutes;
    final at = _picked;
    final unnamed = !_isEdit && _names.any((c) => c.text.trim().isEmpty);
    if (unnamed || _teacherId == null || minutes == null || at == null) return;
    setState(() => _busy = true);
    final repo = ref.read(scheduleActionsRepositoryProvider);
    try {
      if (_isEdit) {
        await repo.rescheduleTrial(widget.trialId!, teacherId: _teacherId!, startsAt: at, minutes: minutes);
      } else {
        await repo.bookTrial(
          students: [for (var i = 0; i < _names.length; i++) TrialStudentDraft(name: _names[i].text, level: _levels[i].text)],
          teacherId: _teacherId!,
          startsAt: at,
          minutes: minutes,
        );
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(e, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final editing = _editing;
    final title = editing == null ? l10n.mgaBookTrial : l10n.mgaEditTrialTitle(editing.name);
    final teachers = _teachers;
    if (_loadError != null) return _Frame(title: title, children: [InfoNote(refusalText(_loadError!, l10n), error: true)]);
    if (teachers == null) return _Frame(title: title, children: const [_Busy()]);
    final teacherName = teachers.where((t) => t.id == _teacherId).map((t) => t.name).firstOrNull;
    return _Frame(
      title: title,
      children: [
        if (editing != null)
          InfoNote(l10n.mgaNowBooked(lessonWhen(context, editing.startsAt)))
        else ...[
          for (var i = 0; i < _names.length; i++) ...[
            Row(
              children: [
                Expanded(
                  child: TextField(
                    key: ValueKey('mga-student-name-$i'),
                    controller: _names[i],
                    decoration: InputDecoration(
                      labelText: l10n.mgaStudentName,
                      errorText: _tried && _names[i].text.trim().isEmpty ? l10n.mgaMissingStudent : null,
                    ),
                  ),
                ),
                if (_names.length > 1)
                  IconButton(
                    tooltip: l10n.mgaRemoveStudent,
                    icon: const Icon(Icons.remove_circle_outline),
                    onPressed: () => setState(() {
                      _names.removeAt(i).dispose();
                      _levels.removeAt(i).dispose();
                    }),
                  ),
              ],
            ),
            TextField(
              controller: _levels[i],
              decoration: InputDecoration(labelText: l10n.mgaStudentLevel),
            ),
            const SizedBox(height: Spacing.spacing2),
          ],
          if (_names.length < 10)
            TextButton.icon(
              key: const ValueKey('mga-add-student'),
              onPressed: () => setState(() {
                _names.add(TextEditingController());
                _levels.add(TextEditingController(text: _levels.last.text));
              }),
              icon: const Icon(Icons.add),
              label: Text(l10n.mgaAddStudent),
            ),
        ],
        ListTile(
          key: const ValueKey('mga-trial-teacher'),
          contentPadding: EdgeInsets.zero,
          title: Text(l10n.mgaTeacher),
          subtitle: Text(teacherName ?? '—'),
          trailing: const Icon(Icons.arrow_drop_down),
          onTap: teachers.isEmpty
              ? null
              : () async {
                  final p = await showSearchablePicker<String>(
                    context,
                    title: l10n.mgaTeacher,
                    selected: _teacherId,
                    options: [for (final t in teachers) PickerOption(value: t.id, label: t.name)],
                  );
                  if (p == null) return;
                  setState(() {
                    _teacherId = p.value;
                    _picked = null;
                  });
                  await _loadSlots();
                },
        ),
        if (_tried && _teacherId == null) InfoNote(l10n.mgaMissingTeacher, error: true),
        TextField(
          key: const ValueKey('mga-trial-length'),
          controller: _length,
          keyboardType: TextInputType.number,
          decoration: InputDecoration(
            labelText: l10n.mgaLength,
            helperText: l10n.mgaLengthHint,
            errorText: _tried && _minutes == null ? l10n.mgaMissingLength : null,
          ),
          onChanged: (_) {
            _picked = null;
            _loadSlots();
          },
        ),
        const SizedBox(height: Spacing.spacing3),
        if (_teacherId != null && _minutes != null) ...[
          SlotChipPicker(keyPrefix: 'trial', slots: _slots, selected: _picked, onSelected: (t) => setState(() => _picked = t)),
          OutlinedButton.icon(
            key: const ValueKey('mga-trial-other'),
            onPressed: _other,
            icon: const Icon(Icons.edit_calendar_outlined),
            label: Text(l10n.mgaOtherTime),
          ),
          if (_picked != null)
            Padding(
              padding: const EdgeInsets.only(top: Spacing.spacing2),
              child: Text(lessonWhen(context, _picked!), style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w700)),
            ),
        ],
        if (_tried && _picked == null) InfoNote(l10n.mgaChooseTime, error: true),
        _refusal(context, _error),
        const SizedBox(height: Spacing.spacing3),
        FilledButton(
          key: const ValueKey('mga-submit'),
          onPressed: _busy ? null : () => _save(l10n),
          child: Text(_busy ? l10n.mgaSaving : (_isEdit ? l10n.saveAction : l10n.mgaBook)),
        ),
      ],
    );
  }
}
