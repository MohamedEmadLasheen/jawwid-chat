import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../chat_info/presentation/info_common.dart';
import '../application/payroll_providers.dart';
import '../data/payroll_repository.dart';
import '../domain/payroll_models.dart';
import 'payroll_format.dart';
import 'payroll_summary_view.dart';
import 'payroll_widgets.dart';

/// Where one payslip opens (outside the tab shell, with a Back).
String payrollSlipLocation(PayeeKind kind, String id, String month, PayDept dept) =>
    '/manage/payroll/slip/${kind.name}/${Uri.encodeComponent(id)}?month=$month&dept=${dept.name}';

enum _View { slips, summary }

/// المرتبات: every payroll department the SERVER lists for this account, one month at a time. What is drawn
/// follows the server's answers only (`/payroll-engine/access`, each list's `departments[].canSubmit`, each
/// slip's `canApprove`...), never a role name. A refused read or write shows the server's own words.
class PayrollScreen extends ConsumerStatefulWidget {
  const PayrollScreen({super.key, this.initialMonth});

  /// `YYYY-MM`; the current month when null. Tests pass one so no fixture crosses a month boundary.
  final String? initialMonth;

  @override
  ConsumerState<PayrollScreen> createState() => _PayrollScreenState();
}

class _PayrollScreenState extends ConsumerState<PayrollScreen> {
  late String _month = widget.initialMonth ?? monthKeyOf(DateTime.now());
  PayDept? _dept;
  _View _view = _View.slips;
  bool _sentView = false;
  String? _type;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final access = ref.watch(payrollAccessProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.tabPayroll)),
      body: SafeArea(
        child: access.when(
          loading: () => const JawwidLoadingView(),
          error: (e, _) => _Unavailable(message: refusalText(e, l10n), onRetry: () => ref.invalidate(payrollAccessProvider)),
          data: (a) {
            if (!a.hasAny) return _Unavailable(message: l10n.prNotAvailableBody);
            final depts = [for (final d in a.departments) d.dept];
            final dept = _dept != null && depts.contains(_dept) ? _dept! : depts.first;
            return RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(payrollDeptProvider);
                ref.invalidate(payrollAcademySummaryProvider);
                ref.invalidate(payrollDeptSummaryProvider);
              },
              child: ListView(
                padding: const EdgeInsets.all(Spacing.pagePadding),
                children: [
                  _MonthBar(month: _month, onChange: (m) => setState(() => _month = m)),
                  const SizedBox(height: Spacing.spacing3),
                  if (a.isOwner) AcademyTotalCard(month: _month),
                  if (depts.length > 1) ...[
                    _Chips<PayDept>(
                      label: l10n.prDepts,
                      value: dept,
                      options: [for (final d in depts) (d, deptLabel(d, l10n), null)],
                      onChanged: (d) => setState(() {
                        _dept = d;
                        _type = null;
                        _sentView = false;
                      }),
                    ),
                  ],
                  if (a.isOwner)
                    _Chips<_View>(
                      label: l10n.prViews,
                      value: _view,
                      options: [(_View.slips, l10n.prViewSlips, null), (_View.summary, l10n.prViewSummary, null)],
                      onChanged: (v) => setState(() => _view = v),
                    ),
                  if (a.isOwner && _view == _View.summary)
                    DeptSummaryView(dept: dept, month: _month)
                  else
                    _DeptBody(
                      access: a,
                      dept: dept,
                      month: _month,
                      sentView: _sentView,
                      type: _type,
                      onSent: (v) => setState(() {
                        _sentView = v;
                        _type = null;
                      }),
                      onType: (t) => setState(() => _type = t),
                    ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

class _Unavailable extends StatelessWidget {
  const _Unavailable({required this.message, this.onRetry});
  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return JawwidEmptyView(
      key: const ValueKey('pr-unavailable'),
      icon: Icons.payments_outlined,
      title: l10n.prTitleNotAvailable,
      body: message,
      action: onRetry == null ? null : OutlinedButton(onPressed: onRetry, child: Text(l10n.retryAction)),
    );
  }
}

class _MonthBar extends StatelessWidget {
  const _MonthBar({required this.month, required this.onChange});
  final String month;
  final ValueChanged<String> onChange;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    return Row(
      children: [
        IconButton(
          key: const ValueKey('pr-month-prev'),
          tooltip: l10n.prMonthPrev,
          // In RTL "previous" is on the right; the arrow follows the reading direction.
          icon: Icon(Directionality.of(context) == TextDirection.rtl ? Icons.chevron_right : Icons.chevron_left),
          onPressed: () => onChange(shiftMonth(month, -1)),
        ),
        Expanded(
          child: Semantics(
            label: l10n.prMonth,
            child: Text(monthTitle(month, locale), key: const ValueKey('pr-month'), textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
          ),
        ),
        IconButton(
          key: const ValueKey('pr-month-next'),
          tooltip: l10n.prMonthNext,
          icon: Icon(Directionality.of(context) == TextDirection.rtl ? Icons.chevron_left : Icons.chevron_right),
          onPressed: () => onChange(shiftMonth(month, 1)),
        ),
      ],
    );
  }
}

/// A row of choice chips that wraps (never a sideways scroll, so large text stays readable).
class _Chips<T> extends StatelessWidget {
  const _Chips({required this.label, required this.value, required this.options, required this.onChanged});
  final String label;
  final T value;
  final List<(T, String, int?)> options;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsetsDirectional.only(bottom: Spacing.spacing3),
      child: Semantics(
        container: true,
        label: label,
        child: Wrap(
          spacing: Spacing.spacing3,
          runSpacing: Spacing.spacing2,
          children: [
            for (final o in options)
              ChoiceChip(
                key: ValueKey('pr-chip-${o.$1}'),
                label: Text(o.$3 == null ? o.$2 : '${o.$2} · ${o.$3}'),
                selected: o.$1 == value,
                onSelected: (_) => onChanged(o.$1),
              ),
          ],
        ),
      ),
    );
  }
}

const _teacherTypes = ['hourly', 'part', 'full', 'setup'];
String _typeOf(SlipView s) => _teacherTypes.contains(s.teacherType) ? s.teacherType! : 'setup';

class _DeptBody extends ConsumerWidget {
  const _DeptBody({required this.access, required this.dept, required this.month, required this.sentView, required this.type, required this.onSent, required this.onType});
  final PayrollAccess access;
  final PayDept dept;
  final String month;
  final bool sentView;
  final String? type;
  final ValueChanged<bool> onSent;
  final ValueChanged<String> onType;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final key = (dept: dept, month: month);
    final list = ref.watch(payrollDeptProvider(key));
    return list.when(
      loading: () => const Padding(padding: EdgeInsets.all(Spacing.spacing9), child: JawwidLoadingView()),
      error: (e, _) => Padding(
        padding: const EdgeInsets.symmetric(vertical: Spacing.spacing7),
        child: Column(
          children: [
            Text(refusalText(e, l10n), key: const ValueKey('pr-refusal'), textAlign: TextAlign.center),
            const SizedBox(height: Spacing.spacing4),
            OutlinedButton(onPressed: () => ref.invalidate(payrollDeptProvider(key)), child: Text(l10n.retryAction)),
          ],
        ),
      ),
      data: (data) {
        final slips = data.slips;
        final teaching = dept == PayDept.teaching;
        final inView = slips.where((s) => s.isSent == sentView).toList();
        final counts = <String, int>{for (final t in _teacherTypes) t: inView.where((s) => _typeOf(s) == t).length};
        final activeType = type ?? _teacherTypes.firstWhere((t) => counts[t]! > 0, orElse: () => 'hourly');
        final shown = teaching ? inView.where((s) => _typeOf(s) == activeType).toList() : inView;
        // A returned month shows the owner's note on top, whoever the viewer is.
        final returned = [for (final d in data.departments) if (d.status == SubmissionStatus.open && d.returnNote != null) d];
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final d in returned)
              PayNote(
                keyValue: const ValueKey('pr-return-note'),
                text: '${l10n.prReturnedBanner(d.returnNote!.note)}\n${l10n.prReturnedHint}',
                bold: true,
              ),
            if (data.locked) PayNote(text: l10n.prLocked),
            Padding(
              padding: const EdgeInsetsDirectional.only(bottom: Spacing.spacing3),
              child: Text(
                l10n.prCounts('${data.totals.draft}', '${data.totals.submitted}', '${data.totals.approved}', '${data.totals.paid}'),
                key: const ValueKey('pr-counts'),
                style: Theme.of(context).textTheme.bodyMedium,
              ),
            ),
            if (dept != PayDept.marketing) _SubmissionPanel(access: access, dept: dept, month: month, rows: data.departments, locked: data.locked),
            if (slips.isNotEmpty)
              _Chips<bool>(
                label: l10n.prSentLists,
                value: sentView,
                options: [
                  (false, l10n.prNotSent, slips.where((s) => !s.isSent).length),
                  (true, l10n.prSent, slips.where((s) => s.isSent).length),
                ],
                onChanged: onSent,
              ),
            if (teaching && slips.isNotEmpty)
              _Chips<String>(
                label: l10n.prTeacherTypes,
                value: activeType,
                options: [
                  for (final t in _teacherTypes)
                    if (t != 'setup' || counts[t]! > 0 || activeType == 'setup')
                      (t, switch (t) { 'hourly' => l10n.prTypeHourly, 'part' => l10n.prTypePart, 'full' => l10n.prTypeFull, _ => l10n.prTypeSetup }, counts[t]),
                ],
                onChanged: onType,
              ),
            if (slips.isEmpty)
              JawwidEmptyView(title: l10n.prEmpty, body: teaching ? null : l10n.prEmptyWeb, icon: Icons.payments_outlined)
            else if (shown.isEmpty)
              Padding(
                padding: const EdgeInsets.all(Spacing.spacing7),
                child: Text(sentView ? l10n.prSentEmpty : (teaching ? l10n.prEmptyFilter : l10n.prAllSentEmpty), textAlign: TextAlign.center),
              )
            else
              for (final s in shown) _SlipCard(slip: s, month: month, dept: dept, key: ValueKey('pr-slip-${s.key}')),
          ],
        );
      },
    );
  }
}

class _SlipCard extends ConsumerWidget {
  const _SlipCard({super.key, required this.slip, required this.month, required this.dept});
  final SlipView slip;
  final String month;
  final PayDept dept;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    final theme = Theme.of(context);
    final noBase = slip.blockers.contains('no_base');
    return Card(
      margin: const EdgeInsetsDirectional.only(bottom: Spacing.spacing3),
      child: InkWell(
        borderRadius: Radii.card,
        onTap: () async {
          await context.push(payrollSlipLocation(slip.payeeKind, slip.payeeId, month, dept));
          ref.invalidate(payrollDeptProvider((dept: dept, month: month)));
        },
        child: Semantics(
          button: true,
          label: l10n.prOpenSlip(slip.payeeName),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 56),
            child: Padding(
              padding: const EdgeInsets.all(Spacing.spacing4),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(slip.payeeName, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                        const SizedBox(height: Spacing.spacing3),
                        Wrap(
                          spacing: Spacing.spacing3,
                          runSpacing: Spacing.spacing2,
                          children: [
                            SlipStatusChip(status: slip.status),
                            if (slip.blockers.isNotEmpty) _Tag(l10n.prBlocked),
                            if (slip.payeeKind == PayeeKind.former) _Tag(l10n.prFormer),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: Spacing.spacing3),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text(l10n.prNet, style: theme.textTheme.labelSmall),
                      Text(
                        noBase ? '—' : payMoney(slip.netMinor, slip.currency, locale),
                        textDirection: TextDirection.ltr,
                        style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Tag extends StatelessWidget {
  const _Tag(this.text);
  final String text;
  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsetsDirectional.symmetric(horizontal: Spacing.spacing3, vertical: Spacing.spacing2),
      decoration: BoxDecoration(border: Border.all(color: scheme.outlineVariant), borderRadius: const BorderRadius.all(Radii.radiusFull)),
      child: Text(text, style: Theme.of(context).textTheme.labelMedium),
    );
  }
}

/// PD-86: where each department's month stands. Every button below is drawn only when the server said the viewer
/// may (`canSubmit`, `canWithdraw`) or is the approver (`access.isOwner` with a submitted month); the server still
/// decides each call and its refusal is shown as sent.
class _SubmissionPanel extends ConsumerStatefulWidget {
  const _SubmissionPanel({required this.access, required this.dept, required this.month, required this.rows, required this.locked});
  final PayrollAccess access;
  final PayDept dept;
  final String month;
  final List<DeptSubmission> rows;
  final bool locked;

  @override
  ConsumerState<_SubmissionPanel> createState() => _SubmissionPanelState();
}

class _SubmissionPanelState extends ConsumerState<_SubmissionPanel> {
  bool _busy = false;
  String? _refusal;
  ApproveDeptResult? _result;

  Future<void> _run(Future<void> Function(PayrollRepository repo) action) async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _refusal = null;
      _result = null;
    });
    try {
      await action(ref.read(payrollRepositoryProvider));
      ref.invalidate(payrollDeptProvider((dept: widget.dept, month: widget.month)));
    } catch (e) {
      if (mounted) setState(() => _refusal = refusalText(e, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    if (widget.rows.isEmpty) return const SizedBox.shrink();
    final owner = widget.access.isOwner;
    final theme = Theme.of(context);
    return Card(
      key: const ValueKey('pr-submission'),
      margin: const EdgeInsetsDirectional.only(bottom: Spacing.spacing4),
      child: Padding(
        padding: const EdgeInsets.all(Spacing.spacing4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final d in widget.rows) ...[
              Text(d.name, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
              const SizedBox(height: Spacing.spacing2),
              Align(alignment: AlignmentDirectional.centerStart, child: _SubChip(d.status)),
              const SizedBox(height: Spacing.spacing3),
              if (d.status == SubmissionStatus.open && d.canSubmit) Text(l10n.prSubmitHint, style: theme.textTheme.bodySmall),
              if (d.status == SubmissionStatus.submitted && !owner) Text(l10n.prSubmittedNote, style: theme.textTheme.bodySmall),
              if (d.status == SubmissionStatus.submitted && owner) Text(l10n.prSubmittedOwnerNote(d.submittedByName ?? '—'), style: theme.textTheme.bodySmall),
              const SizedBox(height: Spacing.spacing3),
              Wrap(
                spacing: Spacing.spacing3,
                runSpacing: Spacing.spacing3,
                children: [
                  if (d.canSubmit)
                    FilledButton(
                      key: ValueKey('pr-submit-${d.id}'),
                      onPressed: _busy || widget.locked ? null : () => _run((r) => r.submit(widget.month, d.id)),
                      child: Text(l10n.prSubmitToOwner),
                    ),
                  if (d.canWithdraw && !owner)
                    OutlinedButton(
                      key: ValueKey('pr-withdraw-${d.id}'),
                      onPressed: _busy || widget.locked ? null : () => _run((r) => r.withdraw(widget.month, d.id)),
                      child: Text(l10n.prWithdraw),
                    ),
                  if (owner && d.status == SubmissionStatus.submitted && !widget.locked) ...[
                    OutlinedButton(
                      key: ValueKey('pr-return-dept-${d.id}'),
                      onPressed: _busy
                          ? null
                          : () async {
                              final note = await askNote(context, title: l10n.prReturnDeptTitle, label: l10n.prReturnLabel, confirm: l10n.prReturnConfirm);
                              if (note != null) await _run((r) => r.returnDept(widget.dept, widget.month, d.id, note));
                            },
                      child: Text(l10n.prReturnDept),
                    ),
                    FilledButton(
                      key: ValueKey('pr-approve-dept-${d.id}'),
                      onPressed: _busy
                          ? null
                          : () => _run((r) async {
                              final res = await r.approveDept(widget.dept, widget.month, d.id);
                              if (mounted) setState(() => _result = res);
                            }),
                      child: Text(l10n.prApproveDept),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: Spacing.spacing3),
            ],
            if (_busy) const LinearProgressIndicator(),
            if (_result != null) ...[
              Text(l10n.prDeptApproved(_result!.approved), key: const ValueKey('pr-dept-approved')),
              if (_result!.skippedNames.isNotEmpty) Text(l10n.prDeptSkipped(_result!.skippedNames.join('، '))),
            ],
            RefusalLine(text: _refusal),
          ],
        ),
      ),
    );
  }
}

class _SubChip extends StatelessWidget {
  const _SubChip(this.status);
  final SubmissionStatus status;
  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _Tag(switch (status) {
      SubmissionStatus.open => l10n.prSubOpen,
      SubmissionStatus.submitted => l10n.prSubSubmitted,
      SubmissionStatus.approved => l10n.prSubApproved,
    });
  }
}
