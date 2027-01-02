import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/text_direction.dart';
import '../../chat_info/presentation/info_common.dart' show refusalText, dayLabel;
import '../application/students_mgmt_providers.dart';
import '../data/students_mgmt_repository.dart';

/// The students list of the Admin Web (PD-60): search by student or family name, a status filter, a teacher and a
/// supervisor filter, the loaded pages set out under each teacher (those without one first), "show more" for the next
/// page. The SERVER scopes it (a supervisor's own students, a manager's department, the super admin's everyone) and
/// words its own refusal; this widget asks and draws.
///
/// Reusable: the supervisor's "طلابي" tab and the Operations and Sales manager screens put it in their own page and
/// choose what a row opens with [onOpen]. [initial] pre-sets the filters (for instance one supervisor's students).
class MgmtStudentsList extends ConsumerStatefulWidget {
  const MgmtStudentsList({super.key, required this.onOpen, this.initial = const StudentQuery()});

  final void Function(StudentRow student) onOpen;
  final StudentQuery initial;

  @override
  ConsumerState<MgmtStudentsList> createState() => _MgmtStudentsListState();
}

class _MgmtStudentsListState extends ConsumerState<MgmtStudentsList> {
  late StudentQuery _query = widget.initial;
  final _search = TextEditingController();
  Timer? _debounce;

  /// How many pages are shown: page 1..[_pages] of the same filters, one provider each.
  int _pages = 1;

  @override
  void initState() {
    super.initState();
    _search.text = widget.initial.q;
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _set(StudentQuery next) => setState(() {
        _query = next.copyWith(page: 1);
        _pages = 1;
      });

  void _searchChanged(String v) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      if (mounted) _set(_query.copyWith(q: v));
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final first = ref.watch(mgmtStudentListProvider(_query.copyWith(page: 1)));
    final pages = <StudentList>[
      for (var p = 1; p <= _pages; p++)
        if (ref.watch(mgmtStudentListProvider(_query.copyWith(page: p))).value case final list?) list,
    ];
    final data = first.value;
    final rows = [for (final p in pages) ...p.students];
    final last = pages.isEmpty ? null : pages.last;
    // An opened student walks this list in the order it is shown.
    ref.read(studentWalkProvider).rows = [for (final g in groupStudentsByTeacher(rows)) for (final r in g.rows) (id: r.id, name: r.name)];
    final loadingMore = pages.length < _pages;

    PickerOption<String> opt(String v, String label) => PickerOption(value: v, label: label);
    Widget picker(Key key, String label, String valueLabel, List<PickerOption<String>> options, String selected, void Function(String) on) => Padding(
          padding: const EdgeInsetsDirectional.only(end: Spacing.spacing2),
          child: OutlinedButton(
            key: key,
            onPressed: () async {
              final v = await showSearchablePicker<String>(context, title: label, options: options, selected: selected);
              if (v != null && mounted) on(v.value);
            },
            child: Text('$label: $valueLabel'),
          ),
        );
    final teachers = data?.teachers ?? const <NamedRef>[];
    final supervisors = data?.supervisors ?? const <NamedRef>[];
    String name(List<NamedRef> l, String id, String fallback) => l.where((x) => x.id == id).firstOrNull?.name ?? fallback;

    return Column(
      children: [
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing3, Spacing.spacing3, Spacing.spacing3, Spacing.spacing1),
          child: TextField(
            key: const ValueKey('sm-search'),
            controller: _search,
            onChanged: _searchChanged,
            textInputAction: TextInputAction.search,
            decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: l10n.smSearch),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3),
          child: Align(
            alignment: AlignmentDirectional.centerStart,
            child: Wrap(
              key: const ValueKey('sm-status-chips'),
              spacing: Spacing.spacing2,
              children: [
                for (final (s, label) in <(StudentStatus?, String)>[(null, l10n.smAll), (StudentStatus.active, l10n.smActive), (StudentStatus.paused, l10n.smPaused), (StudentStatus.stopped, l10n.smStopped)])
                  ChoiceChip(key: ValueKey('sm-status-${s?.name ?? 'all'}'), label: Text(label), selected: _query.status == s, onSelected: (_) => _set(_query.copyWith(status: s))),
              ],
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3),
          child: Align(
            alignment: AlignmentDirectional.centerStart,
            child: Wrap(children: [
              picker(
                const ValueKey('sm-teacher-filter'),
                l10n.smTeacherFilter,
                _query.teacher.isEmpty ? l10n.smAllTeachers : _query.teacher == 'none' ? l10n.smNoTeacherFilter : name(teachers, _query.teacher, l10n.smAllTeachers),
                [opt('', l10n.smAllTeachers), opt('none', l10n.smNoTeacherFilter), for (final t in teachers) opt(t.id, t.name)],
                _query.teacher,
                (v) => _set(_query.copyWith(teacher: v)),
              ),
              picker(
                const ValueKey('sm-supervisor-filter'),
                l10n.smSupervisorFilter,
                _query.supervisor.isEmpty ? l10n.smAllSupervisors : name(supervisors, _query.supervisor, l10n.smAllSupervisors),
                [opt('', l10n.smAllSupervisors), for (final s in supervisors) opt(s.id, s.name)],
                _query.supervisor,
                (v) => _set(_query.copyWith(supervisor: v)),
              ),
            ]),
          ),
        ),
        Expanded(
          child: switch (first) {
            AsyncError(:final error) when data == null => JawwidErrorView(
                key: const ValueKey('sm-list-refused'),
                title: refusalText(error, l10n),
                retryLabel: l10n.retryAction,
                onRetry: () => ref.invalidate(mgmtStudentListProvider),
              ),
            AsyncLoading() when data == null => const JawwidLoadingView(),
            _ => rows.isEmpty
                ? JawwidEmptyView(key: const ValueKey('sm-list-empty'), icon: Icons.school_outlined, title: l10n.smNone, body: l10n.smNoneHint)
                : _Rows(rows: rows, total: last?.total ?? 0, hasMore: last?.hasMore ?? false, loadingMore: loadingMore, onMore: () => setState(() => _pages++), onOpen: widget.onOpen),
          },
        ),
      ],
    );
  }
}

class StudentGroup {
  StudentGroup(this.teacherId, this.teacherName);
  final String? teacherId;
  final String? teacherName;
  final rows = <StudentRow>[];
}

/// The loaded rows under their teachers: those with no teacher first, then each teacher by name.
List<StudentGroup> groupStudentsByTeacher(List<StudentRow> rows) {
  final groups = <String, StudentGroup>{};
  for (final r in rows) {
    groups.putIfAbsent(r.teacherId ?? '', () => StudentGroup(r.teacherId, r.teacherName)).rows.add(r);
  }
  return groups.values.toList()
    ..sort((a, b) {
      if (a.teacherId == null || b.teacherId == null) return a.teacherId == null ? (b.teacherId == null ? 0 : -1) : 1;
      return (a.teacherName ?? '').compareTo(b.teacherName ?? '');
    });
}

class _Rows extends StatelessWidget {
  const _Rows({required this.rows, required this.total, required this.hasMore, required this.loadingMore, required this.onMore, required this.onOpen});

  final List<StudentRow> rows;
  final int total;
  final bool hasMore;
  final bool loadingMore;
  final VoidCallback onMore;
  final void Function(StudentRow) onOpen;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final ordered = groupStudentsByTeacher(rows);
    return ListView(
      key: const ValueKey('sm-list'),
      padding: const EdgeInsets.only(bottom: Spacing.spacing9),
      children: [
        for (final g in ordered) ...[
          Padding(
            padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing4, Spacing.spacing5, Spacing.spacing1),
            child: Row(children: [
              Expanded(
                child: g.teacherId == null
                    ? Text(l10n.smNoTeacher, key: const ValueKey('sm-group-none'), style: theme.textTheme.titleSmall?.copyWith(color: tokens.colorStatusWarningFg, fontWeight: FontWeight.w700))
                    : ContentText('${l10n.smTeacherFilter}: ${g.teacherName ?? ''}', style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
              ),
              Text(l10n.smTotal(g.rows.length), style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorTextSecondary)),
            ]),
          ),
          for (final s in g.rows)
            ListTile(
              key: ValueKey('sm-row-${s.id}'),
              leading: JawwidAvatar(displayName: s.name, size: Sizes.avatarMd),
              title: ContentText(s.name),
              subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                ContentText(s.familyName),
                Text([
                  s.supervisorName ?? l10n.smNoSupervisor,
                  s.weeklySlots > 0 ? l10n.smWeekly(s.weeklySlots) : l10n.smNoWeekly,
                ].join(' · ')),
                // Active is the usual state and stays quiet; a pause or a stop is named, with the day a pause ends.
                if (s.status != StudentStatus.active)
                  Text(
                    [
                      s.status == StudentStatus.paused ? l10n.smPaused : l10n.smStopped,
                      if (s.status == StudentStatus.paused && s.returnOn != null) l10n.smBackOn(dayLabel(context, s.returnOn)),
                    ].join(' · '),
                    key: ValueKey('sm-status-of-${s.id}'),
                    style: theme.textTheme.labelMedium?.copyWith(color: s.status == StudentStatus.paused ? tokens.colorStatusWarningFg : tokens.colorTextSecondary),
                  ),
              ]),
              onTap: () => onOpen(s),
            ),
        ],
        Padding(
          padding: const EdgeInsets.all(Spacing.spacing4),
          child: Column(children: [
            Text(l10n.smTotal(total), key: const ValueKey('sm-total')),
            if (hasMore) ...[
              const SizedBox(height: Spacing.spacing2),
              loadingMore
                  ? const CircularProgressIndicator()
                  : OutlinedButton(key: const ValueKey('sm-more'), onPressed: onMore, child: Text(l10n.smLoadMore)),
            ],
          ]),
        ),
      ],
    );
  }
}
