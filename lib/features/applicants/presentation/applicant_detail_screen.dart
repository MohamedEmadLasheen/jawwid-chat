import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/clock_time.dart';
import '../application/applicant_providers.dart';
import '../data/applicant_repository.dart';
import '../domain/applicant_models.dart';
import 'applicant_files.dart';
import 'applicant_format.dart';
import 'applicant_move_sheet.dart';

/// One applicant: the form, the video, the practical task, the interview, the opinion, the notes and the history, with the
/// buttons the SERVER offers this viewer for this stage (`moves`, `can`). A teachers' supervisor is offered the
/// follow-up moves and no accept or reject; a manager is offered the decision; the super admin the final one. The app
/// never decides: a refused action shows the server's own words.
class ApplicantDetailScreen extends ConsumerStatefulWidget {
  const ApplicantDetailScreen({super.key, required this.circle, required this.id});
  final ApplicantCircle circle;
  final String id;

  @override
  ConsumerState<ApplicantDetailScreen> createState() => _ApplicantDetailScreenState();
}

class _ApplicantDetailScreenState extends ConsumerState<ApplicantDetailScreen> {
  String? _done;

  ApplicantKey get _key => (circle: widget.circle, id: widget.id);

  /// A write answered the new detail: refetch it (and the list's counts).
  void _changed() {
    ref.invalidate(applicantDetailProvider(_key));
    ref.invalidate(applicantListProvider);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final detail = ref.watch(applicantDetailProvider(_key));
    return Scaffold(
      appBar: AppBar(title: Text(detail.value?.name ?? (widget.circle == ApplicantCircle.teachers ? l10n.apNewTeachersTitle : l10n.apNewStaffTitle))),
      body: SafeArea(
        child: detail.when(
          loading: () => const JawwidLoadingView(),
          error: (e, _) => JawwidErrorView(
            title: l10n.apLoadFailed,
            body: refusalText(e, l10n),
            retryLabel: l10n.retryAction,
            onRetry: () => ref.invalidate(applicantDetailProvider(_key)),
          ),
          data: (d) => RefreshIndicator(
            onRefresh: () async => _changed(),
            child: ListView(
              padding: const EdgeInsets.all(Spacing.pagePadding),
              children: [
                _Header(detail: d),
                if (_done != null) _Banner(key: const ValueKey('ap-done'), text: _done!),
                _Actions(
                  detail: d,
                  onMoved: (o) {
                    final mail = o.emailed == true
                        ? ' ${l10n.apEmailSent}'
                        : o.emailed == false
                        ? ' ${l10n.apEmailNotSent}'
                        : '';
                    setState(() => _done = '${l10n.apMoved(stageName(o.stage, l10n, fallback: o.stageLabel))}$mail');
                    _changed();
                  },
                  onInterview: (msg) {
                    setState(() => _done = msg);
                    _changed();
                  },
                ),
                _Contact(detail: d),
                if (d.rejection != null) _Rejection(detail: d),
                ..._mediaAndForm(d),
                if (d.tasks.isNotEmpty || d.taskDueAt != null) _Tasks(detail: d),
                if (d.showsEvaluation) _Evaluation(detail: d, onSaved: _changed),
                if (d.meeting.held || d.meeting.note != null) _Meeting(detail: d, onSaved: _changed),
                _Notes(detail: d, onSaved: _changed),
                _History(detail: d),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// The video and recordings first (what a teachers' supervisor reads), then the form by step.
  List<Widget> _mediaAndForm(ApplicantDetail d) {
    final l10n = L10n.of(context);
    final media = [for (final a in d.answers) if (a.kind == 'video' || a.kind == 'audio') a];
    final rest = [for (final a in d.answers) if (!media.contains(a)) a];
    return [
      if (media.isNotEmpty)
        _Section(
          title: l10n.apSectionVideo,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [for (final a in media) _AnswerRow(circle: d.circle, applicationId: d.id, answer: a)],
          ),
        ),
      _Section(
        title: l10n.apSectionForm,
        child: rest.isEmpty
            ? Text(l10n.apNothingHere)
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [for (final a in rest) _AnswerRow(circle: d.circle, applicationId: d.id, answer: a)],
              ),
      ),
    ];
  }
}

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.child});
  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: Spacing.spacing5),
      child: Card(
        margin: EdgeInsets.zero,
        child: Padding(
          padding: const EdgeInsets.all(Spacing.spacing5),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Semantics(header: true, child: Text(title, style: theme.textTheme.titleMedium)),
              const SizedBox(height: Spacing.spacing4),
              child,
            ],
          ),
        ),
      ),
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner({super.key, required this.text});
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: Spacing.spacing5),
    child: Material(
      color: Theme.of(context).colorScheme.secondaryContainer,
      borderRadius: const BorderRadius.all(Radii.radiusMd),
      child: Padding(
        padding: const EdgeInsets.all(Spacing.spacing4),
        child: Text(text, style: TextStyle(color: Theme.of(context).colorScheme.onSecondaryContainer)),
      ),
    ),
  );
}

class _Header extends StatelessWidget {
  const _Header({required this.detail});
  final ApplicantDetail detail;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(detail.name, style: theme.textTheme.headlineSmall),
        if (detail.headline.isNotEmpty) Text(detail.headline, style: theme.textTheme.bodyLarge),
        const SizedBox(height: Spacing.spacing3),
        Wrap(
          spacing: Spacing.spacing3,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Chip(key: const ValueKey('ap-stage'), label: Text(stageName(detail.stage, l10n, fallback: detail.stageLabel))),
            if (detail.createdAt != null) Text(l10n.apAppliedOn(dateShort(detail.createdAt!, context)), style: theme.textTheme.bodySmall),
          ],
        ),
      ],
    );
  }
}

class _Actions extends ConsumerWidget {
  const _Actions({required this.detail, required this.onMoved, required this.onInterview});
  final ApplicantDetail detail;
  final void Function(MoveOutcome) onMoved;
  final ValueChanged<String> onInterview;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final interview = detail.interview;
    final offered = detail.can.move ? detail.moves : const <ApplicantMove>[];
    final atInterview = detail.stage == 'first_interview' || detail.stage == 'second_interview';
    return _Section(
      title: l10n.apSectionActions,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (interview != null) ...[
            Text(l10n.apInterviewOn(interview.display), key: const ValueKey('ap-interview'), style: Theme.of(context).textTheme.bodyLarge),
            if (interview.meetingLink != null)
              TextButton.icon(
                onPressed: () => ref.read(attachmentOpenerProvider).open(interview.meetingLink!),
                icon: const Icon(Icons.videocam_outlined),
                label: Text(l10n.apMeetingLinkOpen),
              ),
          ],
          // The time stays changeable only while the server lets this viewer move the applicant, at an interview stage.
          if (atInterview && detail.can.move)
            OutlinedButton.icon(
              key: const ValueKey('ap-change-interview'),
              onPressed: () async {
                final saved = await showApplicantInterviewSheet(context, detail: detail);
                if (saved) onInterview(l10n.apInterviewSaved);
              },
              icon: const Icon(Icons.edit_calendar_outlined),
              label: Text(l10n.apChangeInterview),
            ),
          const SizedBox(height: Spacing.spacing4),
          if (offered.isEmpty)
            Text(l10n.apNoActions, key: const ValueKey('ap-no-actions'))
          else
            Wrap(
              spacing: Spacing.spacing3,
              runSpacing: Spacing.spacing3,
              children: [
                for (final m in offered)
                  m.isRejection
                      ? OutlinedButton(
                          key: ValueKey('ap-move-${m.to}'),
                          style: OutlinedButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error),
                          onPressed: () => _open(context, m),
                          child: Text(m.label.isEmpty ? l10n.apRejectTitle : m.label),
                        )
                      : FilledButton(
                          key: ValueKey('ap-move-${m.to}'),
                          onPressed: () => _open(context, m),
                          child: Text(m.label.isEmpty ? l10n.apMoveTitle(stageName(m.to, l10n)) : m.label),
                        ),
              ],
            ),
        ],
      ),
    );
  }

  Future<void> _open(BuildContext context, ApplicantMove m) async {
    final out = await showApplicantMoveSheet(context, circle: detail.circle, detail: detail, move: m);
    if (out != null) onMoved(out);
  }
}

/// Change the interview time while the applicant is at an interview stage (`PATCH :id/interview`). True when saved.
Future<bool> showApplicantInterviewSheet(BuildContext context, {required ApplicantDetail detail}) async {
  final saved = await showModalBottomSheet<bool>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (_) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: _InterviewSheet(detail: detail),
    ),
  );
  return saved == true;
}

class _InterviewSheet extends ConsumerStatefulWidget {
  const _InterviewSheet({required this.detail});
  final ApplicantDetail detail;

  @override
  ConsumerState<_InterviewSheet> createState() => _InterviewSheetState();
}

class _InterviewSheetState extends ConsumerState<_InterviewSheet> {
  DateTime? _day;
  TimeOfDay? _time;
  late String _zone = widget.detail.interview?.timeZone ?? 'Africa/Cairo';
  late final _link = TextEditingController(text: widget.detail.interview?.meetingLink ?? '');
  bool _busy = false;
  String? _problem;

  @override
  void dispose() {
    _link.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final l10n = L10n.of(context);
    if (_day == null || _time == null) return setState(() => _problem = l10n.apNeedDate);
    setState(() {
      _busy = true;
      _problem = null;
    });
    try {
      await ref.read(applicantRepositoryProvider).setInterview(
        widget.detail.circle,
        widget.detail.id,
        at: zonedWallToUtc(_zone, _day!.year, _day!.month, _day!.day, _time!.hour, _time!.minute),
        timeZone: _zone,
        meetingLink: _link.text.trim(),
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _problem = refusalText(e, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return SingleChildScrollView(
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.pagePadding, 0, Spacing.pagePadding, Spacing.pagePadding),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l10n.apChangeInterview, style: theme.textTheme.titleLarge),
          const SizedBox(height: Spacing.spacing5),
          Wrap(
            spacing: Spacing.spacing3,
            runSpacing: Spacing.spacing3,
            children: [
              OutlinedButton.icon(
                key: const ValueKey('ap-int-day'),
                onPressed: _busy
                    ? null
                    : () async {
                        final now = DateTime.now();
                        final d = await showDatePicker(
                          context: context,
                          initialDate: _day ?? now,
                          firstDate: DateTime(now.year, now.month, now.day),
                          lastDate: DateTime(now.year + 2),
                        );
                        if (d != null) setState(() => _day = d);
                      },
                icon: const Icon(Icons.event_outlined),
                label: Text(_day == null ? l10n.apPickDate : dateShort(_day!, context)),
              ),
              OutlinedButton.icon(
                onPressed: _busy
                    ? null
                    : () async {
                        final t = await showTime12(context, initialTime: _time ?? const TimeOfDay(hour: 17, minute: 0));
                        if (t != null) setState(() => _time = t);
                      },
                icon: const Icon(Icons.schedule),
                label: Text(_time == null ? l10n.apPickTime : formatClockTime(context, _time!)),
              ),
            ],
          ),
          const SizedBox(height: Spacing.spacing4),
          SearchablePickerField<String>(
            label: l10n.apTimeZone,
            value: _zone,
            options: [for (final z in {...applicantZones, _zone}) PickerOption(value: z, label: zoneLabel(z, l10n))],
            onChanged: _busy ? null : (z) => setState(() => _zone = z),
          ),
          const SizedBox(height: Spacing.spacing4),
          TextField(
            controller: _link,
            enabled: !_busy,
            keyboardType: TextInputType.url,
            textDirection: TextDirection.ltr,
            decoration: InputDecoration(labelText: l10n.apMeetingLink, hintText: 'https://'),
          ),
          if (_problem != null)
            Padding(
              padding: const EdgeInsets.only(top: Spacing.spacing3),
              child: Text(_problem!, key: const ValueKey('ap-int-problem'), style: TextStyle(color: theme.colorScheme.error)),
            ),
          const SizedBox(height: Spacing.spacing5),
          FilledButton(key: const ValueKey('ap-int-save'), onPressed: _busy ? null : _save, child: Text(l10n.saveAction)),
        ],
      ),
    );
  }
}

class _Contact extends StatelessWidget {
  const _Contact({required this.detail});
  final ApplicantDetail detail;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    Widget line(String label, String value) => Padding(
      padding: const EdgeInsets.only(bottom: Spacing.spacing3),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(width: 96, child: Text(label, style: Theme.of(context).textTheme.bodySmall)),
          Expanded(child: SelectableText(value, textDirection: TextDirection.ltr, textAlign: TextAlign.start)),
        ],
      ),
    );
    return _Section(
      title: l10n.apSectionContact,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          line(l10n.apWhatsapp, detail.whatsapp),
          line(l10n.apEmail, detail.email),
          if (detail.country != null) line(l10n.apCountry, detail.country!),
        ],
      ),
    );
  }
}

class _Rejection extends StatelessWidget {
  const _Rejection({required this.detail});
  final ApplicantDetail detail;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final r = detail.rejection!;
    return _Section(
      title: l10n.apRejectTitle,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l10n.apRejectedVisible, style: Theme.of(context).textTheme.labelLarge),
          Text(r.visibleReason ?? '—'),
          const SizedBox(height: Spacing.spacing3),
          Text(l10n.apRejectedInternal, style: Theme.of(context).textTheme.labelLarge),
          Text(r.internalReason ?? '—'),
        ],
      ),
    );
  }
}

class _AnswerRow extends ConsumerWidget {
  const _AnswerRow({required this.circle, required this.applicationId, required this.answer});
  final ApplicantCircle circle;
  final String applicationId;
  final ApplicantAnswer answer;

  String _plain(L10n l10n) {
    final v = answer.value;
    if (v is bool) return v ? l10n.apYes : l10n.apNo;
    if (v is List) return v.map((e) => '$e').join('، ');
    if (v == null) return '';
    return '$v';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final text = _plain(l10n);
    return Padding(
      padding: const EdgeInsets.only(bottom: Spacing.spacing5),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(answer.label, style: theme.textTheme.labelLarge),
          const SizedBox(height: Spacing.spacing2),
          if (text.isNotEmpty) Text(text),
          for (final f in answer.files) ApplicantFileTile(circle: circle, applicationId: applicationId, file: f),
          for (final link in answer.links)
            TextButton.icon(
              onPressed: () => ref.read(attachmentOpenerProvider).open(link),
              icon: const Icon(Icons.link),
              label: Text(link, textDirection: TextDirection.ltr, overflow: TextOverflow.ellipsis),
            ),
          if (text.isEmpty && answer.files.isEmpty && answer.links.isEmpty) Text(l10n.apNoAnswer, style: theme.textTheme.bodySmall),
        ],
      ),
    );
  }
}

class _Tasks extends StatelessWidget {
  const _Tasks({required this.detail});
  final ApplicantDetail detail;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return _Section(
      title: l10n.apSectionTask,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (detail.taskDueAt != null) Text(l10n.apTaskDueAt(dateTimeShort(detail.taskDueAt!, context)), style: theme.textTheme.bodySmall),
          for (final t in detail.tasks) ...[
            const SizedBox(height: Spacing.spacing4),
            Text(t.body),
            if (t.edited) Text(l10n.apTaskEdited, style: theme.textTheme.bodySmall),
            if (t.submissions.isEmpty)
              Text(l10n.apTaskNotYet, style: theme.textTheme.bodySmall)
            else
              for (final s in t.submissions)
                Padding(
                  padding: const EdgeInsets.only(top: Spacing.spacing3),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${l10n.apTaskSubmitted(s.at == null ? '' : dateTimeShort(s.at!, context))}${s.late ? ' · ${l10n.apTaskLate}' : ''}',
                        style: theme.textTheme.labelLarge,
                      ),
                      if (s.text != null) Text(s.text!),
                      for (final f in s.files) ApplicantFileTile(circle: detail.circle, applicationId: detail.id, file: f),
                      for (final link in s.links) Text(link, textDirection: TextDirection.ltr),
                    ],
                  ),
                ),
          ],
        ],
      ),
    );
  }
}

class _Evaluation extends ConsumerStatefulWidget {
  const _Evaluation({required this.detail, required this.onSaved});
  final ApplicantDetail detail;
  final VoidCallback onSaved;

  @override
  ConsumerState<_Evaluation> createState() => _EvaluationState();
}

class _EvaluationState extends ConsumerState<_Evaluation> {
  late final _opinion = TextEditingController(text: widget.detail.evaluation.opinion ?? '');
  late final _note = TextEditingController(text: widget.detail.evaluation.trainingNote ?? '');
  late int? _rating = widget.detail.evaluation.trainingRating;
  bool _busy = false;
  String? _problem;

  @override
  void dispose() {
    _opinion.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _problem = null;
    });
    try {
      await ref.read(applicantRepositoryProvider).saveEvaluation(
        widget.detail.circle,
        widget.detail.id,
        opinion: _opinion.text,
        trainingRating: _rating,
        trainingNote: _note.text,
      );
      widget.onSaved();
    } catch (e) {
      if (mounted) setState(() => _problem = refusalText(e, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final ev = widget.detail.evaluation;
    // Read-only when the server does not let this viewer evaluate.
    if (!widget.detail.can.evaluate) {
      return _Section(
        title: l10n.apSectionEvaluation,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (ev.opinion != null) Text('${l10n.apOpinion}: ${ev.opinion}'),
            if (ev.trainingRating != null) Text('${l10n.apTrainingRating}: ${l10n.apRatingOutOf('${ev.trainingRating}')}'),
            if (ev.trainingNote != null) Text('${l10n.apTrainingNote}: ${ev.trainingNote}'),
          ],
        ),
      );
    }
    return _Section(
      title: l10n.apSectionEvaluation,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l10n.apEvaluationHint, style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: Spacing.spacing4),
          TextField(key: const ValueKey('ap-opinion'), controller: _opinion, enabled: !_busy, maxLines: 3, decoration: InputDecoration(labelText: l10n.apOpinion)),
          const SizedBox(height: Spacing.spacing4),
          Text(l10n.apTrainingRating, style: Theme.of(context).textTheme.labelLarge),
          Wrap(
            spacing: Spacing.spacing3,
            children: [
              for (var n = 1; n <= 5; n++)
                ChoiceChip(
                  key: ValueKey('ap-rate-$n'),
                  label: Text('$n'),
                  selected: _rating == n,
                  onSelected: _busy ? null : (_) => setState(() => _rating = _rating == n ? null : n),
                ),
            ],
          ),
          const SizedBox(height: Spacing.spacing4),
          TextField(key: const ValueKey('ap-training-note'), controller: _note, enabled: !_busy, maxLines: 2, decoration: InputDecoration(labelText: l10n.apTrainingNote)),
          if (_problem != null)
            Padding(
              padding: const EdgeInsets.only(top: Spacing.spacing3),
              child: Text(_problem!, key: const ValueKey('ap-eval-problem'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ),
          const SizedBox(height: Spacing.spacing4),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: FilledButton(key: const ValueKey('ap-eval-save'), onPressed: _busy ? null : _save, child: Text(l10n.saveAction)),
          ),
        ],
      ),
    );
  }
}

class _Meeting extends ConsumerStatefulWidget {
  const _Meeting({required this.detail, required this.onSaved});
  final ApplicantDetail detail;
  final VoidCallback onSaved;

  @override
  ConsumerState<_Meeting> createState() => _MeetingState();
}

class _MeetingState extends ConsumerState<_Meeting> {
  late final _note = TextEditingController(text: widget.detail.meeting.note ?? '');
  bool _busy = false;
  String? _problem;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _run(Future<Object?> Function(ApplicantRepository r) action) async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _problem = null;
    });
    try {
      await action(ref.read(applicantRepositoryProvider));
      widget.onSaved();
    } catch (e) {
      if (mounted) setState(() => _problem = refusalText(e, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _assign() async {
    final l10n = L10n.of(context);
    List<ApplicantAssignee> people;
    try {
      people = await ref.read(applicantRepositoryProvider).assignees(widget.detail.circle);
    } catch (e) {
      if (mounted) setState(() => _problem = refusalText(e, l10n));
      return;
    }
    if (!mounted) return;
    final picked = await showSearchablePicker<String?>(
      context,
      title: l10n.apMeetingAssign,
      selected: widget.detail.meeting.assigneeId,
      options: [
        PickerOption<String?>(value: null, label: l10n.apMeetingOwner),
        for (final p in people) PickerOption<String?>(value: p.id, label: p.name),
      ],
    );
    if (picked == null) return;
    await _run((r) => r.assignMeeting(widget.detail.circle, widget.detail.id, picked.value));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final m = widget.detail.meeting;
    final ev = widget.detail.evaluation;
    return _Section(
      title: l10n.apSectionMeeting,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (ev.opinion != null) Text('${l10n.apOpinion}: ${ev.opinion}'),
          if (ev.trainingRating != null) Text('${l10n.apTrainingRating}: ${l10n.apRatingOutOf('${ev.trainingRating}')}'),
          Text(l10n.apMeetingHeldBy(m.assigneeName ?? l10n.apMeetingOwner)),
          if (m.canAssign)
            TextButton.icon(
              key: const ValueKey('ap-meeting-assign'),
              onPressed: _busy ? null : _assign,
              icon: const Icon(Icons.person_add_alt_1_outlined),
              label: Text(l10n.apMeetingAssign),
            ),
          if (m.canNote) ...[
            const SizedBox(height: Spacing.spacing3),
            TextField(
              key: const ValueKey('ap-meeting-note'),
              controller: _note,
              enabled: !_busy,
              maxLines: 3,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(labelText: l10n.apMeetingNote),
            ),
            const SizedBox(height: Spacing.spacing3),
            FilledButton(
              key: const ValueKey('ap-meeting-save'),
              onPressed: _busy || _note.text.trim().isEmpty ? null : () => _run((r) => r.saveMeetingNote(widget.detail.circle, widget.detail.id, _note.text.trim())),
              child: Text(l10n.saveAction),
            ),
          ] else if (m.note != null)
            Text(m.note!),
          if (_problem != null)
            Padding(
              padding: const EdgeInsets.only(top: Spacing.spacing3),
              child: Text(_problem!, key: const ValueKey('ap-meeting-problem'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ),
        ],
      ),
    );
  }
}

class _Notes extends ConsumerStatefulWidget {
  const _Notes({required this.detail, required this.onSaved});
  final ApplicantDetail detail;
  final VoidCallback onSaved;

  @override
  ConsumerState<_Notes> createState() => _NotesState();
}

class _NotesState extends ConsumerState<_Notes> {
  final _body = TextEditingController();
  bool _busy = false;
  String? _problem;

  @override
  void dispose() {
    _body.dispose();
    super.dispose();
  }

  Future<void> _add() async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _problem = null;
    });
    try {
      await ref.read(applicantRepositoryProvider).addNote(widget.detail.circle, widget.detail.id, _body.text.trim());
      _body.clear();
      widget.onSaved();
    } catch (e) {
      if (mounted) setState(() => _problem = refusalText(e, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return _Section(
      title: l10n.apSectionNotes,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (widget.detail.can.note) ...[
            TextField(
              key: const ValueKey('ap-note-field'),
              controller: _body,
              enabled: !_busy,
              maxLines: 3,
              maxLength: 2000,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(labelText: l10n.apNoteHint),
            ),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: FilledButton(key: const ValueKey('ap-note-add'), onPressed: _busy || _body.text.trim().isEmpty ? null : _add, child: Text(l10n.apAddNote)),
            ),
            if (_problem != null)
              Padding(
                padding: const EdgeInsets.only(top: Spacing.spacing3),
                child: Text(_problem!, key: const ValueKey('ap-note-problem'), style: TextStyle(color: theme.colorScheme.error)),
              ),
            const SizedBox(height: Spacing.spacing4),
          ],
          if (widget.detail.notes.isEmpty)
            Text(l10n.apNoNotes)
          else
            for (final n in widget.detail.notes)
              Padding(
                padding: const EdgeInsets.only(bottom: Spacing.spacing4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(n.body ?? ''),
                    Text(
                      [if (n.at != null) dateTimeShort(n.at!, context), if (n.by != null) l10n.apBy(n.by!)].join(' · '),
                      style: theme.textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
        ],
      ),
    );
  }
}

class _History extends StatelessWidget {
  const _History({required this.detail});
  final ApplicantDetail detail;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final events = detail.history.reversed.toList();
    return _Section(
      title: l10n.apSectionHistory,
      child: events.isEmpty
          ? Text(l10n.apNothingHere)
          : Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final e in events)
                  Padding(
                    padding: const EdgeInsets.only(bottom: Spacing.spacing4),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          e.kind == 'stage' && e.toStage != null
                              ? (e.fromStage != null
                                    ? l10n.apHistoryMoved(stageName(e.fromStage!, l10n), stageName(e.toStage!, l10n))
                                    : stageName(e.toStage!, l10n))
                              : e.body ?? '',
                        ),
                        Text(
                          [if (e.at != null) dateTimeShort(e.at!, context), if (e.by != null) l10n.apBy(e.by!)].join(' · '),
                          style: theme.textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
              ],
            ),
    );
  }
}
