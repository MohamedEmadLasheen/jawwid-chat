import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../chat_info/presentation/info_common.dart';
import '../../payroll/presentation/payroll_format.dart';
import '../../payroll/presentation/payroll_widgets.dart';
import '../application/academy_providers.dart';
import '../domain/supervisor_month_models.dart';
import 'academy_routes.dart';
import 'academy_widgets.dart';

String _clamp(String month) => month.compareTo(svmFirstMonth) < 0 ? svmFirstMonth : month;

/// The month total as the page shows it: the pound total ONLY when the month's dollar rate is set (the server
/// sends `egpMinor` then), otherwise each currency alone as paid.
String svmTotalText(SvmMoney money, {required bool rateSet, required String locale}) {
  final egp = rateSet ? money.egpMinor : null;
  if (egp != null) return payMoney(egp, 'EGP', locale);
  return money.isEmpty ? '—' : paidText(money.byCurrency, locale);
}

/// The entry to حصيلة المشرفات, reusable on any management tab (Academy, Operations, Sales). Drawn ONLY when
/// the server's `/supervisor-month/access` says the page is available to this account; otherwise nothing.
/// It shows the month's total when the server sends one, and opens the list for [month].
class SupervisorMonthEntryCard extends ConsumerWidget {
  const SupervisorMonthEntryCard({super.key, required this.month});

  /// `YYYY-MM`.
  final String month;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final enabled = ref.watch(supervisorMonthAccessProvider).value ?? false;
    if (!enabled) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    final m = _clamp(month);
    final list = ref.watch(supervisorMonthListProvider(m)).value;
    final theme = Theme.of(context);
    return AcademyCard(
      onTap: () => openAcademyPlace(context, AcademyRoutes.supervisorMonthAt(m)),
      child: Semantics(
        button: true,
        child: Row(
          key: const ValueKey('svm-entry'),
          children: [
            Icon(Icons.groups_outlined, color: theme.colorScheme.primary),
            const SizedBox(width: Spacing.spacing4),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(l10n.svmTitle, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                  const SizedBox(height: Spacing.spacing2),
                  Text(l10n.acSupervisorMonthBody, style: theme.textTheme.bodySmall),
                  if (list != null)
                    Padding(
                      padding: const EdgeInsetsDirectional.only(top: Spacing.spacing2),
                      child: Text(
                        svmTotalText(list.total, rateSet: list.rate != null, locale: locale),
                        key: const ValueKey('svm-entry-total'),
                        textDirection: TextDirection.ltr,
                        style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                      ),
                    ),
                ],
              ),
            ),
            Icon(Directionality.of(context) == TextDirection.rtl ? Icons.chevron_left : Icons.chevron_right),
          ],
        ),
      ),
    );
  }
}

/// حصيلة المشرفات (PD-103), READ ONLY: one month, every supervisor the SERVER lets this account see, with the
/// total. Nothing here writes. What is drawn comes from the server's answers, never from a role name.
class SupervisorMonthScreen extends ConsumerStatefulWidget {
  const SupervisorMonthScreen({super.key, this.initialMonth});

  /// `YYYY-MM`; the current month when null. Tests pass one so no fixture crosses a month boundary.
  final String? initialMonth;

  @override
  ConsumerState<SupervisorMonthScreen> createState() => _SupervisorMonthScreenState();
}

class _SupervisorMonthScreenState extends ConsumerState<SupervisorMonthScreen> {
  late String _month = _clamp(widget.initialMonth ?? monthKeyOf(DateTime.now()));

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final access = ref.watch(supervisorMonthAccessProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.svmTitle)),
      body: SafeArea(
        child: access.when(
          loading: () => const JawwidLoadingView(),
          error: (e, _) => JawwidEmptyView(
            title: refusalText(e, l10n),
            icon: Icons.lock_outline,
            action: TextButton(onPressed: () => ref.invalidate(supervisorMonthAccessProvider), child: Text(l10n.retryAction)),
          ),
          data: (enabled) => !enabled
              ? JawwidEmptyView(title: l10n.svmUnavailable, icon: Icons.lock_outline)
              : RefreshIndicator(
                  onRefresh: () async => ref.invalidate(supervisorMonthListProvider),
                  child: ListView(
                    padding: const EdgeInsets.all(Spacing.pagePadding),
                    children: [
                      AcademyMonthBar(month: _month, minMonth: svmFirstMonth, onChange: (m) => setState(() => _month = _clamp(m))),
                      Padding(
                        padding: const EdgeInsetsDirectional.symmetric(vertical: Spacing.spacing3),
                        child: Text(l10n.svmIntro, style: Theme.of(context).textTheme.bodySmall),
                      ),
                      _ListBody(month: _month),
                    ],
                  ),
                ),
        ),
      ),
    );
  }
}

class _ListBody extends ConsumerWidget {
  const _ListBody({required this.month});
  final String month;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final q = ref.watch(supervisorMonthListProvider(month));
    return q.when(
      loading: () => const Padding(padding: EdgeInsets.all(Spacing.spacing8), child: JawwidLoadingView()),
      error: (e, _) => PayNote(
        keyValue: const ValueKey('svm-refusal'),
        alert: true,
        text: refusalText(e, l10n),
      ),
      data: (d) {
        final locale = Localizations.localeOf(context).toString();
        if (d.rows.isEmpty && d.undecided.isEmpty) {
          return Padding(padding: const EdgeInsets.only(top: Spacing.spacing8), child: JawwidEmptyView(title: l10n.svmEmpty, icon: Icons.payments_outlined));
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _TotalCard(list: d, locale: locale),
            if (d.rate == null) PayNote(keyValue: const ValueKey('svm-no-rate'), text: l10n.svmNoRate),
            for (final r in d.rows) _SupervisorCard(row: r, month: month, locale: locale),
            if (d.undecided.isNotEmpty) _UndecidedSection(list: d, locale: locale),
          ],
        );
      },
    );
  }
}

class _TotalCard extends StatelessWidget {
  const _TotalCard({required this.list, required this.locale});
  final SvmMonthList list;
  final String locale;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final egp = list.egpTotal;
    return AcademyCard(
      tint: theme.colorScheme.primaryContainer,
      child: Column(
        key: const ValueKey('svm-total'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(egp != null ? l10n.svmTotalEgp : l10n.svmTotalAll, style: theme.textTheme.labelLarge),
          const SizedBox(height: Spacing.spacing2),
          if (egp != null)
            Text(
              payMoney(egp, 'EGP', locale),
              key: const ValueKey('svm-total-egp'),
              textDirection: TextDirection.ltr,
              style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
            ),
          if (list.total.byCurrency.isNotEmpty) ...[
            const SizedBox(height: Spacing.spacing3),
            Text(l10n.svmAsPaid, style: theme.textTheme.labelMedium),
            for (final e in list.total.byCurrency.entries)
              Text(payMoney(e.value, e.key, locale), key: ValueKey('svm-total-${e.key}'), textDirection: TextDirection.ltr, style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
          ],
          const SizedBox(height: Spacing.spacing3),
          if (list.rate != null)
            Text('${l10n.svmRateLabel}: ${l10n.svmRateValue(list.rate!.egpPerUsd.toString())}', style: theme.textTheme.bodySmall),
          const SizedBox(height: Spacing.spacing2),
          Wrap(
            spacing: Spacing.spacing4,
            children: [
              _Count(l10n.svmNew, list.totalNew),
              _Count(l10n.svmRenewal, list.totalRenewal),
              _Count(l10n.svmReturning, list.totalReturning),
              _Count(l10n.svmAdded, list.totalAdded),
            ],
          ),
        ],
      ),
    );
  }
}

class _Count extends StatelessWidget {
  const _Count(this.label, this.n);
  final String label;
  final int n;

  @override
  Widget build(BuildContext context) => Text('$label: $n', style: Theme.of(context).textTheme.bodySmall);
}

class _SupervisorCard extends StatelessWidget {
  const _SupervisorCard({required this.row, required this.month, required this.locale});
  final SvmRow row;
  final String month;
  final String locale;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final sales = row.department?.isSales ?? false;
    // A Sales supervisor has new students only: no empty renewal, returning or added-subject counts.
    final counts = <(String, int)>[
      (l10n.svmNew, row.newCount),
      if (!sales || row.renewal > 0) (l10n.svmRenewal, row.renewal),
      if (!sales || row.returning > 0) (l10n.svmReturning, row.returning),
      if (!sales || row.added > 0) (l10n.svmAdded, row.added),
    ];
    return AcademyCard(
      onTap: () => openAcademyPlace(context, AcademyRoutes.supervisorMonthOf(row.staffId, month)),
      child: Semantics(
        button: true,
        label: l10n.svmOpenSupervisor(row.name),
        child: Column(
          key: ValueKey('svm-row-${row.staffId}'),
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text(row.name, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700))),
                Icon(Directionality.of(context) == TextDirection.rtl ? Icons.chevron_left : Icons.chevron_right),
              ],
            ),
            if (row.department != null && row.department!.name.isNotEmpty) Text(row.department!.name, style: theme.textTheme.bodySmall),
            const SizedBox(height: Spacing.spacing2),
            Text(
              svmTotalText(row.total, rateSet: row.total.egpMinor != null, locale: locale),
              textDirection: TextDirection.ltr,
              style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: Spacing.spacing2),
            Wrap(spacing: Spacing.spacing4, children: [for (final c in counts) _Count(c.$1, c.$2)]),
          ],
        ),
      ),
    );
  }
}

class _UndecidedSection extends StatelessWidget {
  const _UndecidedSection({required this.list, required this.locale});
  final SvmMonthList list;
  final String locale;

  String _why(L10n l10n, String reason) => switch (reason) {
    'no_supervisor' => l10n.svmReasonNoSupervisor,
    'new_or_moved' => l10n.svmReasonNewOrMoved,
    _ => l10n.svmReasonStripe,
  };

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return AcademySection(
      sectionKey: const ValueKey('svm-undecided'),
      title: l10n.svmUndecided,
      children: [
        Text(l10n.svmUndecidedNote, style: theme.textTheme.bodySmall),
        const SizedBox(height: Spacing.spacing3),
        for (final i in list.undecided)
          AcademyCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(i.name ?? i.familyName ?? '—', style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                if (i.supervisorName != null) Text(l10n.svmRecordedSupervisor(i.supervisorName!), style: theme.textTheme.bodySmall),
                Text(_why(l10n, i.reason), style: theme.textTheme.bodySmall),
                FigureRow(label: i.paidOn, value: payMoney(i.amountMinor, i.currency, locale)),
              ],
            ),
          ),
      ],
    );
  }
}

/// One supervisor's month, READ ONLY: new, renewals, returning, added subjects, instalments, and each student.
class SupervisorMonthDetailScreen extends ConsumerWidget {
  const SupervisorMonthDetailScreen({super.key, required this.staffId, required this.month, this.name});
  final String staffId;

  /// `YYYY-MM`.
  final String month;

  /// The supervisor's name for the title while the page loads (from the list row); optional.
  final String? name;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final q = ref.watch(supervisorMonthDetailProvider((staffId: staffId, month: _clamp(month))));
    return Scaffold(
      appBar: AppBar(title: Text(q.value?.detail.name ?? name ?? l10n.svmTitle)),
      body: SafeArea(
        child: q.when(
          loading: () => const JawwidLoadingView(),
          error: (e, _) => JawwidEmptyView(
            title: refusalText(e, l10n),
            icon: Icons.lock_outline,
            action: TextButton(
              onPressed: () => ref.invalidate(supervisorMonthDetailProvider),
              child: Text(l10n.retryAction),
            ),
          ),
          data: (d) => ListView(
            padding: const EdgeInsets.all(Spacing.pagePadding),
            children: [
              AcademyMonthLabel(month: _clamp(month)),
              _DetailBody(d: d),
            ],
          ),
        ),
      ),
    );
  }
}

/// The month in words, centred (the detail has no month switcher: it is one supervisor's one month).
class AcademyMonthLabel extends StatelessWidget {
  const AcademyMonthLabel({super.key, required this.month});
  final String month;

  @override
  Widget build(BuildContext context) => Text(
    monthTitle(month, Localizations.localeOf(context).toString()),
    textAlign: TextAlign.center,
    style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
  );
}

class _DetailBody extends StatelessWidget {
  const _DetailBody({required this.d});
  final SvmMonthDetail d;

  String _typeName(L10n l10n, SvmType t) => switch (t) {
    SvmType.newStudent => l10n.svmNew,
    SvmType.renewal => l10n.svmRenewal,
    SvmType.returning => l10n.svmReturning,
    SvmType.added => l10n.svmAdded,
    SvmType.unknown => '—',
  };

  String _lengthName(L10n l10n, String k) => switch (k) {
    '1' => l10n.svmM1,
    '2' => l10n.svmM2,
    '3' => l10n.svmM3,
    '6' => l10n.svmM6,
    '12' => l10n.svmM12,
    _ => l10n.svmMOther,
  };

  String _lengthText(L10n l10n, SvmStudentLine l) {
    if (l.planMonths != null) {
      return _lengthName(l10n, l.length) + (l.length == 'other' ? ' (${l.planMonths})' : '');
    }
    if (l.lessonsIncluded != null) return l10n.svmLessonsCount(l.lessonsIncluded!);
    return '—';
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final locale = Localizations.localeOf(context).toString();
    final det = d.detail;
    final sales = det.department?.isSales ?? false;
    final rateSet = d.rate != null;
    final types = [
      for (final t in const [SvmType.newStudent, SvmType.renewal, SvmType.returning, SvmType.added])
        if (!sales || t == SvmType.newStudent || (det.byType[t]?.students ?? 0) > 0 || !(det.byType[t]?.money.isEmpty ?? true)) t,
    ];
    final showInstalments = !sales || !det.collected.isEmpty || det.overdue.isNotEmpty;
    final lengthKeys = const ['1', '2', '3', '6', '12', 'other'].where((k) => det.bySubject.any((s) => (s.lengths[k] ?? 0) > 0)).toList();
    String commission(String? c) => switch (c) {
      'commission' => l10n.svmCommission,
      'no_commission' => l10n.svmNoCommission,
      'unknown' => l10n.svmCommissionUnknown,
      _ => '',
    };
    Widget line(SvmStudentLine l, {bool showType = true}) => AcademyCard(
      child: Column(
        key: ValueKey('svm-line-${l.name}-${l.subject}-${l.paidOn}-${l.amountMinor}'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.name, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          Text(
            [
              if (showType) _typeName(l10n, l.type),
              l.subject.isEmpty ? l10n.svmUnknownSubject : l.subject,
              _lengthText(l10n, l),
              if (commission(l.commission).isNotEmpty) commission(l.commission),
            ].join(' · '),
            style: theme.textTheme.bodySmall,
          ),
          if (!l.counted) Text(l10n.svmFromEarlier, style: theme.textTheme.bodySmall),
          if (l.instalment && l.counted) Text(l10n.svmInstalmentTag, style: theme.textTheme.bodySmall),
          FigureRow(label: l.paidOn, value: payMoney(l.amountMinor, l.currency, locale)),
        ],
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AcademyCard(
          tint: theme.colorScheme.primaryContainer,
          child: Column(
            key: const ValueKey('svm-head'),
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                det.department != null && det.department!.name.isNotEmpty ? '${det.name} · ${det.department!.name}' : det.name,
                style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: Spacing.spacing2),
              Text(
                svmTotalText(det.total, rateSet: rateSet, locale: locale),
                key: const ValueKey('svm-head-total'),
                textDirection: TextDirection.ltr,
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
              ),
              if (rateSet && det.total.egpMinor != null && !det.total.isEmpty)
                Text('${l10n.svmAsPaid}: ${paidText(det.total.byCurrency, locale)}', textDirection: TextDirection.ltr, style: theme.textTheme.bodySmall),
              const SizedBox(height: Spacing.spacing2),
              Text('${l10n.svmFamilies(det.families)}، ${l10n.svmStudents(det.students)}', key: const ValueKey('svm-counts'), style: theme.textTheme.bodyMedium),
            ],
          ),
        ),
        if (!rateSet) PayNote(keyValue: const ValueKey('svm-no-rate'), text: l10n.svmNoRate),
        AcademySection(
          sectionKey: const ValueKey('svm-by-type'),
          title: l10n.svmByType,
          children: [
            for (final t in types)
              AcademyCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(_typeName(l10n, t), style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                    FigureRow(label: l10n.svmStudentLabel, value: '${det.byType[t]?.students ?? 0}'),
                    FigureRow(label: l10n.svmMoney, value: (det.byType[t]?.money.isEmpty ?? true) ? '—' : paidText(det.byType[t]!.money.byCurrency, locale)),
                  ],
                ),
              ),
          ],
        ),
        if (det.bySubject.isNotEmpty)
          AcademySection(
            sectionKey: const ValueKey('svm-by-subject'),
            title: l10n.svmBySubject,
            children: [
              for (final s in det.bySubject)
                AcademyCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(s.subject.isEmpty ? l10n.svmUnknownSubject : s.subject, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                      for (final k in lengthKeys) FigureRow(label: _lengthName(l10n, k), value: '${s.lengths[k] ?? 0}'),
                    ],
                  ),
                ),
            ],
          ),
        if (showInstalments)
          AcademySection(
            sectionKey: const ValueKey('svm-instalments'),
            title: l10n.svmInstalments,
            children: [
              FigureRow(label: l10n.svmCollected, value: det.collected.isEmpty ? '—' : paidText(det.collected.byCurrency, locale)),
              FigureRow(label: l10n.svmOverdue, value: det.overdueMoney.isEmpty ? '—' : paidText(det.overdueMoney.byCurrency, locale)),
              if (det.overdue.isEmpty)
                Text(l10n.svmNothingOverdue, style: theme.textTheme.bodySmall)
              else
                for (final o in det.overdue)
                  AcademyCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(o.name, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                        FigureRow(label: l10n.svmDueOn(o.dueOn), value: payMoney(o.amountMinor, o.currency, locale)),
                      ],
                    ),
                  ),
            ],
          ),
        if (det.added.isNotEmpty)
          AcademySection(
            sectionKey: const ValueKey('svm-added'),
            title: l10n.svmAddedSection,
            children: [for (final l in det.added) line(l, showType: false)],
          ),
        AcademySection(
          sectionKey: const ValueKey('svm-students'),
          title: l10n.svmEveryStudent,
          children: [for (final l in det.studentLines) line(l)],
        ),
      ],
    );
  }
}
