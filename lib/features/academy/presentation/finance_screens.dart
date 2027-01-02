import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../chat_info/presentation/info_common.dart';
import '../../payroll/presentation/payroll_format.dart';
import '../../payroll/presentation/payroll_widgets.dart';
import '../application/academy_providers.dart';
import '../domain/finance_models.dart';
import 'academy_widgets.dart';

String _usd(int minor, String locale) => payMoney(minor, 'USD', locale);

/// A finance screen's frame: the month switcher, the feature's own access answer (off draws nothing but the
/// words "not available"), and a refusal in the server's own words. READ ONLY: recording expenses and closing
/// the month are on the web.
class _FinanceFrame extends ConsumerStatefulWidget {
  const _FinanceFrame({required this.title, required this.initialMonth, required this.access, required this.body});
  final String title;
  final String? initialMonth;
  final ProviderListenable<AsyncValue<FinanceAccess>> access;
  final Widget Function(String month) body;

  @override
  ConsumerState<_FinanceFrame> createState() => _FinanceFrameState();
}

class _FinanceFrameState extends ConsumerState<_FinanceFrame> {
  late String _month = widget.initialMonth != null && isMonthKey(widget.initialMonth!) ? widget.initialMonth! : monthKeyOf(DateTime.now());

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final a = ref.watch(widget.access);
    return Scaffold(
      appBar: AppBar(title: Text(widget.title)),
      body: SafeArea(
        child: a.when(
          loading: () => const JawwidLoadingView(),
          error: (e, _) => JawwidEmptyView(title: refusalText(e, l10n), icon: Icons.lock_outline),
          data: (acc) => !acc.enabled
              ? JawwidEmptyView(title: l10n.acNotAvailable, icon: Icons.lock_outline)
              : ListView(
                  padding: const EdgeInsets.all(Spacing.pagePadding),
                  children: [
                    AcademyMonthBar(month: _month, onChange: (m) => setState(() => _month = m)),
                    const SizedBox(height: Spacing.spacing3),
                    widget.body(_month),
                    Padding(
                      padding: const EdgeInsetsDirectional.only(top: Spacing.spacing5),
                      child: Text(l10n.acWebOnlyNote, style: Theme.of(context).textTheme.bodySmall),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}

Widget _refusal(Object e, L10n l10n) => PayNote(keyValue: const ValueKey('fin-refusal'), alert: true, text: refusalText(e, l10n));

Widget _total(BuildContext context, String label, String value, {String? sub}) {
  final theme = Theme.of(context);
  return AcademyCard(
    tint: theme.colorScheme.primaryContainer,
    child: Column(
      key: const ValueKey('fin-total'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: theme.textTheme.labelLarge),
        Text(value, textDirection: TextDirection.ltr, style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
        if (sub != null) Text(sub, style: theme.textTheme.bodySmall),
      ],
    ),
  );
}

String _methodLabel(L10n l10n, String m) => switch (m) {
  'card' => l10n.acMethodCard,
  'bank_transfer' => l10n.acMethodBank,
  'cash' => l10n.acMethodCash,
  'invoice' => l10n.acMethodInvoice,
  _ => m,
};

String _deptLabel(L10n l10n, String d) => switch (d) {
  'sales' => l10n.acSales,
  'operations' => l10n.acOperations,
  _ => d,
};

/// الداخل: the month's money in, read only.
class MoneyInScreen extends StatelessWidget {
  const MoneyInScreen({super.key, this.initialMonth});
  final String? initialMonth;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _FinanceFrame(
      title: l10n.acMoneyIn,
      initialMonth: initialMonth,
      access: moneyInAccessProvider,
      body: (month) => Consumer(builder: (context, ref, _) {
        final q = ref.watch(moneyInMonthProvider(month));
        final locale = Localizations.localeOf(context).toString();
        final theme = Theme.of(context);
        return q.when(
          loading: () => const Padding(padding: EdgeInsets.all(Spacing.spacing8), child: JawwidLoadingView()),
          error: (e, _) => _refusal(e, l10n),
          data: (d) {
            if (!d.booksStarted) return PayNote(text: l10n.acBooksNotStarted);
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _total(context, l10n.acMoneyIn, _usd(d.totalUsdMinor, locale), sub: l10n.acMoneyInCount(d.count)),
                AcademyCard(
                  child: Column(
                    children: [
                      FigureRow(label: l10n.acSales, value: _usd(d.salesUsdMinor, locale)),
                      FigureRow(label: l10n.acOperations, value: _usd(d.operationsUsdMinor, locale)),
                    ],
                  ),
                ),
                if (d.rows.isEmpty) Text(l10n.acNoRows, style: theme.textTheme.bodySmall),
                for (final r in d.rows)
                  AcademyCard(
                    child: Column(
                      key: ValueKey('fin-in-${r.key}'),
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(r.familyName ?? '—', style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                        Text(
                          [_methodLabel(l10n, r.method), _deptLabel(l10n, r.department), if (r.voided) l10n.acVoided].join(' · '),
                          style: theme.textTheme.bodySmall,
                        ),
                        FigureRow(label: r.paidOn, value: payMoney(r.amountMinor, r.currency, locale)),
                        if (r.currency.toUpperCase() != 'USD') FigureRow(label: 'USD', value: _usd(r.usdMinor, locale)),
                      ],
                    ),
                  ),
              ],
            );
          },
        );
      }),
    );
  }
}

/// إجمالي المصاريف: the month's expenses, read only.
class MoneyOutScreen extends StatelessWidget {
  const MoneyOutScreen({super.key, this.initialMonth});
  final String? initialMonth;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _FinanceFrame(
      title: l10n.acExpenses,
      initialMonth: initialMonth,
      access: moneyOutAccessProvider,
      body: (month) => Consumer(builder: (context, ref, _) {
        final q = ref.watch(moneyOutMonthProvider(month));
        final locale = Localizations.localeOf(context).toString();
        final ar = Localizations.localeOf(context).languageCode == 'ar';
        final theme = Theme.of(context);
        return q.when(
          loading: () => const Padding(padding: EdgeInsets.all(Spacing.spacing8), child: JawwidLoadingView()),
          error: (e, _) => _refusal(e, l10n),
          data: (d) {
            if (!d.booksStarted) return PayNote(text: l10n.acBooksNotStarted);
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _total(context, l10n.acExpenses, _usd(d.totalUsdMinor, locale), sub: l10n.acExpensesCount(d.count)),
                if (d.rows.isEmpty) Text(l10n.acNoRows, style: theme.textTheme.bodySmall),
                for (final r in d.rows)
                  AcademyCard(
                    child: Column(
                      key: ValueKey('fin-out-${r.id}'),
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(ar ? r.accountAr : r.accountEn, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                        Text(
                          [
                            ar ? r.departmentAr : r.departmentEn,
                            if (r.kind == 'ads') l10n.acKindAds,
                            if (r.kind == 'reversal') l10n.acKindReversal,
                            if (r.reversed) l10n.acReversed,
                          ].where((s) => s.isNotEmpty).join(' · '),
                          style: theme.textTheme.bodySmall,
                        ),
                        if (r.note != null && r.note!.isNotEmpty) Text(r.note!, style: theme.textTheme.bodySmall),
                        FigureRow(label: r.date, value: payMoney(r.amountMinor, r.currency, locale)),
                        if (r.currency.toUpperCase() != 'USD') FigureRow(label: 'USD', value: _usd(r.usdMinor, locale)),
                      ],
                    ),
                  ),
              ],
            );
          },
        );
      }),
    );
  }
}

/// نتيجة الشهر: in minus out, by department, read only (typing the salaries and closing stay on the web).
class MonthResultScreen extends StatelessWidget {
  const MonthResultScreen({super.key, this.initialMonth});
  final String? initialMonth;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _FinanceFrame(
      title: l10n.acMonthResult,
      initialMonth: initialMonth,
      access: monthResultAccessProvider,
      body: (month) => Consumer(builder: (context, ref, _) {
        final q = ref.watch(monthResultProvider(month));
        final locale = Localizations.localeOf(context).toString();
        final ar = Localizations.localeOf(context).languageCode == 'ar';
        final theme = Theme.of(context);
        Widget figures(ResultFigures f) => Column(
          children: [
            FigureRow(label: l10n.acMoneyIn, value: _usd(f.moneyInUsd, locale)),
            FigureRow(label: l10n.acAds, value: _usd(f.adsUsd, locale)),
            FigureRow(label: l10n.acTools, value: _usd(f.toolsUsd, locale)),
            FigureRow(label: l10n.acOtherExpenses, value: _usd(f.otherUsd, locale)),
            FigureRow(label: l10n.acSalaries, value: _usd(f.salariesUsd, locale)),
            FigureRow(label: l10n.acExpenses, value: _usd(f.outUsd, locale)),
            FigureRow(label: f.resultUsd < 0 ? l10n.acLoss : l10n.acResult, value: _usd(f.resultUsd, locale), strong: true),
          ],
        );
        return q.when(
          loading: () => const Padding(padding: EdgeInsets.all(Spacing.spacing8), child: JawwidLoadingView()),
          error: (e, _) => _refusal(e, l10n),
          data: (d) {
            final t = d.total;
            if (d.state != MonthState.ready || t == null) {
              return PayNote(keyValue: const ValueKey('fin-state-note'), text: d.state == MonthState.beforeBooksStart ? l10n.acBeforeBooks : l10n.acBooksNotStarted);
            }
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (d.locked) PayNote(keyValue: const ValueKey('fin-locked'), text: l10n.acLocked, bold: true),
                _total(context, t.resultUsd < 0 ? l10n.acLoss : l10n.acProfit, _usd(t.resultUsd, locale)),
                AcademySection(title: l10n.acTotal, children: [AcademyCard(child: figures(t))]),
                AcademySection(
                  title: l10n.acByDepartment,
                  children: [
                    for (final dep in d.departments)
                      AcademyCard(
                        child: Column(
                          key: ValueKey('fin-dept-${dep.key}'),
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(ar ? dep.nameAr : dep.nameEn, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                            figures(dep),
                          ],
                        ),
                      ),
                  ],
                ),
                AcademySection(
                  title: l10n.acCostPerStudent,
                  children: [
                    d.perStudentUsd == null
                        ? Text(l10n.acNoNewStudents, style: theme.textTheme.bodySmall)
                        : FigureRow(label: l10n.svmStudents(d.newStudents), value: _usd(d.perStudentUsd!, locale)),
                  ],
                ),
              ],
            );
          },
        );
      }),
    );
  }
}
