import 'package:flutter/material.dart';

import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../domain/calendar_models.dart';
import '../domain/schedule_view_state.dart';
import 'checklist_sheet.dart';
import 'schedule_text.dart';

/// The filters (PD-38, the owner's top priority): every filter is a multi-select that combines with every other; the
/// server applies each in SQL, so the numbers always match what is drawn. Nothing is filtered on the phone. On a phone the
/// same filters sit in one bottom sheet, one list open at a time.
Future<void> showScheduleFilters(
  BuildContext context, {
  required ScheduleViewState state,
  required CalendarOptions? options,
  required void Function(ScheduleViewState) onChange,
  required int weekStart,
  required void Function(int) onWeekStart,
}) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (sheet) => FractionallySizedBox(
      heightFactor: 0.85,
      child: _Filters(initial: state, options: options, onChange: onChange, weekStart: weekStart, onWeekStart: onWeekStart),
    ),
  );
}

class _Filters extends StatefulWidget {
  const _Filters({required this.initial, required this.options, required this.onChange, required this.weekStart, required this.onWeekStart});
  final ScheduleViewState initial;
  final CalendarOptions? options;
  final void Function(ScheduleViewState) onChange;
  final int weekStart;
  final void Function(int) onWeekStart;

  @override
  State<_Filters> createState() => _FiltersState();
}

class _FiltersState extends State<_Filters> {
  late ScheduleViewState _s = widget.initial;
  late int _week = widget.weekStart;

  void _set(ScheduleViewState next) {
    setState(() => _s = next);
    widget.onChange(next);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final t = ScheduleText.of(context);
    final theme = Theme.of(context);
    final o = widget.options;
    final n = _s.activeFilterCount;

    Widget row(String label, IconData icon, String key, List<ChecklistChoice> choices, {bool searchable = false}) {
      final count = _s.list(key).length;
      return ListTile(
        leading: Icon(icon),
        title: Text(label),
        trailing: Row(mainAxisSize: MainAxisSize.min, children: [if (count > 0) _Count(count), const Icon(Icons.chevron_right)]),
        onTap: () => showChecklistSheet(context, title: label, choices: choices, selected: _s.list(key), searchable: searchable, onChanged: (v) => _set(_s.withList(key, v))),
      );
    }

    Future<void> pickHour(String key, String label, {required bool from}) async {
      final options = <PickerOption<String>>[
        PickerOption(value: '', label: l10n.mgsAny),
        for (var h = from ? 0 : 1; h <= (from ? 23 : 24); h++) PickerOption(value: '${h.toString().padLeft(2, '0')}:00', label: t.clock(h * 60)),
      ];
      final picked = await showSearchablePicker<String>(context, title: label, options: options, selected: _s.scalars[key] ?? '');
      if (picked != null) _set(_s.withScalar(key, picked.value));
    }

    String hourText(String? v) => v == null || v.isEmpty ? l10n.mgsAny : t.clock(int.parse(v.substring(0, 2)) * 60);

    return ListView(
      padding: const EdgeInsets.only(bottom: 24),
      children: [
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(20, 0, 20, 8),
          child: Row(
            children: [
              Expanded(child: Text(l10n.mgsFilters, style: theme.textTheme.titleMedium)),
              if (n > 0) TextButton.icon(onPressed: () => _set(_s.cleared()), icon: const Icon(Icons.close, size: 18), label: Text('${l10n.mgsClearAll} ($n)')),
              FilledButton(onPressed: () => Navigator.of(context).pop(), child: Text(l10n.mgsDone)),
            ],
          ),
        ),
        row(l10n.mgsFTeacher, Icons.school_outlined, 'teacherIds', [for (final x in o?.teachers ?? const <OptionTeacher>[]) ChecklistChoice(x.id, x.name)], searchable: true),
        row(l10n.mgsFSupervisor, Icons.how_to_reg_outlined, 'supervisorIds', [
          for (final s in o?.supervisors ?? const <ScheduleSupervisor>[]) ChecklistChoice(s.id, s.name, swatchKey: s.colorKey, hasSwatch: true),
          ChecklistChoice('none', l10n.mgsNoSupervisor),
        ]),
        row(l10n.mgsFCategory, Icons.sell_outlined, 'categories', [for (final c in ScheduleCategory.values) ChecklistChoice(c.wire, t.category(c))]),
        row(l10n.mgsFStudent, Icons.groups_outlined, 'learnerIds', [for (final x in o?.learners ?? const <OptionLearner>[]) ChecklistChoice(x.id, x.name)], searchable: true),
        row(l10n.mgsFStatus, Icons.circle_outlined, 'statuses', [for (final s in CalendarStatus.values) ChecklistChoice(s.name, t.status(s))]),
        row(l10n.mgsFKind, Icons.menu_book_outlined, 'kinds', [for (final k in LessonKind.values) ChecklistChoice(k.name, t.kind(k))]),
        row(l10n.mgsFDays, Icons.calendar_today_outlined, 'weekdays', [for (final d in const [6, 7, 1, 2, 3, 4, 5]) ChecklistChoice('$d', t.weekday(d))]),
        ListTile(
          leading: const Icon(Icons.schedule),
          title: Text(l10n.mgsFHours),
          subtitle: Text('${l10n.mgsFrom}: ${hourText(_s.scalars['timeFrom'])}   ${l10n.mgsTo}: ${hourText(_s.scalars['timeTo'])}'),
          trailing: (_s.scalars['timeFrom'] ?? '').isNotEmpty || (_s.scalars['timeTo'] ?? '').isNotEmpty ? const _Count(1) : null,
          onTap: () async {
            await pickHour('timeFrom', l10n.mgsFrom, from: true);
            if (!mounted) return;
            await pickHour('timeTo', l10n.mgsTo, from: false);
          },
        ),
        row(l10n.mgsFUtilization, Icons.speed, 'utilization', [ChecklistChoice('lt50', l10n.mgsLt50), ChecklistChoice('50to80', l10n.mgsTo80), ChecklistChoice('gte80', l10n.mgsGte80)]),
        ListTile(
          leading: const Icon(Icons.hourglass_empty),
          title: Text(l10n.mgsFEmpty),
          subtitle: Text((_s.scalars['emptyMinutesGte'] ?? '').isEmpty ? l10n.mgsAny : l10n.mgsEmptyAtLeast('${int.parse(_s.scalars['emptyMinutesGte']!) ~/ 60}')),
          onTap: () async {
            final picked = await showSearchablePicker<String>(
              context,
              title: l10n.mgsFEmpty,
              selected: _s.scalars['emptyMinutesGte'] ?? '',
              options: [PickerOption(value: '', label: l10n.mgsAny), for (final h in const [1, 2, 4, 8, 16, 40]) PickerOption(value: '${h * 60}', label: l10n.mgsEmptyAtLeast('$h'))],
            );
            if (picked != null) _set(_s.withScalar('emptyMinutesGte', picked.value));
          },
        ),
        SwitchListTile(
          value: _s.scalars['onlyMatching'] != 'false',
          onChanged: (v) => _set(_s.withScalar('onlyMatching', v ? null : 'false')),
          title: Text(l10n.mgsOnlyMatching),
        ),
        // A setting, not a filter: kept on this phone, never in a saved filter.
        ListTile(
          leading: const Icon(Icons.event_repeat),
          title: Text(l10n.mgsWeekStartsOn),
          subtitle: Text(t.weekday(_week)),
          onTap: () async {
            final picked = await showSearchablePicker<int>(
              context,
              title: l10n.mgsWeekStartsOn,
              selected: _week,
              options: [for (final d in scheduleWeekStarts) PickerOption(value: d, label: t.weekday(d))],
            );
            if (picked != null) {
              setState(() => _week = picked.value);
              widget.onWeekStart(picked.value);
            }
          },
        ),
      ],
    );
  }
}

class _Count extends StatelessWidget {
  const _Count(this.n);
  final int n;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      margin: const EdgeInsetsDirectional.only(end: 6),
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
      decoration: BoxDecoration(color: theme.colorScheme.primary, borderRadius: BorderRadius.circular(10)),
      child: Text('$n', style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.onPrimary, fontWeight: FontWeight.w700)),
    );
  }
}
