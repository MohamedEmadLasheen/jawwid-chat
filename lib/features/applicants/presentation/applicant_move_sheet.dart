import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/app_error.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/clock_time.dart';
import '../data/applicant_repository.dart';
import '../domain/applicant_models.dart';
import 'applicant_first_login.dart';
import 'applicant_format.dart';

/// What a finished move says: the new stage and whether the applicant's e-mail went (null: none was asked for).
typedef MoveOutcome = ({String stageLabel, String stage, bool? emailed});

/// The sign-in a move made is shown once, in its own dialog, before the sheet closes; nothing keeps it.

/// One move between stages. What it asks for follows the server's `move` entry (interview, task, rejection, disabling);
/// the server still decides and any refusal is shown in its own words. The applicant's message is the stage message the
/// server makes; editing its wording stays on the web.
Future<MoveOutcome?> showApplicantMoveSheet(
  BuildContext context, {
  required ApplicantCircle circle,
  required ApplicantDetail detail,
  required ApplicantMove move,
}) {
  return showModalBottomSheet<MoveOutcome>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (_) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: ApplicantMoveSheet(circle: circle, detail: detail, move: move),
    ),
  );
}

class ApplicantMoveSheet extends ConsumerStatefulWidget {
  const ApplicantMoveSheet({super.key, required this.circle, required this.detail, required this.move});
  final ApplicantCircle circle;
  final ApplicantDetail detail;
  final ApplicantMove move;

  @override
  ConsumerState<ApplicantMoveSheet> createState() => _ApplicantMoveSheetState();
}

class _ApplicantMoveSheetState extends ConsumerState<ApplicantMoveSheet> {
  DateTime? _day;
  TimeOfDay? _time;
  late String _zone = widget.detail.interview?.timeZone ?? 'Africa/Cairo';
  late final _link = TextEditingController(text: widget.detail.interview?.meetingLink ?? '');
  final _visible = TextEditingController();
  final _internal = TextEditingController();
  DateTime? _taskDay;
  TimeOfDay? _taskTime;
  bool? _disable;
  bool _forceChoice = false;
  late bool _sendEmail = widget.detail.mailAvailable;
  bool _busy = false;
  String? _problem;

  @override
  void dispose() {
    _link.dispose();
    _visible.dispose();
    _internal.dispose();
    super.dispose();
  }

  Future<void> _pickDay(bool task) async {
    final now = DateTime.now();
    final d = await showDatePicker(
      context: context,
      initialDate: (task ? _taskDay : _day) ?? now,
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: DateTime(now.year + 2),
    );
    if (d != null) setState(() => task ? _taskDay = d : _day = d);
  }

  Future<void> _pickTime(bool task) async {
    final t = await showTime12(context, initialTime: (task ? _taskTime : _time) ?? const TimeOfDay(hour: 17, minute: 0));
    if (t != null) setState(() => task ? _taskTime = t : _time = t);
  }

  DateTime? _instant(DateTime? day, TimeOfDay? time) =>
      day == null || time == null ? null : zonedWallToUtc(_zone, day.year, day.month, day.day, time.hour, time.minute);

  Future<void> _submit() async {
    final l10n = L10n.of(context);
    final m = widget.move;
    final at = _instant(_day, _time);
    if (m.needsInterview && at == null) return setState(() => _problem = l10n.apNeedDate);
    final taskDue = _instant(_taskDay, _taskTime);
    final sendTasks = m.sendsTasks && widget.detail.templates.isNotEmpty;
    if (sendTasks && taskDue == null) return setState(() => _problem = l10n.apNeedTaskDue);
    final askDisable = m.needsDisableChoice || _forceChoice;
    if (m.isRejection && askDisable && _disable == null) return setState(() => _problem = l10n.apNeedDisableChoice);
    setState(() {
      _busy = true;
      _problem = null;
    });
    try {
      final saved = await ref.read(applicantRepositoryProvider).move(
        widget.circle,
        widget.detail.id,
        ApplicantMoveRequest(
          to: m.to,
          interviewAt: m.needsInterview ? at : null,
          timeZone: m.needsInterview ? _zone : null,
          meetingLink: m.needsInterview ? _link.text.trim() : null,
          visibleReason: m.isRejection && _visible.text.trim().isNotEmpty ? _visible.text.trim() : null,
          internalReason: m.isRejection && _internal.text.trim().isNotEmpty ? _internal.text.trim() : null,
          disableAccount: m.isRejection && askDisable ? _disable : null,
          sendEmail: _sendEmail,
          taskDueAt: sendTasks ? taskDue : null,
          taskIds: sendTasks ? [for (final t in widget.detail.templates) t.id] : null,
        ),
      );
      if (!mounted) return;
      if (saved.firstLogin != null) await showApplicantFirstLogin(context, saved.firstLogin!);
      if (!mounted) return;
      Navigator.of(context).pop<MoveOutcome>((stageLabel: saved.detail.stageLabel, stage: saved.detail.stage, emailed: saved.emailed));
    } catch (e) {
      if (!mounted) return;
      final needsChoice = e is AppError && e.detail?['needsDisableConfirmation'] == true;
      setState(() {
        _busy = false;
        if (needsChoice) _forceChoice = true;
        _problem = refusalText(e, l10n);
      });
    }
  }

  Widget _stamp(BuildContext context, {required String label, required DateTime? day, required TimeOfDay? time, required bool task, Key? key}) {
    final l10n = L10n.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: Theme.of(context).textTheme.labelLarge),
        const SizedBox(height: Spacing.spacing3),
        Wrap(
          spacing: Spacing.spacing3,
          runSpacing: Spacing.spacing3,
          children: [
            OutlinedButton.icon(
              key: key,
              onPressed: _busy ? null : () => _pickDay(task),
              icon: const Icon(Icons.event_outlined),
              label: Text(day == null ? l10n.apPickDate : dateShort(day, context)),
            ),
            OutlinedButton.icon(
              onPressed: _busy ? null : () => _pickTime(task),
              icon: const Icon(Icons.schedule),
              label: Text(time == null ? l10n.apPickTime : formatClockTime(context, time)),
            ),
          ],
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final m = widget.move;
    final askDisable = m.isRejection && (m.needsDisableChoice || _forceChoice);
    final title = m.isRejection ? l10n.apRejectTitle : l10n.apMoveTitle(stageName(m.to, l10n, fallback: m.label));
    return SingleChildScrollView(
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.pagePadding, 0, Spacing.pagePadding, Spacing.pagePadding),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(title, style: theme.textTheme.titleLarge),
          if (m.createsAccount) ...[
            const SizedBox(height: Spacing.spacing3),
            Text(l10n.apWillCreateAccount, style: theme.textTheme.bodyMedium),
          ],
          if (m.needsInterview) ...[
            const SizedBox(height: Spacing.spacing5),
            _stamp(context, label: l10n.apInterviewDate, day: _day, time: _time, task: false, key: const ValueKey('ap-move-day')),
            const SizedBox(height: Spacing.spacing4),
            SearchablePickerField<String>(
              label: l10n.apTimeZone,
              value: _zone,
              options: [
                for (final z in {...applicantZones, _zone}) PickerOption(value: z, label: zoneLabel(z, l10n)),
              ],
              onChanged: _busy ? null : (z) => setState(() => _zone = z),
            ),
            const SizedBox(height: Spacing.spacing4),
            TextField(
              key: const ValueKey('ap-move-link'),
              controller: _link,
              enabled: !_busy,
              keyboardType: TextInputType.url,
              textDirection: TextDirection.ltr,
              decoration: InputDecoration(labelText: l10n.apMeetingLink, hintText: 'https://'),
            ),
          ],
          if (m.sendsTasks) ...[
            const SizedBox(height: Spacing.spacing5),
            Text(l10n.apTasksWillSend(widget.detail.templates.length), style: theme.textTheme.bodyMedium),
            if (widget.detail.templates.isNotEmpty) ...[
              const SizedBox(height: Spacing.spacing4),
              _stamp(context, label: l10n.apTaskDue, day: _taskDay, time: _taskTime, task: true, key: const ValueKey('ap-move-task-day')),
            ],
          ],
          if (m.isRejection) ...[
            const SizedBox(height: Spacing.spacing5),
            TextField(
              key: const ValueKey('ap-move-visible'),
              controller: _visible,
              enabled: !_busy,
              maxLines: 2,
              maxLength: 500,
              decoration: InputDecoration(labelText: l10n.apVisibleReason),
            ),
            TextField(
              key: const ValueKey('ap-move-internal'),
              controller: _internal,
              enabled: !_busy,
              maxLines: 2,
              maxLength: 1000,
              decoration: InputDecoration(labelText: l10n.apInternalReason),
            ),
          ],
          if (askDisable) ...[
            const SizedBox(height: Spacing.spacing3),
            Text(l10n.apDisableQuestion, style: theme.textTheme.labelLarge),
            RadioGroup<bool>(
              groupValue: _disable,
              onChanged: (v) => setState(() => _disable = v),
              child: Column(
                children: [
                  RadioListTile<bool>(key: const ValueKey('ap-disable-yes'), value: true, title: Text(l10n.apDisableYes)),
                  RadioListTile<bool>(key: const ValueKey('ap-disable-no'), value: false, title: Text(l10n.apDisableNo)),
                ],
              ),
            ),
          ],
          const SizedBox(height: Spacing.spacing3),
          SwitchListTile(
            key: const ValueKey('ap-move-email'),
            contentPadding: EdgeInsets.zero,
            value: _sendEmail,
            onChanged: widget.detail.mailAvailable && !_busy ? (v) => setState(() => _sendEmail = v) : null,
            title: Text(l10n.apSendByEmail),
            subtitle: widget.detail.mailAvailable ? null : Text(l10n.apMailOff),
          ),
          if (_problem != null)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: Spacing.spacing3),
              child: Text(_problem!, key: const ValueKey('ap-move-problem'), style: TextStyle(color: theme.colorScheme.error)),
            ),
          const SizedBox(height: Spacing.spacing4),
          Row(
            children: [
              Expanded(child: OutlinedButton(onPressed: _busy ? null : () => Navigator.of(context).pop(), child: Text(l10n.cancelAction))),
              const SizedBox(width: Spacing.spacing4),
              Expanded(
                child: FilledButton(
                  key: const ValueKey('ap-move-confirm'),
                  style: m.isRejection ? FilledButton.styleFrom(backgroundColor: theme.colorScheme.error, foregroundColor: theme.colorScheme.onError) : null,
                  onPressed: _busy ? null : _submit,
                  child: _busy
                      ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))
                      : Text(m.isRejection ? l10n.apConfirmReject : l10n.apConfirmMove),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
