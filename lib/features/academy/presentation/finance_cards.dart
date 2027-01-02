import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../chat_info/presentation/info_common.dart';
import '../../payroll/presentation/payroll_format.dart';
import '../application/academy_providers.dart';
import '../domain/finance_models.dart';
import 'academy_routes.dart';
import 'academy_widgets.dart';

/// What a finance card says once the server has answered.
class _Figure {
  const _Figure({required this.headline, this.detail, this.note});

  /// The big figure (an amount), or null when there is a [note] instead.
  final String? headline;
  final String? detail;

  /// Words that replace the figure (books not started ...).
  final String? note;
}

String _usd(int minor, String locale) => payMoney(minor, 'USD', locale);

String _stateNote(L10n l10n, MonthState s) => s == MonthState.beforeBooksStart ? l10n.acBeforeBooks : l10n.acBooksNotStarted;

/// The three read-only finance summaries of the Academy tab: money in, total expenses, month result. Each card
/// is drawn from its OWN feature's server answer: the feature's `/access` says whether it exists for this
/// account (a feature that is off draws nothing at all), and a refusal is shown in the server's own words.
/// Recording expenses and closing the month stay on the web.
class FinanceSummary extends ConsumerWidget {
  const FinanceSummary({super.key, required this.month});

  /// `YYYY-MM`.
  final String month;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final anyOn = [moneyInAccessProvider, moneyOutAccessProvider, monthResultAccessProvider]
        .any((p) => ref.watch(p).value?.enabled == true);
    final anyError = [moneyInAccessProvider, moneyOutAccessProvider, monthResultAccessProvider]
        .any((p) => ref.watch(p).hasError);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _FinanceCard(
          cardKey: const ValueKey('fin-money-in'),
          title: l10n.acMoneyIn,
          route: AcademyRoutes.moneyInAt(month),
          icon: Icons.south_west,
          access: (ref) => ref.watch(moneyInAccessProvider),
          retry: (ref) => ref.invalidate(moneyInAccessProvider),
          figure: (ref, l10n, locale) => ref.watch(moneyInMonthProvider(month)).whenData((d) => d.booksStarted
              ? _Figure(headline: _usd(d.totalUsdMinor, locale), detail: l10n.acMoneyInCount(d.count))
              : _Figure(headline: null, note: l10n.acBooksNotStarted)),
          retryFigure: (ref) => ref.invalidate(moneyInMonthProvider(month)),
        ),
        _FinanceCard(
          cardKey: const ValueKey('fin-expenses'),
          title: l10n.acExpenses,
          route: AcademyRoutes.moneyOutAt(month),
          icon: Icons.north_east,
          access: (ref) => ref.watch(moneyOutAccessProvider),
          retry: (ref) => ref.invalidate(moneyOutAccessProvider),
          figure: (ref, l10n, locale) => ref.watch(moneyOutMonthProvider(month)).whenData((d) => d.booksStarted
              ? _Figure(headline: _usd(d.totalUsdMinor, locale), detail: l10n.acExpensesCount(d.count))
              : _Figure(headline: null, note: l10n.acBooksNotStarted)),
          retryFigure: (ref) => ref.invalidate(moneyOutMonthProvider(month)),
        ),
        _FinanceCard(
          cardKey: const ValueKey('fin-month-result'),
          title: l10n.acMonthResult,
          route: AcademyRoutes.monthResultAt(month),
          icon: Icons.balance,
          access: (ref) => ref.watch(monthResultAccessProvider),
          retry: (ref) => ref.invalidate(monthResultAccessProvider),
          figure: (ref, l10n, locale) => ref.watch(monthResultProvider(month)).whenData((d) {
            final t = d.total;
            if (d.state != MonthState.ready || t == null) return _Figure(headline: null, note: _stateNote(l10n, d.state));
            return _Figure(
              headline: _usd(t.resultUsd, locale),
              detail: [t.resultUsd < 0 ? l10n.acLoss : l10n.acProfit, if (d.locked) l10n.acLocked].join(' · '),
            );
          }),
          retryFigure: (ref) => ref.invalidate(monthResultProvider(month)),
        ),
        if (anyOn && !anyError)
          Padding(
            padding: const EdgeInsetsDirectional.only(top: Spacing.spacing2),
            child: Text(l10n.acWebOnlyNote, key: const ValueKey('fin-web-note'), style: Theme.of(context).textTheme.bodySmall),
          ),
      ],
    );
  }
}

class _FinanceCard extends ConsumerWidget {
  const _FinanceCard({
    required this.cardKey,
    required this.title,
    required this.route,
    required this.icon,
    required this.access,
    required this.retry,
    required this.figure,
    required this.retryFigure,
  });
  final Key cardKey;
  final String title;
  final String route;
  final IconData icon;
  final AsyncValue<FinanceAccess> Function(WidgetRef ref) access;
  final void Function(WidgetRef ref) retry;
  final AsyncValue<_Figure> Function(WidgetRef ref, L10n l10n, String locale) figure;
  final void Function(WidgetRef ref) retryFigure;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    final a = access(ref);
    // Off (or still asking): nothing is drawn. Only a real refusal is said, in the server's words.
    if (a.hasError) {
      return _Shell(cardKey: cardKey, title: title, icon: icon, refusal: refusalText(a.error!, l10n), onRetry: () => retry(ref), retryLabel: l10n.retryAction);
    }
    if (a.value?.enabled != true) return const SizedBox.shrink();
    final f = figure(ref, l10n, locale);
    return f.when(
      loading: () => _Shell(cardKey: cardKey, title: title, icon: icon, route: route, headline: '…'),
      error: (e, _) => _Shell(cardKey: cardKey, title: title, icon: icon, refusal: refusalText(e, l10n), onRetry: () => retryFigure(ref), retryLabel: l10n.retryAction),
      data: (v) => _Shell(cardKey: cardKey, title: title, icon: icon, route: route, headline: v.headline, detail: v.detail, note: v.note),
    );
  }
}

class _Shell extends StatelessWidget {
  const _Shell({
    required this.cardKey,
    required this.title,
    required this.icon,
    this.route,
    this.headline,
    this.detail,
    this.note,
    this.refusal,
    this.onRetry,
    this.retryLabel,
  });
  final Key cardKey;
  final String title;
  final IconData icon;
  final String? route;
  final String? headline;
  final String? detail;
  final String? note;
  final String? refusal;
  final VoidCallback? onRetry;
  final String? retryLabel;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return AcademyCard(
      onTap: route == null ? null : () => openAcademyPlace(context, route!),
      child: Row(
        key: cardKey,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: theme.colorScheme.primary),
          const SizedBox(width: Spacing.spacing4),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                if (headline != null)
                  Text(headline!, textDirection: TextDirection.ltr, style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
                if (detail != null && detail!.isNotEmpty) Text(detail!, style: theme.textTheme.bodySmall),
                if (note != null) Text(note!, style: theme.textTheme.bodySmall),
                if (refusal != null) ...[
                  Text(refusal!, key: const ValueKey('fin-refusal'), style: TextStyle(color: theme.colorScheme.error)),
                  if (onRetry != null) TextButton(onPressed: onRetry, child: Text(retryLabel ?? '')),
                ],
              ],
            ),
          ),
          if (route != null) Icon(Directionality.of(context) == TextDirection.rtl ? Icons.chevron_left : Icons.chevron_right),
        ],
      ),
    );
  }
}
