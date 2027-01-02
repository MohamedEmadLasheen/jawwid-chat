import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/clock_time.dart';
import '../data/chat_info_repository.dart';
import '../domain/chat_info_models.dart';
import 'info_common.dart';

const _transferReasons = ['family_request', 'teacher_request', 'schedule_fit', 'level_fit', 'quality', 'teacher_leaving', 'other'];

String transferReasonName(L10n l10n, String code) => switch (code) {
      'family_request' => l10n.ciReasonFamilyRequest,
      'teacher_request' => l10n.ciReasonTeacherRequest,
      'schedule_fit' => l10n.ciReasonScheduleFit,
      'level_fit' => l10n.ciReasonLevelFit,
      'quality' => l10n.ciReasonQuality,
      'teacher_leaving' => l10n.ciReasonTeacherLeaving,
      _ => l10n.ciReasonOther,
    };

/// A weekly time read off a real start instant: "Monday 5:00 PM".
String weeklyLabel(BuildContext context, String nextStartsAt, int weekday, String start) {
  final at = DateTime.tryParse(nextStartsAt)?.toLocal();
  if (at == null) return '${weekdayName(context, weekday)} ${formatWallClock(context, start)}';
  final locale = Localizations.localeOf(context).toLanguageTag();
  return '${DateFormat.EEEE(locale).format(at)} ${DateFormat.jm(locale).format(at)}';
}

/// PD-31: change the teacher of every child of the group taught by the outgoing teacher, in one server transaction;
/// the group (members, messages, files) stays. Pick the new teacher, read the preview (free or busy per weekly
/// time; a busy time is replaced from the new teacher's free times before Confirm), say why, confirm. The server
/// decides who may and what is free; a refusal is shown as it words it.
///
/// The same sheet serves ONE STUDENT (the management student page): pass [preview] and [confirm], which then replace the
/// group's `teacher-preview` and `teacher` calls with the student's `transfer-preview` and `transfer`. Without them
/// nothing changes for the group flow.
class ChangeTeacherSheet extends StatefulWidget {
  const ChangeTeacherSheet({super.key, required this.conversationId, required this.name, required this.repository, this.preview, this.confirm});

  final String conversationId;
  final String name;
  final ChatInfoRepository repository;

  /// Reads the preview for one student instead of the group.
  final Future<TeacherPreview> Function(String toTeacherId)? preview;

  /// Sends the change for one student instead of the group: the new teacher, the reason, the hand-over note and the
  /// full new weekly set of the student (empty when nothing was busy).
  final Future<void> Function({required String toTeacherId, required String reason, String? handoverNote, required List<WeeklyTime> slots})? confirm;

  @override
  State<ChangeTeacherSheet> createState() => _ChangeTeacherSheetState();
}

class _ChangeTeacherSheetState extends State<ChangeTeacherSheet> {
  late final Future<List<TeacherCandidate>> _candidates = widget.repository.teacherCandidates();
  TeacherCandidate? _to;
  ({String id, String name})? _from;
  TeacherPreview? _preview;
  bool _loadingPreview = false;
  String? _previewError;
  // learnerId -> options of the new teacher; learnerId -> slot index -> chosen option.
  final Map<String, List<ScheduleOption>> _options = {};
  final Map<String, Map<int, ScheduleOption>> _picked = {};
  String _reason = 'family_request';
  final _handover = TextEditingController();
  bool _busy = false;
  bool _tried = false;
  String? _error;

  @override
  void dispose() {
    _handover.dispose();
    super.dispose();
  }

  Future<void> _loadPreview(L10n l10n) async {
    final to = _to;
    if (to == null) return;
    setState(() {
      _loadingPreview = true;
      _previewError = null;
      _preview = null;
      _picked.clear();
    });
    try {
      final p = widget.preview != null ? await widget.preview!(to.id) : await widget.repository.teacherPreview(widget.conversationId, toTeacherId: to.id, fromTeacherId: _from?.id);
      for (final l in p.learners.where((l) => l.hasBusy)) {
        _options[l.id] = await widget.repository.scheduleOptions(l.id, to.id);
      }
      if (mounted) {
        setState(() {
          _preview = p;
          _loadingPreview = false;
        });
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _loadingPreview = false;
          _previewError = refusalText(error, l10n);
        });
      }
    }
  }

  bool get _needsFrom => (_preview?.groupTeachers.length ?? 0) > 1 && _from == null;

  List<PreviewLearner> get _learners => _needsFrom ? const [] : _preview?.learners ?? const [];

  bool get _resolved => _learners.where((l) => l.hasBusy).every((l) {
        final picked = _picked[l.id] ?? const {};
        return [for (var i = 0; i < l.slots.length; i++) if (!l.slots[i].free) i].every(picked.containsKey);
      });

  bool get _ready => _preview != null && _preview!.locked == null && _learners.isNotEmpty && _resolved;

  /// The child's FULL new weekly set: kept times (the new teacher's clock), then each replacement.
  List<WeeklyTime> _newSet(PreviewLearner l) {
    final set = <WeeklyTime>[];
    for (var i = 0; i < l.slots.length; i++) {
      final s = l.slots[i];
      if (s.free) {
        final byNext = (_options[l.id] ?? const []).where((o) => o.nextStartsAt == s.nextStartsAt).firstOrNull;
        set.add(s.keptAs ?? (byNext != null ? WeeklyTime(byNext.weekday, byNext.start) : WeeklyTime(s.weekday, s.start)));
      } else {
        final p = _picked[l.id]?[i];
        if (p != null) set.add(WeeklyTime(p.weekday, p.start));
      }
    }
    return set;
  }

  Future<void> _confirm(L10n l10n) async {
    setState(() {
      _tried = true;
      _error = null;
    });
    if (!_ready) return;
    setState(() => _busy = true);
    try {
      if (widget.confirm != null) {
        final busy = _learners.where((l) => l.hasBusy).firstOrNull;
        await widget.confirm!(toTeacherId: _to!.id, reason: _reason, handoverNote: _handover.text, slots: busy == null ? const [] : _newSet(busy));
      } else {
        await widget.repository.changeTeacher(
          widget.conversationId,
          toTeacherId: _to!.id,
          reason: _reason,
          fromTeacherId: _from?.id,
          handoverNote: _handover.text,
          slots: {for (final l in _learners) if (l.hasBusy) l.id: _newSet(l)},
        );
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(error, l10n);
          // A time taken since the preview: read it afresh.
        });
        _reload(l10n);
      }
    }
  }

  void _reload(L10n l10n) {
    if (_to != null) _loadPreview(l10n);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return FutureBuilder<List<TeacherCandidate>>(
      future: _candidates,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: InfoNote(refusalText(snapshot.error!, l10n), error: true));
        }
        final teachers = snapshot.data;
        if (teachers == null) return const Padding(padding: EdgeInsets.all(Spacing.spacing6), child: Center(child: CircularProgressIndicator()));
        final preview = _preview;
        return SingleChildScrollView(
          padding: const EdgeInsets.all(Spacing.spacing4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(l10n.ciTeacherTitle(widget.name), style: Theme.of(context).textTheme.titleLarge),
              InfoNote(l10n.ciTeacherHint),
              ListTile(
                key: const ValueKey('ci-teacher-to'),
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.ciNewTeacher),
                subtitle: Text(_to?.name ?? '—'),
                trailing: const Icon(Icons.arrow_drop_down),
                onTap: () async {
                  final p = await showSearchablePicker<TeacherCandidate>(
                    context,
                    title: l10n.ciNewTeacher,
                    options: [
                      for (final t in teachers)
                        PickerOption(
                          value: t,
                          label: t.name,
                          enabled: t.pickable,
                          hint: !t.isActive
                              ? l10n.ciTeacherInactive
                              : t.suspendedUntil != null
                                  ? l10n.ciTeacherSuspended(dayLabel(context, t.suspendedUntil))
                                  : t.onLeaveUntil != null
                                      ? l10n.ciTeacherOnLeave(dayLabel(context, t.onLeaveUntil))
                                      : null,
                        ),
                    ],
                  );
                  if (p == null) return;
                  _to = p.value;
                  _from = null;
                  await _loadPreview(l10n);
                },
              ),
              if (_loadingPreview) const Padding(padding: EdgeInsets.all(Spacing.spacing4), child: Center(child: CircularProgressIndicator())),
              if (_previewError != null) InfoNote(_previewError!, error: true),
              if (preview != null && preview.locked != null) InfoNote(l10n.ciTeacherLocked, error: true),
              if (preview != null && preview.groupTeachers.length > 1)
                ListTile(
                  key: const ValueKey('ci-teacher-from'),
                  contentPadding: EdgeInsets.zero,
                  title: Text(l10n.ciWhichReplaced),
                  subtitle: Text(_from?.name ?? l10n.ciWhichReplacedHint),
                  trailing: const Icon(Icons.arrow_drop_down),
                  onTap: () async {
                    final p = await showSearchablePicker<({String id, String name})>(context,
                        title: l10n.ciWhichReplaced, options: [for (final g in preview.groupTeachers) PickerOption(value: g, label: g.name)]);
                    if (p == null) return;
                    _from = p.value;
                    await _loadPreview(l10n);
                  },
                ),
              if (preview != null && preview.locked == null)
                for (final learner in _learners) _learnerCard(context, l10n, learner, preview.toTeacherName),
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.ciReason),
                subtitle: Text(transferReasonName(l10n, _reason)),
                trailing: const Icon(Icons.arrow_drop_down),
                onTap: () async {
                  final p = await showSearchablePicker<String>(context,
                      title: l10n.ciReason, selected: _reason, options: [for (final r in _transferReasons) PickerOption(value: r, label: transferReasonName(l10n, r))]);
                  if (p != null) setState(() => _reason = p.value);
                },
              ),
              TextField(controller: _handover, minLines: 1, maxLines: 3, decoration: InputDecoration(labelText: l10n.ciHandoverNote)),
              if (_tried && !_ready && preview != null && !_resolved) InfoNote(l10n.ciResolveBusy, error: true),
              if (_tried && _to == null) InfoNote(l10n.ciChooseNewTeacher, error: true),
              if (_error != null) InfoNote(_error!, error: true),
              const SizedBox(height: Spacing.spacing3),
              FilledButton(key: const ValueKey('ci-teacher-confirm'), onPressed: _busy ? null : () => _confirm(l10n), child: Text(_busy ? l10n.ciSaving : l10n.ciConfirmChange)),
            ],
          ),
        );
      },
    );
  }

  Widget _learnerCard(BuildContext context, L10n l10n, PreviewLearner learner, String toName) {
    final picked = _picked[learner.id] ?? const <int, ScheduleOption>{};
    return Card(
      key: ValueKey('ci-teacher-child-${learner.id}'),
      margin: const EdgeInsets.only(bottom: Spacing.spacing3),
      child: Padding(
        padding: const EdgeInsets.all(Spacing.spacing3),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(learner.name, style: Theme.of(context).textTheme.titleMedium),
            Text('${learner.fromTeacherName ?? l10n.ciNoTeacher} → $toName · ${l10n.ciFutureLessons(learner.futureLessons)}'),
            for (var i = 0; i < learner.slots.length; i++)
              Builder(builder: (context) {
                final s = learner.slots[i];
                final label = weeklyLabel(context, s.nextStartsAt, s.weekday, s.start);
                final choice = picked[i];
                return ListTile(
                  key: ValueKey('ci-teacher-slot-${learner.id}-$i'),
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: Text('$label — ${s.free ? l10n.ciSlotFree : l10n.ciSlotBusy}'),
                  subtitle: choice == null ? null : Text('→ ${weeklyLabel(context, choice.nextStartsAt, choice.weekday, choice.start)}'),
                  trailing: s.free
                      ? null
                      : TextButton(
                          onPressed: () async {
                            final used = {
                              for (final e in picked.entries)
                                if (e.key != i) '${e.value.weekday} ${e.value.start}',
                              for (var j = 0; j < learner.slots.length; j++)
                                if (j != i && learner.slots[j].free) '${learner.slots[j].weekday} ${learner.slots[j].start}',
                            };
                            final options = [for (final o in _options[learner.id] ?? const <ScheduleOption>[]) if (!used.contains('${o.weekday} ${o.start}')) o];
                            final p = await showSearchablePicker<ScheduleOption>(
                              context,
                              title: '${l10n.ciPickReplacement}: $label',
                              options: [for (final o in options) PickerOption(value: o, label: weeklyLabel(context, o.nextStartsAt, o.weekday, o.start))],
                            );
                            if (p != null) setState(() => (_picked[learner.id] ??= {})[i] = p.value);
                          },
                          child: Text(l10n.ciChangeTime),
                        ),
                );
              }),
          ],
        ),
      ),
    );
  }
}

/// PD-24: hand the group to another supervisor. The same conversation stays, with every member, message and file;
/// the server moves every child of the group and decides who may (a refusal is shown as the server words it).
class ChangeSupervisorSheet extends StatefulWidget {
  const ChangeSupervisorSheet({super.key, required this.conversationId, required this.name, required this.currentId, required this.currentName, required this.repository});

  final String conversationId;
  final String name;
  final String? currentId;
  final String? currentName;
  final ChatInfoRepository repository;

  @override
  State<ChangeSupervisorSheet> createState() => _ChangeSupervisorSheetState();
}

class _ChangeSupervisorSheetState extends State<ChangeSupervisorSheet> {
  late final Future<List<SupervisorOption>> _options = widget.repository.supervisors();
  SupervisorOption? _to;
  final _reason = TextEditingController();
  bool _busy = false;
  bool _tried = false;
  String? _error;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _save(L10n l10n) async {
    setState(() {
      _tried = true;
      _error = null;
    });
    if (_to == null || _reason.text.trim().isEmpty) return;
    setState(() => _busy = true);
    try {
      final result = await widget.repository.changeSupervisor(widget.conversationId, supervisorId: _to!.id, reason: _reason.text);
      if (mounted) Navigator.of(context).pop(result.changed ? l10n.ciSupervisorMoved(result.names.join('، '), _to!.name) : l10n.ciSupervisorUnchanged);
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
    return FutureBuilder<List<SupervisorOption>>(
      future: _options,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: InfoNote(refusalText(snapshot.error!, l10n), error: true));
        }
        final options = snapshot.data;
        if (options == null) return const Padding(padding: EdgeInsets.all(Spacing.spacing6), child: Center(child: CircularProgressIndicator()));
        final others = [for (final o in options) if (o.id != widget.currentId) o];
        return SingleChildScrollView(
          padding: const EdgeInsets.all(Spacing.spacing4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(l10n.ciSupervisorTitle(widget.name), style: Theme.of(context).textTheme.titleLarge),
              InfoNote(l10n.ciSupervisorHint),
              if (widget.currentName != null) Text(l10n.ciCurrentSupervisor(widget.currentName!)),
              ListTile(
                key: const ValueKey('ci-supervisor-to'),
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.ciAssignTo),
                subtitle: Text(_to?.name ?? '—'),
                trailing: const Icon(Icons.arrow_drop_down),
                onTap: () async {
                  final p = await showSearchablePicker<SupervisorOption>(
                    context,
                    title: l10n.ciAssignTo,
                    options: [for (final o in others) PickerOption(value: o, label: o.name, hint: l10n.ciLearnerCount(o.learnerCount))],
                  );
                  if (p != null) setState(() => _to = p.value);
                },
              ),
              if (_tried && _to == null) InfoNote(l10n.ciRequired, error: true),
              TextField(
                key: const ValueKey('ci-supervisor-reason'),
                controller: _reason,
                decoration: InputDecoration(labelText: l10n.ciReason, errorText: _tried && _reason.text.trim().isEmpty ? l10n.ciRequired : null),
              ),
              if (_error != null) InfoNote(_error!, error: true),
              const SizedBox(height: Spacing.spacing3),
              FilledButton(key: const ValueKey('ci-supervisor-save'), onPressed: _busy ? null : () => _save(l10n), child: Text(_busy ? l10n.ciSaving : l10n.ciChangeSupervisor)),
            ],
          ),
        );
      },
    );
  }
}
