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
import '../../chat_info/presentation/info_common.dart' show refusalText, dayLabel;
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
    final hasSub = sub != null && sub.describes;
    final hasFamily = s.parents.isNotEmpty;
    final tabs = [
      (_Tab.overview, l10n.smTabOverview),
      if (hasSub) (_Tab.subscription, l10n.smTabSubscription),
      (_Tab.schedule, l10n.smTabSchedule),
      if (hasFamily) (_Tab.family, l10n.smTabFamily),
    ];
    final tab = tabs.any((t) => t.$1 == _tab) ? _tab : _Tab.overview;
    return ListView(
      key: const ValueKey('sm-page'),
      padding: const EdgeInsetsDirectional.only(bottom: Spacing.spacing9),
      children: [
        _Head(student: s, sub: hasSub ? sub : null, onOpenTab: (t) => setState(() => _tab = t)),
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
          _Tab.overview => _Overview(student: s, sub: hasSub ? sub : null, onOpenTab: (t) => setState(() => _tab = t)),
          _Tab.subscription => _SubscriptionTab(sub: sub!),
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
  const _Overview({required this.student, required this.sub, required this.onOpenTab});

  final MgmtStudent student;
  final StudentSubscription? sub;
  final void Function(_Tab) onOpenTab;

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
        if (student.birthDate != null || student.joinedOn != null)
          _Section(title: l10n.smInfo, children: [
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

class _SubscriptionTab extends StatelessWidget {
  const _SubscriptionTab({required this.sub});
  final StudentSubscription sub;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Section(title: l10n.smTabSubscription, children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
          child: Text(_stateLabel(l10n, sub.state), key: const ValueKey('sm-sub-state'), style: theme.textTheme.titleMedium?.copyWith(color: _stateFg(tokens, sub.state), fontWeight: FontWeight.w700)),
        ),
        if (sub.lessonsIncluded != null) _Fact(key: const ValueKey('sm-sub-bought'), label: l10n.smLessonsBought, value: '${sub.lessonsIncluded}'),
        if (sub.lessonsUsed != null) _Fact(key: const ValueKey('sm-sub-used'), label: l10n.smLessonsUsed, value: '${sub.lessonsUsed}'),
        if (sub.lessonsLeft != null) _Fact(key: const ValueKey('sm-sub-left'), label: l10n.smLessonsLeft, value: '${sub.lessonsLeft}'),
        if (sub.state == 'grace' && sub.graceLeft != null) Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5), child: Text(l10n.smGraceLeft(sub.graceLeft!))),
        for (final r in sub.lockReasons) Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5), child: Text(_reason(l10n, r), key: ValueKey('sm-reason-$r'))),
        if (sub.overdueLabel != null && sub.overdueDueDate != null)
          Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5), child: Text(l10n.smOverdueRow(sub.overdueLabel!, dayLabel(context, sub.overdueDueDate)))),
        if (sub.held) Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5), child: Text(l10n.smOnHold)),
        if (!sub.enforced) Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5), child: Text(l10n.smNotEnforced, key: const ValueKey('sm-not-enforced'))),
      ]),
      if (sub.subscriptions.isNotEmpty)
        _Section(title: l10n.smLedger, children: [
          for (final r in sub.subscriptions)
            ListTile(
              key: ValueKey('sm-ledger-${r.id}'),
              title: Text(l10n.smSubLessons(r.lessonsIncluded)),
              subtitle: Text([l10n.smStartsOn(dayLabel(context, r.startsOn)), if (r.note != null) r.note!].join(' · ')),
              trailing: r.voided ? Text(l10n.smVoided, style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorStatusDangerFg)) : null,
            ),
        ]),
      if (sub.exceptions.isNotEmpty)
        _Section(title: l10n.smExceptions, children: [
          for (final x in sub.exceptions)
            ListTile(
              key: ValueKey('sm-exception-${x.id}'),
              title: Text(x.reason),
              subtitle: Text(l10n.smUntil(dayLabel(context, x.validUntil))),
              trailing: x.active ? Text(l10n.smActiveNow, style: theme.textTheme.labelMedium) : null,
            ),
        ]),
    ]);
  }
}
