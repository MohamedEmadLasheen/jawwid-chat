import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/group_lesson.dart';
import '../../../shared/models/lesson.dart';
import 'lesson_ticket_sheet.dart';

/// PD-94: the colours of a group lesson (see [GroupLessonPalette] in the design tokens).
typedef GroupLessonColors = GroupLessonPalette;

final groupLessonProvider = FutureProvider.autoDispose.family<GroupLessonView, String>((ref, lessonId) {
  return ref.watch(groupLessonRepositoryProvider).group(lessonId);
});

/// The teacher's ONE ticket for a group lesson: attendance (everyone present by default) and ONE report. Resolves true when
/// the report was sent.
Future<bool> showGroupReportSheet(BuildContext context, LessonTicket ticket) async {
  final sent = await showModalBottomSheet<bool>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => GroupReportForm(ticket: ticket),
  );
  return sent == true;
}

class GroupReportForm extends ConsumerStatefulWidget {
  const GroupReportForm({super.key, required this.ticket});

  final LessonTicket ticket;

  @override
  ConsumerState<GroupReportForm> createState() => _GroupReportFormState();
}

class _GroupReportFormState extends ConsumerState<GroupReportForm> {
  final _covered = TextEditingController();
  final _homework = TextEditingController();
  final _notes = <String, TextEditingController>{};
  final _absent = <String>{};
  final _open = <String>{};
  GroupLessonView? _view;
  bool _loading = true;
  bool _sending = false;
  String? _error;

  String get _lessonId => widget.ticket.lessonId!;

  @override
  void initState() {
    super.initState();
    _covered.addListener(() => setState(() {}));
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final v = await ref.read(groupLessonRepositoryProvider).group(_lessonId);
      if (!mounted) return;
      setState(() {
        _view = v;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = L10n.of(context).groupStudentsLoadFailed;
      });
    }
  }

  @override
  void dispose() {
    _covered.dispose();
    _homework.dispose();
    for (final c in _notes.values) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _noteOf(String id) => _notes.putIfAbsent(id, TextEditingController.new);

  bool get _canSend => !_sending && _view != null && _covered.text.trim().isNotEmpty;

  Future<void> _submit() async {
    if (!_canSend) return;
    setState(() {
      _sending = true;
      _error = null;
    });
    final students = _view!.students;
    // A private note is sent only for a student it was typed for, and only for a student of this group.
    final notes = <String, String>{
      for (final s in students)
        if ((_notes[s.learnerId]?.text.trim() ?? '').isNotEmpty) s.learnerId: _notes[s.learnerId]!.text.trim(),
    };
    final homework = _homework.text.trim();
    try {
      await ref.read(groupLessonRepositoryProvider).submitReport(
            _lessonId,
            GroupReportDraft(
              covered: _covered.text.trim(),
              homework: homework.isEmpty ? null : homework,
              absentLearnerIds: [for (final s in students) if (_absent.contains(s.learnerId)) s.learnerId],
              notes: notes,
            ),
          );
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _sending = false;
        _error = ticketErrorText(L10n.of(context), e);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final view = _view;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing5),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  const Icon(Icons.groups_2_outlined, color: GroupLessonColors.border),
                  const SizedBox(width: Spacing.spacing2),
                  Expanded(child: Text(l10n.groupReportTitle, style: theme.textTheme.titleLarge)),
                ],
              ),
              if (view != null && view.groupName.isNotEmpty)
                Text(
                  l10n.groupLessonLabel(view.groupName, view.studentCount),
                  key: const ValueKey('group-report-subtitle'),
                  style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                ),
              if (widget.ticket.startsAt != null)
                Text(
                  l10n.ticketLessonAt(lessonWhen(context, widget.ticket.startsAt!)),
                  style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                ),
              const SizedBox(height: Spacing.spacing3),
              if (_loading)
                const Center(child: Padding(padding: EdgeInsets.all(Spacing.spacing5), child: CircularProgressIndicator()))
              else if (view == null)
                Row(
                  children: [
                    Expanded(child: Text(_error ?? l10n.groupStudentsLoadFailed, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.error))),
                    TextButton(key: const ValueKey('group-report-retry'), onPressed: _load, child: Text(l10n.retryAction)),
                  ],
                )
              else ...[
                Row(
                  children: [
                    Expanded(child: Text(l10n.groupAttendanceHeader, style: theme.textTheme.titleMedium)),
                    Text(l10n.groupAbsentCount(_absent.length), key: const ValueKey('group-absent-count'), style: theme.textTheme.labelLarge),
                  ],
                ),
                Text(l10n.groupAttendanceHint, style: theme.textTheme.bodySmall),
                const SizedBox(height: Spacing.spacing2),
                for (final s in view.students) _studentRow(context, s),
                if (_absent.isNotEmpty) ...[
                  const SizedBox(height: Spacing.spacing1),
                  Text(l10n.groupAbsentCounted, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
                ],
                const SizedBox(height: Spacing.spacing4),
                TextField(
                  key: const ValueKey('group-report-covered'),
                  controller: _covered,
                  minLines: 2,
                  maxLines: 5,
                  maxLength: 1000,
                  textCapitalization: TextCapitalization.sentences,
                  decoration: InputDecoration(labelText: l10n.groupCoveredLabel, border: const OutlineInputBorder()),
                ),
                const SizedBox(height: Spacing.spacing2),
                TextField(
                  key: const ValueKey('group-report-homework'),
                  controller: _homework,
                  minLines: 1,
                  maxLines: 3,
                  maxLength: 500,
                  textCapitalization: TextCapitalization.sentences,
                  decoration: InputDecoration(labelText: l10n.groupHomeworkLabel, border: const OutlineInputBorder()),
                ),
                Text(l10n.groupReportOneForAll, style: theme.textTheme.bodySmall),
              ],
              if (_error != null && view != null) ...[
                const SizedBox(height: Spacing.spacing2),
                Text(_error!, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.error)),
              ],
              const SizedBox(height: Spacing.spacing3),
              FilledButton(
                key: const ValueKey('group-report-submit'),
                onPressed: _canSend ? _submit : null,
                child: _sending
                    ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : Text(l10n.groupReportSubmit),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _studentRow(BuildContext context, GroupLessonStudent s) {
    final l10n = L10n.of(context);
    final id = s.learnerId;
    final present = !_absent.contains(id);
    final open = _open.contains(id);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: CheckboxListTile(
                key: ValueKey('group-present-$id'),
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                dense: true,
                value: present,
                title: Text(s.name),
                onChanged: _sending
                    ? null
                    : (v) => setState(() {
                          if (v == false) {
                            _absent.add(id);
                          } else {
                            _absent.remove(id);
                          }
                        }),
              ),
            ),
            IconButton(
              key: ValueKey('group-note-toggle-$id'),
              tooltip: l10n.groupPrivateNoteToggle,
              icon: Icon(open || (_notes[id]?.text.isNotEmpty ?? false) ? Icons.sticky_note_2 : Icons.sticky_note_2_outlined),
              onPressed: () => setState(() => open ? _open.remove(id) : _open.add(id)),
            ),
          ],
        ),
        if (open)
          Padding(
            padding: const EdgeInsetsDirectional.only(start: Spacing.spacing6, bottom: Spacing.spacing2),
            child: TextField(
              key: ValueKey('group-note-$id'),
              controller: _noteOf(id),
              minLines: 1,
              maxLines: 3,
              maxLength: 500,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(labelText: l10n.groupPrivateNoteLabel, isDense: true, border: const OutlineInputBorder()),
            ),
          ),
      ],
    );
  }
}

/// A parent's view of ONE group lesson: the group's name and the student count, and THIS child's own attendance line and private
/// note. Nothing else is drawn: not another student, not a price, grant or offer. The server already answers a family with its
/// own line only; this sheet also keeps to [learnerId] itself.
Future<void> showParentGroupLessonSheet(BuildContext context, {required String lessonId, required String learnerId, required String childName, String? groupName, int? studentCount}) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => ParentGroupLessonSheet(lessonId: lessonId, learnerId: learnerId, childName: childName, groupName: groupName, studentCount: studentCount),
  );
}

class ParentGroupLessonSheet extends ConsumerWidget {
  const ParentGroupLessonSheet({super.key, required this.lessonId, required this.learnerId, required this.childName, this.groupName, this.studentCount});

  final String lessonId;
  final String learnerId;
  final String childName;
  final String? groupName;
  final int? studentCount;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final async = ref.watch(groupLessonProvider(lessonId));
    final name = groupName ?? async.value?.groupName ?? '';
    final count = studentCount ?? async.value?.studentCount ?? 0;
    // Only this child's own line, whatever the server sent.
    final mine = async.value?.students.where((s) => s.learnerId == learnerId).firstOrNull;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing5),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Icon(Icons.groups_2_outlined, color: GroupLessonColors.border),
                const SizedBox(width: Spacing.spacing2),
                Expanded(child: Text(l10n.groupLessonSheetTitle, style: theme.textTheme.titleLarge)),
              ],
            ),
            if (name.isNotEmpty) Text(l10n.groupLessonLabel(name, count), key: const ValueKey('parent-group-label'), style: theme.textTheme.bodyMedium),
            const SizedBox(height: Spacing.spacing3),
            if (async.isLoading)
              const Center(child: CircularProgressIndicator())
            else if (async.hasError)
              Text(l10n.groupStudentsLoadFailed, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.error))
            else if (mine != null) ...[
              Text(
                mine.present ? l10n.groupMyChildPresent(childName) : l10n.groupMyChildAbsent(childName),
                key: const ValueKey('parent-group-attendance'),
                style: theme.textTheme.titleMedium,
              ),
              if (mine.privateNote != null) ...[
                const SizedBox(height: Spacing.spacing3),
                Text(l10n.groupTeacherNoteFor(childName), style: theme.textTheme.labelLarge),
                Text(mine.privateNote!, key: const ValueKey('parent-group-note')),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
