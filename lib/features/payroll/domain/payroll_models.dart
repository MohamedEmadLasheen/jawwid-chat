/// المرتبات (payroll engine, PD-82/84/86/87/88) wire models. Amounts are integer minor units. The server
/// decides every read and write: these classes only carry its answers (`canInput`, `canApprove`,
/// `canReturn`, `canSubmit`... are drawn as given; no role name is ever consulted).
library;

int _i(Object? v) => v is num ? v.toInt() : 0;
int? _iOrNull(Object? v) => v is num ? v.toInt() : null;
String _s(Object? v) => v is String ? v : '';
String? _sOrNull(Object? v) => v is String && v.isNotEmpty ? v : null;
bool _b(Object? v) => v == true;
Map<String, Object?> _m(Object? v) => v is Map ? Map<String, Object?>.from(v) : const {};
List<Map<String, Object?>> _l(Object? v) =>
    v is List ? [for (final e in v) if (e is Map) Map<String, Object?>.from(e)] : const [];

/// The five payroll departments.
enum PayDept {
  teaching,
  sales,
  operations,
  supervision,
  marketing;

  static PayDept? tryParse(Object? v) {
    for (final d in values) {
      if (d.name == v) return d;
    }
    return null;
  }
}

enum PayeeKind {
  teacher,
  staff,
  former;

  static PayeeKind parse(Object? v) => values.firstWhere((k) => k.name == v, orElse: () => PayeeKind.teacher);
}

enum SlipStatus {
  draft,
  submitted,
  approved,
  paid;

  static SlipStatus parse(Object? v) => values.firstWhere((s) => s.name == v, orElse: () => SlipStatus.draft);
}

/// `GET /payroll-engine/access`. `enabled` false or no departments: nothing of payroll is drawn.
class PayrollAccess {
  const PayrollAccess({required this.enabled, required this.isOwner, required this.canSubmit, required this.departments});

  final bool enabled;
  final bool isOwner;
  final bool canSubmit;
  final List<PayrollDeptAccess> departments;

  bool get hasAny => enabled && departments.isNotEmpty;

  factory PayrollAccess.fromJson(Map<String, Object?> j) => PayrollAccess(
    enabled: _b(j['enabled']),
    isOwner: _b(j['isOwner']),
    canSubmit: _b(j['canSubmit']),
    departments: [
      for (final d in _l(j['departments']))
        if (PayDept.tryParse(d['dept']) != null)
          PayrollDeptAccess(dept: PayDept.tryParse(d['dept'])!, canInput: _b(d['canInput']), canApprove: _b(d['canApprove'])),
    ],
  );
}

class PayrollDeptAccess {
  const PayrollDeptAccess({required this.dept, required this.canInput, required this.canApprove});
  final PayDept dept;
  final bool canInput;
  final bool canApprove;
}

class ReturnNote {
  const ReturnNote({required this.note, this.byName, this.scope});
  final String note;
  final String? byName;
  final String? scope;

  static ReturnNote? tryParse(Object? v) {
    final j = _m(v);
    final note = _sOrNull(j['note']);
    if (note == null) return null;
    return ReturnNote(note: note, byName: _sOrNull(j['byName']), scope: _sOrNull(j['scope']));
  }
}

enum SubmissionStatus { open, submitted, approved }

/// One department behind a payroll department and where its month stands.
class DeptSubmission {
  const DeptSubmission({
    required this.id,
    required this.name,
    required this.status,
    required this.people,
    required this.canSubmit,
    required this.canWithdraw,
    this.submittedByName,
    this.returnNote,
  });

  final String id;
  final String name;
  final SubmissionStatus status;
  final int people;
  final bool canSubmit;
  final bool canWithdraw;
  final String? submittedByName;
  final ReturnNote? returnNote;

  factory DeptSubmission.fromJson(Map<String, Object?> j) => DeptSubmission(
    id: _s(j['id']),
    name: _s(j['name']),
    status: SubmissionStatus.values.firstWhere((s) => s.name == j['status'], orElse: () => SubmissionStatus.open),
    people: _i(j['people']),
    canSubmit: _b(j['canSubmit']),
    canWithdraw: _b(j['canWithdraw']),
    submittedByName: _sOrNull(j['submittedByName']),
    returnNote: ReturnNote.tryParse(j['returnNote']),
  );
}

class SlipLine {
  const SlipLine({required this.key, required this.sign, required this.amountMinor, required this.detail});
  final String key;
  final int sign;
  final int amountMinor;
  final Map<String, Object?> detail;

  factory SlipLine.fromJson(Map<String, Object?> j) =>
      SlipLine(key: _s(j['key']), sign: _i(j['sign']) < 0 ? -1 : 1, amountMinor: _i(j['amount_minor'] ?? j['amountMinor']), detail: _m(j['detail']));
}

class SlipItem {
  const SlipItem({required this.id, required this.name, required this.kind, required this.unitMinor, required this.currency, required this.count});
  final String id;
  final String name;
  final String kind;
  final int unitMinor;
  final String currency;
  final int count;

  factory SlipItem.fromJson(Map<String, Object?> j) => SlipItem(
    id: _s(j['id']),
    name: _s(j['name']),
    kind: _s(j['kind']),
    unitMinor: _i(j['unitMinor']),
    currency: _s(j['currency']).isEmpty ? 'EGP' : _s(j['currency']),
    count: _i(j['count']),
  );
}

class TeacherMonthStats {
  const TeacherMonthStats({
    required this.lessonsWithReport,
    required this.minutesWithReport,
    required this.trialsSubscribed,
    required this.trialsNotSubscribed,
    required this.absences,
    required this.lateness,
    required this.apologies,
    required this.disciplineDeductions,
    required this.disciplineDeductionMinor,
    required this.disciplineUnpriced,
  });
  final int lessonsWithReport;
  final int minutesWithReport;
  final int trialsSubscribed;
  final int trialsNotSubscribed;
  final int absences;
  final int lateness;
  final int apologies;
  final int disciplineDeductions;
  final int disciplineDeductionMinor;
  final int disciplineUnpriced;

  static TeacherMonthStats? tryParse(Object? v) {
    if (v is! Map) return null;
    final j = Map<String, Object?>.from(v);
    return TeacherMonthStats(
      lessonsWithReport: _i(j['lessonsWithReport']),
      minutesWithReport: _i(j['minutesWithReport']),
      trialsSubscribed: _i(j['trialsSubscribed']),
      trialsNotSubscribed: _i(j['trialsNotSubscribed']),
      absences: _i(j['absences']),
      lateness: _i(j['lateness']),
      apologies: _i(j['apologies']),
      disciplineDeductions: _i(j['disciplineDeductions']),
      disciplineDeductionMinor: _i(j['disciplineDeductionMinor']),
      disciplineUnpriced: _i(j['disciplineUnpriced']),
    );
  }
}

class SlipRate {
  const SlipRate({required this.egpPerUsd, required this.frozen, this.date, this.source});
  final num egpPerUsd;
  final bool frozen;
  final String? date;
  final String? source;

  static SlipRate? tryParse(Object? v) {
    if (v is! Map) return null;
    final j = Map<String, Object?>.from(v);
    final r = j['egpPerUsd'];
    if (r is! num) return null;
    return SlipRate(egpPerUsd: r, frozen: _b(j['frozen']), date: _sOrNull(j['date']), source: _sOrNull(j['source']));
  }
}

class SlipActivity {
  const SlipActivity({required this.at, required this.action, required this.detail, this.byName});
  final String at;
  final String? byName;
  final String action;
  final Map<String, Object?> detail;
}

class SlipUnapproval {
  const SlipUnapproval({required this.at, required this.reason, this.byName});
  final String at;
  final String? byName;
  final String reason;
}

class SlipWarning {
  const SlipWarning({required this.code, required this.count});
  final String code;
  final int count;
}

class SlipView {
  const SlipView({
    required this.key,
    required this.month,
    required this.status,
    required this.payeeKind,
    required this.payeeId,
    required this.payeeName,
    required this.dept,
    required this.currency,
    required this.lines,
    required this.earningsMinor,
    required this.deductionsMinor,
    required this.netMinor,
    required this.blockers,
    required this.warnings,
    required this.kpiHit,
    required this.canInput,
    required this.canApprove,
    required this.canUnapprove,
    required this.canMarkPaid,
    required this.canReturn,
    required this.unapprovals,
    required this.items,
    required this.activity,
    this.teacherType,
    this.subject,
    this.stats,
    this.sentAt,
    this.usdNetMinor,
    this.usdRate,
    this.approvedAt,
    this.paidAt,
    this.rate,
    this.returnNote,
  });

  final String key;
  final String month;
  final SlipStatus status;
  final PayeeKind payeeKind;
  final String payeeId;
  final String payeeName;
  final PayDept? dept;
  final String? teacherType;
  final String? subject;
  final String currency;
  final List<SlipLine> lines;
  final int earningsMinor;
  final int deductionsMinor;
  final int netMinor;
  final List<String> blockers;
  final List<SlipWarning> warnings;
  final bool kpiHit;
  final TeacherMonthStats? stats;
  final String? sentAt;
  final int? usdNetMinor;
  final num? usdRate;
  final String? approvedAt;
  final String? paidAt;
  final bool canInput;
  final bool canApprove;
  final bool canUnapprove;
  final bool canMarkPaid;
  final bool canReturn;
  final List<SlipUnapproval> unapprovals;
  final List<SlipItem> items;
  final SlipRate? rate;
  final ReturnNote? returnNote;
  final List<SlipActivity> activity;

  bool get isSent => sentAt != null;

  factory SlipView.fromJson(Map<String, Object?> j) {
    final payee = _m(j['payee']);
    final usd = j['usd'] is Map ? _m(j['usd']) : null;
    return SlipView(
      key: _s(j['key']),
      month: _s(j['month']),
      status: SlipStatus.parse(j['status']),
      payeeKind: PayeeKind.parse(payee['kind']),
      payeeId: _s(payee['id']),
      payeeName: _s(payee['name']),
      dept: PayDept.tryParse(payee['dept']),
      teacherType: _sOrNull(payee['teacherType']),
      subject: _sOrNull(payee['subject']),
      currency: _s(j['currency']).isEmpty ? 'EGP' : _s(j['currency']),
      lines: [for (final l in _l(j['lines'])) SlipLine.fromJson(l)],
      earningsMinor: _i(j['earningsMinor']),
      deductionsMinor: _i(j['deductionsMinor']),
      netMinor: _i(j['netMinor']),
      blockers: [for (final b in (j['blockers'] is List ? j['blockers']! as List : const [])) if (b is String) b],
      warnings: [for (final w in _l(j['warnings'])) SlipWarning(code: _s(w['code']), count: _i(w['count']))],
      kpiHit: _b(j['kpiHit']),
      stats: TeacherMonthStats.tryParse(j['stats']),
      sentAt: _sOrNull(j['sentAt']),
      usdNetMinor: usd == null ? null : _iOrNull(usd['netUsdMinor']),
      usdRate: usd == null ? null : (usd['rateUnitsPerUsd'] is num ? usd['rateUnitsPerUsd']! as num : null),
      approvedAt: _sOrNull(j['approvedAt']),
      paidAt: _sOrNull(j['paidAt']),
      canInput: _b(j['canInput']),
      canApprove: _b(j['canApprove']),
      canUnapprove: _b(j['canUnapprove']),
      canMarkPaid: _b(j['canMarkPaid']),
      canReturn: _b(j['canReturn']),
      unapprovals: [
        for (final u in _l(j['unapprovals'])) SlipUnapproval(at: _s(u['at']), byName: _sOrNull(u['byName']), reason: _s(u['reason'])),
      ],
      items: [for (final i in _l(j['items'])) SlipItem.fromJson(i)],
      rate: SlipRate.tryParse(j['rate']),
      returnNote: ReturnNote.tryParse(j['returnNote']),
      activity: [
        for (final a in _l(j['activity']))
          SlipActivity(at: _s(a['at']), byName: _sOrNull(a['byName']), action: _s(a['action']), detail: _m(a['detail'])),
      ],
    );
  }
}

class DeptTotals {
  const DeptTotals({required this.draft, required this.submitted, required this.approved, required this.paid});
  final int draft;
  final int submitted;
  final int approved;
  final int paid;
}

/// `GET /payroll-engine/departments/:dept?month=`.
class DeptList {
  const DeptList({required this.month, required this.dept, required this.locked, required this.slips, required this.departments, required this.totals});
  final String month;
  final PayDept dept;
  final bool locked;
  final List<SlipView> slips;
  final List<DeptSubmission> departments;
  final DeptTotals totals;

  factory DeptList.fromJson(Map<String, Object?> j) {
    final t = _m(j['totals']);
    return DeptList(
      month: _s(j['month']),
      dept: PayDept.tryParse(j['dept']) ?? PayDept.teaching,
      locked: _b(j['locked']),
      slips: [for (final s in _l(j['slips'])) SlipView.fromJson(s)],
      departments: [for (final d in _l(j['departments'])) DeptSubmission.fromJson(d)],
      totals: DeptTotals(draft: _i(t['draftCount']), submitted: _i(t['submittedCount']), approved: _i(t['approvedCount']), paid: _i(t['paidCount'])),
    );
  }
}

class ApproveDeptResult {
  const ApproveDeptResult({required this.approved, required this.skippedNames});
  final int approved;
  final List<String> skippedNames;

  factory ApproveDeptResult.fromJson(Map<String, Object?> j) =>
      ApproveDeptResult(approved: _i(j['approved']), skippedNames: [for (final s in _l(j['skipped'])) _s(s['name'])]);
}

class AdvanceInstallment {
  const AdvanceInstallment({required this.month, required this.amountMinor});
  final String month;
  final int amountMinor;
}

class Advance {
  const Advance({
    required this.id,
    required this.currency,
    required this.amountMinor,
    required this.installmentMinor,
    required this.startMonth,
    required this.takenMinor,
    required this.remainingMinor,
    required this.installments,
    required this.canDelete,
    this.note,
  });
  final String id;
  final String currency;
  final int amountMinor;
  final int installmentMinor;
  final String startMonth;
  final int takenMinor;
  final int remainingMinor;
  final List<AdvanceInstallment> installments;
  final bool canDelete;
  final String? note;
}

class AdvanceList {
  const AdvanceList({required this.canInput, required this.canSetInstallment, required this.needsSalary, required this.advances, required this.remainingMinor});
  final bool canInput;
  final bool canSetInstallment;
  final bool needsSalary;
  final List<Advance> advances;
  final int remainingMinor;

  factory AdvanceList.fromJson(Map<String, Object?> j) => AdvanceList(
    canInput: _b(j['canInput']),
    canSetInstallment: _b(j['canSetInstallment']),
    needsSalary: _b(j['needsSalary']),
    remainingMinor: _i(j['remainingMinor']),
    advances: [
      for (final a in _l(j['advances']))
        Advance(
          id: _s(a['id']),
          currency: _s(a['currency']).isEmpty ? 'EGP' : _s(a['currency']),
          amountMinor: _i(a['amountMinor']),
          installmentMinor: _i(a['installmentMinor']),
          startMonth: _s(a['startMonth']),
          takenMinor: _i(a['takenMinor']),
          remainingMinor: _i(a['remainingMinor']),
          canDelete: _b(a['canDelete']),
          note: _sOrNull(a['note']),
          installments: [for (final n in _l(a['installments'])) AdvanceInstallment(month: _s(n['month']), amountMinor: _i(n['amountMinor']))],
        ),
    ],
  );
}

/// PD-88: a number with the same number of the compared month (this app does not compare; only `value`).
class SummaryMetric {
  const SummaryMetric(this.value);
  final int value;
  factory SummaryMetric.parse(Object? v) => SummaryMetric(_i(_m(v)['value']));
}

class SummaryStatuses {
  const SummaryStatuses({required this.draft, required this.submitted, required this.approved, required this.paid});
  final int draft;
  final int submitted;
  final int approved;
  final int paid;
  factory SummaryStatuses.parse(Object? v) {
    final j = _m(v);
    return SummaryStatuses(
      draft: SummaryMetric.parse(j['draft']).value,
      submitted: SummaryMetric.parse(j['submitted']).value,
      approved: SummaryMetric.parse(j['approved']).value,
      paid: SummaryMetric.parse(j['paid']).value,
    );
  }
}

class SummaryAdvances {
  const SummaryAdvances({required this.outstanding, required this.deducted});
  final int outstanding;
  final int deducted;
  static SummaryAdvances? tryParse(Object? v) {
    if (v is! Map) return null;
    final j = Map<String, Object?>.from(v);
    return SummaryAdvances(outstanding: SummaryMetric.parse(j['outstanding']).value, deducted: SummaryMetric.parse(j['deducted']).value);
  }
}

class SummaryItem {
  const SummaryItem({required this.key, required this.name, required this.kind, required this.adhoc, required this.count, required this.amountMinor});
  final String key;
  final String name;
  final String kind;
  final bool adhoc;
  final int count;
  final int amountMinor;
}

/// `GET /payroll-engine/summary/academy` (super admin only; the server refuses everyone else).
class AcademySummary {
  const AcademySummary({required this.people, required this.totalMinor, required this.statuses, required this.noRate, required this.departments, this.advances});
  final int people;
  final int totalMinor;
  final SummaryStatuses statuses;
  final int noRate;
  final List<({PayDept dept, int people, int totalMinor})> departments;
  final SummaryAdvances? advances;

  factory AcademySummary.fromJson(Map<String, Object?> j) => AcademySummary(
    people: SummaryMetric.parse(j['people']).value,
    totalMinor: SummaryMetric.parse(j['total']).value,
    statuses: SummaryStatuses.parse(j['statuses']),
    noRate: _i(j['noRate']),
    advances: SummaryAdvances.tryParse(j['advances']),
    departments: [
      for (final d in _l(j['departments']))
        if (PayDept.tryParse(d['dept']) != null)
          (dept: PayDept.tryParse(d['dept'])!, people: SummaryMetric.parse(d['people']).value, totalMinor: SummaryMetric.parse(d['total']).value),
    ],
  );
}

class DeptSummary {
  const DeptSummary({
    required this.people,
    required this.totalMinor,
    required this.baseMinor,
    required this.itemsMinor,
    required this.otherMinor,
    required this.statuses,
    required this.items,
    required this.noRate,
    this.hoursTaughtMinutes,
    this.hoursPaidMinutes,
    this.advances,
  });
  final int people;
  final int totalMinor;
  final int baseMinor;
  final int itemsMinor;
  final int otherMinor;
  final SummaryStatuses statuses;
  final List<SummaryItem> items;
  final int noRate;
  final int? hoursTaughtMinutes;
  final int? hoursPaidMinutes;
  final SummaryAdvances? advances;

  factory DeptSummary.fromJson(Map<String, Object?> j) {
    final hours = j['hours'] is Map ? _m(j['hours']) : null;
    return DeptSummary(
      people: SummaryMetric.parse(j['people']).value,
      totalMinor: SummaryMetric.parse(j['total']).value,
      baseMinor: SummaryMetric.parse(j['base']).value,
      itemsMinor: SummaryMetric.parse(j['itemsTotal']).value,
      otherMinor: SummaryMetric.parse(j['other']).value,
      statuses: SummaryStatuses.parse(j['statuses']),
      noRate: _i(j['noRate']),
      advances: SummaryAdvances.tryParse(j['advances']),
      hoursTaughtMinutes: hours == null ? null : SummaryMetric.parse(hours['taught']).value,
      hoursPaidMinutes: hours == null ? null : SummaryMetric.parse(hours['paid']).value,
      items: [
        for (final i in _l(j['items']))
          SummaryItem(
            key: _s(i['key']),
            name: _s(i['name']),
            kind: _s(i['kind']),
            adhoc: i['source'] == 'adhoc',
            count: SummaryMetric.parse(i['count']).value,
            amountMinor: SummaryMetric.parse(i['amount']).value,
          ),
      ],
    );
  }
}
