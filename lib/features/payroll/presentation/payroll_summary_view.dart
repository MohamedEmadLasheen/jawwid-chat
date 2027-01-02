import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../chat_info/presentation/info_common.dart';
import '../application/payroll_providers.dart';
import '../domain/payroll_models.dart';
import 'payroll_format.dart';
import 'payroll_widgets.dart';

/// PD-88, the super admin's alone: the academy total and the states of every payslip, in EGP. Drawn only for the
/// account the server tells `isOwner`; the server still refuses anyone else, and that refusal is shown as sent.
/// Read only. (Comparing with another month stays on the web.)
class AcademyTotalCard extends ConsumerWidget {
  const AcademyTotalCard({super.key, required this.month});
  final String month;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    final theme = Theme.of(context);
    final q = ref.watch(payrollAcademySummaryProvider(month));
    return Card(
      key: const ValueKey('pr-academy-total'),
      margin: const EdgeInsetsDirectional.only(bottom: Spacing.spacing4),
      child: Padding(
        padding: const EdgeInsets.all(Spacing.spacing4),
        child: q.when(
          loading: () => const SizedBox(height: 64, child: JawwidLoadingView()),
          error: (e, _) => Text(refusalText(e, l10n), key: const ValueKey('pr-refusal')),
          data: (d) => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(l10n.prAcademyTitle, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
              const SizedBox(height: Spacing.spacing3),
              Text(
                payMoney(d.totalMinor, 'EGP', locale),
                key: const ValueKey('pr-academy-amount'),
                textDirection: TextDirection.ltr,
                textAlign: TextAlign.start,
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: Spacing.spacing3),
              _Statuses(people: d.people, statuses: d.statuses),
              if (d.advances != null) ...[
                PayRow(label: l10n.prAdvOutstanding, value: payMoney(d.advances!.outstanding, 'EGP', locale)),
                PayRow(label: l10n.prAdvDeducted, value: payMoney(d.advances!.deducted, 'EGP', locale)),
              ],
              if (d.noRate > 0) PayNote(text: l10n.prNoRateWarn(d.noRate)),
              if (d.departments.isNotEmpty) ...[
                const Divider(),
                Text(l10n.prByDept, style: theme.textTheme.labelLarge),
                for (final x in d.departments) PayRow(label: '${deptLabel(x.dept, l10n)} · ${x.people}', value: payMoney(x.totalMinor, 'EGP', locale)),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _Statuses extends StatelessWidget {
  const _Statuses({required this.people, required this.statuses});
  final int people;
  final SummaryStatuses statuses;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return Column(
      children: [
        PayRow(label: l10n.prPeople, value: '$people'),
        PayRow(label: l10n.prDraft, value: '${statuses.draft}'),
        PayRow(label: l10n.prSubmittedStatus, value: '${statuses.submitted}'),
        PayRow(label: l10n.prApprovedStatus, value: '${statuses.approved}'),
        PayRow(label: l10n.prPaidStatus, value: '${statuses.paid}'),
      ],
    );
  }
}

/// The ملخص sub-view of one department: total, state mix, every item with its count and EGP total, the teachers'
/// hours. Super admin only (the server refuses everyone else).
class DeptSummaryView extends ConsumerWidget {
  const DeptSummaryView({super.key, required this.dept, required this.month});
  final PayDept dept;
  final String month;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    final theme = Theme.of(context);
    final q = ref.watch(payrollDeptSummaryProvider((dept: dept, month: month)));
    return q.when(
      loading: () => const Padding(padding: EdgeInsets.all(Spacing.spacing9), child: JawwidLoadingView()),
      error: (e, _) => Text(refusalText(e, l10n), key: const ValueKey('pr-refusal')),
      data: (d) => Column(
        key: const ValueKey('pr-dept-summary'),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l10n.prDeptTotal, style: theme.textTheme.labelLarge),
          Text(payMoney(d.totalMinor, 'EGP', locale), textDirection: TextDirection.ltr, textAlign: TextAlign.start, style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: Spacing.spacing3),
          _Statuses(people: d.people, statuses: d.statuses),
          if (d.advances != null) ...[
            PayRow(label: l10n.prAdvOutstanding, value: payMoney(d.advances!.outstanding, 'EGP', locale)),
            PayRow(label: l10n.prAdvDeducted, value: payMoney(d.advances!.deducted, 'EGP', locale)),
          ],
          if (d.noRate > 0) PayNote(text: l10n.prNoRateWarn(d.noRate)),
          if (d.hoursTaughtMinutes != null) ...[
            const Divider(),
            Text(l10n.prHoursTitle, style: theme.textTheme.labelLarge),
            PayRow(label: l10n.prHoursTaught, value: '${hoursText(d.hoursTaughtMinutes!)} ${l10n.prHoursUnit}'),
            PayRow(label: l10n.prHoursPaid, value: '${hoursText(d.hoursPaidMinutes ?? 0)} ${l10n.prHoursUnit}'),
          ],
          if (dept != PayDept.teaching) ...[
            const Divider(),
            PayRow(label: l10n.prBaseTotal, value: payMoney(d.baseMinor, 'EGP', locale)),
            PayRow(label: l10n.prItemsTotal, value: payMoney(d.itemsMinor, 'EGP', locale)),
            PayRow(label: l10n.prOtherTotal, value: payMoney(d.otherMinor, 'EGP', locale)),
            const Divider(),
            Text(l10n.prItemsTitle, style: theme.textTheme.labelLarge),
            if (d.items.isEmpty) Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: Text(l10n.prItemsEmpty)),
            for (final i in d.items)
              Padding(
                padding: const EdgeInsetsDirectional.symmetric(vertical: Spacing.spacing3),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(i.adhoc ? '${i.name} · ${l10n.prAdhoc}' : i.name, style: theme.textTheme.titleSmall),
                    PayRow(label: l10n.prCountWord, value: '${i.count}'),
                    PayRow(label: l10n.prAmountEgp, value: payMoney(i.amountMinor, 'EGP', locale)),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }
}
