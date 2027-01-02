import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/text_direction.dart';
import '../../billing/domain/money_format.dart';
import '../../chat_info/presentation/info_common.dart';
import '../../management/application/admin_web_config.dart';
import '../../management/application/role_tabs_flag.dart';
import '../../management/presentation/admin_web_screen.dart';
import '../application/payments_desk_providers.dart';
import '../data/payments_desk_repository.dart';
import 'receipt_review_sheets.dart';
import 'sales_payments_screen.dart';

/// The Payments tab (المدفوعات) of a management account. With the role tabs on it is the native desk; with them off, the
/// flag's whole point, it is exactly what it was (Admin Web's Payments page).
class ManagePaymentsEntry extends StatelessWidget {
  const ManagePaymentsEntry({super.key, this.roleTabs = kRoleTabs, this.tab});

  final bool roleTabs;

  /// receipts, instalments or families; anything else opens the receipts.
  final String? tab;

  @override
  Widget build(BuildContext context) => roleTabs
      ? PaymentsDeskScreen(initialTab: tab)
      : const AdminWebScreen(area: ManageArea.payments);
}

/// The Sales member's Payments tab (`/payments`): the same desk with the role tabs on, the family search it always was
/// with them off.
class SalesPaymentsEntry extends StatelessWidget {
  const SalesPaymentsEntry({super.key, this.roleTabs = kRoleTabs});

  final bool roleTabs;

  @override
  Widget build(BuildContext context) => roleTabs
      ? const PaymentsDeskScreen(initialTab: 'families')
      : const SalesPaymentsScreen();
}

/// Receipts, instalments and families, as the Admin Web's Payments area offers them. What is listed, and which buttons
/// show, is the server's answer for this account (reach, `canDecide`); a refusal is shown in the server's own words.
class PaymentsDeskScreen extends StatelessWidget {
  const PaymentsDeskScreen({super.key, this.initialTab});

  final String? initialTab;

  static const tabs = ['receipts', 'instalments', 'families'];

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final start = tabs.indexOf(initialTab ?? '').clamp(0, tabs.length - 1);
    return DefaultTabController(
      length: tabs.length,
      initialIndex: start,
      child: Scaffold(
        appBar: AppBar(
          title: Text(l10n.tabPayments),
          bottom: TabBar(
            key: const ValueKey('payments-desk-tabs'),
            tabs: [
              Tab(text: l10n.pdTabReceipts),
              Tab(text: l10n.pdTabInstalments),
              Tab(text: l10n.pdTabFamilies),
            ],
          ),
        ),
        body: const TabBarView(
          children: [_ReceiptsTab(), _InstalmentsTab(), SalesFamilySearch()],
        ),
      ),
    );
  }
}

Widget _refused(Object error, L10n l10n, VoidCallback retry) => JawwidErrorView(
  key: const ValueKey('desk-refused'),
  title: refusalText(error, l10n),
  retryLabel: l10n.retryAction,
  onRetry: retry,
);

class _ReceiptsTab extends ConsumerStatefulWidget {
  const _ReceiptsTab();

  @override
  ConsumerState<_ReceiptsTab> createState() => _ReceiptsTabState();
}

class _ReceiptsTabState extends ConsumerState<_ReceiptsTab>
    with AutomaticKeepAliveClientMixin {
  String _status = 'pending';

  @override
  bool get wantKeepAlive => true;

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final l10n = L10n.of(context);
    final queue = ref.watch(deskReceiptsProvider(_status));
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: Spacing.spacing4,
            vertical: Spacing.spacing2,
          ),
          child: Align(
            alignment: AlignmentDirectional.centerStart,
            child: Wrap(
              spacing: Spacing.spacing2,
              children: [
                for (final s in const ['pending', 'approved', 'rejected'])
                  ChoiceChip(
                    key: ValueKey('receipts-status-$s'),
                    selected: _status == s,
                    label: Text(
                      queue.asData?.value.counts[s] == null
                          ? receiptStatusText(l10n, s)
                          : l10n.pdFilterCount(
                              receiptStatusText(l10n, s),
                              queue.asData!.value.counts[s]!,
                            ),
                    ),
                    onSelected: (_) => setState(() => _status = s),
                  ),
              ],
            ),
          ),
        ),
        if (queue.asData?.value case final q? when !q.canDecide)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4),
            child: Row(
              children: [
                const Icon(Icons.lock_outline, size: 16),
                const SizedBox(width: Spacing.spacing2),
                Expanded(
                  child: Text(
                    l10n.pdDecideOnly,
                    key: const ValueKey('receipts-decide-only'),
                  ),
                ),
              ],
            ),
          ),
        Expanded(
          child: queue.when(
            skipLoadingOnRefresh: true,
            loading: () => const JawwidLoadingView(),
            error: (e, _) => _refused(
              e,
              l10n,
              () => ref.invalidate(deskReceiptsProvider(_status)),
            ),
            data: (q) => RefreshIndicator(
              onRefresh: () => ref
                  .refresh(deskReceiptsProvider(_status).future)
                  .then((_) {}, onError: (_) {}),
              child: q.items.isEmpty
                  ? ListView(
                      physics: const AlwaysScrollableScrollPhysics(),
                      children: [
                        SizedBox(
                          height: 280,
                          child: JawwidEmptyView(
                            icon: Icons.receipt_long_outlined,
                            title: _status == 'pending'
                                ? l10n.pdReceiptsEmpty
                                : l10n.pdReceiptsEmptyDecided,
                          ),
                        ),
                      ],
                    )
                  : ListView(
                      physics: const AlwaysScrollableScrollPhysics(),
                      children: [
                        for (final r in q.items)
                          _ReceiptRow(receipt: r, canDecide: q.canDecide),
                      ],
                    ),
            ),
          ),
        ),
      ],
    );
  }
}

class _ReceiptRow extends StatelessWidget {
  const _ReceiptRow({required this.receipt, required this.canDecide});

  final DeskReceipt receipt;
  final bool canDecide;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    return _DeskRow(
      key: ValueKey('desk-receipt-${receipt.id}'),
      title: receipt.familyName ?? receipt.label,
      lines: [
        if (receipt.familyName != null) receipt.label,
        [
          dayLabel(context, receipt.uploadedAt),
          if (receipt.note != null) l10n.pdHasNote,
        ].join(' · '),
      ],
      amount: formatMoney(receipt.amountMinor, receipt.currency, locale),
      onTap: () => showReceiptReview(context, receipt, canDecide: canDecide),
    );
  }
}

class _InstalmentsTab extends ConsumerStatefulWidget {
  const _InstalmentsTab();

  @override
  ConsumerState<_InstalmentsTab> createState() => _InstalmentsTabState();
}

class _InstalmentsTabState extends ConsumerState<_InstalmentsTab>
    with AutomaticKeepAliveClientMixin {
  String _responsible = 'all';
  String _status = 'overdue';

  @override
  bool get wantKeepAlive => true;

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final l10n = L10n.of(context);
    final queue = ref.watch(deskInstalmentsProvider(_responsible));
    final counts = queue.asData?.value.counts ?? const <String, int>{};
    String statusLabel(String s) => switch (s) {
      'overdue' => l10n.pfStatusOverdue,
      'due' => l10n.pfStatusDue,
      _ => l10n.pfStatusUpcoming,
    };
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: Spacing.spacing4,
            vertical: Spacing.spacing2,
          ),
          child: Align(
            alignment: AlignmentDirectional.centerStart,
            child: Wrap(
              spacing: Spacing.spacing2,
              children: [
                for (final s in const ['overdue', 'due', 'upcoming'])
                  ChoiceChip(
                    key: ValueKey('instalments-status-$s'),
                    selected: _status == s,
                    label: Text(
                      counts[s] == null
                          ? statusLabel(s)
                          : l10n.pdFilterCount(statusLabel(s), counts[s]!),
                    ),
                    onSelected: (_) => setState(() => _status = s),
                  ),
              ],
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4),
          child: Align(
            alignment: AlignmentDirectional.centerStart,
            child: Wrap(
              spacing: Spacing.spacing2,
              children: [
                for (final (value, label) in [
                  ('all', l10n.pdFilterAll),
                  ('me', l10n.pdFilterMine),
                  ('none', l10n.pdFilterNone),
                ])
                  FilterChip(
                    key: ValueKey('instalments-responsible-$value'),
                    selected: _responsible == value,
                    label: Text(label),
                    onSelected: (_) => setState(() => _responsible = value),
                  ),
              ],
            ),
          ),
        ),
        Expanded(
          child: queue.when(
            skipLoadingOnRefresh: true,
            loading: () => const JawwidLoadingView(),
            error: (e, _) => _refused(
              e,
              l10n,
              () => ref.invalidate(deskInstalmentsProvider(_responsible)),
            ),
            data: (q) {
              final rows = [
                for (final i in q.items)
                  if (i.status == _status) i,
              ];
              return RefreshIndicator(
                onRefresh: () => ref
                    .refresh(deskInstalmentsProvider(_responsible).future)
                    .then((_) {}, onError: (_) {}),
                child: rows.isEmpty
                    ? ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        children: [
                          SizedBox(
                            height: 280,
                            child: JawwidEmptyView(
                              icon: Icons.event_available_outlined,
                              title: l10n.pdInstalmentsEmpty,
                            ),
                          ),
                        ],
                      )
                    : ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        children: [
                          for (final i in rows) _InstalmentRow(instalment: i),
                        ],
                      ),
              );
            },
          ),
        ),
      ],
    );
  }
}

class _InstalmentRow extends StatelessWidget {
  const _InstalmentRow({required this.instalment});

  final DeskInstalment instalment;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final i = instalment;
    final what = [
      if (i.childName != null) i.childName!,
      if (i.label != null) i.label!,
    ].join(' · ');
    return _DeskRow(
      key: ValueKey('desk-instalment-${i.id}'),
      title: i.familyName,
      lines: [
        if (what.isNotEmpty) what,
        [
          l10n.pdDueOn(dayLabel(context, i.dueDate)),
          if (i.status == 'overdue' && i.days > 0) l10n.pdDaysLate(i.days),
          if (i.supervisorName != null)
            l10n.pdSupervisorLine(i.supervisorName!),
        ].join(' · '),
      ],
      amount: formatMoney(i.amountMinor, i.currency, locale),
      // The payment is recorded on the family's own page: the row opens it.
      onTap: () => context.push(
        Routes.salesFamilyBilling(i.familyId),
        extra: i.familyName,
      ),
    );
  }
}

/// A row that keeps its shape at large text: the words take what is left, the amount scales down before it wraps.
class _DeskRow extends StatelessWidget {
  const _DeskRow({
    super.key,
    required this.title,
    required this.lines,
    required this.amount,
    required this.onTap,
  });

  final String title;
  final List<String> lines;
  final String amount;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: Spacing.spacing4,
          vertical: Spacing.spacing3,
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  ContentText(
                    title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodyLarge,
                  ),
                  for (final line in lines)
                    ContentText(
                      line,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: tokens.colorTextSecondary,
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(width: Spacing.spacing3),
            ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: MediaQuery.sizeOf(context).width * 0.38,
              ),
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: AlignmentDirectional.centerEnd,
                child: Directionality(
                  textDirection: TextDirection.ltr,
                  child: Text(amount, style: theme.textTheme.titleSmall),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
