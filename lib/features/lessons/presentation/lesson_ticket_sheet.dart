import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/lesson.dart';
import '../../../shared/models/user_role.dart';
import '../../../shared/utils/clock_time.dart';
import '../domain/lesson_reason.dart';
import 'lesson_report_sheet.dart';

/// The tickets "+" may offer in one conversation. Prefetched while the chat is open so
/// the menu opens instantly; invalidated after every submission, because a ticket
/// changes which tickets remain.
final lessonTicketsProvider =
    FutureProvider.autoDispose.family<List<LessonTicket>, String>((ref, conversationId) {
  return ref.watch(lessonRepositoryProvider).tickets(conversationId);
});

/// PD-68: the reasons a sheet offers -- the server's list for the side that files them (the
/// family's for an absence or an apology, the teacher's for her own apology). The phone holds no
/// list of codes.
final lessonReasonsProvider =
    FutureProvider.autoDispose.family<List<LessonReason>, LessonReasonSide>(
  (ref, side) => ref.watch(lessonReasonRepositoryProvider).reasons(side),
  // A failure is shown, with a button: no silent background retries behind an open sheet.
  retry: (_, _) => null,
);

/// The label of a ticket in the "+" menu.
String lessonTicketLabel(L10n l10n, LessonTicketKind kind) => switch (kind) {
      LessonTicketKind.report => l10n.ticketWriteReport,
      LessonTicketKind.absence => l10n.ticketAbsence,
      LessonTicketKind.apology => l10n.ticketApology,
      LessonTicketKind.teacherApology => l10n.ticketTeacherApology,
      LessonTicketKind.lateApology => l10n.ticketLateApology,
    };

IconData lessonTicketIcon(LessonTicketKind kind) => switch (kind) {
      LessonTicketKind.report => Icons.menu_book_outlined,
      LessonTicketKind.absence => Icons.event_busy_outlined,
      LessonTicketKind.apology || LessonTicketKind.teacherApology => Icons.front_hand_outlined,
      LessonTicketKind.lateApology => Icons.schedule_outlined,
    };

/// Which lesson a ticket is about, in the reader's own calendar and clock.
String lessonWhen(BuildContext context, DateTime startsAt) {
  final m = MaterialLocalizations.of(context);
  return '${m.formatMediumDate(startsAt)} · ${formatClockTime(context, TimeOfDay.fromDateTime(startsAt))}';
}

/// A regular weekly time, "Monday 17:00", in the reader's locale and clock -- from its
/// next start, so a family abroad sees its own weekday and time, not the teacher's.
String weeklyLabel(BuildContext context, DateTime nextStartsAt) {
  final locale = Localizations.localeOf(context).toLanguageTag();
  return '${DateFormat.EEEE(locale).format(nextStartsAt)} ${formatClockTime(context, TimeOfDay.fromDateTime(nextStartsAt))}';
}

/// Open whichever sheet a ticket needs. Resolves true when something was sent.
///
/// [choices]: for an apology, each child's own next lesson in this chat (lessonMenu). With more than one, the sheet asks
/// which student first -- one student, one request.
Future<bool> openLessonTicket(BuildContext context, LessonTicket ticket, {List<LessonTicket> choices = const []}) {
  return switch (ticket.kind) {
    // PD-15: one entry -- Student attended (the quick report) or did not attend.
    LessonTicketKind.report => showLessonReportEntry(context, ticket),
    _ => showLessonTicketSheet(context, ticket, choices: choices),
  };
}

/// Open an absence or apology form. Resolves true when it was sent. (A report has its
/// own quick form: lesson_report_sheet.dart.)
///
/// The server decides again on submit, so a ticket that stopped being allowed while
/// the form was open (another device closed the lesson) is refused with its own
/// message rather than silently dropped.
Future<bool> showLessonTicketSheet(BuildContext context, LessonTicket ticket, {List<LessonTicket> choices = const []}) async {
  final sent = await showModalBottomSheet<bool>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => LessonTicketForm(ticket: ticket, choices: choices),
  );
  return sent == true;
}

class LessonTicketForm extends ConsumerStatefulWidget {
  const LessonTicketForm({super.key, required this.ticket, this.choices = const []});

  final LessonTicket ticket;

  /// Owner 2026-12-13: with more than one, the sheet asks which student the request is for (each child's own next lesson);
  /// with one or none it opens straight in on [ticket].
  final List<LessonTicket> choices;

  @override
  ConsumerState<LessonTicketForm> createState() => _LessonTicketFormState();
}

class _LessonTicketFormState extends ConsumerState<LessonTicketForm> {
  final _main = TextEditingController();
  bool _sending = false;
  String? _error;

  /// PD-50 / PD-68: the reason code an apology (or an absence) is sent under -- one of the server's list.
  String? _category;

  LessonTicketKind get _kind => widget.ticket.kind;

  /// A group of several children: the student is picked first, and the request goes to THAT child's lesson.
  bool get _picksStudent => widget.choices.length > 1;
  LessonTicket? _picked;

  /// The ticket this sheet sends: the one picked, or -- one child -- the ticket it was opened on.
  LessonTicket? get _ticket => _picksStudent ? _picked : widget.ticket;

  /// PD-50: every apology names a category, which the family reads on the card.
  bool get _isApology =>
      _kind == LessonTicketKind.apology || _kind == LessonTicketKind.teacherApology || _kind == LessonTicketKind.lateApology;

  @override
  void initState() {
    super.initState();
    _main.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _main.dispose();
    super.dispose();
  }

  /// PD-68: a family files its reason from the student side; the teacher's own apology from hers.
  LessonReasonSide get _side => _kind == LessonTicketKind.teacherApology ? LessonReasonSide.teacher : LessonReasonSide.student;

  /// The reason chosen, from the server's list (null while none is chosen or the list is not loaded).
  LessonReason? get _chosen {
    final code = _category;
    if (code == null) return null;
    for (final r in ref.read(lessonReasonsProvider(_side)).value ?? const <LessonReason>[]) {
      if (r.code == code) return r;
    }
    return null;
  }

  /// What a ticket cannot be sent without: nothing for an absence (its reason is optional); a
  /// reason for every apology (PD-50); the note too, except on a family's apology before the
  /// start; and words whenever the reason chosen asks for them (`other`, PD-63 stage 2).
  bool get _canSend {
    if (_sending || _ticket == null) return false;
    final needsWords = _chosen?.requiresText == true && _main.text.trim().isEmpty;
    return switch (_kind) {
      LessonTicketKind.absence => !needsWords,
      LessonTicketKind.apology => _category != null && !needsWords,
      _ => _category != null && _main.text.trim().isNotEmpty,
    };
  }

  String? _optional(TextEditingController c) {
    final t = c.text.trim();
    return t.isEmpty ? null : t;
  }

  /// PD-70: whether this ticket files a request (a parent's apology, a teacher's own) rather than recording the apology.
  bool get _isRequest {
    final role = ref.read(currentRoleProvider);
    return (_kind == LessonTicketKind.apology && role == UserRole.parent) ||
        (_kind == LessonTicketKind.teacherApology && role == UserRole.teacher);
  }

  bool _sent = false;

  Future<void> _submit() async {
    if (!_canSend) return;
    setState(() {
      _sending = true;
      _error = null;
    });
    final repo = ref.read(lessonRepositoryProvider);
    final id = _ticket!.lessonId!;
    try {
      switch (_kind) {
        case LessonTicketKind.report:
          return; // the quick report (showLessonReportEntry)
        case LessonTicketKind.absence:
          await repo.absence(id, note: _optional(_main), category: _category);
        case LessonTicketKind.apology || LessonTicketKind.teacherApology || LessonTicketKind.lateApology:
          await repo.apologise(id, _kind, reason: _optional(_main), category: _category);
      }
      // PD-70: a parent's or a teacher's apology is only a REQUEST. It is not counted and creates no make-up until
      // supervision approves it, so the sheet says so (and repeats the warning) instead of closing as if it were done.
      if (mounted && _isRequest) {
        setState(() {
          _sending = false;
          _sent = true;
        });
        return;
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      final l10n = L10n.of(context);
      final code = e is AppError ? e.code : null;
      setState(() {
        _sending = false;
        _error = code != null && (code == 'COMM.LESSON_STATE' || code == 'COMM.LESSON_NOT_FOUND')
            ? l10n.ticketNoLongerAllowed
            : l10n.ticketFailed;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    if (_sent) return _RequestSent(outlook: _kind == LessonTicketKind.apology ? _ticket?.apologyOutlook : null);
    final hint = switch (_kind) {
      LessonTicketKind.absence => l10n.ticketAbsenceConfirm,
      LessonTicketKind.lateApology => l10n.ticketLateApologyHint,
      LessonTicketKind.teacherApology => _isRequest ? '${l10n.ticketTeacherApologyHint}\n${l10n.apologyRequestHint}' : l10n.ticketTeacherApologyHint,
      LessonTicketKind.apology when _isRequest => l10n.apologyRequestHint,
      _ => null,
    };

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing5),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(lessonTicketLabel(l10n, _kind), style: theme.textTheme.titleLarge),
              const SizedBox(height: Spacing.spacing1),
              if (_picksStudent) ...[
                const SizedBox(height: Spacing.spacing3),
                Text(l10n.apologyPickStudent, style: theme.textTheme.labelLarge),
                const SizedBox(height: Spacing.spacing2),
                Wrap(
                  key: const ValueKey('apology-student-picker'),
                  spacing: Spacing.spacing2,
                  runSpacing: Spacing.spacing2,
                  children: [
                    for (final c in widget.choices)
                      ChoiceChip(
                        key: ValueKey('apology-student-${c.learnerId}'),
                        label: Text(c.learnerName),
                        selected: identical(_picked, c),
                        onSelected: _sending ? null : (_) => setState(() => _picked = c),
                      ),
                  ],
                ),
                const SizedBox(height: Spacing.spacing2),
              ],
              if (_ticket?.startsAt != null)
                Text(
                  l10n.ticketLessonAt(lessonWhen(context, _ticket!.startsAt!)),
                  style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                ),
              if (hint != null) ...[
                const SizedBox(height: Spacing.spacing3),
                Text(hint, style: theme.textTheme.bodySmall),
              ],
              if (_isApology && _ticket?.apologyOutlook != null && _kind != LessonTicketKind.teacherApology) ...[
                const SizedBox(height: Spacing.spacing3),
                _ApologyOutlookNote(outlook: _ticket!.apologyOutlook!),
              ],
              if (_isApology || _kind == LessonTicketKind.absence) ...[
                const SizedBox(height: Spacing.spacing4),
                // PD-50: the label says who reads the reason -- the family group for a
                // family's apology; staff and the teacher only for a teacher's own. An
                // absence's reason is optional (PD-63 stage 2).
                Text(
                  switch (_kind) {
                    LessonTicketKind.teacherApology => l10n.ticketCategoryStaffLabel,
                    LessonTicketKind.absence => l10n.ticketAbsenceReasonOptional,
                    _ => l10n.ticketCategoryLabel,
                  },
                  style: theme.textTheme.labelLarge,
                ),
                const SizedBox(height: Spacing.spacing2),
                _ReasonChips(
                  side: _side,
                  selected: _category,
                  enabled: !_sending,
                  onSelected: (code) => setState(() => _category = code),
                ),
              ],
              const SizedBox(height: Spacing.spacing4),
              TextField(
                key: const ValueKey('lesson-ticket-main'),
                controller: _main,
                // The category comes first; the note opens the keyboard only where it is required.
                autofocus: _kind == LessonTicketKind.teacherApology || _kind == LessonTicketKind.lateApology,
                minLines: 2,
                maxLines: 5,
                maxLength: 1000,
                textCapitalization: TextCapitalization.sentences,
                decoration: InputDecoration(
                  // PD-50: the note says who reads it -- never the family group card.
                  labelText: switch (_kind) {
                    LessonTicketKind.absence => l10n.reportNoteLabel,
                    LessonTicketKind.apology => l10n.ticketFamilyNoteOptional,
                    LessonTicketKind.lateApology => l10n.ticketFamilyDetails,
                    LessonTicketKind.teacherApology => l10n.cardStaffNote,
                    _ => l10n.ticketReasonLabel,
                  },
                  border: const OutlineInputBorder(),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: Spacing.spacing2),
                Text(_error!, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.error)),
              ],
              const SizedBox(height: Spacing.spacing3),
              FilledButton(
                key: const ValueKey('lesson-ticket-submit'),
                onPressed: _canSend ? _submit : null,
                child: _sending
                    ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : Text(l10n.ticketSubmit),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// What a refused or failed ticket says: "no longer allowed" for a state the server
/// refused (another device acted first), "try again" for anything else.
String ticketErrorText(L10n l10n, Object error) {
  final code = error is AppError ? error.code : null;
  return code == 'COMM.LESSON_STATE' || code == 'COMM.LESSON_NOT_FOUND' ? l10n.ticketNoLongerAllowed : l10n.ticketFailed;
}

/// PD-68: the reason chips, from the server's list. A failure says so and offers a retry; an
/// apology cannot be sent without a reason, so it never silently offers none.
class _ReasonChips extends ConsumerWidget {
  const _ReasonChips({required this.side, required this.selected, required this.enabled, required this.onSelected});

  final LessonReasonSide side;
  final String? selected;
  final bool enabled;
  final ValueChanged<String> onSelected;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final reasons = ref.watch(lessonReasonsProvider(side));
    return reasons.when(
      loading: () => const Padding(
        padding: EdgeInsets.symmetric(vertical: Spacing.spacing2),
        child: SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2)),
      ),
      error: (_, _) => Row(
        children: [
          Expanded(child: Text(l10n.reasonsLoadFailed, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.error))),
          TextButton(
            key: const ValueKey('excuse-reasons-retry'),
            onPressed: () => ref.invalidate(lessonReasonsProvider(side)),
            child: Text(l10n.retryAction),
          ),
        ],
      ),
      data: (list) => Wrap(
        spacing: Spacing.spacing2,
        runSpacing: Spacing.spacing2,
        children: [
          for (final r in list)
            ChoiceChip(
              key: ValueKey('excuse-category-${r.code}'),
              label: Text(r.label(l10n.localeName)),
              selected: selected == r.code,
              onSelected: enabled ? (_) => onSelected(r.code) : null,
            ),
        ],
      ),
    );
  }
}

/// PD-68: what the apology about to be sent would be -- "apology 2 of 2" -- and, past the
/// allowance, the warning that the lesson will be taken from the package and not made up.
class _ApologyOutlookNote extends StatelessWidget {
  const _ApologyOutlookNote({required this.outlook});

  final ApologyOutlook outlook;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final n = '${outlook.ordinal}';
    final max = '${outlook.allowance}';
    final text = outlook.willCount
        ? l10n.apologyOutlookWillCount(max)
        : outlook.isLastMadeUp
            ? l10n.apologyOutlookLast(n, max)
            : l10n.apologyOutlookPosition(n, max);
    final warn = outlook.willCount;
    return Container(
      key: ValueKey(warn ? 'apology-outlook-warning' : 'apology-outlook'),
      padding: const EdgeInsets.all(Spacing.spacing3),
      decoration: BoxDecoration(
        color: warn ? theme.colorScheme.errorContainer : theme.colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            warn ? Icons.warning_amber_rounded : Icons.info_outline,
            size: 18,
            color: warn ? theme.colorScheme.onErrorContainer : theme.colorScheme.onSurfaceVariant,
          ),
          const SizedBox(width: Spacing.spacing2),
          Expanded(
            child: Text(
              text,
              style: theme.textTheme.bodySmall?.copyWith(
                color: warn ? theme.colorScheme.onErrorContainer : theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// PD-70: what the requester sees right after sending: the request is with supervision, nothing is counted yet -- and, when
/// approval would make this the apology that counts, the warning again, now that it is sent.
class _RequestSent extends StatelessWidget {
  const _RequestSent({this.outlook});

  final ApologyOutlook? outlook;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final warn = outlook != null && outlook!.willCount;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing5),
        child: Column(
          key: const ValueKey('apology-request-sent'),
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l10n.apologyRequestSentTitle, style: theme.textTheme.titleLarge),
            const SizedBox(height: Spacing.spacing2),
            Text(l10n.apologyRequestSentBody, style: theme.textTheme.bodyMedium),
            if (warn) ...[
              const SizedBox(height: Spacing.spacing3),
              Container(
                key: const ValueKey('apology-request-warning'),
                padding: const EdgeInsets.all(Spacing.spacing3),
                decoration: BoxDecoration(color: theme.colorScheme.errorContainer, borderRadius: BorderRadius.circular(8)),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(Icons.warning_amber_rounded, size: 18, color: theme.colorScheme.onErrorContainer),
                    const SizedBox(width: Spacing.spacing2),
                    Expanded(
                      child: Text(
                        l10n.apologyRequestWarning('${outlook!.allowance}'),
                        style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onErrorContainer),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: Spacing.spacing4),
            FilledButton(
              key: const ValueKey('apology-request-done'),
              onPressed: () => Navigator.of(context).pop(true),
              child: Text(l10n.apologyRequestDone),
            ),
          ],
        ),
      ),
    );
  }
}
