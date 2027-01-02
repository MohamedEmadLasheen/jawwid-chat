import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/clock_time.dart';
import '../../chat_info/domain/chat_info_models.dart' show WeeklyTime;
import '../../chat_info/presentation/info_common.dart' show InfoNote, weekdayName;
import '../data/students_mgmt_repository.dart';

int _minuteOf(String t) => (int.tryParse(t.length >= 2 ? t.substring(0, 2) : '') ?? 0) * 60 + (int.tryParse(t.length >= 5 ? t.substring(3, 5) : '') ?? 0);

/// The first of the NEW weekly times of a subject that overlaps a lesson slot of the student's OTHER subjects (the
/// primary one included), or null. Exactly the Admin Web's `clashWithOthers` (PD-102): one student cannot be in two
/// lessons at once. A subject's own current times are not "others" (`ownId`); a missing length reads 30. The server says
/// the same at save time; this tells staff before they press Save.
({WeeklyTime mine, WeeklyTime theirs, StudentSubjectRow other})? clashWithOthers(
  List<WeeklyTime> rows,
  int minutes,
  List<StudentSubjectRow> subjects,
  String? ownId,
) {
  for (final r in rows) {
    final a = _minuteOf(r.time);
    for (final s in subjects) {
      if (!s.isPrimary && s.id == ownId) continue;
      final len = s.durationMinutes ?? 30;
      for (final x in s.times) {
        final b = _minuteOf(x.time);
        if (x.weekday == r.weekday && a < b + len && b < a + minutes) return (mine: r, theirs: x, other: s);
      }
    }
  }
  return null;
}

/// The rows being edited: each a day and an `HH:MM` (either may still be empty), and the lesson length.
class SubjectTimesDraft {
  SubjectTimesDraft({List<WeeklyTime> times = const [], int? duration})
      : rows = times.isEmpty ? [SubjectTimeRow()] : [for (final t in times) SubjectTimeRow(t.weekday, t.time)],
        duration = TextEditingController(text: '${duration ?? 30}');

  final List<SubjectTimeRow> rows;
  final TextEditingController duration;

  void dispose() => duration.dispose();

  int get minutes => int.tryParse(duration.text.trim()) ?? 0;
  bool get durationBad => minutes < 15 || minutes > 240;

  /// A row is complete with a day and an hour on a 5-minute step, as the server wants.
  static bool _valid(SubjectTimeRow r) => r.weekday != null && RegExp(r'^([01]\d|2[0-3]):[0-5][05]$').hasMatch(r.time);
  bool get anyTyped => rows.any((r) => r.weekday != null || r.time.isNotEmpty);

  /// Something is typed and every typed row is complete; an empty draft is "missing".
  bool get missing => !anyTyped;
  bool get hasBadRow => rows.any((r) => (r.weekday != null || r.time.isNotEmpty) && !_valid(r));
  bool get ok => !missing && !hasBadRow && !durationBad;

  List<WeeklyTime> get times => [for (final r in rows) if (_valid(r)) WeeklyTime(r.weekday!, r.time)];
}

class SubjectTimeRow {
  SubjectTimeRow([this.weekday, this.time = '']);
  int? weekday;
  String time;
}

/// The weekly days and hours of one subject and the length of a lesson (the web's `WeeklyTimesFields`): a searchable day
/// picker, the 12-hour clock picker, add / remove a time, and the lesson length. The clash with the student's other
/// subjects shows under it, in the same words as the group times sheet.
class SubjectTimesFields extends StatefulWidget {
  const SubjectTimesFields({super.key, required this.draft, required this.tried, required this.otherSubjects, required this.ownId, required this.title, this.onChanged});

  final SubjectTimesDraft draft;

  /// True once Save was pressed: only then do missing / bad rows show as errors.
  final bool tried;
  final List<StudentSubjectRow> otherSubjects;
  final String? ownId;

  /// The name of the subject being set, for the clash sentence.
  final String title;
  final VoidCallback? onChanged;

  @override
  State<SubjectTimesFields> createState() => _SubjectTimesFieldsState();
}

class _SubjectTimesFieldsState extends State<SubjectTimesFields> {
  void _changed(VoidCallback f) {
    setState(f);
    widget.onChanged?.call();
  }

  Future<void> _pickDay(SubjectTimeRow r) async {
    final l10n = L10n.of(context);
    final p = await showSearchablePicker<int>(
      context,
      title: l10n.ciWeekday,
      selected: r.weekday,
      // The week as the web lists it: Saturday first.
      options: [for (final d in const [6, 7, 1, 2, 3, 4, 5]) PickerOption(value: d, label: weekdayName(context, d))],
    );
    if (p != null) _changed(() => r.weekday = p.value);
  }

  Future<void> _pickTime(SubjectTimeRow r) async {
    final initial = r.time.length >= 5 ? TimeOfDay(hour: int.tryParse(r.time.substring(0, 2)) ?? 16, minute: int.tryParse(r.time.substring(3, 5)) ?? 0) : const TimeOfDay(hour: 16, minute: 0);
    final t = await showTime12(context, initialTime: initial);
    if (t != null) _changed(() => r.time = '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}');
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final d = widget.draft;
    final clash = clashWithOthers(d.times, d.durationBad ? 30 : d.minutes, widget.otherSubjects, widget.ownId);
    final rowBad = widget.tried && d.hasBadRow;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(padding: const EdgeInsetsDirectional.only(top: Spacing.spacing2), child: Text(l10n.smSubjectTimes, style: Theme.of(context).textTheme.titleSmall)),
      for (final (i, r) in d.rows.indexed)
        Row(key: ValueKey('sm-times-row-$i'), children: [
          Expanded(child: OutlinedButton(key: ValueKey('sm-times-day-$i'), onPressed: () => _pickDay(r), child: Text(r.weekday == null ? l10n.ciWeekday : weekdayName(context, r.weekday!)))),
          const SizedBox(width: Spacing.spacing2),
          Expanded(child: OutlinedButton(key: ValueKey('sm-times-time-$i'), onPressed: () => _pickTime(r), child: Text(r.time.isEmpty ? l10n.ciTime : formatWallClock(context, r.time)))),
          if (d.rows.length > 1) IconButton(key: ValueKey('sm-times-remove-$i'), tooltip: l10n.ciRemoveTime, icon: const Icon(Icons.close), onPressed: () => _changed(() => d.rows.removeAt(i))),
        ]),
      if (d.rows.length < 14)
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: TextButton.icon(
            key: const ValueKey('sm-times-add'),
            onPressed: () => _changed(() => d.rows.add(SubjectTimeRow(null, d.rows.last.time))),
            icon: const Icon(Icons.add),
            label: Text(l10n.ciAddTime),
          ),
        ),
      if (widget.tried && d.missing || rowBad) InfoNote(l10n.ciTimesIncomplete, error: true),
      TextField(
        key: const ValueKey('sm-times-duration'),
        controller: d.duration,
        keyboardType: TextInputType.number,
        textDirection: TextDirection.ltr,
        onChanged: (_) => _changed(() {}),
        decoration: InputDecoration(labelText: l10n.ciDurationMinutes, errorText: widget.tried && d.durationBad ? l10n.ciDurationInvalid : null),
      ),
      InfoNote(l10n.smSubjectTimesHint),
      if (clash != null)
        InfoNote(
          l10n.ciTimesClash(widget.title, formatWallClock(context, clash.mine.time), clash.other.courseName ?? l10n.smNoCourse, formatWallClock(context, clash.theirs.time)),
          error: true,
          key: const ValueKey('sm-times-clash'),
        ),
    ]);
  }
}
