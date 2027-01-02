import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:uuid/uuid.dart';

import '../../../app/providers.dart';
import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../billing/domain/money_format.dart';
import '../../whiteboards/application/board_export.dart' show exportSaverProvider;
import '../../chat_info/presentation/info_common.dart';
import '../../chat_info/presentation/money_sheets.dart';
import '../data/family_ledger_repository.dart';
import '../data/family_money_repository.dart';
import '../data/parent_file_repository.dart';

/// The family's whole billing, session-bound. Every write below invalidates it, so nothing is patched locally.
final familyLedgerProvider = FutureProvider.autoDispose.family<FamilyLedger, String>((ref, familyId) {
  ref.watch(principalIdProvider);
  return ref.watch(familyLedgerRepositoryProvider).ledger(familyId);
});

String _statusText(L10n l10n, String status) => switch (status) {
      'overdue' => l10n.pfStatusOverdue,
      'due' => l10n.pfStatusDue,
      'upcoming' => l10n.pfStatusUpcoming,
      'paid' => l10n.pfStatusPaid,
      'voided' || 'void' => l10n.pfStatusVoided,
      'open' => l10n.pfStatusOpen,
      'cancelled' => l10n.pfStatusCancelled,
      'expired' => l10n.pfStatusExpired,
      'pending' => l10n.pfStatusPending,
      'approved' => l10n.pfStatusApproved,
      'rejected' => l10n.pfStatusRejected,
      _ => status,
    };

String _methodText(L10n l10n, String? m) => switch (m) {
      'bank_transfer' => l10n.ciMethodBank,
      'card' => l10n.ciMethodCard,
      'cash' => l10n.ciMethodCash,
      'invoice' => l10n.ciMethodInvoice,
      _ => l10n.pfNone,
    };

/// One instalment action as a sheet: `pay`, `link` or `void`. True when the server took it (refresh the ledger).
Future<bool?> showInstalmentAction(BuildContext context, WidgetRef ref, FamilyLedger ledger, LedgerInstalment i, String action) {
  final l10n = L10n.of(context);
  return showInfoSheet<bool>(
    context,
    (_) => switch (action) {
      'pay' => _InstalmentPaySheet(ledger: ledger, instalment: i),
      'link' => _LinkSheet(ledger: ledger, instalment: i),
      _ => _ReasonSheet(
          title: l10n.pfVoidInstalment,
          confirm: l10n.pfVoid,
          submit: (reason) => ref.read(familyLedgerRepositoryProvider).voidInstalment(ledger.familyId, i.id, reason),
        ),
    },
  );
}

/// Save or share a file with the same mechanism as the chat export (`exportSaverProvider`). A refusal is shown in
/// the server's own words.
Future<void> saveFamilyFile(BuildContext context, WidgetRef ref, Future<Uint8List> Function() bytes, String name, String mime) async {
  final l10n = L10n.of(context);
  final messenger = ScaffoldMessenger.of(context);
  try {
    final data = await bytes();
    await ref.read(exportSaverProvider)(data, name, mime);
  } catch (e) {
    messenger.showSnackBar(SnackBar(content: Text(refusalText(e, l10n))));
  }
}

String _extensionOf(String? mime) => switch (mime) {
      'application/pdf' => 'pdf',
      'image/jpeg' => 'jpg',
      'image/png' => 'png',
      'image/webp' => 'webp',
      _ => 'bin',
    };

/// The Money tab of the family file (the Admin Web's `MoneyTab`). Buttons are the server's `canRecord` /
/// `canVerify`; a refusal is shown as the server worded it.
class ParentFileMoney extends ConsumerWidget {
  const ParentFileMoney({super.key, required this.file});

  final ParentFile file;

  void _refresh(WidgetRef ref) => ref.invalidate(familyLedgerProvider(file.familyId));

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final ledger = ref.watch(familyLedgerProvider(file.familyId));
    return switch (ledger) {
      AsyncLoading() => const JawwidLoadingView(),
      AsyncError(:final error) => JawwidErrorView(
          key: const ValueKey('pf-money-refused'),
          title: refusalText(error, l10n),
          retryLabel: l10n.retryAction,
          onRetry: () => _refresh(ref),
        ),
      AsyncData(:final value) => _Body(file: file, ledger: value, refresh: () => _refresh(ref)),
    };
  }
}

class _Body extends ConsumerWidget {
  const _Body({required this.file, required this.ledger, required this.refresh});

  final ParentFile file;
  final FamilyLedger ledger;
  final VoidCallback refresh;

  List<InfoChild> get _kids => [for (final c in file.children) (id: c.id, name: c.name)];

  Future<void> _pickPay(BuildContext context, WidgetRef ref, {required bool record}) async {
    final repo = ref.read(familyMoneyRepositoryProvider);
    final answer = await showInfoSheet<FamilyMoney>(
      context,
      (_) => record
          ? RecordPaymentSheet(money: ledger.money, children: _kids, repository: repo)
          : RequestPaymentSheet(money: ledger.money, children: _kids, repository: repo),
    );
    if (answer != null) refresh();
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final fullyPaid = {for (final i in ledger.instalments) if (i.status == 'paid') i.id};

    Widget section(String title, List<Widget> children, {Widget? action, Key? key}) => Padding(
          key: key,
          padding: const EdgeInsets.only(top: Spacing.spacing4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(children: [Expanded(child: Text(title, style: theme.textTheme.titleSmall)), if (action != null) Flexible(child: action)]),
              if (children.isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: Spacing.spacing2), child: Text(l10n.pfNothingHere)) else ...children,
            ],
          ),
        );

    Widget tile({Key? key, required String title, String? subtitle, required String amount, String? badge, Widget? trailing}) => Column(
          key: key,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(title),
              subtitle: subtitle == null && badge == null ? null : Text([?badge, ?subtitle].join(' · ')),
              trailing: Text(amount, textDirection: TextDirection.ltr),
            ),
            // The actions sit under the row, so long labels and large text never push the amount out.
            if (trailing != null) Align(alignment: AlignmentDirectional.centerEnd, child: trailing),
          ],
        );

    return ListView(
      key: const ValueKey('pf-money'),
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing4, 0, Spacing.spacing4, Spacing.spacing6),
      children: [
        // What is owed, per currency.
        if (ledger.money.totals.every((t) => t.outstandingMinor <= 0))
          Padding(padding: const EdgeInsets.only(top: Spacing.spacing3), child: Text(l10n.pfMoneyNone, key: const ValueKey('pf-money-none')))
        else
          for (final t in ledger.money.totals.where((t) => t.outstandingMinor > 0))
            Padding(
              padding: const EdgeInsets.only(top: Spacing.spacing3),
              child: Text(
                formatMoney(t.outstandingMinor, t.currency, locale),
                key: ValueKey('pf-due-${t.currency}'),
                style: theme.textTheme.headlineSmall?.copyWith(color: t.overdueMinor > 0 ? tokens.colorStatusDangerFg : tokens.colorTextPrimary),
              ),
            ),
        if (ledger.canRecord) ...[
          const SizedBox(height: Spacing.spacing3),
          FilledButton(key: const ValueKey('pf-record-payment'), onPressed: () => _pickPay(context, ref, record: true), child: Text(l10n.ciRecordPayment)),
        ],
        section(
          l10n.pfBillingTerms,
          [
            Text('${l10n.pfPlan}: ${ledger.planMonths == null ? l10n.pfNone : l10n.ciPlanMonths(ledger.planMonths!)}', key: const ValueKey('pf-terms-plan')),
            Text('${l10n.pfMethod}: ${_methodText(l10n, ledger.paymentMethod)}', key: const ValueKey('pf-terms-method')),
            Text('${l10n.pfCurrency}: ${ledger.currency ?? l10n.pfNone}', key: const ValueKey('pf-terms-currency')),
          ],
          action: ledger.canRecord
              ? TextButton(
                  key: const ValueKey('pf-edit-terms'),
                  onPressed: () async {
                    final saved = await showInfoSheet<bool>(context, (_) => _TermsSheet(ledger: ledger));
                    if (saved == true) refresh();
                  },
                  child: Text(l10n.pfEdit),
                )
              : null,
        ),
        section(
          '${l10n.pfInstalments} (${l10n.pfInstalmentsCount(ledger.instalments.length)})',
          action: ledger.canRecord
              ? TextButton(
                  key: const ValueKey('pf-add-instalments'),
                  onPressed: () async {
                    final saved = await showInfoSheet<bool>(context, (_) => _NewInstalmentsSheet(ledger: ledger, children: _kids));
                    if (saved == true) refresh();
                  },
                  child: Text(l10n.pfAddInstalments),
                )
              : null,
          [
            for (final i in ledger.instalments)
              tile(
                key: ValueKey('pf-instalment-${i.id}'),
                title: i.label,
                badge: _statusText(l10n, i.status),
                subtitle: [l10n.pfDueOn(dayLabel(context, i.dueDate)), ?i.childName, ?i.voidReason].join(' · '),
                amount: formatMoney(i.amountMinor, i.currency, locale),
                trailing: ledger.canRecord && i.status != 'voided'
                    ? PopupMenuButton<String>(
                        key: ValueKey('pf-instalment-menu-${i.id}'),
                        onSelected: (v) async {
                          final saved = await showInstalmentAction(context, ref, ledger, i, v);
                          if (saved == true) refresh();
                        },
                        itemBuilder: (_) => [
                          if (i.isOpen) PopupMenuItem(value: 'pay', key: ValueKey('pf-pay-${i.id}'), child: Text(l10n.pfRecordInstalment)),
                          if (i.isOpen) PopupMenuItem(value: 'link', key: ValueKey('pf-link-${i.id}'), child: Text(l10n.pfPaymentLink)),
                          PopupMenuItem(value: 'void', key: ValueKey('pf-void-${i.id}'), child: Text(l10n.pfVoid)),
                        ],
                      )
                    : null,
              ),
          ],
        ),
        section(
          l10n.pfRequests,
          [
            for (final r in ledger.requests)
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  tile(
                    key: ValueKey('pf-request-${r.id}'),
                    title: r.label,
                    badge: _statusText(l10n, r.status),
                    subtitle: r.childName,
                    amount: formatMoney(r.remainingMinor, r.currency, locale),
                    trailing: ledger.canRecord && r.status == 'open'
                        ? TextButton(
                            key: ValueKey('pf-cancel-request-${r.id}'),
                            onPressed: () async {
                              final saved = await showInfoSheet<bool>(
                                context,
                                (_) => _ReasonSheet(
                                  title: l10n.pfCancelRequest,
                                  confirm: l10n.pfConfirm,
                                  submit: (reason) => ref.read(familyLedgerRepositoryProvider).cancelRequest(ledger.familyId, r.id, reason),
                                ),
                              );
                              if (saved == true) refresh();
                            },
                            child: Text(l10n.pfCancelRequest),
                          )
                        : null,
                  ),
                  if (r.link != null && r.status == 'open') SelectableText(r.link!, key: ValueKey('pf-request-link-${r.id}'), textDirection: TextDirection.ltr),
                ],
              ),
          ],
          action: ledger.canRecord
              ? TextButton(key: const ValueKey('pf-request-payment'), onPressed: () => _pickPay(context, ref, record: false), child: Text(l10n.ciRequestPayment))
              : null,
        ),
        section(
          l10n.pfReceived,
          [
            for (final p in ledger.payments)
              tile(
                key: ValueKey('pf-payment-${p.id}'),
                title: '${_methodText(l10n, p.method)} · ${dayLabel(context, p.paidOn)}',
                badge: p.isVoided ? l10n.pfStatusVoided : null,
                subtitle: [?p.childName, ?p.reference, if (p.refundedMinor > 0) l10n.pfRefunded(formatMoney(p.refundedMinor, p.currency, locale))].join(' · '),
                amount: formatMoney(p.amountMinor, p.currency, locale),
                trailing: p.isVoided
                    ? null
                    : PopupMenuButton<String>(
                        key: ValueKey('pf-payment-menu-${p.id}'),
                        onSelected: (v) async {
                          final saved = await showInfoSheet<bool>(
                            context,
                            (_) => v == 'refund'
                                ? _RefundSheet(ledger: ledger, payment: p)
                                : _ReasonSheet(
                                    title: l10n.pfVoidPayment,
                                    confirm: l10n.pfVoid,
                                    submit: (reason) => ref.read(familyLedgerRepositoryProvider).voidPayment(ledger.familyId, p.id, reason),
                                  ),
                          );
                          if (saved == true) refresh();
                        },
                        itemBuilder: (_) => [
                          // A payment whose instalment is fully paid is corrected by voiding the instalment (the web's rule).
                          if (ledger.canRecord && !(p.instalmentId != null && fullyPaid.contains(p.instalmentId)))
                            PopupMenuItem(value: 'void', key: ValueKey('pf-void-payment-${p.id}'), child: Text(l10n.pfVoid)),
                          if (ledger.canVerify && p.refundableMinor > 0) PopupMenuItem(value: 'refund', key: ValueKey('pf-refund-${p.id}'), child: Text(l10n.pfRefund)),
                        ],
                      ),
              ),
          ],
        ),
        section(l10n.pfInvoices, [
          for (final i in ledger.invoices)
            tile(
              key: ValueKey('pf-invoice-${i.id}'),
              title: '${i.number} ${i.label}',
              badge: _statusText(l10n, i.status),
              amount: formatMoney(i.amountMinor, i.currency, locale),
              trailing: TextButton(
                key: ValueKey('pf-invoice-download-${i.id}'),
                onPressed: () => saveFamilyFile(context, ref, () => ref.read(familyLedgerRepositoryProvider).invoiceBytes(i.id), 'invoice-${i.number.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '_')}.pdf', 'application/pdf'),
                child: Text(l10n.pfDownload),
              ),
            ),
        ]),
        section(l10n.pfReceipts, [
          for (final r in ledger.receipts)
            tile(
              key: ValueKey('pf-receipt-${r.id}'),
              title: r.label,
              badge: _statusText(l10n, r.status),
              subtitle: dayLabel(context, r.transferredOn),
              amount: formatMoney(r.amountMinor, r.currency, locale),
              trailing: r.fileUrl == null
                  ? null
                  : TextButton(
                      key: ValueKey('pf-receipt-file-${r.id}'),
                      onPressed: () => saveFamilyFile(context, ref, () => ref.read(familyLedgerRepositoryProvider).fileBytes(r.fileUrl!), 'receipt-${r.id}.${_extensionOf(r.mimeType)}', r.mimeType ?? 'application/octet-stream'),
                      child: Text(l10n.pfOpenFile),
                    ),
            ),
        ], action: ledger.canRecord && ledger.receipts.any((r) => r.status == 'pending')
            // The web sends receipt review to its Payments page; here that is the app's own Payments area.
            ? TextButton(key: const ValueKey('pf-review-receipts'), onPressed: () => context.push(Routes.manage('payments')), child: Text(l10n.pfReviewReceipts))
            : null),
      ],
    );
  }
}

/// A sheet frame: a title, the body, the server's refusal, and one confirm button.
class _Frame extends StatelessWidget {
  const _Frame({required this.title, required this.children, required this.confirm, required this.busy, required this.onConfirm, this.error, this.confirmKey});

  final String title;
  final List<Widget> children;
  final String confirm;
  final bool busy;
  final VoidCallback onConfirm;
  final String? error;
  final Key? confirmKey;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        padding: const EdgeInsets.all(Spacing.spacing4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(title, style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: Spacing.spacing3),
            ...children,
            if (error != null) ...[
              const SizedBox(height: Spacing.spacing2),
              Text(error!, key: const ValueKey('pf-sheet-error'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ],
            const SizedBox(height: Spacing.spacing3),
            FilledButton(key: confirmKey ?? const ValueKey('pf-sheet-confirm'), onPressed: busy ? null : onConfirm, child: Text(confirm)),
          ],
        ),
      );
}

/// Anything the server answers with the family's billing; the sheet closes with true on success.
mixin _Submits<T extends StatefulWidget> on State<T> {
  bool busy = false;
  String? error;

  Future<void> run(Future<Object?> Function() action) async {
    final l10n = L10n.of(context);
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          busy = false;
          error = refusalText(e, l10n);
        });
      }
    }
  }
}

/// Void an instalment or a payment, or cancel a request: a reason, then the server decides.
class _ReasonSheet extends StatefulWidget {
  const _ReasonSheet({required this.title, required this.confirm, required this.submit});

  final String title;
  final String confirm;
  final Future<Object?> Function(String reason) submit;

  @override
  State<_ReasonSheet> createState() => _ReasonSheetState();
}

class _ReasonSheetState extends State<_ReasonSheet> with _Submits<_ReasonSheet> {
  final _reason = TextEditingController();
  bool _missing = false;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _Frame(
      title: widget.title,
      confirm: widget.confirm,
      busy: busy,
      error: error ?? (_missing ? l10n.pfReasonRequired : null),
      onConfirm: () {
        if (_reason.text.trim().isEmpty) return setState(() => _missing = true);
        setState(() => _missing = false);
        run(() => widget.submit(_reason.text));
      },
      children: [TextField(key: const ValueKey('pf-reason-field'), controller: _reason, maxLength: 500, minLines: 2, maxLines: 4, decoration: InputDecoration(labelText: l10n.pfReason))],
    );
  }
}

class _RefundSheet extends ConsumerStatefulWidget {
  const _RefundSheet({required this.ledger, required this.payment});

  final FamilyLedger ledger;
  final LedgerPayment payment;

  @override
  ConsumerState<_RefundSheet> createState() => _RefundSheetState();
}

class _RefundSheetState extends ConsumerState<_RefundSheet> with _Submits<_RefundSheet> {
  late final _amount = TextEditingController(text: plainAmount(widget.payment.refundableMinor, widget.payment.currency));
  final _reason = TextEditingController();
  // One key for this form, resent on every retry of it (ADMIN-001).
  final _refundId = const Uuid().v4();
  String? _problem;

  @override
  void dispose() {
    _amount.dispose();
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final p = widget.payment;
    return _Frame(
      title: '${l10n.pfRefund} ${formatMoney(p.amountMinor, p.currency, Localizations.localeOf(context).toLanguageTag())}',
      confirm: l10n.pfRefund,
      confirmKey: const ValueKey('pf-refund-confirm'),
      busy: busy,
      error: error ?? _problem,
      onConfirm: () {
        final minor = parseAmountMinor(_amount.text, p.currency);
        if (minor == null) return setState(() => _problem = l10n.pfInvalidAmount);
        if (minor > p.refundableMinor) return setState(() => _problem = l10n.pfRefundTooMuch);
        if (_reason.text.trim().isEmpty) return setState(() => _problem = l10n.pfReasonRequired);
        setState(() => _problem = null);
        run(() => ref.read(familyLedgerRepositoryProvider).refund(widget.ledger.familyId, p.id, amountMinor: minor, reason: _reason.text, refundId: _refundId));
      },
      children: [
        TextField(key: const ValueKey('pf-refund-amount'), controller: _amount, keyboardType: const TextInputType.numberWithOptions(decimal: true), textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfRefundAmount)),
        const SizedBox(height: Spacing.spacing2),
        TextField(key: const ValueKey('pf-reason-field'), controller: _reason, maxLength: 500, minLines: 2, maxLines: 4, decoration: InputDecoration(labelText: l10n.pfReason)),
      ],
    );
  }
}

class _LinkSheet extends ConsumerStatefulWidget {
  const _LinkSheet({required this.ledger, required this.instalment});

  final FamilyLedger ledger;
  final LedgerInstalment instalment;

  @override
  ConsumerState<_LinkSheet> createState() => _LinkSheetState();
}

class _LinkSheetState extends ConsumerState<_LinkSheet> with _Submits<_LinkSheet> {
  final _days = TextEditingController(text: '14');
  String? _problem;
  String? _link;

  @override
  void dispose() {
    _days.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final i = widget.instalment;
    // The instalment's own open request already has a link: show it, as the web does.
    final existing = i.requestId == null ? null : widget.ledger.requests.where((r) => r.id == i.requestId && r.status == 'open').firstOrNull;
    final shown = _link ?? existing?.link;
    if (shown != null) {
      return _Frame(
        title: l10n.pfPaymentLink,
        confirm: l10n.pfDone,
        busy: false,
        onConfirm: () => Navigator.of(context).pop(_link != null),
        children: [SelectableText(shown, key: const ValueKey('pf-link-text'), textDirection: TextDirection.ltr)],
      );
    }
    return _Frame(
      title: '${l10n.pfPaymentLink}: ${i.label}',
      confirm: l10n.pfCreateLink,
      confirmKey: const ValueKey('pf-link-create'),
      busy: busy,
      error: error ?? _problem,
      onConfirm: () async {
        final days = int.tryParse(_days.text.trim());
        if (days == null || days < 1 || days > 90) return setState(() => _problem = l10n.pfInvalidDays);
        setState(() {
          _problem = null;
          busy = true;
          error = null;
        });
        try {
          final made = await ref.read(familyLedgerRepositoryProvider).instalmentLink(widget.ledger.familyId, instalmentId: i.id, label: i.label, expiresInDays: days);
          if (mounted) {
            setState(() {
              busy = false;
              _link = made?.link ?? '';
            });
          }
        } catch (e) {
          if (mounted) {
            setState(() {
              busy = false;
              error = refusalText(e, l10n);
            });
          }
        }
      },
      children: [TextField(key: const ValueKey('pf-link-days'), controller: _days, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfExpiresDays))],
    );
  }
}

class _InstalmentPaySheet extends ConsumerStatefulWidget {
  const _InstalmentPaySheet({required this.ledger, required this.instalment});

  final FamilyLedger ledger;
  final LedgerInstalment instalment;

  @override
  ConsumerState<_InstalmentPaySheet> createState() => _InstalmentPaySheetState();
}

class _InstalmentPaySheetState extends ConsumerState<_InstalmentPaySheet> with _Submits<_InstalmentPaySheet> {
  final _reference = TextEditingController();
  final _paymentId = const Uuid().v4();
  String _method = 'bank_transfer';
  DateTime _paidOn = DateTime.now();

  @override
  void dispose() {
    _reference.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final i = widget.instalment;
    return _Frame(
      title: '${l10n.pfRecordInstalment}: ${i.label}',
      confirm: l10n.pfRecordInstalment,
      confirmKey: const ValueKey('pf-pay-confirm'),
      busy: busy,
      error: error,
      onConfirm: () => run(() => ref.read(familyLedgerRepositoryProvider).recordInstalment(
            widget.ledger.familyId,
            i.id,
            paidOn: calendarDay(_paidOn),
            method: _method,
            paymentId: _paymentId,
            reference: _reference.text,
          )),
      children: [
        Text(l10n.pfInstalmentMethod),
        const SizedBox(height: Spacing.spacing1),
        SegmentedButton<String>(
          segments: [
            ButtonSegment(value: 'bank_transfer', label: Text(l10n.ciMethodBank)),
            ButtonSegment(value: 'invoice', label: Text(l10n.ciMethodInvoice)),
          ],
          selected: {_method},
          onSelectionChanged: (s) => setState(() => _method = s.first),
        ),
        const SizedBox(height: Spacing.spacing2),
        OutlinedButton(
          key: const ValueKey('pf-pay-date'),
          onPressed: () async {
            final d = await showDatePicker(context: context, initialDate: _paidOn, firstDate: DateTime(2020), lastDate: DateTime.now());
            if (d != null) setState(() => _paidOn = d);
          },
          child: Text('${l10n.pfPaidOn}: ${calendarDay(_paidOn)}'),
        ),
        const SizedBox(height: Spacing.spacing2),
        TextField(key: const ValueKey('pf-pay-reference'), controller: _reference, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfReference)),
      ],
    );
  }
}

/// Edit the family's payment terms (plan, usual method, currency). Only the changed fields are sent, with the
/// `settingsVersion` they were read at; the server refuses a stale one in its own words.
class _TermsSheet extends ConsumerStatefulWidget {
  const _TermsSheet({required this.ledger});

  final FamilyLedger ledger;

  @override
  ConsumerState<_TermsSheet> createState() => _TermsSheetState();
}

class _TermsSheetState extends ConsumerState<_TermsSheet> with _Submits<_TermsSheet> {
  late int? _plan = widget.ledger.planMonths;
  late String? _method = widget.ledger.paymentMethod;
  late String? _currency = widget.ledger.currency;


  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final ledger = widget.ledger;
    Widget field(Key key, String label, String value, VoidCallback onTap) => Padding(
          padding: const EdgeInsets.only(bottom: Spacing.spacing2),
          child: OutlinedButton(key: key, onPressed: onTap, child: Align(alignment: AlignmentDirectional.centerStart, child: Text('$label: $value'))),
        );
    return _Frame(
      title: l10n.pfEditTerms,
      confirm: l10n.pfSave,
      confirmKey: const ValueKey('pf-terms-save'),
      busy: busy,
      error: error,
      onConfirm: () {
        final planChanged = _plan != ledger.planMonths;
        final methodChanged = _method != ledger.paymentMethod;
        final currencyChanged = _currency != ledger.currency;
        if (!planChanged && !methodChanged && !currencyChanged) return Navigator.of(context).pop(false);
        run(() => ref.read(familyLedgerRepositoryProvider).updateTerms(
              ledger.familyId,
              version: ledger.settingsVersion,
              setPlan: planChanged,
              planMonths: _plan,
              setMethod: methodChanged,
              method: _method,
              setCurrency: currencyChanged,
              currency: _currency,
            ));
      },
      children: [
        field(const ValueKey('pf-terms-plan-pick'), l10n.pfPlan, _plan == null ? l10n.pfNone : l10n.ciPlanMonths(_plan!), () async {
          final v = await showSearchablePicker<int?>(context, title: l10n.pfPlan, selected: _plan, options: [
            PickerOption(value: null, label: l10n.pfNone),
            for (final n in const [1, 3, 6, 12]) PickerOption(value: n, label: l10n.ciPlanMonths(n)),
          ]);
          if (v != null) setState(() => _plan = v.value);
        }),
        field(const ValueKey('pf-terms-method-pick'), l10n.pfMethod, _methodText(l10n, _method), () async {
          final v = await showSearchablePicker<String?>(context, title: l10n.pfMethod, selected: _method, options: [
            PickerOption(value: null, label: l10n.pfNone),
            PickerOption(value: 'invoice', label: l10n.ciMethodInvoice),
            PickerOption(value: 'bank_transfer', label: l10n.ciMethodBank),
          ]);
          if (v != null && mounted) setState(() => _method = v.value);
        }),
        field(const ValueKey('pf-terms-currency-pick'), l10n.pfCurrency, _currency ?? l10n.pfNone, () async {
          final v = await showSearchablePicker<String?>(context, title: l10n.pfCurrency, selected: _currency, options: [
            PickerOption(value: null, label: l10n.pfNone),
            for (final c in currencyChoices(ledger.currency)) PickerOption(value: c, label: c),
          ]);
          if (v != null && mounted) setState(() => _currency = v.value);
        }),
      ],
    );
  }
}

/// Add instalments (`POST /families/:id/instalments`): equal, or a custom schedule of up to 24 rows; for the whole
/// family or one child (whose package lessons it may carry). The web's payload, the server's refusal shown.
class _NewInstalmentsSheet extends ConsumerStatefulWidget {
  const _NewInstalmentsSheet({required this.ledger, required this.children});

  final FamilyLedger ledger;
  final List<InfoChild> children;

  @override
  ConsumerState<_NewInstalmentsSheet> createState() => _NewInstalmentsSheetState();
}

class _Row {
  _Row(this.due) : amount = TextEditingController();
  final TextEditingController amount;
  DateTime due;
}

class _NewInstalmentsSheetState extends ConsumerState<_NewInstalmentsSheet> with _Submits<_NewInstalmentsSheet> {
  bool _custom = false;
  final _label = TextEditingController();
  final _amount = TextEditingController();
  final _lessons = TextEditingController();
  late String _currency = widget.ledger.currency ?? 'AED';
  late DateTime _first = DateTime.tryParse(widget.ledger.money.today ?? '') ?? DateTime.now();
  int _count = 1;
  int _every = 1;
  String? _learnerId;
  int? _plan;
  late final List<_Row> _rows = [_Row(_first)];
  String? _problem;

  @override
  void dispose() {
    _label.dispose();
    _amount.dispose();
    _lessons.dispose();
    for (final r in _rows) {
      r.amount.dispose();
    }
    super.dispose();
  }

  Future<DateTime?> _day(DateTime initial) => showDatePicker(context: context, initialDate: initial, firstDate: DateTime(2020), lastDate: DateTime(2100));

  int get _rowsTotal => _rows.fold(0, (sum, r) => sum + (parseAmountMinor(r.amount.text, _currency) ?? 0));

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    Widget pick<T>(Key key, String label, String value, String title, List<PickerOption<T>> options, T? selected, void Function(T) onPicked) => Padding(
          padding: const EdgeInsets.only(bottom: Spacing.spacing2),
          child: OutlinedButton(
            key: key,
            onPressed: () async {
              final v = await showSearchablePicker<T>(context, title: title, options: options, selected: selected);
              if (v != null && mounted) setState(() => onPicked(v.value));
            },
            child: Align(alignment: AlignmentDirectional.centerStart, child: Text('$label: $value')),
          ),
        );
    return _Frame(
      title: l10n.pfAddInstalments,
      confirm: l10n.pfCreate,
      confirmKey: const ValueKey('pf-new-confirm'),
      busy: busy,
      error: error ?? _problem,
      onConfirm: () {
        final lessons = _lessons.text.trim().isEmpty ? null : int.tryParse(_lessons.text.trim());
        if (_label.text.trim().isEmpty) return setState(() => _problem = l10n.pfRequired);
        if (_lessons.text.trim().isNotEmpty && (lessons == null || lessons < 1 || lessons > 1000)) return setState(() => _problem = l10n.pfInvalidLessons);
        final withLessons = _learnerId != null ? lessons : null;
        final repo = ref.read(familyLedgerRepositoryProvider);
        if (!_custom) {
          final minor = parseAmountMinor(_amount.text, _currency);
          if (minor == null) return setState(() => _problem = l10n.pfInvalidAmount);
          setState(() => _problem = null);
          run(() => repo.createEqual(widget.ledger.familyId,
              label: _label.text, amountMinor: minor, currency: _currency, firstDueDate: calendarDay(_first), count: _count, everyMonths: _every, learnerId: _learnerId, lessonsIncluded: withLessons, lessonPlanMonths: _plan));
        } else {
          final rows = <NewInstalmentRow>[];
          for (final r in _rows) {
            final minor = parseAmountMinor(r.amount.text, _currency);
            if (minor == null) return setState(() => _problem = l10n.pfInvalidAmount);
            rows.add(NewInstalmentRow(amountMinor: minor, dueDate: calendarDay(r.due)));
          }
          setState(() => _problem = null);
          run(() => repo.createCustom(widget.ledger.familyId, label: _label.text, currency: _currency, rows: rows, learnerId: _learnerId, lessonsIncluded: withLessons, lessonPlanMonths: _plan));
        }
      },
      children: [
        SegmentedButton<bool>(
          key: const ValueKey('pf-new-mode'),
          segments: [ButtonSegment(value: false, label: Text(l10n.pfEqualMode)), ButtonSegment(value: true, label: Text(l10n.pfCustomMode))],
          selected: {_custom},
          onSelectionChanged: (s) => setState(() => _custom = s.first),
        ),
        const SizedBox(height: Spacing.spacing2),
        TextField(key: const ValueKey('pf-new-label'), controller: _label, maxLength: 100, decoration: InputDecoration(labelText: l10n.pfLabel)),
        if (!_custom) ...[
          TextField(key: const ValueKey('pf-new-amount'), controller: _amount, keyboardType: const TextInputType.numberWithOptions(decimal: true), textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfAmountEach)),
          const SizedBox(height: Spacing.spacing2),
        ],
        pick<String>(const ValueKey('pf-new-currency'), l10n.pfCurrency, _currency, l10n.pfCurrency, [for (final c in currencyChoices(widget.ledger.currency)) PickerOption(value: c, label: c)], _currency, (v) => _currency = v),
        if (!_custom) ...[
          OutlinedButton(
            key: const ValueKey('pf-new-first'),
            onPressed: () async {
              final d = await _day(_first);
              if (d != null) setState(() => _first = d);
            },
            child: Text('${l10n.pfFirstDue}: ${calendarDay(_first)}'),
          ),
          const SizedBox(height: Spacing.spacing2),
          pick<int>(const ValueKey('pf-new-count'), l10n.pfCountN, '$_count', l10n.pfCountN, [for (var n = 1; n <= 24; n++) PickerOption(value: n, label: '$n')], _count, (v) => _count = v),
          if (_count != 1) pick<int>(const ValueKey('pf-new-every'), l10n.pfEveryMonths, '$_every', l10n.pfEveryMonths, [for (final n in const [1, 2, 3, 6, 12]) PickerOption(value: n, label: '$n')], _every, (v) => _every = v),
        ] else ...[
          for (var i = 0; i < _rows.length; i++)
            Row(
              key: ValueKey('pf-new-row-$i'),
              children: [
                Expanded(child: TextField(key: ValueKey('pf-new-row-amount-$i'), controller: _rows[i].amount, onChanged: (_) => setState(() {}), keyboardType: const TextInputType.numberWithOptions(decimal: true), textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfRowAmount(i + 1)))),
                const SizedBox(width: Spacing.spacing2),
                TextButton(
                  key: ValueKey('pf-new-row-due-$i'),
                  onPressed: () async {
                    final d = await _day(_rows[i].due);
                    if (d != null) setState(() => _rows[i].due = d);
                  },
                  child: Text('${l10n.pfRowDue(i + 1)}: ${calendarDay(_rows[i].due)}'),
                ),
                if (_rows.length > 1)
                  IconButton(key: ValueKey('pf-new-row-remove-$i'), tooltip: l10n.pfRemoveRow, icon: const Icon(Icons.close), onPressed: () => setState(() => _rows.removeAt(i).amount.dispose())),
              ],
            ),
          Row(children: [
            TextButton(key: const ValueKey('pf-new-add-row'), onPressed: _rows.length >= 24 ? null : () => setState(() => _rows.add(_Row(_rows.last.due))), child: Text(l10n.pfAddRow)),
            Expanded(child: Text(l10n.pfScheduleTotal(formatMoney(_rowsTotal, _currency, locale)), key: const ValueKey('pf-new-total'))),
          ]),
        ],
        if (widget.children.isNotEmpty)
          pick<String?>(
            const ValueKey('pf-new-child'),
            l10n.pfChild,
            widget.children.where((c) => c.id == _learnerId).firstOrNull?.name ?? l10n.pfWholeFamily,
            l10n.pfChild,
            [PickerOption(value: null, label: l10n.pfWholeFamily), for (final c in widget.children) PickerOption(value: c.id, label: c.name)],
            _learnerId,
            (v) => _learnerId = v,
          ),
        if (_learnerId != null) ...[
          TextField(key: const ValueKey('pf-new-lessons'), controller: _lessons, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfLessonsIncluded)),
          const SizedBox(height: Spacing.spacing2),
          pick<int?>(const ValueKey('pf-new-plan'), l10n.pfLessonsPlan, _plan == null ? l10n.pfNone : l10n.ciPlanMonths(_plan!), l10n.pfLessonsPlan,
              [PickerOption(value: null, label: l10n.pfNone), for (final n in const [1, 3, 6, 12]) PickerOption(value: n, label: l10n.ciPlanMonths(n))], _plan, (v) => _plan = v),
        ],
      ],
    );
  }
}
