import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../chat_info/presentation/info_common.dart';
import '../application/payroll_providers.dart';
import '../data/payroll_repository.dart';
import '../domain/payroll_models.dart';
import 'payroll_format.dart';
import 'payroll_widgets.dart';

/// السلف of one person, as a bottom sheet over the payslip. The server decides who enters (`canInput`), who deletes
/// (`canDelete`) and who changes an installment (`canSetInstallment`); it converts to EGP and works out the balance.
Future<void> showPayrollAdvances(BuildContext context, {required PayeeKind kind, required String id, required String name, required Future<void> Function() onChanged}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (_) => _AdvancesSheet(kind: kind, id: id, name: name, onChanged: onChanged),
  );
}

class _AdvancesSheet extends ConsumerStatefulWidget {
  const _AdvancesSheet({required this.kind, required this.id, required this.name, required this.onChanged});
  final PayeeKind kind;
  final String id;
  final String name;
  final Future<void> Function() onChanged;

  @override
  ConsumerState<_AdvancesSheet> createState() => _AdvancesSheetState();
}

class _AdvancesSheetState extends ConsumerState<_AdvancesSheet> {
  AdvanceList? _latest;
  bool _busy = false;
  String? _refusal;

  Future<void> _write(Future<AdvanceList> Function(PayrollRepository r) action) async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _refusal = null;
    });
    try {
      final next = await action(ref.read(payrollRepositoryProvider));
      if (mounted) setState(() => _latest = next);
      await widget.onChanged();
    } catch (e) {
      if (mounted) setState(() => _refusal = refusalText(e, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    final theme = Theme.of(context);
    final read = ref.watch(payrollAdvancesProvider((kind: widget.kind, id: widget.id)));
    final data = _latest ?? read.value;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: data == null
          ? SizedBox(
              height: 220,
              child: read.when(
                loading: () => const JawwidLoadingView(),
                error: (e, _) => Center(child: Padding(padding: const EdgeInsets.all(Spacing.spacing5), child: Text(refusalText(e, l10n), key: const ValueKey('pr-refusal'), textAlign: TextAlign.center))),
                data: (_) => const SizedBox.shrink(),
              ),
            )
          : ListView(
              shrinkWrap: true,
              padding: const EdgeInsets.all(Spacing.pagePadding),
              children: [
                Text('${l10n.prAdvTitle} · ${widget.name}', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: Spacing.spacing2),
                Text(l10n.prAdvHint, style: theme.textTheme.bodySmall),
                if (data.needsSalary) PayNote(text: l10n.prAdvNeedsSalary),
                const SizedBox(height: Spacing.spacing3),
                if (data.canInput)
                  FilledButton(
                    key: const ValueKey('pr-adv-add'),
                    onPressed: _busy ? null : () => _add(context),
                    child: Text(l10n.prAdvAdd),
                  ),
                const SizedBox(height: Spacing.spacing3),
                if (data.advances.isEmpty) Padding(padding: const EdgeInsets.all(Spacing.spacing5), child: Text(l10n.prAdvEmpty, textAlign: TextAlign.center)),
                for (final a in data.advances)
                  Card(
                    key: ValueKey('pr-adv-${a.id}'),
                    child: Padding(
                      padding: const EdgeInsets.all(Spacing.spacing4),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(l10n.prAdvanceSummary(payMoney(a.amountMinor, a.currency, locale), payMoney(a.takenMinor, a.currency, locale), payMoney(a.remainingMinor, a.currency, locale)), style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
                          if (a.remainingMinor == 0) Text(l10n.prAdvPaidOff),
                          Text(l10n.prAdvInstallmentLine(payMoney(a.installmentMinor, a.currency, locale), a.startMonth), style: theme.textTheme.bodySmall),
                          if (a.note != null) Text(a.note!, style: theme.textTheme.bodySmall),
                          for (final n in a.installments) Text(l10n.prAdvTakenIn(n.month, payMoney(n.amountMinor, a.currency, locale)), style: theme.textTheme.bodySmall),
                          Wrap(
                            spacing: Spacing.spacing3,
                            children: [
                              if (data.canSetInstallment && a.remainingMinor > 0)
                                TextButton(key: ValueKey('pr-adv-inst-${a.id}'), onPressed: _busy ? null : () => _changeInstallment(context, a), child: Text(l10n.prAdvChangeInstallment)),
                              if (data.canInput && a.canDelete)
                                TextButton(
                                  key: ValueKey('pr-adv-del-${a.id}'),
                                  style: TextButton.styleFrom(foregroundColor: theme.colorScheme.error),
                                  onPressed: _busy ? null : () => _write((r) => r.removeAdvance(a.id)),
                                  child: Text(l10n.prAdvDelete),
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                if (data.advances.isNotEmpty) PayRow(label: l10n.prAdvTotal, value: payMoney(data.remainingMinor, 'EGP', locale), strong: true),
                if (_busy) const LinearProgressIndicator(),
                RefusalLine(text: _refusal),
              ],
            ),
    );
  }

  Future<void> _add(BuildContext context) async {
    final input = await showDialog<_AdvanceInput>(context: context, builder: (_) => _AddAdvanceDialog(initialMonth: monthKeyOf(DateTime.now())));
    if (input == null) return;
    await _write((r) => r.addAdvance(widget.kind, widget.id, amount: input.amount, currency: input.currency, installment: input.installment, startMonth: input.startMonth, note: input.note));
  }

  Future<void> _changeInstallment(BuildContext context, Advance a) async {
    final value = await showDialog<String>(context: context, builder: (_) => _InstallmentDialog(current: plainMinor(a.installmentMinor)));
    if (value == null) return;
    await _write((r) => r.setInstallment(a.id, value));
  }
}

String plainMinor(int minor) {
  final s = minor.abs().toString().padLeft(3, '0');
  final v = '${s.substring(0, s.length - 2)}.${s.substring(s.length - 2)}';
  return v.endsWith('.00') ? v.substring(0, v.length - 3) : v;
}

class _AdvanceInput {
  const _AdvanceInput({required this.amount, required this.currency, required this.installment, required this.startMonth, this.note});
  final String amount;
  final String currency;
  final String installment;
  final String startMonth;
  final String? note;
}

class _AddAdvanceDialog extends StatefulWidget {
  const _AddAdvanceDialog({required this.initialMonth});
  final String initialMonth;

  @override
  State<_AddAdvanceDialog> createState() => _AddAdvanceDialogState();
}

class _AddAdvanceDialogState extends State<_AddAdvanceDialog> {
  final _amount = TextEditingController();
  final _installment = TextEditingController();
  final _note = TextEditingController();
  late final _month = TextEditingController(text: widget.initialMonth);
  String _currency = 'EGP';

  @override
  void dispose() {
    _amount.dispose();
    _installment.dispose();
    _note.dispose();
    _month.dispose();
    super.dispose();
  }

  bool get _ok => apiAmount(_amount.text) != null && apiAmount(_installment.text) != null && isMonthKey(_month.text.trim());

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    Widget field(Key k, TextEditingController c, String label, {bool number = true, String? helper, int? max}) => Padding(
      padding: const EdgeInsetsDirectional.only(bottom: Spacing.spacing3),
      child: TextField(
        key: k,
        controller: c,
        maxLength: max,
        keyboardType: number ? const TextInputType.numberWithOptions(decimal: true) : TextInputType.text,
        textDirection: number ? TextDirection.ltr : null,
        decoration: InputDecoration(labelText: label, helperText: helper),
        onChanged: (_) => setState(() {}),
      ),
    );
    return AlertDialog(
      title: Text(l10n.prAdvAdd),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l10n.prCurrency, style: Theme.of(context).textTheme.labelMedium),
            const SizedBox(height: Spacing.spacing2),
            SegmentedButton<String>(
              showSelectedIcon: false,
              segments: const [ButtonSegment(value: 'EGP', label: Text('EGP')), ButtonSegment(value: 'USD', label: Text('USD')), ButtonSegment(value: 'AED', label: Text('AED'))],
              selected: {_currency},
              onSelectionChanged: (s) => setState(() => _currency = s.first),
            ),
            const SizedBox(height: Spacing.spacing3),
            field(const ValueKey('pr-adv-amount'), _amount, l10n.prAdvAmount, helper: _amount.text.isEmpty || apiAmount(_amount.text) != null ? null : l10n.prAmountBad),
            field(const ValueKey('pr-adv-installment'), _installment, l10n.prAdvInstallmentEgp, helper: _installment.text.isEmpty || apiAmount(_installment.text) != null ? l10n.prAdvAmountHint : l10n.prAmountBad),
            field(const ValueKey('pr-adv-month'), _month, l10n.prAdvStartMonth, number: false, helper: isMonthKey(_month.text.trim()) ? null : l10n.prAdvMonthBad),
            field(const ValueKey('pr-adv-note'), _note, l10n.prAdvNote, number: false, max: 200),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l10n.cancelAction)),
        FilledButton(
          key: const ValueKey('pr-adv-save'),
          onPressed: _ok
              ? () => Navigator.of(context).pop(_AdvanceInput(amount: apiAmount(_amount.text)!, currency: _currency, installment: apiAmount(_installment.text)!, startMonth: _month.text.trim(), note: _note.text.trim().isEmpty ? null : _note.text.trim()))
              : null,
          child: Text(l10n.prSave),
        ),
      ],
    );
  }
}

class _InstallmentDialog extends StatefulWidget {
  const _InstallmentDialog({required this.current});
  final String current;

  @override
  State<_InstallmentDialog> createState() => _InstallmentDialogState();
}

class _InstallmentDialogState extends State<_InstallmentDialog> {
  late final _c = TextEditingController(text: widget.current);

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final v = apiAmount(_c.text);
    return AlertDialog(
      title: Text(l10n.prAdvChangeInstallment),
      content: TextField(
        key: const ValueKey('pr-adv-inst-field'),
        controller: _c,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        textDirection: TextDirection.ltr,
        decoration: InputDecoration(labelText: l10n.prAdvInstallmentEgp, helperText: v == null ? l10n.prAmountBad : l10n.prAdvAmountHint),
        onChanged: (_) => setState(() {}),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l10n.cancelAction)),
        FilledButton(key: const ValueKey('pr-adv-inst-save'), onPressed: v == null ? null : () => Navigator.of(context).pop(v), child: Text(l10n.prSave)),
      ],
    );
  }
}
