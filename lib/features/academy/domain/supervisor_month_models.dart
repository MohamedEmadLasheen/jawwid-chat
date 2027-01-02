import 'json_read.dart';

/// حصيلة المشرفات (PD-103, `/supervisor-month`) wire models. Amounts are integer minor units. Read only.

/// What was paid, per currency, and the pound total when every currency has a rate (`egpMinor`), else null.
class SvmMoney {
  const SvmMoney({required this.byCurrency, required this.egpMinor});
  final Map<String, int> byCurrency;
  final int? egpMinor;

  factory SvmMoney.fromJson(Object? json) {
    final m = asMap(json);
    final by = asMap(m['byCurrency']);
    return SvmMoney(
      byCurrency: {for (final e in by.entries) if (e.value is num && (e.value as num) != 0) e.key: (e.value as num).toInt()},
      egpMinor: asIntOrNull(m['egpMinor']),
    );
  }

  bool get isEmpty => byCurrency.isEmpty;
}

class SvmDept {
  const SvmDept({required this.id, required this.kind, required this.name});
  final String id;
  final String kind;
  final String name;

  bool get isSales => kind == 'sales';

  static SvmDept? fromJson(Object? json) {
    final m = asMap(json);
    final id = asStr(m['id']);
    if (id == null) return null;
    return SvmDept(id: id, kind: asStr(m['kind']) ?? '', name: asStr(m['name']) ?? '');
  }
}

/// The month's dollar rate; absent until it is set on the payroll page.
class SvmRate {
  const SvmRate({required this.egpPerUsd});
  final num egpPerUsd;

  static SvmRate? fromJson(Object? json) {
    final m = asMap(json);
    final r = m['egpPerUsd'];
    return r is num ? SvmRate(egpPerUsd: r) : null;
  }
}

class SvmRow {
  const SvmRow({
    required this.staffId,
    required this.name,
    required this.department,
    required this.total,
    required this.newCount,
    required this.renewal,
    required this.returning,
    required this.added,
  });
  final String staffId;
  final String name;
  final SvmDept? department;
  final SvmMoney total;
  final int newCount;
  final int renewal;
  final int returning;
  final int added;

  factory SvmRow.fromJson(Map<String, Object?> m) => SvmRow(
    staffId: asStr(m['staffId']) ?? '',
    name: asStr(m['name']) ?? '',
    department: SvmDept.fromJson(m['department']),
    total: SvmMoney.fromJson(m['total']),
    newCount: asInt(m['new']),
    renewal: asInt(m['renewal']),
    returning: asInt(m['returning']),
    added: asInt(m['added']),
  );
}

class SvmUndecided {
  const SvmUndecided({
    required this.key,
    required this.reason,
    required this.name,
    required this.familyName,
    required this.paidOn,
    required this.amountMinor,
    required this.currency,
    required this.supervisorName,
  });
  final String key;
  final String reason;
  final String? name;
  final String? familyName;
  final String paidOn;
  final int amountMinor;
  final String currency;
  final String? supervisorName;

  factory SvmUndecided.fromJson(Map<String, Object?> m) => SvmUndecided(
    key: '${asStr(m['source']) ?? ''}:${asStr(m['paymentId']) ?? ''}',
    reason: asStr(m['reason']) ?? '',
    name: asStr(m['name']),
    familyName: asStr(m['familyName']),
    paidOn: asStr(m['paidOn']) ?? '',
    amountMinor: asInt(m['amountMinor']),
    currency: asStr(m['currency']) ?? '',
    supervisorName: asStr(m['supervisorName']),
  );
}

class SvmMonthList {
  const SvmMonthList({
    required this.month,
    required this.rate,
    required this.rows,
    required this.total,
    required this.totalNew,
    required this.totalRenewal,
    required this.totalReturning,
    required this.totalAdded,
    required this.undecidedMoney,
    required this.undecided,
  });
  final String month;
  final SvmRate? rate;
  final List<SvmRow> rows;
  final SvmMoney total;
  final int totalNew;
  final int totalRenewal;
  final int totalReturning;
  final int totalAdded;
  final SvmMoney undecidedMoney;
  final List<SvmUndecided> undecided;

  /// The pound total is drawn ONLY when the month's dollar rate is set AND the server computed it.
  int? get egpTotal => rate != null ? total.egpMinor : null;

  factory SvmMonthList.fromJson(Object? json) {
    final m = asMap(json);
    final t = asMap(m['total']);
    final u = asMap(m['undecided']);
    return SvmMonthList(
      month: asStr(m['month']) ?? '',
      rate: SvmRate.fromJson(m['rate']),
      rows: [for (final r in asMapList(m['rows'])) SvmRow.fromJson(r)],
      total: SvmMoney.fromJson(t['money']),
      totalNew: asInt(t['new']),
      totalRenewal: asInt(t['renewal']),
      totalReturning: asInt(t['returning']),
      totalAdded: asInt(t['added']),
      undecidedMoney: SvmMoney.fromJson(u['money']),
      undecided: [for (final r in asMapList(u['items'])) SvmUndecided.fromJson(r)],
    );
  }
}

enum SvmType {
  newStudent,
  renewal,
  returning,
  added,
  unknown;

  static SvmType parse(String? s) => switch (s) {
    'new' => newStudent,
    'renewal' => renewal,
    'returning' => returning,
    'added' => added,
    _ => unknown,
  };
}

/// One student's line of the month ("each student by name").
class SvmStudentLine {
  const SvmStudentLine({
    required this.name,
    required this.type,
    required this.subject,
    required this.length,
    required this.planMonths,
    required this.lessonsIncluded,
    required this.commission,
    required this.amountMinor,
    required this.currency,
    required this.paidOn,
    required this.counted,
    required this.instalment,
  });
  final String name;
  final SvmType type;
  final String subject;
  final String length;
  final int? planMonths;
  final int? lessonsIncluded;
  final String? commission;
  final int amountMinor;
  final String currency;
  final String paidOn;
  final bool counted;
  final bool instalment;

  factory SvmStudentLine.fromJson(Map<String, Object?> m) => SvmStudentLine(
    name: asStr(m['name']) ?? '',
    type: SvmType.parse(asStr(m['type'])),
    subject: asStr(m['subject']) ?? '',
    length: asStr(m['length']) ?? 'other',
    planMonths: asIntOrNull(m['planMonths']),
    lessonsIncluded: asIntOrNull(m['lessonsIncluded']),
    commission: asStr(m['commission']),
    amountMinor: asInt(m['amountMinor']),
    currency: asStr(m['currency']) ?? '',
    paidOn: asStr(m['paidOn']) ?? '',
    counted: m['counted'] != false,
    instalment: asBool(m['instalment']),
  );
}

class SvmTypeBlock {
  const SvmTypeBlock({required this.students, required this.money});
  final int students;
  final SvmMoney money;

  factory SvmTypeBlock.fromJson(Object? json) {
    final m = asMap(json);
    return SvmTypeBlock(students: asInt(m['students']), money: SvmMoney.fromJson(m['money']));
  }
}

class SvmSubject {
  const SvmSubject({required this.subject, required this.lengths});
  final String subject;
  final Map<String, int> lengths;
}

class SvmOverdue {
  const SvmOverdue({required this.name, required this.amountMinor, required this.currency, required this.dueOn});
  final String name;
  final int amountMinor;
  final String currency;
  final String dueOn;
}

class SvmDetail {
  const SvmDetail({
    required this.staffId,
    required this.name,
    required this.department,
    required this.total,
    required this.families,
    required this.students,
    required this.byType,
    required this.bySubject,
    required this.collected,
    required this.overdueMoney,
    required this.overdue,
    required this.added,
    required this.studentLines,
  });
  final String staffId;
  final String name;
  final SvmDept? department;
  final SvmMoney total;
  final int families;
  final int students;
  final Map<SvmType, SvmTypeBlock> byType;
  final List<SvmSubject> bySubject;
  final SvmMoney collected;
  final SvmMoney overdueMoney;
  final List<SvmOverdue> overdue;
  final List<SvmStudentLine> added;
  final List<SvmStudentLine> studentLines;

  factory SvmDetail.fromJson(Object? json) {
    final m = asMap(json);
    final bt = asMap(m['byType']);
    final inst = asMap(m['instalments']);
    final od = asMap(inst['overdue']);
    return SvmDetail(
      staffId: asStr(m['staffId']) ?? '',
      name: asStr(m['name']) ?? '',
      department: SvmDept.fromJson(m['department']),
      total: SvmMoney.fromJson(m['total']),
      families: asInt(m['families']),
      students: asInt(m['students']),
      byType: {
        for (final t in const [SvmType.newStudent, SvmType.renewal, SvmType.returning, SvmType.added])
          t: SvmTypeBlock.fromJson(bt[switch (t) {
            SvmType.newStudent => 'new',
            SvmType.renewal => 'renewal',
            SvmType.returning => 'returning',
            _ => 'added',
          }]),
      },
      bySubject: [
        for (final s in asMapList(m['bySubject']))
          SvmSubject(
            subject: asStr(s['subject']) ?? '',
            lengths: {for (final e in asMap(s['lengths']).entries) e.key: asInt(e.value)},
          ),
      ],
      collected: SvmMoney.fromJson(inst['collected']),
      overdueMoney: SvmMoney.fromJson(od['money']),
      overdue: [
        for (final o in asMapList(od['students']))
          SvmOverdue(
            name: asStr(o['name']) ?? '',
            amountMinor: asInt(o['amountMinor']),
            currency: asStr(o['currency']) ?? '',
            dueOn: asStr(o['dueOn']) ?? '',
          ),
      ],
      added: [for (final l in asMapList(m['added'])) SvmStudentLine.fromJson(l)],
      studentLines: [for (final l in asMapList(m['studentLines'])) SvmStudentLine.fromJson(l)],
    );
  }
}

/// `GET /supervisor-month/:staffId` answers `{ month, rate, detail }`.
class SvmMonthDetail {
  const SvmMonthDetail({required this.rate, required this.detail});
  final SvmRate? rate;
  final SvmDetail detail;

  int? get egpTotal => rate != null ? detail.total.egpMinor : null;

  factory SvmMonthDetail.fromJson(Object? json) {
    final m = asMap(json);
    return SvmMonthDetail(rate: SvmRate.fromJson(m['rate']), detail: SvmDetail.fromJson(m['detail']));
  }
}
