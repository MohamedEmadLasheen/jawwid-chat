import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../billing/domain/money_format.dart';
import '../../sales_payments/data/family_money_repository.dart';
import 'info_common.dart';

/// The currencies a family may be charged in; the family's own leads the list.
const List<String> kInfoCurrencies = ['AED', 'SAR', 'EGP', 'USD', 'KWD', 'QAR', 'BHD', 'OMR', 'JOD', 'EUR', 'GBP', 'CAD', 'AUD'];

List<String> currencyChoices(String? current) => [if (current != null) current, ...kInfoCurrencies.where((c) => c != current)];

/// A child of the family, as the money forms offer them.
typedef InfoChild = ({String id, String name});

Future<void> _pickDay(BuildContext context, {required DateTime? initial, required DateTime first, required DateTime last, required ValueChanged<DateTime> onPicked}) async {
  final picked = await showDatePicker(
    context: context,
    initialDate: initial != null && !initial.isBefore(first) && !initial.isAfter(last) ? initial : last,
    firstDate: first,
    lastDate: last,
  );
  if (picked != null) onPicked(picked);
}

/// Record a bank-transfer payment the family made (`POST /families/:id/payments`). The server decides who may and
/// answers the family's money as it now is, which this sheet returns. One idempotency key per opened form.
class RecordPaymentSheet extends ConsumerStatefulWidget {
  const RecordPaymentSheet({super.key, required this.money, required this.children, required this.repository});

  final FamilyMoney money;
  final List<InfoChild> children;
  final FamilyMoneyRepository repository;

  @override
  ConsumerState<RecordPaymentSheet> createState() => _RecordPaymentSheetState();
}

class _RecordPaymentSheetState extends ConsumerState<RecordPaymentSheet> {
  final _paymentId = const Uuid().v4();
  final _amount = TextEditingController();
  final _reference = TextEditingController();
  String? _towards; // 'r:<id>' or 'i:<id>'
  late String _currency = widget.money.currency ?? (widget.money.totals.isNotEmpty ? widget.money.totals.first.currency : 'AED');
  late DateTime _paidOn = parseDay(widget.money.today) ?? DateTime.now();
  String? _childId;
  bool _busy = false;
  String? _error;
  bool _amountBad = false;

  @override
  void dispose() {
    _amount.dispose();
    _reference.dispose();
    super.dispose();
  }

  String _towardsLabel(L10n l10n, String locale) {
    final t = _towards;
    if (t == null) return l10n.ciTowardsNothing;
    final id = t.substring(2);
    if (t.startsWith('r:')) {
      final r = widget.money.openRequests.firstWhere((x) => x.id == id);
      return l10n.ciTowardsRequest(r.label, formatMoney(r.remainingMinor, r.currency, locale));
    }
    final i = widget.money.open.firstWhere((x) => x.id == id);
    return l10n.ciTowardsInstalment(i.label, formatMoney(i.remainingMinor, i.currency, locale));
  }

  Future<void> _chooseTowards(L10n l10n, String locale) async {
    final picked = await showSearchablePicker<String?>(
      context,
      title: l10n.ciTowards,
      selected: _towards,
      options: [
        PickerOption(value: null, label: l10n.ciTowardsNothing),
        for (final r in widget.money.openRequests)
          PickerOption(value: 'r:${r.id}', label: l10n.ciTowardsRequest(r.label, formatMoney(r.remainingMinor, r.currency, locale))),
        for (final i in widget.money.open)
          PickerOption(value: 'i:${i.id}', label: l10n.ciTowardsInstalment(i.label, formatMoney(i.remainingMinor, i.currency, locale))),
      ],
    );
    if (picked == null) return;
    setState(() {
      _towards = picked.value;
      final t = picked.value;
      if (t == null) return;
      final id = t.substring(2);
      final int due;
      final String currency;
      final String? child;
      if (t.startsWith('r:')) {
        final r = widget.money.openRequests.firstWhere((x) => x.id == id);
        due = r.remainingMinor;
        currency = r.currency;
        child = r.childId;
      } else {
        final i = widget.money.open.firstWhere((x) => x.id == id);
        due = i.remainingMinor;
        currency = i.currency;
        child = i.childId;
      }
      _currency = currency;
      _amount.text = plainAmount(due, currency);
      if (child != null) _childId = child;
    });
  }

  Future<void> _submit(L10n l10n) async {
    final minor = parseAmountMinor(_amount.text, _currency);
    setState(() {
      _amountBad = minor == null;
      _error = null;
    });
    if (minor == null) return;
    setState(() => _busy = true);
    try {
      final t = _towards;
      final money = await widget.repository.recordPayment(
        widget.money.familyId,
        NewFamilyPaymentInput(
          amountMinor: minor,
          currency: _currency,
          paidOn: calendarDay(_paidOn),
          paymentId: _paymentId,
          requestId: t != null && t.startsWith('r:') ? t.substring(2) : null,
          instalmentId: t != null && t.startsWith('i:') ? t.substring(2) : null,
          learnerId: _childId,
          reference: _reference.text,
        ),
      );
      if (mounted) Navigator.of(context).pop(money);
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(error, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final today = parseDay(widget.money.today) ?? DateTime.now();
    final hasTargets = widget.money.openRequests.isNotEmpty || widget.money.open.isNotEmpty;
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l10n.ciRecordTitle, style: Theme.of(context).textTheme.titleLarge),
          InfoNote(l10n.ciRecordHint),
          if (hasTargets)
            ListTile(
              key: const ValueKey('ci-record-towards'),
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.ciTowards),
              subtitle: Text(_towardsLabel(l10n, locale)),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: _busy ? null : () => _chooseTowards(l10n, locale),
            ),
          TextField(
            key: const ValueKey('ci-record-amount'),
            controller: _amount,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            textDirection: TextDirection.ltr,
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9٠-٩۰-۹.,٫٬ ]'))],
            decoration: InputDecoration(labelText: l10n.ciAmount, errorText: _amountBad ? l10n.ciAmountInvalid : null),
          ),
          if (_towards == null)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.ciCurrency),
              subtitle: Text(_currency),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: _busy
                  ? null
                  : () async {
                      final p = await showSearchablePicker<String>(
                        context,
                        title: l10n.ciCurrency,
                        selected: _currency,
                        options: [for (final c in currencyChoices(widget.money.currency)) PickerOption(value: c, label: c)],
                      );
                      if (p != null) setState(() => _currency = p.value);
                    },
            ),
          ListTile(
            key: const ValueKey('ci-record-paid-on'),
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.ciPaidOn),
            subtitle: Text(dayLabel(context, calendarDay(_paidOn))),
            trailing: const Icon(Icons.event_outlined),
            onTap: _busy
                ? null
                : () => _pickDay(context, initial: _paidOn, first: DateTime(today.year - 2), last: today, onPicked: (d) => setState(() => _paidOn = d)),
          ),
          if (widget.children.isNotEmpty)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.ciChild),
              subtitle: Text(widget.children.where((c) => c.id == _childId).map((c) => c.name).firstOrNull ?? l10n.ciNoChild),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: _busy
                  ? null
                  : () async {
                      final p = await showSearchablePicker<String?>(
                        context,
                        title: l10n.ciChild,
                        selected: _childId,
                        options: [PickerOption(value: null, label: l10n.ciNoChild), for (final c in widget.children) PickerOption(value: c.id, label: c.name)],
                      );
                      if (p != null) setState(() => _childId = p.value);
                    },
            ),
          TextField(controller: _reference, decoration: InputDecoration(labelText: l10n.ciReference)),
          if (_error != null) InfoNote(_error!, error: true),
          const SizedBox(height: Spacing.spacing3),
          FilledButton(
            key: const ValueKey('ci-record-save'),
            onPressed: _busy ? null : () => _submit(l10n),
            child: Text(_busy ? l10n.ciSaving : l10n.ciRecordSave),
          ),
        ],
      ),
    );
  }
}

/// Ask the family for a payment with its own link (`POST /families/:id/payment-requests`); the link is shown,
/// and can be copied, once it exists. Answers the family's money as it now is.
class RequestPaymentSheet extends ConsumerStatefulWidget {
  const RequestPaymentSheet({super.key, required this.money, required this.children, required this.repository});

  final FamilyMoney money;
  final List<InfoChild> children;
  final FamilyMoneyRepository repository;

  @override
  ConsumerState<RequestPaymentSheet> createState() => _RequestPaymentSheetState();
}

const _purposes = ['subscription', 'renewal', 'instalment', 'balance', 'other'];
const _planMonths = [1, 3, 6, 12];

class _RequestPaymentSheetState extends ConsumerState<RequestPaymentSheet> {
  final _label = TextEditingController();
  final _amount = TextEditingController();
  final _days = TextEditingController(text: '14');
  final _lessons = TextEditingController();
  String _purpose = 'subscription';
  late String _currency = widget.money.currency ?? (widget.money.totals.isNotEmpty ? widget.money.totals.first.currency : 'AED');
  late String? _childId = widget.children.length == 1 ? widget.children.first.id : null;
  late int? _plan = _planMonths.contains(widget.money.planMonths) ? widget.money.planMonths : null;
  DateTime? _start;
  DateTime? _end;
  bool _busy = false;
  bool _tried = false;
  String? _error;
  String? _link;

  bool get _takesPackage => _purpose == 'subscription' || _purpose == 'renewal';

  @override
  void dispose() {
    _label.dispose();
    _amount.dispose();
    _days.dispose();
    _lessons.dispose();
    super.dispose();
  }

  String _purposeName(L10n l10n, String p) => switch (p) {
        'subscription' => l10n.ciPurposeSubscription,
        'renewal' => l10n.ciPurposeRenewal,
        'instalment' => l10n.ciPurposeInstalment,
        'balance' => l10n.ciPurposeBalance,
        _ => l10n.ciPurposeOther,
      };

  Future<void> _submit(L10n l10n) async {
    final minor = parseAmountMinor(_amount.text, _currency);
    final days = int.tryParse(_days.text.trim());
    final lessonsText = _lessons.text.trim();
    final lessons = lessonsText.isEmpty ? null : int.tryParse(lessonsText);
    setState(() {
      _tried = true;
      _error = null;
    });
    final daysBad = days == null || days < 1 || days > 90;
    final lessonsBad = lessonsText.isNotEmpty && (lessons == null || lessons < 1 || lessons > 1000);
    final periodBad = (_start != null && _end != null && _end!.isBefore(_start!)) || (_takesPackage && _end == null);
    if (_label.text.trim().isEmpty || minor == null || daysBad || lessonsBad || periodBad) return;
    setState(() => _busy = true);
    try {
      final result = await widget.repository.requestPayment(
        widget.money.familyId,
        NewPaymentRequestInput(
          purpose: _purpose,
          label: _label.text,
          amountMinor: minor,
          currency: _currency,
          expiresInDays: days,
          learnerId: _childId,
          planMonths: _plan,
          lessonsIncluded: lessons,
          periodStart: _start == null ? null : calendarDay(_start!),
          periodEnd: _end == null ? null : calendarDay(_end!),
        ),
      );
      if (!mounted) return;
      // The family's money changed: hand it back whether or not a link came with it.
      _money = result.money;
      setState(() {
        _busy = false;
        _link = result.link ?? '';
      });
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(error, l10n);
        });
      }
    }
  }

  FamilyMoney? _money;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    if (_link != null) {
      return Padding(
        padding: const EdgeInsets.all(Spacing.spacing4),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l10n.ciRequestCreated, style: Theme.of(context).textTheme.titleLarge),
            if (_link!.isNotEmpty) ...[
              const SizedBox(height: Spacing.spacing3),
              SelectableText(_link!, key: const ValueKey('ci-request-link'), textDirection: TextDirection.ltr),
              TextButton.icon(
                onPressed: () async {
                  await Clipboard.setData(ClipboardData(text: _link!));
                  if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(l10n.ciLinkCopied)));
                },
                icon: const Icon(Icons.copy),
                label: Text(l10n.ciCopyLink),
              ),
            ],
            FilledButton(key: const ValueKey('ci-request-done'), onPressed: () => Navigator.of(context).pop(_money), child: Text(l10n.ciDone)),
          ],
        ),
      );
    }
    final today = parseDay(widget.money.today) ?? DateTime.now();
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l10n.ciRequestTitle, style: Theme.of(context).textTheme.titleLarge),
          InfoNote(l10n.ciRequestHint),
          ListTile(
            key: const ValueKey('ci-request-purpose'),
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.ciPurpose),
            subtitle: Text(_purposeName(l10n, _purpose)),
            trailing: const Icon(Icons.arrow_drop_down),
            onTap: _busy
                ? null
                : () async {
                    final p = await showSearchablePicker<String>(
                      context,
                      title: l10n.ciPurpose,
                      selected: _purpose,
                      options: [for (final x in _purposes) PickerOption(value: x, label: _purposeName(l10n, x))],
                    );
                    if (p != null) setState(() => _purpose = p.value);
                  },
          ),
          TextField(
            key: const ValueKey('ci-request-label'),
            controller: _label,
            maxLength: 100,
            decoration: InputDecoration(labelText: l10n.ciLabel, helperText: l10n.ciLabelHint, errorText: _tried && _label.text.trim().isEmpty ? l10n.ciRequired : null),
          ),
          TextField(
            key: const ValueKey('ci-request-amount'),
            controller: _amount,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            textDirection: TextDirection.ltr,
            decoration: InputDecoration(
              labelText: l10n.ciAmount,
              errorText: _tried && parseAmountMinor(_amount.text, _currency) == null ? l10n.ciAmountInvalid : null,
            ),
          ),
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.ciCurrency),
            subtitle: Text(_currency),
            trailing: const Icon(Icons.arrow_drop_down),
            onTap: _busy
                ? null
                : () async {
                    final p = await showSearchablePicker<String>(
                      context,
                      title: l10n.ciCurrency,
                      selected: _currency,
                      options: [for (final c in currencyChoices(widget.money.currency)) PickerOption(value: c, label: c)],
                    );
                    if (p != null) setState(() => _currency = p.value);
                  },
          ),
          if (widget.children.isNotEmpty)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.ciChild),
              subtitle: Text(widget.children.where((c) => c.id == _childId).map((c) => c.name).firstOrNull ?? l10n.ciNoChild),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: _busy
                  ? null
                  : () async {
                      final p = await showSearchablePicker<String?>(
                        context,
                        title: l10n.ciChild,
                        selected: _childId,
                        options: [PickerOption(value: null, label: l10n.ciNoChild), for (final c in widget.children) PickerOption(value: c.id, label: c.name)],
                      );
                      if (p != null) setState(() => _childId = p.value);
                    },
            ),
          if (_takesPackage) ...[
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.ciPlan),
              subtitle: Text(_plan == null ? l10n.ciPlanNone : l10n.ciPlanMonths(_plan!)),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: _busy
                  ? null
                  : () async {
                      final p = await showSearchablePicker<int?>(
                        context,
                        title: l10n.ciPlan,
                        selected: _plan,
                        options: [PickerOption(value: null, label: l10n.ciPlanNone), for (final m in _planMonths) PickerOption(value: m, label: l10n.ciPlanMonths(m))],
                      );
                      if (p != null) setState(() => _plan = p.value);
                    },
            ),
            TextField(
              controller: _lessons,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(labelText: l10n.ciLessonsIncluded),
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.ciPeriodStart),
              subtitle: Text(_start == null ? '—' : dayLabel(context, calendarDay(_start!))),
              trailing: const Icon(Icons.event_outlined),
              onTap: _busy ? null : () => _pickDay(context, initial: _start, first: DateTime(today.year - 1), last: DateTime(today.year + 2), onPicked: (d) => setState(() => _start = d)),
            ),
            ListTile(
              key: const ValueKey('ci-request-period-end'),
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.ciPeriodEnd),
              subtitle: Text(_end == null ? '—' : dayLabel(context, calendarDay(_end!))),
              trailing: const Icon(Icons.event_outlined),
              onTap: _busy ? null : () => _pickDay(context, initial: _end, first: DateTime(today.year - 1), last: DateTime(today.year + 3), onPicked: (d) => setState(() => _end = d)),
            ),
            if (_tried && _end == null) InfoNote(l10n.ciRequired, error: true),
            if (_tried && _start != null && _end != null && _end!.isBefore(_start!)) InfoNote(l10n.ciPeriodOrder, error: true),
          ],
          TextField(
            controller: _days,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(
              labelText: l10n.ciValidDays,
              errorText: _tried && ((int.tryParse(_days.text.trim()) ?? 0) < 1 || (int.tryParse(_days.text.trim()) ?? 0) > 90) ? l10n.ciDaysInvalid : null,
            ),
          ),
          if (_error != null) InfoNote(_error!, error: true),
          const SizedBox(height: Spacing.spacing3),
          FilledButton(
            key: const ValueKey('ci-request-save'),
            onPressed: _busy ? null : () => _submit(l10n),
            child: Text(_busy ? l10n.ciSaving : l10n.ciRequestCreate),
          ),
        ],
      ),
    );
  }
}
