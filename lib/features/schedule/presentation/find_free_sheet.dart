import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/clock_time.dart';
import '../../chat_info/presentation/info_common.dart';
import '../application/schedule_providers.dart';
import '../domain/calendar_models.dart';
import '../domain/schedule_find_free.dart';
import 'schedule_panels.dart';
import 'schedule_text.dart';

/// "Find a free teacher" (web `FindFree.tsx`): the days, a start time and a lesson length in, the teachers who can take
/// that weekly lesson out. Free is the server's own definition (`GET /calendar/find-free`); teachers free on all the days
/// come first, those free on only some after, with the days they are free. [onOpen] opens a teacher's week.
Future<void> showFindFree(BuildContext context, {required void Function(String teacherId, String date) onOpen}) {
  return showScheduleSheet(context, title: L10n.of(context).mgsFindTitle, height: 0.92, body: (sheet) => _FindFree(onOpen: (id, d) {
    Navigator.of(sheet).pop();
    onOpen(id, d);
  }));
}

class _FindFree extends ConsumerStatefulWidget {
  const _FindFree({required this.onOpen});
  final void Function(String teacherId, String date) onOpen;

  @override
  ConsumerState<_FindFree> createState() => _FindFreeState();
}

class _FindFreeState extends ConsumerState<_FindFree> {
  final Set<int> _days = {};
  TimeOfDay _start = const TimeOfDay(hour: 15, minute: 0);
  final _minutes = TextEditingController(text: '30');
  Map<String, String>? _asked;
  Future<FindFreeResult>? _result;

  @override
  void dispose() {
    _minutes.dispose();
    super.dispose();
  }

  String get _startText => '${_start.hour.toString().padLeft(2, '0')}:${_start.minute.toString().padLeft(2, '0')}';
  bool get _ready => findFreeReady(_days, _startText, _minutes.text);

  void _search() {
    if (!_ready) return;
    final q = findFreeQuery(_days, _startText, _minutes.text);
    setState(() {
      _asked = q;
      _result = ref.read(scheduleRepositoryProvider).findFree(q);
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = ScheduleText.of(context);
    final l10n = t.l10n;
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing6),
      children: [
        Text(l10n.mgsFindDays, style: theme.textTheme.labelLarge),
        const SizedBox(height: 6),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final iso in scheduleWeekDaysInOrder)
              FilterChip(
                key: ValueKey('find-day-$iso'),
                label: Text(t.weekdayShort(iso)),
                tooltip: t.weekday(iso),
                selected: _days.contains(iso),
                onSelected: (v) => setState(() => v ? _days.add(iso) : _days.remove(iso)),
              ),
          ],
        ),
        const SizedBox(height: Spacing.spacing3),
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                key: const ValueKey('find-start'),
                icon: const Icon(Icons.schedule, size: 18),
                label: Text('${l10n.mgsFindStart}: ${t.clock(_start.hour * 60 + _start.minute)}'),
                onPressed: () async {
                  final picked = await showTime12(context, initialTime: _start);
                  if (picked != null) setState(() => _start = picked);
                },
              ),
            ),
            const SizedBox(width: 10),
            SizedBox(
              width: 120,
              child: TextField(
                key: const ValueKey('find-minutes'),
                controller: _minutes,
                keyboardType: TextInputType.number,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(isDense: true, labelText: l10n.mgsFindLength, border: const OutlineInputBorder()),
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 6,
          children: [
            for (final m in findFreeLengths)
              ChoiceChip(label: Text(l10n.mgsFindMinutes('$m')), selected: _minutes.text == '$m', onSelected: (_) => setState(() => _minutes.text = '$m')),
          ],
        ),
        const SizedBox(height: Spacing.spacing3),
        FilledButton(key: const ValueKey('find-go'), onPressed: _ready ? _search : null, child: Text(l10n.mgsFindGo)),
        if (_asked != null)
          Padding(
            padding: const EdgeInsets.only(top: Spacing.spacing4),
            child: FutureBuilder<FindFreeResult>(
              key: ValueKey(_asked.toString()),
              future: _result,
              builder: (context, snap) {
                if (snap.connectionState != ConnectionState.done) return const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));
                if (snap.hasError) return JawwidErrorView(title: refusalText(snap.error!, l10n), retryLabel: l10n.retryAction, onRetry: _search);
                return FindResults(data: snap.data!, onOpen: widget.onOpen);
              },
            ),
          ),
      ],
    );
  }
}

/// The week in the academy's order (Saturday first), as the web's chips.
const scheduleWeekDaysInOrder = <int>[6, 7, 1, 2, 3, 4, 5];

class FindResults extends StatelessWidget {
  const FindResults({super.key, required this.data, required this.onOpen});
  final FindFreeResult data;
  final void Function(String teacherId, String date) onOpen;

  @override
  Widget build(BuildContext context) {
    final t = ScheduleText.of(context);
    final l10n = t.l10n;
    final theme = Theme.of(context);
    final all = data.teachers.where((x) => x.freeAll).toList();
    final some = data.teachers.where((x) => !x.freeAll).toList();
    if (data.teachers.isEmpty) return Text(l10n.mgsFindNone, key: const ValueKey('find-none'), style: theme.textTheme.bodyMedium);
    final slot = '${t.clock(_minute(data.start))} – ${t.clock(_minute(slotEnd(data.start, data.minutes)))}';
    String dayNames(Iterable<int> isos) => t.joinList(isos.map(t.weekdayShort));
    final first = () {
      final all = [for (final d in data.occurrences.values) ...d]..sort();
      return all.isEmpty ? '' : all.first;
    }();

    Widget row(FoundTeacher x) {
      final busyDays = data.weekdays.where((d) => !x.freeWeekdays.contains(d));
      final busy = x.busyDates.isNotEmpty && x.busyDates.length <= 4 ? t.joinList(x.busyDates.map((d) => t.dayLabel(d, 'd MMM'))) : dayNames(busyDays);
      return Card(
        margin: const EdgeInsets.only(bottom: 8),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(children: [Expanded(child: Text(x.name, style: theme.textTheme.titleSmall, maxLines: 1, overflow: TextOverflow.ellipsis)), Text(t.category(x.category), style: theme.textTheme.labelSmall)]),
              const SizedBox(height: 4),
              Text(x.freeWeekdays.isNotEmpty ? '${dayNames(x.freeWeekdays)} · $slot' : '$slot · ${l10n.mgsFindMost('${x.freeCount}', '${x.total}')}', style: theme.textTheme.bodyMedium),
              if (!x.freeAll) Text(l10n.mgsFindBusy(busy), style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
              if (x.leaveDates.isNotEmpty) Text(l10n.mgsFindLeave(t.joinList(x.leaveDates.map((d) => t.dayLabel(d, 'd MMM')))), style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
              Align(
                alignment: AlignmentDirectional.centerEnd,
                child: OutlinedButton(key: ValueKey('find-open-${x.id}'), onPressed: () => onOpen(x.id, firstFreeDate(data, x).isEmpty ? first : firstFreeDate(data, x)), child: Text(l10n.mgsFindOpen)),
              ),
            ],
          ),
        ),
      );
    }

    Widget section(String title, List<FoundTeacher> list, {String? empty}) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Text('$title  ${list.length}', style: theme.textTheme.titleSmall)),
        if (list.isEmpty && empty != null) Text(empty, style: theme.textTheme.bodySmall) else ...list.map(row),
      ],
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(l10n.mgsFindWindow('${data.weeks}', first.isEmpty ? '' : t.dayLabel(first, 'd MMM')), style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
        section(l10n.mgsFindAll, all, empty: l10n.mgsFindNoneAll),
        if (some.isNotEmpty) section(l10n.mgsFindSome, some),
      ],
    );
  }

  static int _minute(String hhmm) => int.parse(hhmm.substring(0, 2)) * 60 + int.parse(hhmm.substring(3, 5));
}
