import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/clock_time.dart';
import '../data/chat_info_repository.dart';
import '../domain/chat_info_models.dart';
import 'info_common.dart';

int _minuteOf(String t) => (int.tryParse(t.substring(0, 2)) ?? 0) * 60 + (int.tryParse(t.length >= 5 ? t.substring(3, 5) : '0') ?? 0);

/// Two lessons of one child that would overlap, as "weekday time" pairs, or null when the final times are free of each other.
/// The same check the Admin Web makes before it sends the batch (the server checks again).
({String subjectA, String timeA, String subjectB, String timeB})? findClash(List<({TimesUnit unit, List<WeeklyTime> times, int duration})> finals) {
  for (var a = 0; a < finals.length; a++) {
    for (var b = a + 1; b < finals.length; b++) {
      if (finals[a].unit.learnerId != finals[b].unit.learnerId) continue;
      for (final x in finals[a].times) {
        for (final y in finals[b].times) {
          if (x.weekday == y.weekday &&
              _minuteOf(x.time) < _minuteOf(y.time) + finals[b].duration &&
              _minuteOf(y.time) < _minuteOf(x.time) + finals[a].duration) {
            return (subjectA: finals[a].unit.subjectName ?? '', timeA: x.time, subjectB: finals[b].unit.subjectName ?? '', timeB: y.time);
          }
        }
      }
    }
  }
  return null;
}

class _Edit {
  _Edit(this.times, int duration) : duration = TextEditingController(text: '$duration');

  List<WeeklyTime?> times;
  final TextEditingController duration;
  bool on = false;
}

/// PD-102: change the group's weekly lesson times from inside the group, for every child and subject in it, saved
/// together by ONE request (`POST /schedule-batch`) that applies all of them or none. Only lessons still to come
/// move. The same rule and permission as the student's own page: the server decides and its refusal is shown.
class GroupTimesSheet extends StatefulWidget {
  const GroupTimesSheet({super.key, required this.conversationId, required this.name, required this.repository});

  final String conversationId;
  final String name;
  final ChatInfoRepository repository;

  @override
  State<GroupTimesSheet> createState() => _GroupTimesSheetState();
}

class _GroupTimesSheetState extends State<GroupTimesSheet> {
  late final Future<List<TimesUnit>> _units = widget.repository.timesUnits(widget.conversationId);
  final Map<String, _Edit> _edits = {};
  DateTime? _from;
  bool _busy = false;
  bool _tried = false;
  String? _error;

  @override
  void dispose() {
    for (final e in _edits.values) {
      e.duration.dispose();
    }
    super.dispose();
  }

  _Edit _edit(TimesUnit u) => _edits.putIfAbsent(u.key, () => _Edit([...u.times], u.durationMinutes));

  bool _isOn(List<TimesUnit> all, TimesUnit u) => all.length == 1 || _edit(u).on;

  List<WeeklyTime> _complete(_Edit e) => [for (final t in e.times) ?t];

  bool _rowsBad(_Edit e) => e.times.isEmpty || e.times.any((t) => t == null || t.time.isEmpty);

  int _duration(_Edit e) => int.tryParse(e.duration.text.trim()) ?? 0;

  Future<void> _save(L10n l10n, List<TimesUnit> all) async {
    setState(() {
      _tried = true;
      _error = null;
    });
    final chosen = [for (final u in all) if (_isOn(all, u)) u];
    if (chosen.isEmpty) return;
    for (final u in chosen) {
      final e = _edit(u);
      final d = _duration(e);
      if (_rowsBad(e) || d < 15 || d > 240) return;
    }
    if (_clash(all) != null) return;
    setState(() => _busy = true);
    try {
      final changed = await widget.repository.saveTimes([
        for (final u in chosen)
          TimesChange(
            learnerId: u.learnerId,
            subjectId: u.subjectId,
            times: _complete(_edit(u)),
            durationMinutes: _duration(_edit(u)),
            effectiveFrom: _from == null ? null : calendarDay(_from!),
          ),
      ]);
      if (mounted) Navigator.of(context).pop(changed);
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(error, l10n);
        });
      }
    }
  }

  ({String subjectA, String timeA, String subjectB, String timeB})? _clash(List<TimesUnit> all) => findClash([
        for (final u in all)
          if (_isOn(all, u)) (unit: u, times: _complete(_edit(u)), duration: _duration(_edit(u)) == 0 ? 30 : _duration(_edit(u)))
          else (unit: u, times: u.times, duration: u.durationMinutes),
      ]);

  Future<void> _pickDay(_Edit e, int index) async {
    final l10n = L10n.of(context);
    final p = await showSearchablePicker<int>(
      context,
      title: l10n.ciWeekday,
      selected: e.times[index]?.weekday,
      options: [for (var d = 1; d <= 7; d++) PickerOption(value: d, label: weekdayName(context, d))],
    );
    if (p == null) return;
    setState(() => e.times[index] = WeeklyTime(p.value, e.times[index]?.time ?? ''));
  }

  Future<void> _pickTime(_Edit e, int index) async {
    final current = e.times[index]?.time ?? '';
    final initial = current.length >= 5
        ? TimeOfDay(hour: int.tryParse(current.substring(0, 2)) ?? 16, minute: int.tryParse(current.substring(3, 5)) ?? 0)
        : const TimeOfDay(hour: 16, minute: 0);
    final t = await showTime12(context, initialTime: initial);
    if (t == null) return;
    final hh = t.hour.toString().padLeft(2, '0');
    final mm = t.minute.toString().padLeft(2, '0');
    setState(() => e.times[index] = WeeklyTime(e.times[index]?.weekday ?? 1, '$hh:$mm'));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return FutureBuilder<List<TimesUnit>>(
      future: _units,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: InfoNote(refusalText(snapshot.error!, l10n), error: true));
        }
        final all = snapshot.data;
        if (all == null) return const Padding(padding: EdgeInsets.all(Spacing.spacing6), child: Center(child: CircularProgressIndicator()));
        final multiple = all.map((u) => u.learnerId).toSet().length > 1;
        final chosen = [for (final u in all) if (_isOn(all, u)) u];
        final clash = _clash(all);
        return SingleChildScrollView(
          padding: const EdgeInsets.all(Spacing.spacing4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(l10n.ciTimesTitle(widget.name), style: Theme.of(context).textTheme.titleLarge),
              InfoNote(l10n.ciTimesHint),
              if (_tried && chosen.isEmpty) InfoNote(l10n.ciTimesNothing, error: true),
              if (clash != null) InfoNote(l10n.ciTimesClash(clash.subjectA, formatWallClock(context, clash.timeA), clash.subjectB, formatWallClock(context, clash.timeB)), error: true),
              for (final u in all) _unitCard(context, l10n, all, u, multiple),
              ListTile(
                key: const ValueKey('ci-times-from'),
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.ciTimesFrom),
                subtitle: Text(_from == null ? l10n.ciTimesFromNow : dayLabel(context, calendarDay(_from!))),
                trailing: const Icon(Icons.event_outlined),
                onTap: () async {
                  final d = await showDatePicker(
                    context: context,
                    initialDate: _from ?? DateTime.now(),
                    firstDate: DateTime.now(),
                    lastDate: DateTime.now().add(const Duration(days: 365)),
                  );
                  if (d != null) setState(() => _from = d);
                },
              ),
              if (_error != null) InfoNote(_error!, error: true),
              const SizedBox(height: Spacing.spacing3),
              FilledButton(key: const ValueKey('ci-times-save'), onPressed: _busy ? null : () => _save(l10n, all), child: Text(_busy ? l10n.ciSaving : l10n.ciSave)),
            ],
          ),
        );
      },
    );
  }

  Widget _unitCard(BuildContext context, L10n l10n, List<TimesUnit> all, TimesUnit u, bool multiple) {
    final e = _edit(u);
    final on = _isOn(all, u);
    final name = u.subjectName ?? l10n.ciMainSubject;
    final title = multiple ? '${u.learnerName} · $name' : name;
    final d = _duration(e);
    return Card(
      key: ValueKey('ci-times-${u.key}'),
      margin: const EdgeInsets.only(bottom: Spacing.spacing3),
      child: Padding(
        padding: const EdgeInsets.all(Spacing.spacing3),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(title, style: Theme.of(context).textTheme.titleMedium),
            if (all.length > 1)
              CheckboxListTile(
                key: ValueKey('ci-times-tick-${u.key}'),
                contentPadding: EdgeInsets.zero,
                value: e.on,
                onChanged: (v) => setState(() => e.on = v ?? false),
                title: Text(l10n.ciTimesChange),
              ),
            if (!on)
              Text(
                u.times.isEmpty ? '—' : u.times.map((t) => '${weekdayName(context, t.weekday)} ${formatWallClock(context, t.time)}').join('  ·  '),
                textDirection: TextDirection.ltr,
              )
            else ...[
              for (var i = 0; i < e.times.length; i++)
                Row(
                  key: ValueKey('ci-times-row-${u.key}-$i'),
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () => _pickDay(e, i),
                        child: Text(e.times[i] == null ? l10n.ciWeekday : weekdayName(context, e.times[i]!.weekday)),
                      ),
                    ),
                    const SizedBox(width: Spacing.spacing2),
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () => _pickTime(e, i),
                        child: Text(e.times[i] == null || e.times[i]!.time.isEmpty ? l10n.ciTime : formatWallClock(context, e.times[i]!.time)),
                      ),
                    ),
                    IconButton(
                      tooltip: l10n.ciRemoveTime,
                      icon: const Icon(Icons.close),
                      onPressed: () => setState(() => e.times.removeAt(i)),
                    ),
                  ],
                ),
              TextButton.icon(
                key: ValueKey('ci-times-add-${u.key}'),
                onPressed: () => setState(() => e.times.add(null)),
                icon: const Icon(Icons.add),
                label: Text(l10n.ciAddTime),
              ),
              TextField(
                key: ValueKey('ci-times-duration-${u.key}'),
                controller: e.duration,
                keyboardType: TextInputType.number,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  labelText: l10n.ciDurationMinutes,
                  errorText: _tried && (d < 15 || d > 240) ? l10n.ciDurationInvalid : null,
                ),
              ),
              if (_tried && _rowsBad(e)) InfoNote(l10n.ciTimesIncomplete, error: true),
            ],
          ],
        ),
      ),
    );
  }
}
