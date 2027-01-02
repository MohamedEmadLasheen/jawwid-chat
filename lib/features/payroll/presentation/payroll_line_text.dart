import '../../../l10n/app_localizations.dart';
import '../domain/payroll_models.dart';
import 'payroll_format.dart';

/// One payslip line as words and numbers (the web's `describeLine`): what the line is, its arithmetic, and the id
/// when it is a manual line the person may still remove.
class SlipRow {
  const SlipRow({required this.label, required this.calc, required this.amountMinor, required this.sign, this.removableId});
  final String label;
  final String? calc;
  final int amountMinor;
  final int sign;
  final String? removableId;
}

int _n(Object? v) => v is num ? v.toInt() : 0;
num _num(Object? v) => v is num ? v : 0;
String _str(Object? v) => v is String ? v : '';

SlipRow describeLine(SlipLine l, String currency, L10n t, String locale) {
  final d = l.detail;
  String money(int minor, [String? cur]) => payMoney(minor, cur ?? currency, locale);
  SlipRow out(String label, [String? calc, String? removableId]) =>
      SlipRow(label: label, calc: calc, amountMinor: l.amountMinor, sign: l.sign, removableId: removableId);
  String advCur() => d['advanceCurrency'] is String ? d['advanceCurrency']! as String : currency;

  String? adhocCalc() {
    final own = _str(d['currency']).isEmpty ? currency : _str(d['currency']);
    final reason = _str(d['reason']);
    final conv = own == currency ? '' : t.prOriginalAmount(money(_n(d['originalMinor']), own), money(l.amountMinor));
    final text = [conv, reason != _str(d['name']) ? reason : ''].where((x) => x.isNotEmpty).join(' · ');
    return text.isEmpty ? null : text;
  }

  String trials() => _n(d['trialLessons']) > 0 ? t.prHoursTrials(_n(d['trialLessons'])) : '';

  switch (l.key) {
    case 'base':
      return out(
        t.prLineBase,
        d['originalCurrency'] != null
            ? t.prLineBaseOriginal(money(_n(d['originalMinor']), _str(d['originalCurrency'])))
            : t.prLineBaseCalc,
      );
    case 'item':
      final own = _str(d['currency']).isEmpty ? currency : _str(d['currency']);
      final conv = own == currency ? '' : t.prConvTo(money(l.amountMinor));
      return out(_str(d['name']), t.prItemCalc('${_n(d['count'])}', money(_n(d['unitMinor']), own), conv));
    case 'hours':
      return out(t.prLineHours, t.prLineHoursCalc(money(_n(d['hourlyMinor'])), hoursText(_n(d['minutes'])), _n(d['lessons']), trials()));
    case 'group_hours':
      final mixed = d['hourlyMinor'] == null;
      return out(
        t.prLineGroupHours,
        mixed
            ? t.prGroupHoursMixed(hoursText(_n(d['minutes'])), _n(d['lessons']), trials())
            : t.prGroupHoursCalc(money(_n(d['hourlyMinor'])), hoursText(_n(d['minutes'])), _n(d['lessons']), trials()),
      );
    case 'tier_hours':
      final reason = t.prTierReason(_n(d['students']), money(_n(d['hourlyMinor'])));
      return out(t.prTierHours, t.prTierReasonHours(reason, hoursText(_n(d['minutes'])), _n(d['lessons'])));
    case 'kpi':
      return out(
        t.prLineKpi,
        d['perHourMinor'] != null
            ? t.prKpiHourly(money(_n(d['perHourMinor'])), hoursText(_n(d['minutes'])))
            : (d['timeKind'] == 'full' ? t.prKpiFull : t.prKpiPart),
      );
    case 'name_request':
      return out(t.prNameRequest, t.prNameRequestCalc(money(_n(d['perLessonMinor'])), _n(d['lessons'])));
    case 'sales_commission' || 'renewal_3m' || 'renewal_6m' || 'cross_sell':
      final label = switch (l.key) {
        'sales_commission' => t.prSalesCommission,
        'renewal_3m' => t.prRenewal3m,
        'renewal_6m' => t.prRenewal6m,
        _ => t.prCrossSell,
      };
      if (d['rateSet'] == false) return out(label, t.prAwardUnset('${_n(d['count'])}'));
      return out(label, t.prAwardCalcUsd('${_n(d['count'])}', money(_n(d['perMinor'])), money(_n(d['usdMinor']), 'USD')));
    case 'bonus' || 'deduction':
      final bonus = l.key == 'bonus';
      if (_str(d['name']).isNotEmpty) return out(_str(d['name']), adhocCalc(), _str(d['id']));
      final source = _str(d['source']);
      final head = '${bonus ? t.prBonus : t.prDeduction}: ${_str(d['reason'])}';
      return out(
        head,
        source == 'manual' ? null : (source == 'discipline' ? t.prFromDiscipline : t.prFromFile),
        source == 'manual' ? _str(d['id']) : null,
      );
    case 'advance':
      return out(t.prLineAdvance, t.prAdvanceSummary(money(_n(d['advanceMinor']), advCur()), money(_n(d['takenMinor']), advCur()), money(_n(d['remainingMinor']), advCur())));
  }
  // An unknown line key (a newer server): shown by its own key, never hidden or guessed.
  return out(l.key, _num(d['count']) > 0 ? '${_num(d['count'])}' : null);
}

/// The KPI added and the grant added, as their own highlighted lines (only when such a line exists).
({int? kpiMinor, int? grantMinor}) slipHighlights(SlipView s) {
  int? sum(String key) {
    final ls = s.lines.where((l) => l.key == key);
    return ls.isEmpty ? null : ls.fold<int>(0, (t, l) => t + l.amountMinor);
  }
  return (kpiMinor: sum('kpi'), grantMinor: sum('bonus'));
}
