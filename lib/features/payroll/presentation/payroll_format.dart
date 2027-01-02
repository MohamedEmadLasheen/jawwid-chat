import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../../billing/domain/money_format.dart';
import '../domain/payroll_models.dart';

/// `YYYY-MM` of a date, the month key every payroll route takes.
String monthKeyOf(DateTime d) => '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}';

final _monthRe = RegExp(r'^\d{4}-(0[1-9]|1[0-2])$');
bool isMonthKey(String s) => _monthRe.hasMatch(s);

/// The month before / after [key] (`2027-01` -> `2026-12`).
String shiftMonth(String key, int by) {
  final y = int.parse(key.substring(0, 4));
  final m = int.parse(key.substring(5, 7));
  final index = y * 12 + (m - 1) + by;
  return '${(index ~/ 12).toString().padLeft(4, '0')}-${(index % 12 + 1).toString().padLeft(2, '0')}';
}

/// "ديسمبر 2026" / "December 2026".
String monthTitle(String key, String locale) {
  if (!isMonthKey(key)) return key;
  return DateFormat.yMMMM(locale).format(DateTime(int.parse(key.substring(0, 4)), int.parse(key.substring(5, 7))));
}

/// An amount in minor units, with its currency code ("EGP 1,250.50").
String payMoney(int minor, String currency, String locale) => formatMoney(minor, currency, locale);

/// Minutes as hours with up to two decimals: 90 -> "1.5".
String hoursText(int minutes) {
  final h = (minutes / 60 * 100).round() / 100;
  return h == h.roundToDouble() ? h.toInt().toString() : h.toString();
}

/// The amount the server expects ("1250.5") from what was typed; null when it is not a positive amount with at most
/// two decimals. Arabic-Indic digits are read as typed.
String? apiAmount(String typed) {
  final minor = parseAmountMinor(typed, 'EGP');
  return minor == null ? null : plainAmount(minor, 'EGP');
}

String deptLabel(PayDept d, L10n l10n) => switch (d) {
  PayDept.teaching => l10n.prDeptTeaching,
  PayDept.sales => l10n.prDeptSales,
  PayDept.operations => l10n.prDeptOperations,
  PayDept.supervision => l10n.prDeptSupervision,
  PayDept.marketing => l10n.prDeptMarketing,
};

String statusLabel(SlipStatus s, L10n l10n) => switch (s) {
  SlipStatus.draft => l10n.prDraft,
  SlipStatus.submitted => l10n.prSubmittedStatus,
  SlipStatus.approved => l10n.prApprovedStatus,
  SlipStatus.paid => l10n.prPaidStatus,
};
