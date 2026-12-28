import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/lesson.dart';
import '../../../shared/utils/clock_time.dart';
import '../domain/lesson_reason.dart';
import 'group_lesson_sheet.dart';
import 'lesson_report_sheet.dart';
import 'makeup_sheet.dart';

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
      LessonTicketKind.bookMakeup => l10n.ticketBookMakeup,
    };

IconData lessonTicketIcon(LessonTicketKind kind) => switch (kind) {
      LessonTicketKind.report => Icons.menu_book_outlined,
      LessonTicketKind.absence => Icons.event_busy_outlined,
      LessonTicketKind.bookMakeup => Icons.event_available_outlined,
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
Future<bool> openLessonTicket(BuildContext context, LessonTicket ticket) {
  // PD-93: a group lesson has ONE ticket -- attendance and ONE report for the whole group, never one per student.
  if (ticket.isGroup && ticket.kind == LessonTicketKind.report) return showGroupReportSheet(context, ticket);
  return switch (ticket.kind) {
    // PD-15: one entry -- Student attended (the quick report) or did not attend.
    LessonTicketKind.report => showLessonReportEntry(context, ticket),
    LessonTicketKind.bookMakeup => showMakeupSheet(context, ticket),
    _ => showLessonTicketSheet(context, ticket),
  };
}

/// Open an absence form. Resolves true when it was sent. (A report has its
/// own quick form: lesson_report_sheet.dart.)
///
/// The server decides again on submit, so a ticket that stopped being allowed while
/// the form was open (another device closed the lesson) is refused with its own
/// message rather than silently dropped.
Future<bool> showLessonTicketSheet(BuildContext context, LessonTicket ticket) async {
  final sent = await showModalBottomSheet<bool>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => LessonTicketForm(ticket: ticket),
  );
  return sent == true;
}

class LessonTicketForm extends ConsumerStatefulWidget {
  const LessonTicketForm({super.key, required this.ticket});

  final LessonTicket ticket;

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

  /// PD-68: an absence is filed under the student side's reasons.
  LessonReasonSide get _side => LessonReasonSide.student;

  /// The reason chosen, from the server's list (null while none is chosen or the list is not loaded).
  LessonReason? get _chosen {
    final code = _category;
    if (code == null) return null;
    for (final r in ref.read(lessonReasonsProvider(_side)).value ?? const <LessonReason>[]) {
      if (r.code == code) return r;
    }
    return null;
  }

  /// An absence needs nothing (its reason is optional) -- but words whenever the reason chosen asks for them (`other`,
  /// PD-63 stage 2).
  bool get _canSend {
    if (_sending) return false;
    final needsWords = _chosen?.requiresText == true && _main.text.trim().isEmpty;
    return _kind == LessonTicketKind.absence && !needsWords;
  }

  String? _optional(TextEditingController c) {
    final t = c.text.trim();
    return t.isEmpty ? null : t;
  }

  Future<void> _submit() async {
    if (!_canSend) return;
    setState(() {
      _sending = true;
      _error = null;
    });
    final repo = ref.read(lessonRepositoryProvider);
    final id = widget.ticket.lessonId!;
    try {
      switch (_kind) {
        case LessonTicketKind.report:
          return; // the quick report (showLessonReportEntry)
        case LessonTicketKind.absence:
          await repo.absence(id, note: _optional(_main), category: _category);
        case LessonTicketKind.bookMakeup:
          return; // its own sheet (openLessonTicket)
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
    final hint = _kind == LessonTicketKind.absence ? l10n.ticketAbsenceConfirm : null;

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
              if (widget.ticket.startsAt != null)
                Text(
                  l10n.ticketLessonAt(lessonWhen(context, widget.ticket.startsAt!)),
                  style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                ),
              if (hint != null) ...[
                const SizedBox(height: Spacing.spacing3),
                Text(hint, style: theme.textTheme.bodySmall),
              ],
              if (_kind == LessonTicketKind.absence) ...[
                const SizedBox(height: Spacing.spacing4),
                // An absence's reason is optional (PD-63 stage 2).
                Text(l10n.ticketAbsenceReasonOptional, style: theme.textTheme.labelLarge),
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
                minLines: 2,
                maxLines: 5,
                maxLength: 1000,
                textCapitalization: TextCapitalization.sentences,
                decoration: InputDecoration(
                  labelText: l10n.reportNoteLabel,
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

/// PD-68: the reason chips, from the server's list. A failure says so and offers a retry.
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
