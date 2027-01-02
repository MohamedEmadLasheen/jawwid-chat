import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/lesson.dart';
import '../../billing/domain/money_format.dart';
import '../../lessons/presentation/group_children_section.dart';
import '../../sales_payments/data/family_money_repository.dart';
import '../../students_mgmt/application/students_mgmt_providers.dart';
import '../application/chat_info_providers.dart';
import '../domain/chat_info_models.dart';
import 'info_common.dart';
import 'money_sheets.dart';

/// The Family tab (the Admin Web's `FamilyTab`): what the family owes, the last payment, the children with their
/// teacher and next lesson, and the two money actions the server offers (`canRecord`).
///
/// Money is the server's answer or it is not shown: a viewer the server refuses never reaches this widget.
class FamilyTab extends ConsumerWidget {
  const FamilyTab({super.key, required this.conversation, required this.money, required this.repository});

  final InfoConversation conversation;
  final FamilyMoney money;
  final FamilyMoneyRepository repository;

  Future<void> _open(BuildContext context, WidgetRef ref, List<InfoChild> children, {required bool record}) async {
    final answer = await showInfoSheet<FamilyMoney>(
      context,
      (_) => record
          ? RecordPaymentSheet(money: money, children: children, repository: repository)
          : RequestPaymentSheet(money: money, children: children, repository: repository),
    );
    // The write answered the family's money as it now is: read it again so nothing is patched locally.
    if (answer != null) ref.invalidate(infoFamilyMoneyProvider(money.familyId));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final kids = ref.watch(groupChildrenProvider(conversation.id)).value ?? const <GroupChild>[];
    final infoChildren = [for (final c in kids) (id: c.id, name: c.name)];
    final parents = conversation.members.where((m) => m.actorKind == 'contact').toList();
    final owing = money.totals.where((t) => t.outstandingMinor > 0).toList();

    Widget row(String label, Widget value, {Key? key}) => Padding(
          key: key,
          padding: const EdgeInsets.symmetric(vertical: Spacing.spacing1),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(width: 120, child: Text(label, style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorTextSecondary))),
              Expanded(child: value),
            ],
          ),
        );

    final last = money.last;
    final request = money.openRequests.firstOrNull;
    return ListView(
      key: const ValueKey('ci-family-tab'),
      padding: const EdgeInsets.only(bottom: Spacing.spacing6),
      children: [
        InfoSection(
          title: l10n.ciFamilyMoney,
          children: [
            Card(
              margin: EdgeInsets.zero,
              child: Padding(
                padding: const EdgeInsets.all(Spacing.spacing4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(l10n.ciDueNow, style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorTextSecondary)),
                    if (money.totals.isEmpty)
                      Text(l10n.ciNothingDue, key: const ValueKey('ci-nothing-due'))
                    else if (owing.isEmpty)
                      Text(l10n.ciNothingDue, key: const ValueKey('ci-nothing-due'), style: theme.textTheme.titleMedium?.copyWith(color: tokens.colorStatusSuccessFg))
                    else
                      for (final t in owing) ...[
                        Text(
                          formatMoney(t.outstandingMinor, t.currency, locale),
                          key: ValueKey('ci-due-${t.currency}'),
                          style: theme.textTheme.headlineSmall?.copyWith(
                            fontWeight: FontWeight.w700,
                            color: t.overdueMinor > 0 ? tokens.colorStatusDangerFg : tokens.colorTextPrimary,
                          ),
                        ),
                        if (t.overdueMinor > 0)
                          Text(
                            [
                              l10n.ciOverdue(formatMoney(t.overdueMinor, t.currency, locale)),
                              if (money.oldestOverdue(t.currency) case final o?) l10n.ciDaysLate(o.days),
                            ].join(' · '),
                            key: ValueKey('ci-overdue-${t.currency}'),
                            style: theme.textTheme.bodyMedium?.copyWith(color: tokens.colorStatusDangerFg),
                          )
                        else if (money.nextDue(t.currency) case final n?)
                          Text(l10n.ciNextDue(dayLabel(context, n.dueDate)), key: ValueKey('ci-next-due-${t.currency}')),
                      ],
                    const SizedBox(height: Spacing.spacing2),
                    if (last != null)
                      row(
                        l10n.ciLastPayment,
                        Text(
                          [
                            formatMoney(last.amountMinor, last.currency, locale),
                            dayLabel(context, last.paidOn),
                            if (_methodName(l10n, last.method) case final m?) m,
                          ].join(' · '),
                          key: const ValueKey('ci-last-payment'),
                        ),
                      ),
                    if (request != null)
                      row(l10n.ciOpenRequest, Text('${formatMoney(request.remainingMinor, request.currency, locale)} · ${request.label}', key: const ValueKey('ci-open-request'))),
                    if (money.planMonths != null) row(l10n.ciPackage, Text(l10n.ciPlanMonths(money.planMonths!), key: const ValueKey('ci-plan'))),
                    if (money.canRecord) ...[
                      const SizedBox(height: Spacing.spacing3),
                      FilledButton(
                        key: const ValueKey('ci-record-payment'),
                        onPressed: () => _open(context, ref, infoChildren, record: true),
                        child: Text(l10n.ciRecordPayment),
                      ),
                      const SizedBox(height: Spacing.spacing2),
                      OutlinedButton(
                        key: const ValueKey('ci-request-payment'),
                        onPressed: () => _open(context, ref, infoChildren, record: false),
                        child: Text(l10n.ciRequestPayment),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
        if (kids.isNotEmpty)
          InfoSection(
            title: l10n.ciChildren,
            children: [
              for (final child in kids)
                ListTile(
                  key: ValueKey('ci-child-${child.id}'),
                  contentPadding: EdgeInsets.zero,
                  title: Text(child.name),
                  onTap: ref.watch(studentPageEnabledProvider) ? () => context.push(Routes.studentProfile(child.id), extra: child.name) : null,
                  subtitle: Text([
                    if (child.teacherName != null) child.teacherName!,
                    if (_nextLesson(child) case final next?) l10n.ciNextLesson(DateFormat.MMMEd(locale).add_jm().format(next.toLocal())),
                  ].join(' · ')),
                ),
            ],
          ),
        if (parents.isNotEmpty)
          InfoSection(
            title: l10n.ciParent,
            children: [
              for (final p in parents)
                ListTile(
                  key: ValueKey('ci-parent-${p.actorId}'),
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.person_outline),
                  title: Text(p.displayName),
                  // The family file opens in full for management accounts (owner decision 2027-01-02); the
                  // server decides again who may read it and words its own refusal.
                  trailing: TextButton(
                    key: ValueKey('ci-open-file-${p.actorId}'),
                    onPressed: () => context.push(Routes.parentFile(p.actorId), extra: p.displayName),
                    child: Text(l10n.pfOpen),
                  ),
                ),
            ],
          ),
      ],
    );
  }

  static DateTime? _nextLesson(GroupChild child) {
    DateTime? next;
    for (final s in child.schedule) {
      final at = s.nextStartsAt;
      if (at != null && (next == null || at.isBefore(next))) next = at;
    }
    return next;
  }

  static String? _methodName(L10n l10n, String? method) => switch (method) {
        'bank_transfer' => l10n.ciMethodBank,
        'card' => l10n.ciMethodCard,
        'cash' => l10n.ciMethodCash,
        'invoice' => l10n.ciMethodInvoice,
        _ => null,
      };
}
