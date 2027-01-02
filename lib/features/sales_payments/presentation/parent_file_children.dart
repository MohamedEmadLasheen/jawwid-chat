import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:uuid/uuid.dart';

import '../../../app/router.dart';
import '../../../core/errors/app_error.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/clock_time.dart';
import '../../chat_info/presentation/info_common.dart';
import '../../students_mgmt/application/students_mgmt_providers.dart';
import '../data/family_ownership_repository.dart';
import '../data/parent_file_repository.dart';
import 'parent_file_ownership.dart';
import 'parent_file_panels.dart';

/// The Children tab: each child with the lessons used and the subscription state (read from the child's own
/// subscription; nothing is drawn where the server does not answer), and "Add child" where the server says this
/// viewer enters families AND may add to THIS one (`options.ready` and the family's `can.addChild`).
///
/// A child row opens the management student page (`/students/:id`, the Admin Web's Student Profile) while that page is
/// on ([studentPageEnabledProvider]); the server decides again what the page shows this viewer.
class ParentFileChildren extends ConsumerWidget {
  const ParentFileChildren({super.key, required this.file});

  final ParentFile file;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final ownership = ref.watch(familyOwnershipProvider(file.familyId)).value;
    final options = ref.watch(_intakeOptionsProvider).value;
    final mayAdd = options != null && options.ready && ownership != null && ownership.canAddChild;
    return ListView(
      key: const ValueKey('pf-children'),
      children: [
        if (mayAdd)
          Padding(
            padding: const EdgeInsets.all(Spacing.spacing3),
            child: FilledButton(
              key: const ValueKey('pf-add-child'),
              onPressed: () async {
                final done = await showInfoSheet<bool>(context, (_) => AddChildSheet(file: file, options: options));
                if (done == true) ref.invalidate(familyOwnershipProvider(file.familyId));
              },
              child: Text(l10n.pfAddChild),
            ),
          ),
        if (file.children.isEmpty) Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: Text(l10n.pfNoChildren, key: const ValueKey('pf-no-children'))),
        for (final c in file.children)
          Builder(builder: (context) {
            final s = ref.watch(childStandingProvider(c.id)).value;
            return ListTile(
              key: ValueKey('pf-child-${c.id}'),
              onTap: ref.watch(studentPageEnabledProvider) ? () => context.push(Routes.studentProfile(c.id), extra: c.name) : null,
              leading: const Icon(Icons.child_care_outlined),
              title: Text(c.name),
              subtitle: s == null
                  ? null
                  : Text(
                      [
                        if (s.lessonsIncluded != null && s.lessonsUsed != null) l10n.pfLessonsUsed('${s.lessonsUsed}', '${s.lessonsIncluded}'),
                        if (s.lessonsLeft != null) l10n.pfLessonsLeft(s.lessonsLeft!),
                      ].join(' · '),
                      key: ValueKey('pf-child-lessons-${c.id}'),
                    ),
              trailing: s == null
                  ? null
                  : Text(standingLabel(l10n, s.state),
                      key: ValueKey('pf-child-state-${c.id}'),
                      style: theme.textTheme.labelMedium?.copyWith(color: s.state == 'locked' ? tokens.colorStatusDangerFg : s.state == 'grace' ? tokens.colorStatusWarningFg : tokens.colorStatusSuccessFg)),
            );
          }),
      ],
    );
  }
}

final _intakeOptionsProvider = FutureProvider.autoDispose<IntakeOptions>((ref) => ref.watch(familyOwnershipRepositoryProvider).intakeOptions());

class _Time {
  int? weekday;
  TimeOfDay? at;
}

class _Draft {
  final name = TextEditingController();
  final course = TextEditingController();
  final age = TextEditingController();
  final duration = TextEditingController(text: '30');
  final total = TextEditingController();
  final done = TextEditingController();
  String? teacherId;
  DateTime? birth;
  DateTime? joined;
  bool? arab;
  final times = <_Time>[];

  void dispose() {
    for (final c in [name, course, age, duration, total, done]) {
      c.dispose();
    }
  }
}

/// "Add child" (`POST /family-intake/families/:id/children`): the web's form for a child of an existing family. The
/// server's refusal is shown as it worded it; a twin asks for a tick and a package over its length for a manager's
/// confirmation, as the web does. One intake id per opened form, resent on every retry.
class AddChildSheet extends ConsumerStatefulWidget {
  const AddChildSheet({super.key, required this.file, required this.options});

  final ParentFile file;
  final IntakeOptions options;

  @override
  ConsumerState<AddChildSheet> createState() => _AddChildSheetState();
}

class _AddChildSheetState extends ConsumerState<AddChildSheet> {
  final _intakeId = const Uuid().v4();
  final _drafts = [_Draft()];
  bool _busy = false;
  bool _twin = false;
  bool _confirmOver = false;
  bool _askTwin = false;
  String? _error;
  AddChildrenResult? _result;

  @override
  void dispose() {
    for (final d in _drafts) {
      d.dispose();
    }
    super.dispose();
  }

  static int? _int(String v) => RegExp(r'^\d+$').hasMatch(v.trim()) ? int.parse(v.trim()) : null;

  bool _over(_Draft d) {
    final t = _int(d.total.text), c = _int(d.done.text);
    return t != null && c != null && c > t;
  }

  Future<DateTime?> _day(DateTime? initial, {bool past = false}) =>
      showDatePicker(context: context, initialDate: initial ?? DateTime.now(), firstDate: DateTime(1900), lastDate: past ? DateTime.now() : DateTime(2100));

  Future<void> _save() async {
    final l10n = L10n.of(context);
    for (final d in _drafts) {
      if (d.name.text.trim().isEmpty) return setState(() => _error = l10n.pfRequired);
      if (d.times.any((t) => t.weekday != null && t.at != null) && d.teacherId == null) return setState(() => _error = l10n.pfNoTeacher);
      if (d.total.text.trim().isNotEmpty != d.done.text.trim().isNotEmpty) return setState(() => _error = l10n.pfRequired);
    }
    final over = _drafts.any(_over);
    if (over && (!widget.options.manager || !_confirmOver)) return setState(() => _error = l10n.pfConfirmOver);
    setState(() {
      _busy = true;
      _error = null;
    });
    String hhmm(TimeOfDay t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
    try {
      final r = await ref.read(familyOwnershipRepositoryProvider).addChildren(
            widget.file.familyId,
            intakeId: _intakeId,
            confirmDuplicate: _twin,
            confirmOver: over && _confirmOver,
            children: [
              for (final d in _drafts)
                IntakeChild(
                  name: d.name.text,
                  teacherId: d.teacherId,
                  course: d.course.text.trim().isEmpty ? null : d.course.text.trim(),
                  age: _int(d.age.text),
                  birthDate: d.birth == null ? null : calendarDay(d.birth!),
                  joinedOn: d.joined == null ? null : calendarDay(d.joined!),
                  isArab: d.arab,
                  schedule: [for (final t in d.times) if (t.weekday != null && t.at != null) (weekday: t.weekday!, time: hhmm(t.at!))],
                  durationMinutes: _int(d.duration.text) ?? 30,
                  carriedTotal: _int(d.total.text),
                  carriedCompleted: _int(d.done.text),
                ),
            ],
          );
      if (mounted) setState(() => _result = r);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(e, l10n);
          // The server names a twin by its code; the text it sends is shown, and the tick is offered.
          _askTwin = e is AppError && (e.code ?? '').contains('CHILD_EXISTS');
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    if (_result != null) {
      return Padding(
        padding: const EdgeInsets.all(Spacing.spacing4),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(l10n.pfAddedDone, key: const ValueKey('pf-add-done')),
          if (_result!.needsSupervisor) Text(l10n.pfNeedsSupervisorHint),
          if (_result!.timesNotSet.isNotEmpty) Text('${l10n.pfTimesNotSet}: ${_result!.timesNotSet.where((x) => x.isNotEmpty).join(' · ')}'),
          const SizedBox(height: Spacing.spacing3),
          FilledButton(key: const ValueKey('pf-add-close'), onPressed: () => Navigator.of(context).pop(true), child: Text(l10n.pfDone)),
        ]),
      );
    }
    Widget pickerButton<T>(Key key, String label, String value, String title, List<PickerOption<T>> options, T? selected, void Function(T) on) => Padding(
          padding: const EdgeInsets.only(bottom: Spacing.spacing2),
          child: OutlinedButton(
            key: key,
            onPressed: () async {
              final v = await showSearchablePicker<T>(context, title: title, options: options, selected: selected);
              if (v != null && mounted) setState(() => on(v.value));
            },
            child: Align(alignment: AlignmentDirectional.centerStart, child: Text('$label: $value')),
          ),
        );
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('${l10n.pfAddChild}: ${widget.file.familyName}', style: Theme.of(context).textTheme.titleMedium),
          for (var i = 0; i < _drafts.length; i++) ...[
            const Divider(),
            TextField(key: ValueKey('pf-ac-name-$i'), controller: _drafts[i].name, decoration: InputDecoration(labelText: l10n.pfChildName)),
            const SizedBox(height: Spacing.spacing2),
            pickerButton<String?>(
              ValueKey('pf-ac-teacher-$i'),
              l10n.pfTeacher,
              widget.options.teachers.where((t) => t.id == _drafts[i].teacherId).firstOrNull?.name ?? l10n.pfNoTeacher,
              l10n.pfTeacher,
              [PickerOption(value: null, label: l10n.pfNoTeacher), for (final t in widget.options.teachers) PickerOption(value: t.id, label: t.name)],
              _drafts[i].teacherId,
              (v) => _drafts[i].teacherId = v,
            ),
            TextField(key: ValueKey('pf-ac-course-$i'), controller: _drafts[i].course, decoration: InputDecoration(labelText: l10n.pfCourse)),
            const SizedBox(height: Spacing.spacing2),
            TextField(key: ValueKey('pf-ac-age-$i'), controller: _drafts[i].age, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfAge)),
            const SizedBox(height: Spacing.spacing2),
            pickerButton<bool?>(ValueKey('pf-ac-origin-$i'), l10n.pfOrigin, _drafts[i].arab == null ? l10n.pfNone : (_drafts[i].arab! ? l10n.pfOriginArab : l10n.pfOriginNonArab), l10n.pfOrigin,
                [PickerOption(value: null, label: l10n.pfNone), PickerOption(value: true, label: l10n.pfOriginArab), PickerOption(value: false, label: l10n.pfOriginNonArab)], _drafts[i].arab, (v) => _drafts[i].arab = v),
            OutlinedButton(
              key: ValueKey('pf-ac-birth-$i'),
              onPressed: () async {
                final d = await _day(_drafts[i].birth, past: true);
                if (d != null && mounted) setState(() => _drafts[i].birth = d);
              },
              child: Text('${l10n.pfBirthDate}: ${_drafts[i].birth == null ? l10n.pfNone : calendarDay(_drafts[i].birth!)}'),
            ),
            OutlinedButton(
              key: ValueKey('pf-ac-joined-$i'),
              onPressed: () async {
                final d = await _day(_drafts[i].joined, past: true);
                if (d != null && mounted) setState(() => _drafts[i].joined = d);
              },
              child: Text('${l10n.pfJoinedOn}: ${_drafts[i].joined == null ? l10n.pfNone : calendarDay(_drafts[i].joined!)}'),
            ),
            Text(l10n.pfSchedule, style: Theme.of(context).textTheme.labelLarge),
            for (var k = 0; k < _drafts[i].times.length; k++)
              Row(children: [
                Expanded(
                  child: pickerButton<int>(ValueKey('pf-ac-day-$i-$k'), l10n.pfWeekday, _drafts[i].times[k].weekday == null ? l10n.pfNone : weekdayName(context, _drafts[i].times[k].weekday!), l10n.pfWeekday,
                      [for (var w = 1; w <= 7; w++) PickerOption(value: w, label: weekdayName(context, w))], _drafts[i].times[k].weekday, (v) => _drafts[i].times[k].weekday = v),
                ),
                TextButton(
                  key: ValueKey('pf-ac-time-$i-$k'),
                  onPressed: () async {
                    final t = await showTime12(context, initialTime: _drafts[i].times[k].at ?? const TimeOfDay(hour: 16, minute: 0));
                    if (t != null && mounted) setState(() => _drafts[i].times[k].at = t);
                  },
                  child: Text((_drafts[i].times[k].at == null ? null : formatClockTime(context, _drafts[i].times[k].at!)) ?? l10n.pfTimeOfDay),
                ),
                IconButton(icon: const Icon(Icons.close), tooltip: l10n.pfRemoveRow, onPressed: () => setState(() => _drafts[i].times.removeAt(k))),
              ]),
            Align(alignment: AlignmentDirectional.centerStart, child: TextButton(key: ValueKey('pf-ac-add-time-$i'), onPressed: () => setState(() => _drafts[i].times.add(_Time())), child: Text(l10n.pfAddTime))),
            TextField(key: ValueKey('pf-ac-duration-$i'), controller: _drafts[i].duration, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfDuration)),
            if (widget.options.manager) ...[
              const SizedBox(height: Spacing.spacing2),
              Text(l10n.pfCarried, style: Theme.of(context).textTheme.labelLarge),
              TextField(key: ValueKey('pf-ac-total-$i'), controller: _drafts[i].total, onChanged: (_) => setState(() {}), keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfCarriedTotal)),
              TextField(key: ValueKey('pf-ac-done-$i'), controller: _drafts[i].done, onChanged: (_) => setState(() {}), keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfCarriedDone)),
            ],
            if (_drafts.length > 1) TextButton(onPressed: () => setState(() => _drafts.removeAt(i).dispose()), child: Text(l10n.pfRemoveRow)),
          ],
          TextButton(key: const ValueKey('pf-ac-another'), onPressed: () => setState(() => _drafts.add(_Draft())), child: Text(l10n.pfAddChild)),
          if (_drafts.any(_over) && widget.options.manager)
            CheckboxListTile(key: const ValueKey('pf-ac-over'), contentPadding: EdgeInsets.zero, value: _confirmOver, onChanged: (v) => setState(() => _confirmOver = v ?? false), title: Text(l10n.pfConfirmOver)),
          if (_askTwin) CheckboxListTile(key: const ValueKey('pf-ac-twin'), contentPadding: EdgeInsets.zero, value: _twin, onChanged: (v) => setState(() => _twin = v ?? false), title: Text(l10n.pfConfirmTwin)),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: Spacing.spacing2), child: Text(_error!, key: const ValueKey('pf-sheet-error'), style: TextStyle(color: Theme.of(context).colorScheme.error))),
          const SizedBox(height: Spacing.spacing3),
          FilledButton(key: const ValueKey('pf-ac-save'), onPressed: _busy ? null : _save, child: Text(l10n.pfSave)),
        ],
      ),
    );
  }
}
