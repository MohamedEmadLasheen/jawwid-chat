import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' show DateFormat;

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../billing/domain/money_format.dart';
import '../../chat_info/presentation/info_common.dart';
import '../../chat_info/presentation/money_sheets.dart';
import '../data/family_ledger_repository.dart';
import '../data/family_money_repository.dart';
import '../data/parent_file_repository.dart';
import 'parent_file_money.dart';
import 'parent_file_ownership.dart';

/// One child's lessons and lock from the child's own subscription. Where the server does not answer for this viewer
/// the value is null and nothing is drawn for it.
final childStandingProvider = FutureProvider.autoDispose.family<ChildStanding?, String>((ref, learnerId) async {
  ref.watch(principalIdProvider);
  try {
    return await ref.watch(familyLedgerRepositoryProvider).standing(learnerId);
  } catch (_) {
    return null;
  }
});

/// `locked` when any child is locked, else `grace` when any is, else null (the web's `access`).
String? familyAccess(WidgetRef ref, ParentFile file) {
  final states = [for (final c in file.children) ref.watch(childStandingProvider(c.id)).value?.state];
  if (states.contains('locked')) return 'locked';
  if (states.contains('grace')) return 'grace';
  return null;
}

String standingLabel(L10n l10n, String state) => switch (state) {
      'locked' => l10n.pfStateLocked,
      'grace' => l10n.pfStateGrace,
      _ => l10n.pfStateOpen,
    };

/// The head of the family file's Overview (the Admin Web's masthead highlights, callout, "needs attention" and
/// "coming up"). All of it is the server's answers: the ledger, each child's subscription, the ownership's `can`.
/// [onOpenTab] is how a row or figure opens its own place ('money' or 'children').
class ParentFilePanels extends ConsumerWidget {
  const ParentFilePanels({super.key, required this.file, required this.lastContact, required this.hasChat, required this.onOpenTab});

  final ParentFile file;
  final DateTime? lastContact;
  final bool hasChat;
  final void Function(String tab) onOpenTab;

  List<InfoChild> get _kids => [for (final c in file.children) (id: c.id, name: c.name)];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final ledgerAsync = ref.watch(familyLedgerProvider(file.familyId));
    final ledger = ledgerAsync.value;
    final ownership = ref.watch(familyOwnershipProvider(file.familyId)).value;
    final access = familyAccess(ref, file);
    void refresh() => ref.invalidate(familyLedgerProvider(file.familyId));

    final highlights = <Widget>[];
    Widget hl(String key, String label, String value, {String? note, String? tab, Color? color}) => InkWell(
          key: ValueKey('pf-hl-$key'),
          onTap: tab == null ? null : () => onOpenTab(tab),
          child: Container(
            constraints: const BoxConstraints(minWidth: 140),
            padding: const EdgeInsets.all(Spacing.spacing3),
            decoration: BoxDecoration(border: Border.all(color: tokens.colorBorderSubtle), borderRadius: const BorderRadius.all(Radii.radiusMd)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(label, style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorTextSecondary)),
                Text(value, style: theme.textTheme.titleMedium?.copyWith(color: color)),
                if (note != null) Text(note, style: theme.textTheme.bodySmall),
              ],
            ),
          ),
        );

    if (ledger != null) {
      final totals = ledger.money.totals;
      final main = totals.where((t) => t.currency == ledger.currency).firstOrNull ?? totals.firstOrNull;
      final anyLate = totals.any((t) => t.overdueMinor > 0);
      highlights.add(main != null && (main.outstandingMinor > 0 || anyLate)
          ? hl('outstanding', l10n.pfHlOutstanding, formatMoney(main.outstandingMinor, main.currency, locale),
              note: main.overdueMinor > 0 ? l10n.pfOverdueOf(formatMoney(main.overdueMinor, main.currency, locale)) : null, tab: 'money', color: anyLate ? tokens.colorStatusDangerFg : null)
          : hl('outstanding', l10n.pfHlOutstanding, l10n.pfHlNothingDue, tab: 'money'));
      final next = (ledger.instalments.where((i) => i.status == 'due' || i.status == 'upcoming').toList()..sort((a, b) => a.dueDate.compareTo(b.dueDate))).firstOrNull;
      highlights.add(hl('next', l10n.pfHlNextInstalment, next == null ? l10n.pfHlNone : dayLabel(context, next.dueDate),
          note: next == null ? null : formatMoney(next.remainingMinor, next.currency, locale), tab: 'money'));
    }
    if (hasChat) {
      highlights.add(hl('contact', l10n.pfHlLastContact, lastContact == null ? l10n.pfHlNoChat : DateFormat.yMMMd(locale).add_jm().format(lastContact!.toLocal())));
    }
    highlights.add(hl('children', l10n.pfTabChildren, '${file.children.length}', tab: 'children'));
    if (ledger != null) highlights.add(hl('requests', l10n.pfHlOpenRequests, '${ledger.requests.where((r) => r.status == 'open').length}', tab: 'money'));
    if (ownership != null) highlights.add(hl('signin', l10n.pfSignIn, ownership.hasSignIn ? l10n.pfHlSignedIn : l10n.pfHlNoSignIn));

    // The one thing that needs a person now, with the one action that answers it (the web's `parentCallout`).
    Widget? callout;
    if (ledger != null) {
      final late = ledger.instalments.where((i) => i.status == 'overdue').toList()..sort((a, b) => b.days.compareTo(a.days));
      final pending = ledger.receipts.where((r) => r.status == 'pending').length;
      String? title;
      String? body;
      Widget? action;
      Color? tone;
      if (late.isNotEmpty) {
        final oldest = late.first;
        final owed = ledger.money.totals.where((t) => t.overdueMinor > 0 && t.currency == oldest.currency).firstOrNull ?? ledger.money.totals.where((t) => t.overdueMinor > 0).firstOrNull;
        final amount = formatMoney(owed?.overdueMinor ?? oldest.remainingMinor, owed?.currency ?? oldest.currency, locale);
        title = late.length == 1 ? l10n.pfCalloutLateOne(amount) : l10n.pfCalloutLate(amount, late.length);
        body = late.length == 1 ? '${oldest.label}, ${l10n.pfLateDays(oldest.days)}' : l10n.pfCalloutOldest(oldest.label, l10n.pfLateDays(oldest.days));
        tone = tokens.colorStatusDangerFg;
        if (ledger.canRecord) {
          action = TextButton(
            key: const ValueKey('pf-callout-link'),
            onPressed: () async {
              if (await showInstalmentAction(context, ref, ledger, oldest, 'link') == true) refresh();
            },
            child: Text(l10n.pfSendLink),
          );
        }
      } else if (access != null) {
        title = access == 'locked' ? l10n.pfCalloutLocked : l10n.pfCalloutGrace;
        body = access == 'grace' ? l10n.pfCalloutGraceBody : null;
        tone = access == 'locked' ? tokens.colorStatusDangerFg : tokens.colorStatusWarningFg;
        if (ledger.canRecord) {
          action = TextButton(
            key: const ValueKey('pf-callout-request'),
            onPressed: () async {
              final answer = await showInfoSheet<FamilyMoney>(
                  context, (_) => RequestPaymentSheet(money: ledger.money, children: _kids, repository: ref.read(familyMoneyRepositoryProvider)));
              if (answer != null) refresh();
            },
            child: Text(l10n.ciRequestPayment),
          );
        }
      } else if (pending > 0) {
        title = pending == 1 ? l10n.pfCalloutReceipt : l10n.pfCalloutReceipts(pending);
        tone = tokens.colorStatusWarningFg;
        action = TextButton(key: const ValueKey('pf-callout-receipts'), onPressed: () => onOpenTab('money'), child: Text(l10n.pfAllInstalments));
      } else if (ownership != null && ownership.needsSupervisor && ownership.supervisorName == null) {
        title = l10n.pfCalloutNoSupervisor;
        tone = tokens.colorStatusWarningFg;
        if (ownership.canAssignSupervisor) {
          action = TextButton(key: const ValueKey('pf-callout-assign'), onPressed: () => openOwnershipChoice(context, ref, ownership, 'assign'), child: Text(l10n.pfAssignSupervisor));
        }
      }
      if (title != null) {
        callout = Card(
          key: const ValueKey('pf-callout'),
          margin: EdgeInsets.zero,
          child: Padding(
            padding: const EdgeInsets.all(Spacing.spacing3),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(title, key: const ValueKey('pf-callout-title'), style: theme.textTheme.titleSmall?.copyWith(color: tone)),
                if (body != null) Text(body),
                if (action != null) Align(alignment: AlignmentDirectional.centerStart, child: action),
              ],
            ),
          ),
        );
      }
    }

    // What waits on this family now: late and due instalments, open requests, receipts nobody has checked.
    final pressing = ledger?.instalments.where((i) => i.status == 'overdue' || i.status == 'due').toList() ?? const <LedgerInstalment>[];
    final requests = ledger?.requests.where((r) => r.status == 'open').toList() ?? const <LedgerRequest>[];
    final receipts = ledger?.receipts.where((r) => r.status == 'pending').toList() ?? const <LedgerReceipt>[];
    final upcoming = (ledger?.instalments.where((i) => i.status == 'upcoming').toList() ?? <LedgerInstalment>[])..sort((a, b) => a.dueDate.compareTo(b.dueDate));

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4), child: Wrap(key: const ValueKey('pf-highlights'), spacing: Spacing.spacing2, runSpacing: Spacing.spacing2, children: highlights)),
        if (callout != null) Padding(padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing4, Spacing.spacing3, Spacing.spacing4, 0), child: callout),
        if (ledger != null)
          InfoSection(
            title: l10n.pfAttention,
            children: [
              if (pressing.isEmpty && requests.isEmpty && receipts.isEmpty)
                Text(l10n.pfCalm, key: const ValueKey('pf-calm'))
              else ...[
                for (final i in pressing)
                  Column(
                    key: ValueKey('pf-attn-${i.id}'),
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(i.label),
                        subtitle: Text([i.status == 'overdue' && i.days > 0 ? l10n.pfLateDays(i.days) : l10n.pfStatusDue, l10n.pfDueOn(dayLabel(context, i.dueDate)), ?i.childName].join(' · ')),
                        trailing: Text(formatMoney(i.remainingMinor, i.currency, locale), textDirection: TextDirection.ltr),
                      ),
                      if (ledger.canRecord)
                        Align(
                          alignment: AlignmentDirectional.centerStart,
                          child: TextButton(
                            key: ValueKey('pf-attn-pay-${i.id}'),
                            onPressed: () async {
                              if (await showInstalmentAction(context, ref, ledger, i, 'pay') == true) refresh();
                            },
                            child: Text(l10n.pfRecordInstalment),
                          ),
                        ),
                    ],
                  ),
                for (final r in requests)
                  ListTile(
                    key: ValueKey('pf-attn-request-${r.id}'),
                    contentPadding: EdgeInsets.zero,
                    title: Text(r.label),
                    subtitle: Text(l10n.pfOpenRequest),
                    trailing: Text(formatMoney(r.remainingMinor, r.currency, locale), textDirection: TextDirection.ltr),
                    onTap: () => onOpenTab('money'),
                  ),
                for (final r in receipts)
                  ListTile(
                    key: ValueKey('pf-attn-receipt-${r.id}'),
                    contentPadding: EdgeInsets.zero,
                    title: Text(r.label),
                    subtitle: Text(l10n.pfStatusPending),
                    trailing: Text(formatMoney(r.amountMinor, r.currency, locale), textDirection: TextDirection.ltr),
                    onTap: () => onOpenTab('money'),
                  ),
              ],
            ],
          ),
        if (upcoming.isNotEmpty)
          InfoSection(
            title: l10n.pfComingUp,
            trailing: TextButton(key: const ValueKey('pf-all-instalments'), onPressed: () => onOpenTab('money'), child: Text(l10n.pfAllInstalments)),
            children: [
              for (final i in upcoming.take(3))
                ListTile(
                  key: ValueKey('pf-coming-${i.id}'),
                  contentPadding: EdgeInsets.zero,
                  title: Text(i.label),
                  subtitle: Text([l10n.pfDueOn(dayLabel(context, i.dueDate)), ?i.childName].join(' · ')),
                  trailing: Text(formatMoney(i.remainingMinor, i.currency, locale), textDirection: TextDirection.ltr),
                  onTap: () => onOpenTab('money'),
                ),
            ],
          ),
      ],
    );
  }
}
