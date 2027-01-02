import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/lesson.dart';
import '../../../shared/utils/app_clock.dart';
import '../../../shared/utils/text_direction.dart';
import '../../chat_info/presentation/info_common.dart' show refusalText;
import '../application/lesson_record_providers.dart';
import '../data/lesson_record_repository.dart';
import '../domain/excuse_category.dart';
import '../domain/report_vocab.dart';
import 'lesson_report_sheet.dart' show showEditReportSheet;
import 'lesson_ticket_sheet.dart' show lessonWhen;

/// The outcomes a correction may write (web `CORRECTABLE_OUTCOMES`).
const correctableOutcomes = <String>[
  'held',
  'student_no_show',
  'student_apology',
  'teacher_apology',
  'teacher_no_show',
  'admin_cancelled',
  'voided',
];

String lessonOutcomeLabel(L10n l10n, String code) => switch (code) {
  'held' => l10n.lrOutcomeHeld,
  'student_no_show' => l10n.lrOutcomeStudentNoShow,
  'student_apology' => l10n.lrOutcomeStudentApology,
  'teacher_apology' => l10n.lrOutcomeTeacherApology,
  'teacher_no_show' => l10n.lrOutcomeTeacherNoShow,
  'admin_cancelled' => l10n.lrOutcomeAdminCancelled,
  'rescheduled' => l10n.lrOutcomeRescheduled,
  'suspended' => l10n.lrOutcomeSuspended,
  'voided' => l10n.lrOutcomeVoided,
  _ => code,
};

/// PD-15 for the management app (web `LessonRecordDialog`): one lesson's record from its card -- correct the outcome,
/// edit, delete and resend its report, read its history, ask the teacher to correct. The server decides every action and
/// a refusal is shown in its own words. Resolves true when something changed.
Future<bool> showLessonRecordSheet(
  BuildContext context,
  String lessonId,
) async {
  final changed = await showModalBottomSheet<bool>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => FractionallySizedBox(
      heightFactor: 0.92,
      child: LessonRecordSheet(lessonId: lessonId),
    ),
  );
  return changed ?? false;
}

enum _Mode { view, correct, delete, history, request }

class LessonRecordSheet extends ConsumerStatefulWidget {
  const LessonRecordSheet({super.key, required this.lessonId});

  final String lessonId;

  @override
  ConsumerState<LessonRecordSheet> createState() => _LessonRecordSheetState();
}

class _LessonRecordSheetState extends ConsumerState<LessonRecordSheet> {
  _Mode _mode = _Mode.view;
  bool _changed = false;
  late Future<LessonRecord> _record;

  @override
  void initState() {
    super.initState();
    _load();
  }

  LessonRecordRepository get repo => ref.read(lessonRecordRepositoryProvider);

  void _load() => _record = repo.record(widget.lessonId);

  void _close() => Navigator.of(context).pop(_changed);

  void _done(String message) {
    setState(() {
      _changed = true;
      _mode = _Mode.view;
      _load();
    });
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
  }

  void _back() => setState(() => _mode = _Mode.view);

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _mode == _Mode.view ? _close() : _back();
      },
      child: SafeArea(
        child: Padding(
          padding: EdgeInsets.only(
            bottom: MediaQuery.viewInsetsOf(context).bottom,
          ),
          child: FutureBuilder<LessonRecord>(
            future: _record,
            builder: (context, snap) {
              if (snap.connectionState != ConnectionState.done) {
                return const Center(child: CircularProgressIndicator());
              }
              if (snap.hasError || snap.data == null) {
                return _Frame(
                  title: l10n.lrTitle,
                  footer: [
                    TextButton(onPressed: _close, child: Text(l10n.lrBack)),
                  ],
                  children: [
                    Text(
                      snap.error == null
                          ? l10n.lrUnavailable
                          : refusalText(snap.error!, l10n),
                      key: const ValueKey('lr-unavailable'),
                    ),
                  ],
                );
              }
              final l = snap.data!;
              return switch (_mode) {
                _Mode.view => _RecordView(
                  l: l,
                  onClose: _close,
                  onMode: (m) => setState(() => _mode = m),
                  onEdited: () {
                    setState(() {
                      _changed = true;
                      _load();
                    });
                    ScaffoldMessenger.of(
                      context,
                    ).showSnackBar(SnackBar(content: Text(l10n.reportUpdated)));
                  },
                ),
                _Mode.correct => _CorrectForm(
                  repo: repo,
                  l: l,
                  onBack: _back,
                  onDone: () => _done(l10n.lrCorrectionSaved),
                ),
                _Mode.delete => _DeleteForm(
                  repo: repo,
                  l: l,
                  onBack: _back,
                  onDone: () => _done(l10n.lrReportDeletedDone),
                ),
                _Mode.history => _HistoryView(l: l, onBack: _back),
                _Mode.request => _RequestForm(
                  repo: repo,
                  l: l,
                  onBack: _back,
                  onDone: () => _done(l10n.lrRequested),
                ),
              };
            },
          ),
        ),
      ),
    );
  }
}

/// A titled, scrolling body with a footer row of actions.
class _Frame extends StatelessWidget {
  const _Frame({
    required this.title,
    required this.children,
    required this.footer,
  });

  final String title;
  final List<Widget> children;
  final List<Widget> footer;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(
            Spacing.spacing5,
            0,
            Spacing.spacing5,
            Spacing.spacing2,
          ),
          child: Semantics(
            header: true,
            child: ContentText(title, style: theme.textTheme.titleLarge),
          ),
        ),
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: children,
            ),
          ),
        ),
        const Divider(height: 1),
        // Large text wraps the actions onto many rows; they scroll rather than push the body off the sheet.
        ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.3,
          ),
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(Spacing.spacing3),
            child: Wrap(
              alignment: WrapAlignment.end,
              spacing: Spacing.spacing2,
              runSpacing: Spacing.spacing2,
              children: footer,
            ),
          ),
        ),
      ],
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact(this.label, this.value);

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: Spacing.spacing3),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: theme.textTheme.labelMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          ContentText(value, style: theme.textTheme.bodyLarge),
        ],
      ),
    );
  }
}

class _RecordView extends StatelessWidget {
  const _RecordView({
    required this.l,
    required this.onClose,
    required this.onMode,
    required this.onEdited,
  });

  final LessonRecord l;
  final VoidCallback onClose;
  final ValueChanged<_Mode> onMode;
  final VoidCallback onEdited;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final r = l.report;
    final live = l.hasLiveReport;
    final owed = l.reportOwed(AppClock.now());
    final base = l.outcome == null
        ? l10n.lrNoOutcome
        : lessonOutcomeLabel(l10n, l.outcome!);
    final timing = switch (l.apologyTiming) {
      'before_start' => l10n.lrTimingBefore,
      'after_start' => l10n.lrTimingAfter,
      _ => null,
    };
    final category = excuseCategoryLabel(l10n, l.excuseCategory);
    final name = l.subjectName == null
        ? l.learnerName
        : '${l.learnerName} · ${l.subjectName}';

    // One stated action by what the record needs; the rest sit beside it.
    Widget primary(String key, String label, VoidCallback onTap) =>
        FilledButton(key: ValueKey(key), onPressed: onTap, child: Text(label));
    Widget secondary(
      String key,
      String label,
      VoidCallback onTap, {
      bool danger = false,
    }) => OutlinedButton(
      key: ValueKey(key),
      onPressed: onTap,
      style: danger
          ? OutlinedButton.styleFrom(foregroundColor: theme.colorScheme.error)
          : null,
      child: Text(label),
    );

    Future<void> edit() async {
      final saved = await showEditReportSheet(context, l.id);
      if (saved) onEdited();
    }

    return _Frame(
      title: l10n.lrTitleFor(name),
      footer: [
        TextButton(
          key: const ValueKey('lr-close'),
          onPressed: onClose,
          child: Text(l10n.lrBack),
        ),
        secondary('lr-history', l10n.lrHistory, () => onMode(_Mode.history)),
        if (live)
          secondary(
            'lr-request',
            l10n.lrRequestCorrection,
            () => onMode(_Mode.request),
          ),
        if (live)
          secondary(
            'lr-delete',
            l10n.lrDeleteReport,
            () => onMode(_Mode.delete),
            danger: true,
          ),
        if (l.isCorrectable && (live || owed))
          secondary('lr-correct', l10n.lrCorrect, () => onMode(_Mode.correct)),
        if (live)
          primary('lr-edit', l10n.reportEdit, edit)
        else if (owed)
          primary(
            'lr-request',
            l10n.lrRequestReport,
            () => onMode(_Mode.request),
          )
        else if (l.isCorrectable)
          primary('lr-correct', l10n.lrCorrect, () => onMode(_Mode.correct)),
      ],
      children: [
        _Fact(
          l10n.lrLesson,
          '${lessonWhen(context, l.startsAt)} · ${l.teacherName}',
        ),
        _Fact(l10n.lrOutcome, timing == null ? base : '$base — $timing'),
        if (category != null) _Fact(l10n.lrExcuseReason, category),
        if (l.outcomeNote != null)
          _Fact(
            category != null
                ? l10n.lrNoteStaffTeacher
                : l10n.lrReasonStaffTeacher,
            l.outcomeNote!,
          ),
        if (r != null) ...[
          const Divider(),
          Semantics(
            header: true,
            child: Text(
              l10n.lrReportHeading,
              style: theme.textTheme.titleMedium,
            ),
          ),
          const SizedBox(height: Spacing.spacing2),
          if (r.isDeleted)
            Padding(
              padding: const EdgeInsets.only(bottom: Spacing.spacing3),
              child: Text(
                l10n.lrDeletedReport,
                key: const ValueKey('lr-deleted'),
                style: TextStyle(color: theme.colorScheme.error),
              ),
            ),
          if (r.draft.lessonNumber != null)
            _Fact(l10n.reportLessonNumberLabel, '${r.draft.lessonNumber}'),
          _Fact(
            l10n.reportTopicsLabel,
            [
              for (final c in r.draft.coveredTopics) topicLabel(l10n, c),
              ?r.draft.covered,
            ].join(' · '),
          ),
          if (performanceLabel(l10n, r.draft.rating) case final level?)
            _Fact(l10n.reportPerformanceLabel, level),
          if (r.draft.nextTasks.isNotEmpty ||
              (r.draft.homework ?? '').isNotEmpty)
            _Fact(
              l10n.reportNextLabel,
              [
                for (final c in r.draft.nextTasks) taskLabel(l10n, c),
                if ((r.draft.homework ?? '').isNotEmpty) r.draft.homework!,
              ].join(' · '),
            ),
          if ((r.draft.note ?? '').isNotEmpty)
            _Fact(l10n.reportPrivateNoteLabel, r.draft.note!),
          Text(l10n.lrVersion('${r.version}'), style: theme.textTheme.labelMedium),
        ],
      ],
    );
  }
}

/// Runs one write; a refusal stays on screen in the server's words.
mixin _Submitting<T extends StatefulWidget> on State<T> {
  bool pending = false;
  bool touched = false;
  String? error;

  Future<void> submit(Future<void> Function() write, VoidCallback done) async {
    if (pending) return;
    setState(() {
      pending = true;
      error = null;
    });
    try {
      await write();
      if (mounted) done();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        pending = false;
        error = refusalText(e, L10n.of(context));
      });
    }
  }
}

Widget _errorLine(BuildContext context, String? error) => error == null
    ? const SizedBox.shrink()
    : Padding(
        padding: const EdgeInsets.only(top: Spacing.spacing2),
        child: Text(
          error,
          key: const ValueKey('lr-error'),
          style: TextStyle(color: Theme.of(context).colorScheme.error),
        ),
      );

Widget _footerButtons(
  BuildContext context, {
  required VoidCallback onBack,
  required VoidCallback onSave,
  required bool pending,
  bool danger = false,
}) {
  final l10n = L10n.of(context);
  return Wrap(
    spacing: Spacing.spacing2,
    children: [
      TextButton(
        key: const ValueKey('lr-back'),
        onPressed: pending ? null : onBack,
        child: Text(l10n.lrBack),
      ),
      FilledButton(
        key: const ValueKey('lr-save'),
        style: danger
            ? FilledButton.styleFrom(
                backgroundColor: Theme.of(context).colorScheme.error,
              )
            : null,
        onPressed: pending ? null : onSave,
        child: Text(pending ? l10n.lrSaving : l10n.lrSave),
      ),
    ],
  );
}

Widget _reasonField(
  BuildContext context,
  TextEditingController c,
  String label,
  bool showError, {
  int maxLength = 1000,
}) {
  final l10n = L10n.of(context);
  return Padding(
    padding: const EdgeInsets.only(top: Spacing.spacing3),
    child: TextField(
      key: const ValueKey('lr-reason'),
      controller: c,
      maxLength: maxLength,
      minLines: 2,
      maxLines: 4,
      textDirection: null,
      decoration: InputDecoration(
        labelText: label,
        border: const OutlineInputBorder(),
        errorText: showError && c.text.trim().isEmpty ? l10n.lrRequired : null,
      ),
    ),
  );
}

class _RequestForm extends StatefulWidget {
  const _RequestForm({
    required this.repo,
    required this.l,
    required this.onBack,
    required this.onDone,
  });

  final LessonRecordRepository repo;
  final LessonRecord l;
  final VoidCallback onBack;
  final VoidCallback onDone;

  @override
  State<_RequestForm> createState() => _RequestFormState();
}

class _RequestFormState extends State<_RequestForm> with _Submitting {
  final _reason = TextEditingController();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final live = widget.l.report != null && !widget.l.report!.isDeleted;
    return _Frame(
      title:
          '${live ? l10n.lrRequestCorrection : l10n.lrRequestReport} — ${widget.l.learnerName}',
      footer: [
        _footerButtons(
          context,
          pending: pending,
          onBack: widget.onBack,
          onSave: () {
            setState(() => touched = true);
            if (_reason.text.trim().isEmpty) return;
            submit(
              () => widget.repo.requestCorrection(
                widget.l.id,
                reason: _reason.text.trim(),
                missing: !live,
              ),
              widget.onDone,
            );
          },
        ),
      ],
      children: [
        Text(l10n.lrRequestHint),
        _reasonField(
          context,
          _reason,
          l10n.lrRequestReason,
          touched,
          maxLength: 500,
        ),
        _errorLine(context, error),
      ],
    );
  }
}

class _CorrectForm extends StatefulWidget {
  const _CorrectForm({
    required this.repo,
    required this.l,
    required this.onBack,
    required this.onDone,
  });

  final LessonRecordRepository repo;
  final LessonRecord l;
  final VoidCallback onBack;
  final VoidCallback onDone;

  @override
  State<_CorrectForm> createState() => _CorrectFormState();
}

class _CorrectFormState extends State<_CorrectForm> with _Submitting {
  final _reason = TextEditingController();
  String? _to;
  LessonReportDraft _report = const LessonReportDraft();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    // A held lesson stands on a report: its previous one comes back, or one is written here.
    final needsReport = _to == 'held' && widget.l.report == null;
    return _Frame(
      title: '${l10n.lrCorrect} — ${widget.l.learnerName}',
      footer: [
        _footerButtons(
          context,
          pending: pending,
          onBack: widget.onBack,
          onSave: () {
            setState(() => touched = true);
            if (_to == null ||
                _reason.text.trim().isEmpty ||
                (needsReport && !_report.isComplete))
              return;
            submit(
              () => widget.repo.correct(
                widget.l.id,
                outcome: _to!,
                reason: _reason.text.trim(),
                // Owner, 2026-12-17: the only excuse is the one before the lesson.
                apologyTiming: _to == 'student_apology' ? 'before_start' : null,
                report: needsReport ? _report : null,
              ),
              widget.onDone,
            );
          },
        ),
      ],
      children: [
        Text(l10n.lrCorrectHint),
        const SizedBox(height: Spacing.spacing3),
        SearchablePickerField<String>(
          key: const ValueKey('lr-correct-to'),
          label: l10n.lrCorrectTo,
          value: _to,
          options: [
            for (final o in correctableOutcomes)
              if (o != widget.l.outcome)
                PickerOption(value: o, label: lessonOutcomeLabel(l10n, o)),
          ],
          onChanged: (v) => setState(() => _to = v),
        ),
        if (touched && _to == null)
          Text(
            l10n.lrRequired,
            style: TextStyle(color: Theme.of(context).colorScheme.error),
          ),
        if (_to == 'voided')
          Padding(
            padding: const EdgeInsets.only(top: Spacing.spacing2),
            child: Text(l10n.lrLeaveUnsentHint),
          ),
        if (needsReport)
          ReportDraftFields(touched: touched, onChanged: (d) => _report = d),
        _reasonField(context, _reason, l10n.lrReasonInternal, touched),
        _errorLine(context, error),
      ],
    );
  }
}

class _DeleteForm extends StatefulWidget {
  const _DeleteForm({
    required this.repo,
    required this.l,
    required this.onBack,
    required this.onDone,
  });

  final LessonRecordRepository repo;
  final LessonRecord l;
  final VoidCallback onBack;
  final VoidCallback onDone;

  @override
  State<_DeleteForm> createState() => _DeleteFormState();
}

class _DeleteFormState extends State<_DeleteForm> with _Submitting {
  final _reason = TextEditingController();
  bool? _resend;
  late LessonReportDraft _report =
      widget.l.report?.draft ?? const LessonReportDraft();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    Widget option(bool value, String title, String hint, Key key) =>
        RadioListTile<bool>(
          key: key,
          contentPadding: EdgeInsets.zero,
          value: value,
          title: Text(title),
          subtitle: Text(hint),
        );
    return _Frame(
      title: '${l10n.lrDeleteReport} — ${widget.l.learnerName}',
      footer: [
        _footerButtons(
          context,
          danger: true,
          pending: pending,
          onBack: widget.onBack,
          onSave: () {
            setState(() => touched = true);
            if (_resend == null ||
                _reason.text.trim().isEmpty ||
                (_resend! && !_report.isComplete))
              return;
            submit(
              () => widget.repo.deleteReport(
                widget.l.id,
                reason: _reason.text.trim(),
                resend: _resend!,
                report: _resend! ? _report : null,
              ),
              widget.onDone,
            );
          },
        ),
      ],
      children: [
        Text(l10n.lrDeleteHow, style: theme.textTheme.labelLarge),
        RadioGroup<bool>(
          groupValue: _resend,
          onChanged: (v) => setState(() => _resend = v),
          child: Column(
            children: [
              option(
                true,
                l10n.lrResend,
                l10n.lrResendHint,
                const ValueKey('lr-resend'),
              ),
              option(
                false,
                l10n.lrLeaveUnsent,
                l10n.lrLeaveUnsentHint,
                const ValueKey('lr-leave'),
              ),
            ],
          ),
        ),
        if (touched && _resend == null)
          Text(
            l10n.lrRequired,
            style: TextStyle(color: theme.colorScheme.error),
          ),
        if (_resend == true)
          ReportDraftFields(
            initial: _report,
            touched: touched,
            onChanged: (d) => _report = d,
          ),
        _reasonField(context, _reason, l10n.lrReasonInternal, touched),
        _errorLine(context, error),
      ],
    );
  }
}

class _HistoryView extends ConsumerStatefulWidget {
  const _HistoryView({required this.l, required this.onBack});

  final LessonRecord l;
  final VoidCallback onBack;

  @override
  ConsumerState<_HistoryView> createState() => _HistoryViewState();
}

class _HistoryViewState extends ConsumerState<_HistoryView> {
  late final Future<List<LessonHistoryEntry>> _rows = ref
      .read(lessonRecordRepositoryProvider)
      .history(widget.l.id);

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return FutureBuilder<List<LessonHistoryEntry>>(
      future: _rows,
      builder: (context, snap) {
        final rows = snap.data;
        return _Frame(
          title: '${l10n.lrHistory} — ${widget.l.learnerName}',
          footer: [
            TextButton(
              key: const ValueKey('lr-back'),
              onPressed: widget.onBack,
              child: Text(l10n.lrBack),
            ),
          ],
          children: [
            if (snap.connectionState != ConnectionState.done)
              const Padding(
                padding: EdgeInsets.all(Spacing.spacing5),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (snap.hasError)
              Text(
                refusalText(snap.error!, l10n),
                key: const ValueKey('lr-error'),
              )
            else if (rows == null || rows.isEmpty)
              Text(l10n.lrNoHistory, key: const ValueKey('lr-no-history'))
            else ...[
              Text(
                l10n.lrHistoryCount(rows.length),
                style: theme.textTheme.labelMedium,
              ),
              const SizedBox(height: Spacing.spacing2),
              for (final e in rows)
                Card(
                  margin: const EdgeInsets.only(bottom: Spacing.spacing2),
                  child: Padding(
                    padding: const EdgeInsets.all(Spacing.spacing3),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          lessonWhen(context, e.at),
                          style: theme.textTheme.labelSmall,
                        ),
                        ContentText(
                          _entryText(l10n, e),
                          style: theme.textTheme.bodyLarge,
                        ),
                        if (e.reason != null)
                          ContentText(
                            e.reason!,
                            style: theme.textTheme.bodyMedium?.copyWith(
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
            ],
          ],
        );
      },
    );
  }

  static String _entryText(L10n l10n, LessonHistoryEntry e) {
    if (e.revision != null) {
      return switch (e.revision) {
        'edit' => l10n.lrRevEdit,
        'delete' => l10n.lrRevDelete,
        'resend' => l10n.lrRevResend,
        'restore' => l10n.lrRevRestore,
        final other => other!,
      };
    }
    return '${lessonOutcomeLabel(l10n, e.from ?? '')} → ${lessonOutcomeLabel(l10n, e.to ?? '')}';
  }
}

/// A lesson report as taps, for the two places the record writes a whole report (a corrected held lesson and a resend).
/// It reports its draft up on every change; the parent validates with [LessonReportDraft.isComplete].
class ReportDraftFields extends StatefulWidget {
  const ReportDraftFields({
    super.key,
    this.initial = const LessonReportDraft(),
    required this.touched,
    required this.onChanged,
  });

  final LessonReportDraft initial;
  final bool touched;
  final ValueChanged<LessonReportDraft> onChanged;

  @override
  State<ReportDraftFields> createState() => _ReportDraftFieldsState();
}

class _ReportDraftFieldsState extends State<ReportDraftFields> {
  late final _number = TextEditingController(
    text: widget.initial.lessonNumber?.toString() ?? '',
  );
  late final _covered = TextEditingController(
    text: widget.initial.covered ?? '',
  );
  late final _homework = TextEditingController(
    text: widget.initial.homework ?? '',
  );
  late final _note = TextEditingController(text: widget.initial.note ?? '');
  late final _topics = {...widget.initial.coveredTopics};
  late final _tasks = {...widget.initial.nextTasks};
  late int? _level = widget.initial.rating;

  @override
  void initState() {
    super.initState();
    for (final c in [_number, _covered, _homework, _note]) {
      c.addListener(_emit);
    }
    WidgetsBinding.instance.addPostFrameCallback((_) => _emit());
  }

  @override
  void dispose() {
    _number.dispose();
    _covered.dispose();
    _homework.dispose();
    _note.dispose();
    super.dispose();
  }

  String? _opt(TextEditingController c) =>
      c.text.trim().isEmpty ? null : c.text.trim();

  LessonReportDraft get _draft => LessonReportDraft(
    lessonNumber: int.tryParse(_number.text.trim()),
    coveredTopics: [
      for (final c in coveredTopicCodes)
        if (_topics.contains(c)) c,
    ],
    covered: _opt(_covered),
    rating: _level,
    nextTasks: [
      for (final c in nextTaskCodes)
        if (_tasks.contains(c)) c,
    ],
    homework: _opt(_homework),
    note: _opt(_note),
  );

  void _emit() {
    widget.onChanged(_draft);
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    Widget heading(String t) => Padding(
      padding: const EdgeInsets.only(
        top: Spacing.spacing4,
        bottom: Spacing.spacing2,
      ),
      child: Text(t, style: theme.textTheme.labelLarge),
    );
    return Column(
      key: const ValueKey('lr-report-fields'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: Spacing.spacing3),
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: SizedBox(
            width: 160,
            child: TextField(
              key: const ValueKey('lr-number'),
              controller: _number,
              keyboardType: TextInputType.number,
              maxLength: 4,
              decoration: InputDecoration(
                labelText: l10n.reportLessonNumberLabel,
                border: const OutlineInputBorder(),
                counterText: '',
              ),
            ),
          ),
        ),
        heading(l10n.reportTopicsLabel),
        Wrap(
          spacing: Spacing.spacing2,
          runSpacing: Spacing.spacing2,
          children: [
            for (final code in coveredTopicCodes)
              FilterChip(
                key: ValueKey('lr-topic-$code'),
                label: Text(topicLabel(l10n, code)),
                selected: _topics.contains(code),
                onSelected: (on) {
                  on ? _topics.add(code) : _topics.remove(code);
                  _emit();
                },
              ),
          ],
        ),
        const SizedBox(height: Spacing.spacing2),
        TextField(
          key: const ValueKey('lr-covered'),
          controller: _covered,
          maxLength: 1000,
          decoration: InputDecoration(
            labelText: l10n.reportDetailsLabel,
            border: const OutlineInputBorder(),
            errorText: widget.touched && !_draft.isComplete
                ? l10n.reportNeedsCovered
                : null,
          ),
        ),
        heading(l10n.reportPerformanceLabel),
        Wrap(
          spacing: Spacing.spacing2,
          runSpacing: Spacing.spacing2,
          children: [
            for (final level in performanceLevels)
              ChoiceChip(
                key: ValueKey('lr-level-$level'),
                label: Text(performanceLabel(l10n, level)!),
                selected: _level == level,
                onSelected: (_) {
                  _level = _level == level ? null : level;
                  _emit();
                },
              ),
          ],
        ),
        heading(l10n.reportNextLabel),
        Wrap(
          spacing: Spacing.spacing2,
          runSpacing: Spacing.spacing2,
          children: [
            for (final code in nextTaskCodes)
              FilterChip(
                key: ValueKey('lr-task-$code'),
                label: Text(taskLabel(l10n, code)),
                selected: _tasks.contains(code),
                onSelected: (on) {
                  on ? _tasks.add(code) : _tasks.remove(code);
                  _emit();
                },
              ),
          ],
        ),
        const SizedBox(height: Spacing.spacing2),
        TextField(
          key: const ValueKey('lr-homework'),
          controller: _homework,
          maxLength: 500,
          decoration: InputDecoration(
            labelText: l10n.reportHomeworkDetailsLabel,
            border: const OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: Spacing.spacing2),
        TextField(
          key: const ValueKey('lr-note'),
          controller: _note,
          maxLength: 2000,
          minLines: 1,
          maxLines: 3,
          decoration: InputDecoration(
            labelText: l10n.reportPrivateNoteLabel,
            border: const OutlineInputBorder(),
          ),
        ),
      ],
    );
  }
}
