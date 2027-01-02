import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/text_direction.dart';
import '../../../app/providers.dart';
import '../../chat_info/data/chat_info_repository.dart';
import '../../chat_info/presentation/info_common.dart' show refusalText, dayLabel, showInfoSheet, weekdayName;
import '../../chat_info/presentation/lesson_panel_section.dart' show PauseSheet;
import '../../chat_info/presentation/teacher_supervisor_sheets.dart' show ChangeTeacherSheet;
import 'mgmt_student_sheets.dart';
import '../application/students_mgmt_providers.dart';
import '../data/students_mgmt_repository.dart';

enum _Tab { overview, subscription, schedule, family }

/// The STUDENT PAGE of a management account: the Admin Web's Student Profile (PD-17), read natively. A masthead (who,
/// family, teacher, lessons bought / used / left, next lesson), the one thing that needs a person, and a tab each for
/// the overview, the subscription, the weekly times and the family.
///
/// Every line is the server's answer: a tab exists only where the server sent its data (the subscription tab only when
/// `GET /learners/:id/subscription` answers this viewer, the family tab only when it sent parents), and a refusal is
/// shown in the server's own words. Nothing here is a role check.
/// The teacher's own Student Profile is a different screen and is not touched.
class MgmtStudentScreen extends ConsumerStatefulWidget {
  const MgmtStudentScreen({super.key, required this.learnerId, this.name});

  final String learnerId;

  /// The name the opener already had, for the title while the record loads.
  final String? name;

  @override
  ConsumerState<MgmtStudentScreen> createState() => _MgmtStudentScreenState();
}

class _MgmtStudentScreenState extends ConsumerState<MgmtStudentScreen> {
  _Tab _tab = _Tab.overview;

  /// After any accepted write: read everything the page shows again, so nothing is patched on the phone.
  void _refresh() {
    final id = widget.learnerId;
    ref.invalidate(mgmtStudentProvider(id));
    ref.invalidate(mgmtStudentSubscriptionProvider(id));
    ref.invalidate(mgmtStudentSubjectsProvider(id));
    ref.invalidate(mgmtStudentCarriedOverProvider(id));
    ref.invalidate(mgmtStudentPauseProvider(id));
  }

  Future<void> _sheet(WidgetBuilder builder) async {
    final done = await showInfoSheet<bool>(context, builder);
    if (done == true) _refresh();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final student = ref.watch(mgmtStudentProvider(widget.learnerId));
    final loaded = student.value;
    return Scaffold(
      appBar: AppBar(title: Text(loaded?.name ?? widget.name ?? l10n.smTitle)),
      body: switch (student) {
        AsyncLoading() => const JawwidLoadingView(),
        AsyncError(:final error) => JawwidErrorView(
            key: const ValueKey('sm-refused'),
            title: refusalText(error, l10n),
            retryLabel: l10n.retryAction,
            onRetry: () => ref.invalidate(mgmtStudentProvider(widget.learnerId)),
          ),
        AsyncData(:final value) => _body(context, value),
      },
    );
  }

  Widget _body(BuildContext context, MgmtStudent s) {
    final l10n = L10n.of(context);
    final sub = ref.watch(mgmtStudentSubscriptionProvider(s.id)).value;
    final carried = ref.watch(mgmtStudentCarriedOverProvider(s.id)).value;
    final hasSub = sub != null && sub.describes;
    // The web's rule: the tab exists when the subscription answered, or the carried-over package is shown or may be entered.
    final hasSubscriptionTab = sub != null || (carried != null && (carried.hasPackage || carried.canCarryOver));
    final hasFamily = s.parents.isNotEmpty;
    final tabs = [
      (_Tab.overview, l10n.smTabOverview),
      if (hasSubscriptionTab) (_Tab.subscription, l10n.smTabSubscription),
      (_Tab.schedule, l10n.smTabSchedule),
      if (hasFamily) (_Tab.family, l10n.smTabFamily),
    ];
    final tab = tabs.any((t) => t.$1 == _tab) ? _tab : _Tab.overview;
    final user = ref.watch(authControllerProvider).user;
    // The web's rule (useMayChangeTeacher): the super admin, or the server's lessonManager / operations access.
    final mayChangeTeacher = user != null && (user.staffRole == 'super_admin' || user.access.lessonManager || user.access.operations);
    final pause = ref.watch(mgmtStudentPauseProvider(s.id)).value;
    final repo = ref.read(studentsMgmtRepositoryProvider);
    final info = ref.read(chatInfoRepositoryProvider);
    final walk = ref.read(studentWalkProvider).rows;
    final at = walk.indexWhere((r) => r.id == s.id);
    return ListView(
      key: const ValueKey('sm-page'),
      padding: const EdgeInsetsDirectional.only(bottom: Spacing.spacing9),
      children: [
        if (at >= 0 && walk.length > 1) _Walk(rows: walk, at: at),
        _Head(student: s, sub: hasSub ? sub : null, onOpenTab: (t) => setState(() => _tab = t)),
        _Actions(
          student: s,
          paused: pause?.pause,
          mayChangeTeacher: mayChangeTeacher && s.teacherName != null,
          mayPause: pause != null && pause.ready && pause.pause == null,
          onChangeTeacher: () => _sheet((_) => ChangeTeacherSheet(
                conversationId: s.id,
                name: s.name,
                repository: info,
                preview: (to) => repo.teacherPreview(s.id, toTeacherId: to),
                confirm: ({required toTeacherId, required reason, handoverNote, required slots}) => repo.changeTeacher(s.id, toTeacherId: toTeacherId, reason: reason, handoverNote: handoverNote, slots: slots),
              )),
          onPause: () => _sheet((_) => PauseSheet(learnerId: s.id, learnerName: s.name, repository: info)),
          onReturn: () => _sheet((_) => ReturnNowSheet(pauseId: pause!.pause!.id, name: s.name, repository: info)),
        ),
        Padding(
          padding: const EdgeInsets.all(Spacing.spacing3),
          // Four segments do not fit a phone at large text: the tabs wrap onto a second line.
          child: Wrap(
            key: const ValueKey('sm-tabs'),
            spacing: Spacing.spacing2,
            runSpacing: Spacing.spacing2,
            children: [
              for (final (t, label) in tabs)
                ChoiceChip(key: ValueKey('sm-tab-${t.name}'), label: Text(label), selected: tab == t, onSelected: (_) => setState(() => _tab = t)),
            ],
          ),
        ),
        switch (tab) {
          _Tab.overview => _Overview(student: s, sub: hasSub ? sub : null, onOpenTab: (t) => setState(() => _tab = t), onEditDates: s.canEditDates ? () => _sheet((_) => DatesSheet(learnerId: s.id, birth: s.birthDate, joined: s.joinedOn, repository: repo)) : null),
          _Tab.subscription => _SubscriptionTab(learnerId: s.id, student: s, sub: sub, carried: carried, onChanged: _refresh),
          _Tab.schedule => _ScheduleTab(student: s),
          _Tab.family => _FamilyTab(student: s),
        },
      ],
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------------

DateTime? _nextLesson(MgmtStudent s) {
  DateTime? next;
  for (final x in s.schedule) {
    final at = x.nextStartsAt;
    if (at != null && (next == null || at.isBefore(next))) next = at;
  }
  return next;
}

Color _stateFg(JawwidTokens t, String state) => switch (state) {
      'locked' => t.colorStatusDangerFg,
      'grace' => t.colorStatusWarningFg,
      _ => t.colorStatusSuccessFg,
    };

String _stateLabel(L10n l10n, String state) => switch (state) {
      'locked' => l10n.pfStateLocked,
      'grace' => l10n.pfStateGrace,
      _ => l10n.pfStateOpen,
    };

String _reason(L10n l10n, String r) => r == 'overdue' ? l10n.smReasonOverdue : l10n.smReasonBalance;

class _Head extends StatelessWidget {
  const _Head({required this.student, required this.sub, required this.onOpenTab});

  final MgmtStudent student;
  final StudentSubscription? sub;
  final void Function(_Tab) onOpenTab;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final next = _nextLesson(student);
    final sep = locale.startsWith('ar') ? '، ' : ', ';
    final line = [
      student.familyName != null ? l10n.smLineIn(student.familyName!) : l10n.smTitle,
      student.teacherName != null ? l10n.smTaughtBy(student.teacherName!) : l10n.smNoTeacherYet,
    ].join(sep);
    Widget fact(String label, String value, {Key? key, Color? color, VoidCallback? onTap}) => InkWell(
          key: key,
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3, vertical: Spacing.spacing2),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              Text(label, style: theme.textTheme.labelSmall?.copyWith(color: tokens.colorTextSecondary)),
              Text(value, style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700, color: color)),
            ]),
          ),
        );
    final s = sub;
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing5, Spacing.spacing5, Spacing.spacing2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            JawwidAvatar(displayName: student.name, imageUrl: student.avatarUrl, size: Sizes.avatarXl),
            const SizedBox(width: Spacing.spacing4),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                ContentText(student.name, style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: Spacing.spacing1),
                ContentText(line, key: const ValueKey('sm-line'), style: theme.textTheme.bodyMedium?.copyWith(color: tokens.colorTextSecondary)),
                if (s != null) ...[
                  const SizedBox(height: Spacing.spacing2),
                  Text(_stateLabel(l10n, s.state), key: const ValueKey('sm-state'), style: theme.textTheme.labelLarge?.copyWith(color: _stateFg(tokens, s.state))),
                ],
              ]),
            ),
          ]),
          const SizedBox(height: Spacing.spacing3),
          Wrap(
            key: const ValueKey('sm-highlights'),
            children: [
              if (next != null)
                fact(l10n.smNextLesson, '${DateFormat.E(locale).format(next.toLocal())} ${DateFormat.MMMd(locale).format(next.toLocal())}',
                    key: const ValueKey('sm-hl-next'), onTap: () => onOpenTab(_Tab.schedule)),
              if (s != null && s.lessonsLeft != null)
                fact(l10n.smLessonsLeft, '${s.lessonsLeft}', key: const ValueKey('sm-hl-left'), color: s.state == 'open' ? null : _stateFg(tokens, s.state), onTap: () => onOpenTab(_Tab.subscription)),
              if (s != null && s.lessonsIncluded != null) fact(l10n.smLessonsBought, '${s.lessonsIncluded}', key: const ValueKey('sm-hl-bought'), onTap: () => onOpenTab(_Tab.subscription)),
              if (student.courseName != null) fact(l10n.groupChildCourse, student.courseName!, key: const ValueKey('sm-hl-course')),
              if (student.age != null) fact(l10n.groupChildAgeLabel, l10n.groupChildAge(student.age!), key: const ValueKey('sm-hl-age')),
            ],
          ),
        ],
      ),
    );
  }
}

/// What waits on this student now: a subscription that is locked or on its grace lessons (and why), no teacher, no
/// regular times. The same three things and the same order as the web's attention list.
class _Overview extends StatelessWidget {
  const _Overview({required this.student, required this.sub, required this.onOpenTab, this.onEditDates});

  final MgmtStudent student;
  final StudentSubscription? sub;
  final void Function(_Tab) onOpenTab;

  /// Offered only when the server said `canEditDates` for this viewer.
  final VoidCallback? onEditDates;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final held = sub != null && sub!.state != 'open' ? sub : null;
    Widget row(Key key, Color color, String title, {String? sub, String? action, VoidCallback? onTap}) => Card(
          key: key,
          margin: const EdgeInsets.symmetric(horizontal: Spacing.spacing4, vertical: Spacing.spacing1),
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(Spacing.spacing3),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(Icons.error_outline, color: color),
                const SizedBox(width: Spacing.spacing3),
                // A column that wraps: a long reason or a large text size never pushes the action out of the card.
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(title, style: theme.textTheme.titleSmall),
                    if (sub != null && sub.isNotEmpty) Text(sub, style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorTextSecondary)),
                    if (action != null) Padding(padding: const EdgeInsets.only(top: Spacing.spacing1), child: Text(action, style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.primary))),
                  ]),
                ),
              ]),
            ),
          ),
        );
    final items = <Widget>[
      if (held != null)
        row(
          const ValueKey('sm-attn-sub'),
          _stateFg(tokens, held.state),
          held.state == 'locked' ? l10n.smCalloutLocked : l10n.smCalloutGrace,
          sub: [
            for (final r in held.lockReasons) _reason(l10n, r),
            if (held.overdueLabel != null && held.overdueDueDate != null) l10n.smOverdueRow(held.overdueLabel!, dayLabel(context, held.overdueDueDate)),
            if (held.state == 'grace' && held.graceLeft != null) l10n.smGraceLeft(held.graceLeft!),
          ].join(' · '),
          action: l10n.smSeeSubscription,
          onTap: () => onOpenTab(_Tab.subscription),
        ),
      if (student.teacherName == null) row(const ValueKey('sm-attn-teacher'), tokens.colorStatusWarningFg, l10n.smNoTeacherYet),
      if (student.schedule.isEmpty)
        row(const ValueKey('sm-attn-schedule'), tokens.colorStatusWarningFg, l10n.smNoSchedule, action: l10n.smSeeSchedule, onTap: () => onOpenTab(_Tab.schedule)),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Section(title: l10n.smAttention, children: items.isEmpty ? [Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5), child: Text(l10n.smCalm, key: const ValueKey('sm-calm')))] : items),
        // Birth date and joining day: only where the server sent them to this viewer.
        if (student.birthDate != null || student.joinedOn != null || onEditDates != null)
          _Section(title: l10n.smInfo, children: [
            if (onEditDates != null)
              Align(alignment: AlignmentDirectional.centerStart, child: Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4), child: TextButton(key: const ValueKey('sm-edit-dates'), onPressed: onEditDates, child: Text(l10n.smEditDates)))),
            _Fact(key: const ValueKey('sm-birth'), label: l10n.smBirthDate, value: student.birthDate == null ? null : dayLabel(context, student.birthDate)),
            _Fact(key: const ValueKey('sm-joined'), label: l10n.smJoinedOn, value: student.joinedOn == null ? null : dayLabel(context, student.joinedOn), note: student.joinedOn == null ? l10n.smJoinedNote : null),
          ]),
        if (student.parents.isNotEmpty)
          _Section(title: l10n.smParents, children: [_ParentRows(parents: student.parents, key: const ValueKey('sm-glance-parents'))]),
      ],
    );
  }
}

class _Section extends StatelessWidget {
  const _Section({required this.title, required this.children});
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: Spacing.spacing3),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5, vertical: Spacing.spacing1),
            child: Text(title, style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          ),
          ...children,
        ]),
      );
}

class _Fact extends StatelessWidget {
  const _Fact({super.key, required this.label, this.value, this.note});
  final String label;
  final String? value;
  final String? note;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5, vertical: Spacing.spacing2),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(width: 120, child: Text(label, style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorTextSecondary))),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            value == null
                ? Text(l10n.groupChildNotSet, style: theme.textTheme.bodyMedium?.copyWith(color: tokens.colorTextMuted, fontStyle: FontStyle.italic))
                : Text(value!, style: theme.textTheme.bodyMedium),
            if (note != null) Text(note!, style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorTextSecondary)),
          ]),
        ),
      ]),
    );
  }
}

/// Each parent by NAME only, a way into the family file (which decides by its own rule). No contact data here.
class _ParentRows extends StatelessWidget {
  const _ParentRows({super.key, required this.parents});
  final List<StudentParent> parents;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return Column(children: [
      for (final p in parents)
        ListTile(
          key: ValueKey('sm-open-file-${p.id}'),
          leading: JawwidAvatar(displayName: p.name, size: Sizes.avatarMd),
          title: ContentText(p.name),
          subtitle: Text(l10n.pfOpen),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => context.push(Routes.parentFile(p.id), extra: p.name),
        ),
    ]);
  }
}

class _FamilyTab extends StatelessWidget {
  const _FamilyTab({required this.student});
  final MgmtStudent student;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _Section(title: l10n.smParents, children: [
      Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5), child: Text(l10n.smParentsHint, style: Theme.of(context).textTheme.bodySmall)),
      _ParentRows(parents: student.parents, key: const ValueKey('sm-family-parents')),
    ]);
  }
}

class _ScheduleTab extends StatelessWidget {
  const _ScheduleTab({required this.student});
  final MgmtStudent student;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    // ISO weekday 1 = Monday; 2024-01-01 was a Monday.
    String weekday(int d) => DateFormat.EEEE(locale).format(DateTime(2024, 1, d));
    final zones = {for (final x in student.schedule) ?x.timezone};
    Widget slot(StudentSlot x, int i, {bool waiting = false}) => ListTile(
          key: ValueKey('sm-slot-${waiting ? 'w' : 's'}$i'),
          title: Row(children: [
            Text(weekday(x.weekday), style: const TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(width: Spacing.spacing3),
            // The hour as the weekly time states it: the teacher's wall clock.
            Directionality(textDirection: ui.TextDirection.ltr, child: Text(x.start)),
          ]),
          subtitle: Text([
            if (x.subjectName != null) x.subjectName!,
            l10n.groupChildMinutes(x.durationMinutes),
            if (zones.length > 1 && x.timezone != null) x.timezone!,
            if (x.nextStartsAt != null) l10n.smNextOn('${DateFormat.E(locale).format(x.nextStartsAt!.toLocal())} ${DateFormat.MMMd(locale).format(x.nextStartsAt!.toLocal())}'),
          ].join(' · ')),
        );
    return _Section(title: l10n.smTabSchedule, children: [
      if (student.schedule.isEmpty)
        Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5), child: Text(l10n.smNoSchedule, key: const ValueKey('sm-no-schedule')))
      else ...[
        for (final (i, x) in student.schedule.indexed) slot(x, i),
        if (zones.length == 1)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
            child: Text(l10n.studentProfileTimeZone(zones.single), style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorTextSecondary)),
          ),
      ],
      if (student.schedule.isEmpty && student.requestedTimes.isNotEmpty) ...[
        Padding(padding: const EdgeInsets.all(Spacing.spacing5), child: Text(l10n.smTimesWaiting, key: const ValueKey('sm-times-waiting'))),
        for (final (i, x) in student.requestedTimes.indexed) slot(x, i, waiting: true),
      ],
    ]);
  }
}

/// Walk the list the student was opened from: previous, position, next. The arrows mirror with the page.
class _Walk extends StatelessWidget {
  const _Walk({required this.rows, required this.at});
  final List<({String id, String name})> rows;
  final int at;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    void go(int i) => context.pushReplacement(Routes.studentProfile(rows[i].id), extra: rows[i].name);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3),
      child: Row(key: const ValueKey('sm-walk'), mainAxisAlignment: MainAxisAlignment.end, children: [
        IconButton(key: const ValueKey('sm-walk-prev'), tooltip: l10n.smWalkPrev, icon: const Icon(Icons.arrow_back), onPressed: at > 0 ? () => go(at - 1) : null),
        Text(l10n.smWalkPosition('${at + 1}', '${rows.length}')),
        IconButton(key: const ValueKey('sm-walk-next'), tooltip: l10n.smWalkNext, icon: const Icon(Icons.arrow_forward), onPressed: at < rows.length - 1 ? () => go(at + 1) : null),
      ]),
    );
  }
}

/// Change teacher, pause and return now, each only where the server's answers allow it.
class _Actions extends StatelessWidget {
  const _Actions({required this.student, required this.paused, required this.mayChangeTeacher, required this.mayPause, required this.onChangeTeacher, required this.onPause, required this.onReturn});

  final MgmtStudent student;
  final ActivePause? paused;
  final bool mayChangeTeacher;
  final bool mayPause;
  final VoidCallback onChangeTeacher;
  final VoidCallback onPause;
  final VoidCallback onReturn;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    if (!mayChangeTeacher && !mayPause && paused == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing1),
      child: Wrap(spacing: Spacing.spacing2, runSpacing: Spacing.spacing2, crossAxisAlignment: WrapCrossAlignment.center, children: [
        if (mayChangeTeacher) OutlinedButton(key: const ValueKey('sm-change-teacher'), onPressed: onChangeTeacher, child: Text(l10n.smChangeTeacher)),
        if (paused != null) ...[
          Text(paused!.returnOn == null ? l10n.smPaused : l10n.smPausedNow(dayLabel(context, paused!.returnOn)), key: const ValueKey('sm-paused-now'), style: TextStyle(color: tokens.colorStatusWarningFg)),
          OutlinedButton(key: const ValueKey('sm-return-now'), onPressed: onReturn, child: Text(l10n.smReturnNow)),
        ],
        if (mayPause) OutlinedButton(key: const ValueKey('sm-pause'), onPressed: onPause, child: Text(l10n.smPause)),
      ]),
    );
  }
}

/// The subscription tab: the subjects (PD-97), the subscription and its ledger and exceptions (PD-30), and the package
/// carried over from Core (PD-42). Every button is the server's flag for this viewer.
class _SubscriptionTab extends ConsumerWidget {
  const _SubscriptionTab({required this.learnerId, required this.student, required this.sub, required this.carried, required this.onChanged});

  final String learnerId;
  final MgmtStudent student;
  final StudentSubscription? sub;
  final CarriedOver? carried;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final repo = ref.read(studentsMgmtRepositoryProvider);
    final info = ref.read(chatInfoRepositoryProvider);
    final subjects = ref.watch(mgmtStudentSubjectsProvider(learnerId)).value;
    final sub = this.sub;
    Future<void> open(WidgetBuilder b) async {
      final done = await showInfoSheet<bool>(context, b);
      if (done == true) onChanged();
    }

    Widget pad(Widget w) => Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5), child: w);
    String kindName(String k) => switch (k) { 'overdue' => l10n.smKindOverdue, 'both' => l10n.smKindBoth, _ => l10n.smKindBalance };
    Widget button(Key key, String label, VoidCallback on) => Padding(
          padding: const EdgeInsetsDirectional.only(start: Spacing.spacing4, bottom: Spacing.spacing1),
          child: Align(alignment: AlignmentDirectional.centerStart, child: OutlinedButton(key: key, onPressed: on, child: Text(label))),
        );

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (subjects != null && subjects.isNotEmpty)
        _Section(title: l10n.smSubjects, children: [
          if (sub != null && sub.canAddSubscription) button(const ValueKey('sm-add-subject'), l10n.smAddSubject, () => open((_) => AddSubjectSheet(learnerId: learnerId, studentTeacherId: student.teacherId, subjects: subjects, repository: repo, info: info))),
          for (final x in subjects)
            Card(
              key: ValueKey('sm-subject-${x.id}'),
              margin: const EdgeInsets.symmetric(horizontal: Spacing.spacing4, vertical: Spacing.spacing1),
              child: Padding(
                padding: const EdgeInsets.all(Spacing.spacing3),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Wrap(spacing: Spacing.spacing2, children: [
                    ContentText(x.courseName ?? l10n.smNoCourse, style: theme.textTheme.titleSmall),
                    if (x.isPrimary) Text(l10n.smPrimary, style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorTextSecondary)),
                    Text(
                      switch (x.packageState) { 'open' => l10n.smPkgOpen, 'closed' => l10n.smPkgClosed, _ => l10n.smPkgNone },
                      style: theme.textTheme.labelMedium?.copyWith(color: x.packageState == 'open' ? tokens.colorStatusSuccessFg : x.packageState == 'closed' ? tokens.colorStatusDangerFg : tokens.colorTextSecondary),
                    ),
                  ]),
                  ContentText('${l10n.smSubjectTeacher}: ${x.teacherName}'),
                  ContentText('${l10n.smSupervisorFilter}: ${x.supervisorName ?? l10n.smNoSupervisor}'),
                  if (x.included != null) Text('${l10n.smSubjectPackage}: ${l10n.smPackageCounter('${x.used ?? 0}', '${x.included!}', '${x.left ?? 0}')}'),
                  Text(x.times.isEmpty ? (x.isPrimary ? '—' : l10n.smNoSchedule) : x.times.map((t) => '${weekdayName(context, t.weekday)} ${t.time}').join(' · ')),
                  if (x.extrasLeft > 0) Text(l10n.smExtrasLeft(x.extrasLeft)),
                  // The web offers these on a non-primary subject only, on the same server flags as the subscription.
                  if (!x.isPrimary && sub != null && (sub.canAddSubscription || sub.canGrantExtraLessons))
                    Wrap(spacing: Spacing.spacing2, children: [
                      // The web: with no weekly times the button reads "Set the times" (a package is saved with its times).
                      if (sub.canAddSubscription)
                        TextButton(
                          key: ValueKey('sm-subject-package-${x.id}'),
                          onPressed: () => open((_) => SubjectPackageSheet(subject: x, repository: repo, subjects: subjects)),
                          child: Text(x.times.isEmpty ? l10n.smSetTimes : l10n.smAddPackage),
                        ),
                      if (sub.canGrantExtraLessons)
                        TextButton(
                          key: ValueKey('sm-subject-extra-${x.id}'),
                          onPressed: () => open((_) => ExtraLessonsSheet(title: '${l10n.smExtraLessons}: ${x.courseName ?? l10n.smNoCourse}', onSubmit: (n, r) => repo.subjectExtraLessons(x.id, lessons: n, reason: r))),
                          child: Text(l10n.smExtraLessons),
                        ),
                      if (sub.canAddSubscription) TextButton(key: ValueKey('sm-subject-change-${x.id}'), onPressed: () => open((_) => ChangeSubjectSheet(subject: x, repository: repo, info: info)), child: Text(l10n.smSubjectChange)),
                    ]),
                ]),
              ),
            ),
        ]),
      if (sub != null) ...[
        _Section(title: l10n.smTabSubscription, children: [
          pad(Text(_stateLabel(l10n, sub.state), key: const ValueKey('sm-sub-state'), style: theme.textTheme.titleMedium?.copyWith(color: _stateFg(tokens, sub.state), fontWeight: FontWeight.w700))),
          if (sub.lessonsIncluded != null) _Fact(key: const ValueKey('sm-sub-bought'), label: l10n.smLessonsBought, value: '${sub.lessonsIncluded}'),
          if (sub.lessonsUsed != null) _Fact(key: const ValueKey('sm-sub-used'), label: l10n.smLessonsUsed, value: '${sub.lessonsUsed}'),
          if (sub.lessonsLeft != null) _Fact(key: const ValueKey('sm-sub-left'), label: l10n.smLessonsLeft, value: '${sub.lessonsLeft}'),
          if (sub.state == 'grace' && sub.graceLeft != null) pad(Text(l10n.smGraceLeft(sub.graceLeft!))),
          for (final r in sub.lockReasons) pad(Text(_reason(l10n, r), key: ValueKey('sm-reason-$r'))),
          if (sub.overdueLabel != null && sub.overdueDueDate != null) pad(Text(l10n.smOverdueRow(sub.overdueLabel!, dayLabel(context, sub.overdueDueDate)))),
          if (sub.held) pad(Text(l10n.smOnHold)),
          if (!sub.enforced) pad(Text(l10n.smNotEnforced, key: const ValueKey('sm-not-enforced'))),
        ]),
        _Section(title: l10n.smLedger, children: [
          if (sub.canAddSubscription) button(const ValueKey('sm-add-subscription'), l10n.smAddSubscription, () => open((_) => AddSubscriptionSheet(learnerId: learnerId, repository: repo))),
          if (sub.subscriptions.isEmpty) pad(Text(l10n.smNoLedger, key: const ValueKey('sm-no-ledger'))),
          for (final r in sub.subscriptions)
            _Row(
              key: ValueKey('sm-ledger-${r.id}'),
              title: [l10n.smSubLessons(r.lessonsIncluded), if (r.planMonths != null) l10n.smPlanOf(r.planMonths!)].join(' — '),
              subtitle: [l10n.smStartsOn(dayLabel(context, r.startsOn)), if (r.createdBy != null) l10n.smBy(r.createdBy!), if (r.note != null) r.note!].join(' · '),
              status: r.voided ? (r.voidReason == null ? l10n.smVoided : '${l10n.smVoided}: ${r.voidReason}') : null,
              statusColor: tokens.colorStatusDangerFg,
              action: !r.voided && sub.canRecord
                  ? TextButton(
                      key: ValueKey('sm-void-${r.id}'),
                      onPressed: () => open((_) => ReasonSheet(title: l10n.smVoidTitle, hint: l10n.smSubLessons(r.lessonsIncluded), actionLabel: l10n.smVoid, onSubmit: (reason) => repo.voidSubscription(r.id, reason))),
                      child: Text(l10n.smVoid),
                    )
                  : null,
            ),
        ]),
        _Section(title: l10n.smExceptions, children: [
          if (sub.canGrantException) button(const ValueKey('sm-grant-exception'), l10n.smGrantException, () => open((_) => GrantExceptionSheet(learnerId: learnerId, repository: repo))),
          if (sub.canGrantExtraLessons) button(const ValueKey('sm-extra-lessons'), l10n.smExtraLessons, () => open((_) => ExtraLessonsSheet(title: l10n.smExtraLessons, onSubmit: (n, r) => repo.extraLessons(learnerId, lessons: n, reason: r)))),
          if (sub.exceptions.isEmpty) pad(Text(l10n.smNoExceptions)),
          for (final x in sub.exceptions)
            _Row(
              key: ValueKey('sm-exception-${x.id}'),
              title: '${kindName(x.kind)} · ${x.reason}',
              subtitle: [l10n.smUntil(dayLabel(context, x.validUntil)), if (x.grantedBy != null) l10n.smBy(x.grantedBy!)].join(' · '),
              status: x.active && sub.canGrantException ? null : (x.revoked ? l10n.smRevoked : x.active ? l10n.smActiveNow : l10n.smEnded),
              action: x.active && sub.canGrantException
                  ? TextButton(
                      key: ValueKey('sm-revoke-${x.id}'),
                      onPressed: () => open((_) => ReasonSheet(title: l10n.smRevokeTitle, hint: kindName(x.kind), actionLabel: l10n.smRevoke, onSubmit: (reason) => repo.revokeException(x.id, reason))),
                      child: Text(l10n.smRevoke),
                    )
                  : null,
            ),
        ]),
      ],
      if (carried != null && (carried!.hasPackage || carried!.canCarryOver))
        _Section(title: l10n.smCarriedTitle, children: [
          if (carried!.hasPackage) ...[
            _Fact(key: const ValueKey('sm-carried-total'), label: l10n.smCarriedTotal, value: '${carried!.total}'),
            _Fact(key: const ValueKey('sm-carried-done'), label: l10n.smCarriedCompleted, value: '${carried!.completed}'),
            _Fact(key: const ValueKey('sm-carried-left'), label: l10n.smCarriedRemaining, value: '${(carried!.remaining ?? 0) < 0 ? 0 : carried!.remaining}  ${(carried!.remaining ?? 0) > 0 ? l10n.smPackageActive : l10n.smPackageUsedUp}'),
            if (carried!.planMonths != null) _Fact(label: l10n.smPlanMonths, value: l10n.smPlanOf(carried!.planMonths!)),
            if (carried!.enteredBy != null) pad(Text(l10n.smEnteredBy(carried!.enteredBy!))),
            if (carried!.canCorrect)
              button(const ValueKey('sm-carried-correct'), l10n.smCorrect, () => open((_) => ReasonSheet(title: l10n.smCorrectTitle, hint: l10n.smCorrectHint, actionLabel: l10n.smRemove, onSubmit: (reason) => repo.voidCarryOver(learnerId, reason)))),
          ] else ...[
            pad(Text(l10n.smNoPackage, key: const ValueKey('sm-carried-none'))),
            if (carried!.canCarryOver) button(const ValueKey('sm-carried-enter'), l10n.smEnterPackage, () => open((_) => EnterPackageSheet(learnerId: learnerId, repository: repo))),
          ],
        ]),
    ]);
  }
}

/// A ledger or exception row that wraps at any text size: the text, a quiet status, and its one action beneath.
class _Row extends StatelessWidget {
  const _Row({super.key, required this.title, required this.subtitle, this.status, this.statusColor, this.action});

  final String title;
  final String subtitle;
  final String? status;
  final Color? statusColor;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5, vertical: Spacing.spacing2),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ContentText(title, style: theme.textTheme.bodyLarge),
        if (subtitle.isNotEmpty) ContentText(subtitle, style: theme.textTheme.bodySmall),
        if (status != null) Text(status!, style: theme.textTheme.labelMedium?.copyWith(color: statusColor)),
        if (action != null) action!,
      ]),
    );
  }
}
