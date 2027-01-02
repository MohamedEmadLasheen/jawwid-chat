import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' show DateFormat;

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../chat_info/presentation/info_common.dart';
import '../application/payroll_providers.dart';
import '../data/payroll_repository.dart';
import '../domain/payroll_models.dart';
import 'payroll_advances_sheet.dart';
import 'payroll_format.dart';
import 'payroll_line_text.dart';
import 'payroll_widgets.dart';

/// قسيمة المرتب: every line with its arithmetic, the inputs while the server says `canInput`, then approve / paid /
/// return / take the approval back, each drawn only when the server said so on THIS slip (`canApprove`, `canMarkPaid`,
/// `canReturn`, `canUnapprove`). Sending the slip to the person as an image stays on the web.
class PayrollSlipScreen extends ConsumerStatefulWidget {
  const PayrollSlipScreen({super.key, required this.kind, required this.id, required this.month, this.dept});
  final PayeeKind kind;
  final String id;
  final String month;
  final PayDept? dept;

  @override
  ConsumerState<PayrollSlipScreen> createState() => _PayrollSlipScreenState();
}

class _PayrollSlipScreenState extends ConsumerState<PayrollSlipScreen> {
  /// The slip a write last answered; it replaces what the read gave.
  SlipView? _latest;
  bool _busy = false;
  String? _refusal;

  SlipKey get _key => (kind: widget.kind, id: widget.id, month: widget.month);

  Future<void> _write(Future<SlipView> Function(PayrollRepository repo) action) async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _refusal = null;
    });
    try {
      final next = await action(ref.read(payrollRepositoryProvider));
      if (mounted) setState(() => _latest = next);
      ref.invalidate(payrollDeptProvider);
    } catch (e) {
      if (mounted) setState(() => _refusal = refusalText(e, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final read = ref.watch(payrollSlipProvider(_key));
    final slip = _latest ?? read.value;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.prSlipTitle)),
      body: SafeArea(
        child: slip != null
            ? _Body(
                slip: slip,
                busy: _busy,
                refusal: _refusal,
                write: _write,
                onAdvancesChanged: () async => _write((r) => r.slip(widget.kind, widget.id, widget.month)),
              )
            : read.when(
                loading: () => const JawwidLoadingView(),
                error: (e, _) => JawwidEmptyView(
                  key: const ValueKey('pr-unavailable'),
                  icon: Icons.payments_outlined,
                  title: l10n.prTitleNotAvailable,
                  body: refusalText(e, l10n),
                  action: OutlinedButton(onPressed: () => ref.invalidate(payrollSlipProvider(_key)), child: Text(l10n.retryAction)),
                ),
                data: (_) => const SizedBox.shrink(),
              ),
      ),
    );
  }
}

class _Body extends ConsumerWidget {
  const _Body({required this.slip, required this.busy, required this.refusal, required this.write, required this.onAdvancesChanged});
  final SlipView slip;
  final bool busy;
  final String? refusal;
  final Future<void> Function(Future<SlipView> Function(PayrollRepository repo) action) write;
  final Future<void> Function() onAdvancesChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    final theme = Theme.of(context);
    final kind = slip.payeeKind;
    final id = slip.payeeId;
    final month = slip.month;
    String money(int m) => payMoney(m, slip.currency, locale);
    final rows = [for (final l in slip.lines) describeLine(l, slip.currency, l10n, locale)];
    final hl = slipHighlights(slip);
    final staff = kind == PayeeKind.staff;
    final teacher = kind == PayeeKind.teacher;
    String blocker(String b) => switch (b) {
      'no_base' => l10n.prNoBase,
      'no_rate' => l10n.prNoRate,
      'time_kind_missing' => l10n.prTimeMissing,
      _ => l10n.prNegativeNet,
    };
    String warning(SlipWarning w) => switch (w.code) {
      'lessons_without_report' => l10n.prWarnNoReport(w.count),
      'rate_not_set' => l10n.prWarnRateNotSet(w.count),
      _ => l10n.prWarnUnpriced(w.count),
    };
    final dateFmt = DateFormat.yMMMd(locale);
    String date(String iso) {
      final d = DateTime.tryParse(iso);
      return d == null ? iso : dateFmt.format(d.toLocal());
    }

    return ListView(
      padding: const EdgeInsets.all(Spacing.pagePadding),
      children: [
        Text(slip.payeeName, style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
        const SizedBox(height: Spacing.spacing2),
        Wrap(
          spacing: Spacing.spacing3,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            if (slip.dept != null) Text(deptLabel(slip.dept!, l10n), style: theme.textTheme.bodyMedium),
            Text(monthTitle(month, locale), style: theme.textTheme.bodyMedium),
            SlipStatusChip(status: slip.status),
          ],
        ),
        if (slip.approvedAt != null)
          Padding(
            padding: const EdgeInsetsDirectional.only(top: Spacing.spacing2),
            child: Text(
              [l10n.prApprovedOn(date(slip.approvedAt!)), if (slip.paidAt != null) l10n.prPaidOn(date(slip.paidAt!))].join(' · '),
              style: theme.textTheme.bodySmall,
            ),
          ),
        const SizedBox(height: Spacing.spacing4),
        for (final b in slip.blockers) PayNote(text: blocker(b), alert: true),
        for (final w in slip.warnings) PayNote(text: warning(w)),
        if (slip.returnNote != null)
          PayNote(keyValue: const ValueKey('pr-slip-return-note'), text: '${l10n.prReturnedBanner(slip.returnNote!.note)}\n${l10n.prReturnedHint}', bold: true),
        if (slip.stats != null) _Stats(stats: slip.stats!, currency: slip.currency, money: money),
        Text(l10n.prLines, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: Spacing.spacing2),
        Card(
          child: Column(
            key: const ValueKey('pr-lines'),
            children: [
              for (final r in rows)
                ListTile(
                  title: Text(r.label),
                  subtitle: r.calc == null ? null : Text(r.calc!),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text('${r.sign < 0 ? '−' : ''}${money(r.amountMinor)}', textDirection: TextDirection.ltr, style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: r.sign < 0 ? theme.colorScheme.error : null)),
                      if (r.removableId != null && slip.canInput)
                        IconButton(
                          tooltip: l10n.prRemoveLine(r.label),
                          icon: const Icon(Icons.close),
                          onPressed: busy ? null : () => write((repo) => repo.removeLine(r.removableId!)),
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
        if (hl.kpiMinor != null) PayRow(label: l10n.prKpiAdded, value: '+${money(hl.kpiMinor!)}'),
        if (hl.grantMinor != null) PayRow(label: l10n.prGrantAdded, value: '+${money(hl.grantMinor!)}'),
        const Divider(),
        PayRow(label: l10n.prEarnings, value: money(slip.earningsMinor)),
        PayRow(label: l10n.prDeductionsTotal, value: money(slip.deductionsMinor)),
        KeyedSubtree(key: const ValueKey('pr-net'), child: PayRow(label: l10n.prNetPay, value: money(slip.netMinor), strong: true)),
        if (slip.usdNetMinor != null && slip.currency != 'USD')
          Text(l10n.prUsdNet(payMoney(slip.usdNetMinor!, 'USD', locale), '${slip.usdRate ?? ''}'), style: theme.textTheme.bodySmall),
        if (slip.rate != null && staff)
          Padding(
            padding: const EdgeInsetsDirectional.only(top: Spacing.spacing2),
            child: Text(
              slip.rate!.frozen
                  ? l10n.prRateFrozen('${slip.rate!.egpPerUsd}')
                  : l10n.prRateLine('${slip.rate!.egpPerUsd}', slip.rate!.date == null ? '—' : date(slip.rate!.date!), switch (slip.rate!.source) { 'manual' => l10n.prSrcManual, 'fixed' => l10n.prSrcFixed, _ => l10n.prSrcAuto }),
              style: theme.textTheme.bodySmall,
            ),
          ),
        if (slip.canInput && staff) ...[
          const SizedBox(height: Spacing.spacing5),
          Text(l10n.prCountsTitle, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: Spacing.spacing2),
          if (slip.items.isEmpty)
            Text(l10n.prCountsEmpty, style: theme.textTheme.bodySmall)
          else ...[
            Text(l10n.prCountsHint, style: theme.textTheme.bodySmall),
            for (final item in slip.items)
              _CountRow(key: ValueKey('pr-count-${item.id}'), item: item, busy: busy, money: payMoney(item.unitMinor, item.currency, locale), onSet: (n) => write((r) => r.setCount(kind, id, month, item.id, n))),
          ],
        ],
        if (slip.canInput && teacher) ...[
          const SizedBox(height: Spacing.spacing5),
          Text(l10n.prInputs, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          SwitchListTile(
            key: const ValueKey('pr-kpi-switch'),
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.prKpiHit),
            subtitle: Text(l10n.prKpiHint),
            value: slip.kpiHit,
            onChanged: busy ? null : (v) => write((r) => r.setKpi(kind, id, month, v)),
          ),
        ],
        if (slip.canInput && (staff || teacher)) ...[
          const SizedBox(height: Spacing.spacing3),
          Wrap(
            spacing: Spacing.spacing3,
            runSpacing: Spacing.spacing3,
            children: [
              if (staff)
                OutlinedButton(key: const ValueKey('pr-add-line'), onPressed: busy ? null : () => _addLine(context, ref, staff: true), child: Text(l10n.prAddLineStaff)),
              if (teacher) ...[
                OutlinedButton(key: const ValueKey('pr-add-bonus'), onPressed: busy ? null : () => _addLine(context, ref, staff: false, lineKind: 'bonus'), child: Text(l10n.prAddBonus)),
                OutlinedButton(key: const ValueKey('pr-add-deduction'), onPressed: busy ? null : () => _addLine(context, ref, staff: false, lineKind: 'deduction'), child: Text(l10n.prAddDeduction)),
              ],
            ],
          ),
        ],
        if ((staff || teacher) && (slip.canInput || slip.canApprove)) ...[
          const SizedBox(height: Spacing.spacing3),
          OutlinedButton.icon(
            key: const ValueKey('pr-advances'),
            icon: const Icon(Icons.account_balance_wallet_outlined),
            label: Text(l10n.prAdvTitle),
            onPressed: () => showPayrollAdvances(context, kind: kind, id: id, name: slip.payeeName, onChanged: onAdvancesChanged),
          ),
        ],
        if (slip.unapprovals.isNotEmpty) ...[
          const SizedBox(height: Spacing.spacing5),
          Text(l10n.prHistory, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          for (final u in slip.unapprovals) Padding(padding: const EdgeInsetsDirectional.only(top: Spacing.spacing2), child: Text('${l10n.prHistoryLine(u.byName ?? '—', u.reason)} · ${date(u.at)}')),
        ],
        if (slip.activity.isNotEmpty) ...[
          const SizedBox(height: Spacing.spacing5),
          Text(l10n.prActivityTitle, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          for (final a in slip.activity) Padding(padding: const EdgeInsetsDirectional.only(top: Spacing.spacing2), child: Text('${_activityText(a, l10n, locale)} · ${date(a.at)}', style: theme.textTheme.bodySmall)),
        ],
        const SizedBox(height: Spacing.spacing4),
        if (slip.status == SlipStatus.approved || slip.status == SlipStatus.paid) Text(l10n.prFrozen, style: theme.textTheme.bodySmall),
        if (slip.status == SlipStatus.submitted) Text(l10n.prSubmittedNote, style: theme.textTheme.bodySmall),
        if (kind != PayeeKind.former && (slip.status == SlipStatus.approved || slip.status == SlipStatus.paid)) Text(l10n.prSendWebHint, style: theme.textTheme.bodySmall),
        const SizedBox(height: Spacing.spacing4),
        Wrap(
          spacing: Spacing.spacing3,
          runSpacing: Spacing.spacing3,
          children: [
            if (slip.canApprove) FilledButton(key: const ValueKey('pr-approve'), onPressed: busy ? null : () => write((r) => r.approve(kind, id, month)), child: Text(l10n.prApprove)),
            if (slip.canMarkPaid) FilledButton(key: const ValueKey('pr-paid'), onPressed: busy ? null : () => write((r) => r.markPaid(kind, id, month)), child: Text(l10n.prMarkPaid)),
            if (slip.canReturn)
              OutlinedButton(
                key: const ValueKey('pr-return'),
                onPressed: busy
                    ? null
                    : () async {
                        final note = await askNote(context, title: l10n.prReturnSlipTitle, label: l10n.prReturnLabel, confirm: l10n.prReturnConfirm);
                        if (note != null) await write((r) => r.returnSlip(kind, id, month, note));
                      },
                child: Text(l10n.prReturnSlip),
              ),
            if (slip.canUnapprove)
              OutlinedButton(
                key: const ValueKey('pr-unapprove'),
                style: OutlinedButton.styleFrom(foregroundColor: theme.colorScheme.error),
                onPressed: busy
                    ? null
                    : () async {
                        final reason = await askNote(context, title: l10n.prUnapprove, label: l10n.prReason, confirm: l10n.prUnapprove, hint: l10n.prUnapproveHint, maxLength: 200);
                        if (reason != null) await write((r) => r.unapprove(kind, id, month, reason));
                      },
                child: Text(l10n.prUnapprove),
              ),
          ],
        ),
        if (busy) const Padding(padding: EdgeInsets.only(top: Spacing.spacing3), child: LinearProgressIndicator()),
        RefusalLine(text: refusal),
        const SizedBox(height: Spacing.spacing9),
      ],
    );
  }

  Future<void> _addLine(BuildContext context, WidgetRef ref, {required bool staff, String lineKind = 'bonus'}) async {
    final result = await showDialog<_LineInput>(
      context: context,
      builder: (_) => _LineDialog(staff: staff, initialKind: lineKind, currency: slip.currency, name: slip.payeeName),
    );
    if (result == null) return;
    await write(
      (r) => r.addLine(
        slip.payeeKind,
        slip.payeeId,
        month: slip.month,
        lineKind: result.kind,
        amount: result.amount,
        reason: result.reason,
        name: staff ? result.name : null,
        currency: staff ? result.currency : null,
      ),
    );
  }
}

String _activityText(SlipActivity a, L10n l10n, String locale) {
  final name = a.byName ?? '—';
  final d = a.detail;
  String s(String k) => d[k] is String ? d[k]! as String : '';
  int n(String k) => d[k] is num ? (d[k]! as num).toInt() : 0;
  String m(int minor, String cur) => payMoney(minor, cur.isEmpty ? 'EGP' : cur, locale);
  return switch (a.action) {
    'count_set' => l10n.prActCount(name, s('item'), '${n('from')}', '${n('to')}'),
    'line_added' => l10n.prActLineAdded(name, s('name'), m(n('amountMinor'), s('currency'))),
    'line_removed' => l10n.prActLineRemoved(name, s('name')),
    'base_changed' => l10n.prActBase(name, m(n('fromMinor'), s('fromCurrency')), m(n('toMinor'), s('toCurrency'))),
    'kpi_set' => l10n.prActKpi(name),
    'submitted' => l10n.prActSubmitted(name),
    'resubmitted' => l10n.prActResubmitted(name),
    'withdrawn' => l10n.prActWithdrawn(name),
    'returned_department' => l10n.prActReturnedDept(name, s('note')),
    'returned' => l10n.prActReturned(name, s('note')),
    'approved' => l10n.prActApproved(name),
    'unapproved' => l10n.prActUnapproved(name, s('reason')),
    'paid' => l10n.prActPaid(name),
    'item_added' || 'item_changed' || 'item_removed' => l10n.prActItem(name),
    _ => l10n.prActOther(name),
  };
}

class _Stats extends StatelessWidget {
  const _Stats({required this.stats, required this.currency, required this.money});
  final TeacherMonthStats stats;
  final String currency;
  final String Function(int) money;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final rows = <(String, String)>[
      (l10n.prStLessons, '${stats.lessonsWithReport}'),
      (l10n.prStHours, hoursText(stats.minutesWithReport)),
      (l10n.prStTrialYes, '${stats.trialsSubscribed}'),
      (l10n.prStTrialNo, '${stats.trialsNotSubscribed}'),
      (l10n.prStAbsences, '${stats.absences}'),
      (l10n.prStLateness, '${stats.lateness}'),
      (l10n.prStApologies, '${stats.apologies}'),
      (l10n.prStDeductions, stats.disciplineDeductions == 0 ? '0' : '${stats.disciplineDeductions} · ${money(stats.disciplineDeductionMinor)}'),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          key: const ValueKey('pr-stats'),
          child: Padding(
            padding: const EdgeInsets.all(Spacing.spacing4),
            child: Semantics(container: true, label: l10n.prStatsLabel, child: Column(children: [for (final r in rows) PayRow(label: r.$1, value: r.$2)])),
          ),
        ),
        if (stats.disciplineUnpriced > 0) PayNote(text: l10n.prStUnpriced(stats.disciplineUnpriced), alert: true),
      ],
    );
  }
}

class _CountRow extends StatefulWidget {
  const _CountRow({super.key, required this.item, required this.busy, required this.money, required this.onSet});
  final SlipItem item;
  final bool busy;
  final String money;
  final void Function(int count) onSet;

  @override
  State<_CountRow> createState() => _CountRowState();
}

class _CountRowState extends State<_CountRow> {
  late final _c = TextEditingController(text: '${widget.item.count}');

  @override
  void didUpdateWidget(_CountRow old) {
    super.didUpdateWidget(old);
    if (old.item.count != widget.item.count) _c.text = '${widget.item.count}';
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  void _commit(int n) {
    if (n >= 0 && n != widget.item.count) {
      widget.onSet(n);
    } else {
      _c.text = '${widget.item.count}';
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final item = widget.item;
    return Padding(
      padding: const EdgeInsetsDirectional.only(top: Spacing.spacing3),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(item.name, style: Theme.of(context).textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
                Text(l10n.prPerUnit(widget.money), style: Theme.of(context).textTheme.bodySmall),
              ],
            ),
          ),
          IconButton.outlined(
            tooltip: l10n.prCountLess(item.name),
            onPressed: widget.busy || item.count <= 0 ? null : () => _commit(item.count - 1),
            icon: const Icon(Icons.remove),
          ),
          SizedBox(
            width: 64,
            child: Semantics(
              label: l10n.prCountOf(item.name),
              child: TextField(
                controller: _c,
                textAlign: TextAlign.center,
                keyboardType: TextInputType.number,
                textDirection: TextDirection.ltr,
                onSubmitted: (v) => _commit(int.tryParse(v.trim()) ?? item.count),
                onTapOutside: (_) => _commit(int.tryParse(_c.text.trim()) ?? item.count),
              ),
            ),
          ),
          IconButton.outlined(
            tooltip: l10n.prCountMore(item.name),
            onPressed: widget.busy ? null : () => _commit(item.count + 1),
            icon: const Icon(Icons.add),
          ),
        ],
      ),
    );
  }
}

class _LineInput {
  const _LineInput({required this.kind, required this.amount, required this.reason, required this.name, required this.currency});
  final String kind;
  final String amount;
  final String? reason;
  final String name;
  final String currency;
}

/// A teacher's bonus / deduction (amount + reason, in the slip's currency), or a staff member's line for this person
/// only (name, type, amount, currency, optional reason). The server checks everything again.
class _LineDialog extends StatefulWidget {
  const _LineDialog({required this.staff, required this.initialKind, required this.currency, required this.name});
  final bool staff;
  final String initialKind;
  final String currency;
  final String name;

  @override
  State<_LineDialog> createState() => _LineDialogState();
}

class _LineDialogState extends State<_LineDialog> {
  final _name = TextEditingController();
  final _amount = TextEditingController();
  final _reason = TextEditingController();
  late String _kind = widget.initialKind;
  String _currency = 'EGP';

  @override
  void dispose() {
    _name.dispose();
    _amount.dispose();
    _reason.dispose();
    super.dispose();
  }

  String? get _parsed => apiAmount(_amount.text);
  bool get _ok => _parsed != null && (widget.staff ? _name.text.trim().isNotEmpty : _reason.text.trim().isNotEmpty);

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return AlertDialog(
      title: Text(widget.staff ? l10n.prAddLineTitle(widget.name) : (_kind == 'bonus' ? l10n.prAddBonus : l10n.prAddDeduction)),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (widget.staff) ...[
              TextField(key: const ValueKey('pr-line-name'), controller: _name, maxLength: 80, decoration: InputDecoration(labelText: l10n.prLineName), onChanged: (_) => setState(() {})),
              Text(l10n.prLineKind, style: Theme.of(context).textTheme.labelMedium),
              const SizedBox(height: Spacing.spacing2),
              SegmentedButton<String>(
                showSelectedIcon: false,
                segments: [
                  ButtonSegment(value: 'bonus', label: Text(l10n.prBonus)),
                  ButtonSegment(value: 'kpi', label: Text(l10n.prKindKpi)),
                  ButtonSegment(value: 'deduction', label: Text(l10n.prDeduction)),
                ],
                selected: {_kind},
                onSelectionChanged: (s) => setState(() => _kind = s.first),
              ),
              const SizedBox(height: Spacing.spacing3),
            ],
            TextField(
              key: const ValueKey('pr-line-amount'),
              controller: _amount,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              textDirection: TextDirection.ltr,
              decoration: InputDecoration(labelText: widget.staff ? l10n.prAmount : '${l10n.prAmount} (${widget.currency})', helperText: _amount.text.isEmpty || _parsed != null ? null : l10n.prAmountBad),
              onChanged: (_) => setState(() {}),
            ),
            if (widget.staff) ...[
              const SizedBox(height: Spacing.spacing3),
              Text(l10n.prCurrency, style: Theme.of(context).textTheme.labelMedium),
              const SizedBox(height: Spacing.spacing2),
              SegmentedButton<String>(
                showSelectedIcon: false,
                segments: const [ButtonSegment(value: 'EGP', label: Text('EGP')), ButtonSegment(value: 'USD', label: Text('USD')), ButtonSegment(value: 'AED', label: Text('AED'))],
                selected: {_currency},
                onSelectionChanged: (s) => setState(() => _currency = s.first),
              ),
            ],
            TextField(key: const ValueKey('pr-line-reason'), controller: _reason, maxLength: 200, decoration: InputDecoration(labelText: l10n.prReason), onChanged: (_) => setState(() {})),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l10n.cancelAction)),
        FilledButton(
          key: const ValueKey('pr-line-save'),
          onPressed: _ok
              ? () => Navigator.of(context).pop(_LineInput(kind: _kind, amount: _parsed!, reason: _reason.text.trim().isEmpty ? null : _reason.text.trim(), name: _name.text.trim(), currency: _currency))
              : null,
          child: Text(l10n.prSave),
        ),
      ],
    );
  }
}
