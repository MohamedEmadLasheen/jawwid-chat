import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/cairo_time.dart';
import '../../../shared/utils/clock_time.dart';
import '../../../shared/utils/text_direction.dart';

/// What the person chose in the "Send later" sheet.
class ScheduleChoice {
  const ScheduleChoice({required this.sendAt, required this.respectQuietHours});

  /// The instant (UTC) the Cairo wall-clock time they picked names.
  final DateTime sendAt;
  final bool respectQuietHours;
}

/// PD-81: pick the date and time of a message held for later -- read in CAIRO time, stored by the server in
/// UTC. Staff and teachers only; the server refuses everyone else. Returns null when dismissed.
///
/// [preview] is the text being scheduled (shown so nobody schedules the wrong draft). [initial] and
/// [initialRespectQuietHours] fill the sheet when an existing message is re-timed.
Future<ScheduleChoice?> showScheduleSendSheet(
  BuildContext context, {
  String preview = '',
  DateTime? initial,
  bool initialRespectQuietHours = false,
  DateTime Function()? clock,
}) {
  return showModalBottomSheet<ScheduleChoice>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (sheetContext) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(sheetContext).bottom),
      child: ScheduleSendSheet(
        preview: preview,
        initial: initial,
        initialRespectQuietHours: initialRespectQuietHours,
        clock: clock,
      ),
    ),
  );
}

class ScheduleSendSheet extends StatefulWidget {
  const ScheduleSendSheet({
    super.key,
    this.preview = '',
    this.initial,
    this.initialRespectQuietHours = false,
    this.clock,
  });

  final String preview;
  final DateTime? initial;
  final bool initialRespectQuietHours;

  /// "Now", for the not-in-the-past rule. Defaults to [DateTime.now].
  final DateTime Function()? clock;

  @override
  State<ScheduleSendSheet> createState() => _ScheduleSendSheetState();
}

class _ScheduleSendSheetState extends State<ScheduleSendSheet> {
  late DateTime _day;
  late TimeOfDay _time;
  late bool _respect;
  String? _error;

  DateTime _now() => (widget.clock ?? DateTime.now)();

  @override
  void initState() {
    super.initState();
    // Cairo's clock, an hour from now unless re-timing a message that already has a time.
    final start = CairoTime.view(widget.initial ?? _now().add(const Duration(hours: 1)));
    _day = DateTime(start.year, start.month, start.day);
    _time = TimeOfDay(hour: start.hour, minute: start.minute);
    _respect = widget.initialRespectQuietHours;
  }

  DateTime get _sendAt => CairoTime.wallClockToUtc(_day.year, _day.month, _day.day, _time.hour, _time.minute);

  Future<void> _pickDay() async {
    final cairoToday = CairoTime.view(_now());
    final today = DateTime(cairoToday.year, cairoToday.month, cairoToday.day);
    final picked = await showDatePicker(
      context: context,
      initialDate: _day.isBefore(today) ? today : _day,
      firstDate: today,
      lastDate: today.add(const Duration(days: 179)),
    );
    if (picked != null && mounted) setState(() => _day = picked);
  }

  Future<void> _pickTime() async {
    final picked = await showTime12(context, initialTime: _time);
    if (picked != null && mounted) setState(() => _time = picked);
  }

  void _confirm() {
    final l10n = L10n.of(context);
    final at = _sendAt;
    if (!at.isAfter(_now())) {
      setState(() => _error = l10n.callScheduleInPast);
      return;
    }
    Navigator.of(context).pop(ScheduleChoice(sendAt: at, respectQuietHours: _respect));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final material = MaterialLocalizations.of(context);

    return SingleChildScrollView(
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5, vertical: Spacing.spacing3),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l10n.scheduleSendLater, style: theme.textTheme.titleLarge),
          if (widget.preview.trim().isNotEmpty) ...[
            const SizedBox(height: Spacing.spacing3),
            ContentText(widget.preview.trim(), maxLines: 3, overflow: TextOverflow.ellipsis, style: theme.textTheme.bodyMedium),
          ],
          const SizedBox(height: Spacing.spacing5),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  key: const ValueKey('schedule-send-date'),
                  onPressed: _pickDay,
                  icon: const Icon(Icons.calendar_today_outlined),
                  label: Text(material.formatMediumDate(_day)),
                ),
              ),
              const SizedBox(width: Spacing.spacing3),
              Expanded(
                child: OutlinedButton.icon(
                  key: const ValueKey('schedule-send-time'),
                  onPressed: _pickTime,
                  icon: const Icon(Icons.schedule_outlined),
                  label: Text(formatClockTime(context, _time)),
                ),
              ),
            ],
          ),
          const SizedBox(height: Spacing.spacing2),
          Text(l10n.scheduleTimeZoneNote, style: theme.textTheme.bodySmall),
          CheckboxListTile(
            key: const ValueKey('schedule-send-quiet'),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _respect,
            onChanged: (v) => setState(() => _respect = v ?? false),
            title: Text(l10n.scheduleRespectQuiet),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: Spacing.spacing2),
              child: Text(_error!, style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorStatusDangerFg)),
            ),
          FilledButton(
            key: const ValueKey('schedule-send-confirm'),
            onPressed: _confirm,
            child: Text(l10n.scheduleConfirm),
          ),
          const SizedBox(height: Spacing.spacing3),
        ],
      ),
    );
  }
}
