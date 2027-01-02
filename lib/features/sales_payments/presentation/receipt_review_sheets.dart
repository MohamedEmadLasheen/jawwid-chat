import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/text_direction.dart';
import '../../billing/domain/money_format.dart';
import '../../chat_info/presentation/info_common.dart';
import '../application/payments_desk_providers.dart';
import '../data/family_ledger_repository.dart';
import '../data/payments_desk_repository.dart';
import 'parent_file_money.dart' show familyLedgerProvider, saveFamilyFile;

String receiptStatusText(L10n l10n, String status) => switch (status) {
      'approved' => l10n.pfStatusApproved,
      'rejected' => l10n.pfStatusRejected,
      _ => l10n.pfStatusPending,
    };

String _extensionOf(String? mime) => switch (mime) {
      'application/pdf' => 'pdf',
      'image/jpeg' => 'jpg',
      'image/png' => 'png',
      'image/webp' => 'webp',
      _ => 'bin',
    };

/// Opens one receipt for reading: what the parent says they sent, the facts, their note, the file, and (only when the
/// server's `canDecide` says so and the receipt still waits) Approve and Reject.
Future<void> showReceiptReview(BuildContext context, DeskReceipt receipt, {required bool canDecide}) =>
    showInfoSheet<void>(context, (_) => ReceiptReviewSheet(receipt: receipt, canDecide: canDecide && receipt.isPending));

class ReceiptReviewSheet extends ConsumerStatefulWidget {
  const ReceiptReviewSheet({super.key, required this.receipt, required this.canDecide});

  final DeskReceipt receipt;
  final bool canDecide;

  @override
  ConsumerState<ReceiptReviewSheet> createState() => _ReceiptReviewSheetState();
}

class _ReceiptReviewSheetState extends ConsumerState<ReceiptReviewSheet> {
  Future<Uint8List>? _image;

  @override
  void initState() {
    super.initState();
    final r = widget.receipt;
    if (r.isImage && r.fileUrl != null) {
      _image = ref.read(familyLedgerRepositoryProvider).fileBytes(r.fileUrl!);
    }
  }

  Future<void> _decide(bool approve) async {
    final messenger = ScaffoldMessenger.of(context);
    final l10n = L10n.of(context);
    final done = approve
        ? await showInfoSheet<bool>(context, (_) => ApproveReceiptSheet(receipt: widget.receipt))
        : await showInfoSheet<bool>(context, (_) => RejectReceiptSheet(receipt: widget.receipt));
    if (done != true || !mounted) return;
    Navigator.of(context).pop();
    messenger.showSnackBar(SnackBar(content: Text(approve ? l10n.pdApprovedDone : l10n.pdRejectedDone)));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final r = widget.receipt;
    Widget fact(String label, String value, {Key? key}) => Padding(
          key: key,
          padding: const EdgeInsets.symmetric(vertical: Spacing.spacing1),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorTextSecondary)),
              ContentText(value),
            ],
          ),
        );
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (r.familyName != null) ContentText(r.familyName!, style: theme.textTheme.titleMedium),
          const SizedBox(height: Spacing.spacing2),
          Text(l10n.pdAmountSent, style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorTextSecondary)),
          Directionality(
            textDirection: TextDirection.ltr,
            child: Text(formatMoney(r.amountMinor, r.currency, locale),
                key: const ValueKey('receipt-amount'), style: theme.textTheme.headlineSmall),
          ),
          Text(l10n.pdTransferredOn(dayLabel(context, r.transferredOn)), style: theme.textTheme.bodyMedium),
          const SizedBox(height: Spacing.spacing2),
          fact(l10n.pdForWhat, r.label),
          fact(l10n.pdUploadedAt,
              '${dayLabel(context, r.uploadedAt)}${r.uploadedBy == null ? '' : ' · ${l10n.pdUploadedBy(r.uploadedBy!)}'}'),
          if (!r.isPending && r.reviewedBy != null)
            fact(l10n.pfReceipts,
                l10n.pdReviewedBy(receiptStatusText(l10n, r.status), r.reviewedBy!),
                key: const ValueKey('receipt-reviewed')),
          if (r.rejectReason != null) fact(l10n.pdRejectReason, r.rejectReason!, key: const ValueKey('receipt-reject-reason')),
          if (r.note != null) fact(l10n.pdNote, r.note!, key: const ValueKey('receipt-note')),
          const SizedBox(height: Spacing.spacing2),
          if (_image != null)
            FutureBuilder<Uint8List>(
              future: _image,
              builder: (context, snap) {
                if (snap.connectionState != ConnectionState.done) {
                  return const Padding(padding: EdgeInsets.all(Spacing.spacing4), child: Center(child: CircularProgressIndicator()));
                }
                if (snap.hasError || snap.data == null) {
                  return Text(l10n.pdFileFailed, key: const ValueKey('receipt-image-failed'), style: TextStyle(color: theme.colorScheme.error));
                }
                return ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 320),
                  child: Image.memory(snap.data!, key: const ValueKey('receipt-image'), fit: BoxFit.contain,
                      errorBuilder: (_, _, _) => Text(l10n.pdFileFailed)),
                );
              },
            ),
          if (r.fileUrl != null)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton.icon(
                key: const ValueKey('receipt-open-file'),
                icon: const Icon(Icons.open_in_new, size: 18),
                label: Text(l10n.pdOpenFile),
                onPressed: () => saveFamilyFile(context, ref, () => ref.read(familyLedgerRepositoryProvider).fileBytes(r.fileUrl!),
                    'receipt-${r.id}.${_extensionOf(r.mimeType)}', r.mimeType ?? 'application/octet-stream'),
              ),
            ),
          if (r.familyId != null)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton.icon(
                key: const ValueKey('receipt-open-family'),
                icon: const Icon(Icons.family_restroom_outlined, size: 18),
                label: Text(l10n.pdOpenFamily),
                onPressed: () {
                  Navigator.of(context).pop();
                  context.push(Routes.salesFamilyBilling(r.familyId!), extra: r.familyName);
                },
              ),
            ),
          if (widget.canDecide) ...[
            const SizedBox(height: Spacing.spacing2),
            FilledButton(key: const ValueKey('receipt-approve'), onPressed: () => _decide(true), child: Text(l10n.pdApprove)),
            const SizedBox(height: Spacing.spacing2),
            OutlinedButton(key: const ValueKey('receipt-reject'), onPressed: () => _decide(false), child: Text(l10n.pdReject)),
          ],
        ],
      ),
    );
  }
}

/// Runs a decision: the server's refusal stays in the sheet in its own words; success closes the sheet with true and
/// refreshes what the decision moved (the queue and the family's money).
mixin _Decides<T extends ConsumerStatefulWidget> on ConsumerState<T> {
  bool busy = false;
  String? error;

  Future<void> decide(String? familyId, Future<void> Function() action) async {
    final l10n = L10n.of(context);
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
      ref.invalidate(deskReceiptsProvider);
      if (familyId != null) ref.invalidate(familyLedgerProvider(familyId));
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

class ApproveReceiptSheet extends ConsumerStatefulWidget {
  const ApproveReceiptSheet({super.key, required this.receipt});

  final DeskReceipt receipt;

  @override
  ConsumerState<ApproveReceiptSheet> createState() => _ApproveReceiptSheetState();
}

class _ApproveReceiptSheetState extends ConsumerState<ApproveReceiptSheet> with _Decides<ApproveReceiptSheet> {
  final _amount = TextEditingController();
  late DateTime _paidOn = parseDay(widget.receipt.transferredOn) ?? DateTime.now();
  String? _invalid;

  @override
  void dispose() {
    _amount.dispose();
    super.dispose();
  }

  Future<void> _pickDay() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _paidOn.isAfter(now) ? now : _paidOn,
      firstDate: DateTime(now.year - 2),
      lastDate: now,
    );
    if (picked != null) setState(() => _paidOn = picked);
  }

  String _iso(DateTime d) => '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  void _submit() {
    final r = widget.receipt;
    int? corrected;
    if (_amount.text.trim().isNotEmpty) {
      corrected = parseAmountMinor(_amount.text, r.currency);
      if (corrected == null) return setState(() => _invalid = L10n.of(context).pdInvalidAmount);
    }
    setState(() => _invalid = null);
    final day = _iso(_paidOn);
    decide(
      r.familyId,
      () => ref.read(paymentsDeskRepositoryProvider).approve(
            r.id,
            amountMinor: corrected != null && corrected != r.amountMinor ? corrected : null,
            paidOn: day != r.transferredOn ? day : null,
          ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final r = widget.receipt;
    final locale = Localizations.localeOf(context).toLanguageTag();
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          ContentText(l10n.pdApproveTitle(r.label), style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: Spacing.spacing2),
          Text(l10n.pdApproveHint),
          const SizedBox(height: Spacing.spacing3),
          TextField(
            key: const ValueKey('approve-amount'),
            controller: _amount,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            textDirection: TextDirection.ltr,
            decoration: InputDecoration(
              labelText: l10n.pdCorrectedAmount,
              hintText: formatMoney(r.amountMinor, r.currency, locale),
              errorText: _invalid,
            ),
          ),
          const SizedBox(height: Spacing.spacing2),
          OutlinedButton.icon(
            key: const ValueKey('approve-paid-on'),
            icon: const Icon(Icons.event_outlined),
            label: Text('${l10n.pdPaidOn}: ${dayLabel(context, _iso(_paidOn))}'),
            onPressed: busy ? null : _pickDay,
          ),
          if (error != null) ...[
            const SizedBox(height: Spacing.spacing2),
            Text(error!, key: const ValueKey('decision-error'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
          const SizedBox(height: Spacing.spacing3),
          FilledButton(key: const ValueKey('approve-confirm'), onPressed: busy ? null : _submit, child: Text(l10n.pdApprove)),
        ],
      ),
    );
  }
}

class RejectReceiptSheet extends ConsumerStatefulWidget {
  const RejectReceiptSheet({super.key, required this.receipt});

  final DeskReceipt receipt;

  @override
  ConsumerState<RejectReceiptSheet> createState() => _RejectReceiptSheetState();
}

class _RejectReceiptSheetState extends ConsumerState<RejectReceiptSheet> with _Decides<RejectReceiptSheet> {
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
    final r = widget.receipt;
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          ContentText(l10n.pdRejectTitle(r.label), style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: Spacing.spacing2),
          Text(l10n.pdRejectHint),
          const SizedBox(height: Spacing.spacing3),
          TextField(
            key: const ValueKey('reject-reason'),
            controller: _reason,
            maxLength: 500,
            minLines: 2,
            maxLines: 4,
            decoration: InputDecoration(labelText: l10n.pfReason, errorText: _missing ? l10n.pfReasonRequired : null),
          ),
          if (error != null)
            Text(error!, key: const ValueKey('decision-error'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
          const SizedBox(height: Spacing.spacing3),
          FilledButton(
            key: const ValueKey('reject-confirm'),
            onPressed: busy
                ? null
                : () {
                    if (_reason.text.trim().isEmpty) return setState(() => _missing = true);
                    setState(() => _missing = false);
                    decide(r.familyId, () => ref.read(paymentsDeskRepositoryProvider).reject(r.id, _reason.text));
                  },
            child: Text(l10n.pdReject),
          ),
        ],
      ),
    );
  }
}
