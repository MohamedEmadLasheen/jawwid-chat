import 'json_read.dart';

/// The Academy's financial summary (read only): money in (`/money-in`), expenses (`/money-out`) and the month
/// result (`/month-result`). Every *Usd / usdMinor is an integer of cents. The server decides each request; a
/// feature that is off answers `enabled: false` (or a refusal) and nothing of it is drawn.

class FinanceAccess {
  const FinanceAccess({required this.enabled});
  final bool enabled;

  factory FinanceAccess.fromJson(Object? json) => FinanceAccess(enabled: asBool(asMap(json)['enabled']));
}

class MoneyInRow {
  const MoneyInRow({
    required this.key,
    required this.familyName,
    required this.method,
    required this.amountMinor,
    required this.currency,
    required this.usdMinor,
    required this.paidOn,
    required this.department,
    required this.voided,
  });
  final String key;
  final String? familyName;
  final String method;
  final int amountMinor;
  final String currency;
  final int usdMinor;
  final String paidOn;
  final String department;
  final bool voided;

  factory MoneyInRow.fromJson(Map<String, Object?> m) => MoneyInRow(
    key: '${asStr(m['source']) ?? ''}:${asStr(m['id']) ?? ''}',
    familyName: asStr(m['familyName']),
    method: asStr(m['method']) ?? '',
    amountMinor: asInt(m['amountMinor']),
    currency: asStr(m['currency']) ?? '',
    usdMinor: asInt(m['usdMinor']),
    paidOn: asStr(m['paidOn']) ?? '',
    department: asStr(m['department']) ?? '',
    voided: asBool(m['voided']),
  );
}

class MoneyInMonth {
  const MoneyInMonth({
    required this.month,
    required this.booksStarted,
    required this.rows,
    required this.totalUsdMinor,
    required this.count,
    required this.salesUsdMinor,
    required this.operationsUsdMinor,
  });
  final String month;
  final bool booksStarted;
  final List<MoneyInRow> rows;
  final int totalUsdMinor;
  final int count;
  final int salesUsdMinor;
  final int operationsUsdMinor;

  factory MoneyInMonth.fromJson(Object? json) {
    final m = asMap(json);
    final t = asMap(m['totals']);
    return MoneyInMonth(
      month: asStr(m['month']) ?? '',
      booksStarted: m['booksStarted'] != false,
      rows: [for (final r in asMapList(m['rows'])) MoneyInRow.fromJson(r)],
      totalUsdMinor: asInt(t['usdMinor']),
      count: asInt(t['count']),
      salesUsdMinor: asInt(asMap(t['sales'])['usdMinor']),
      operationsUsdMinor: asInt(asMap(t['operations'])['usdMinor']),
    );
  }
}

class MoneyOutRow {
  const MoneyOutRow({
    required this.id,
    required this.kind,
    required this.date,
    required this.departmentAr,
    required this.departmentEn,
    required this.accountAr,
    required this.accountEn,
    required this.currency,
    required this.amountMinor,
    required this.usdMinor,
    required this.note,
    required this.reversed,
  });
  final String id;
  final String kind;
  final String date;
  final String departmentAr;
  final String departmentEn;
  final String accountAr;
  final String accountEn;
  final String currency;
  final int amountMinor;
  final int usdMinor;
  final String? note;
  final bool reversed;

  factory MoneyOutRow.fromJson(Map<String, Object?> m) {
    final d = asMap(m['department']);
    final a = asMap(m['account']);
    return MoneyOutRow(
      id: asStr(m['id']) ?? '',
      kind: asStr(m['kind']) ?? 'expense',
      date: asStr(m['date']) ?? '',
      departmentAr: asStr(d['nameAr']) ?? '',
      departmentEn: asStr(d['nameEn']) ?? '',
      accountAr: asStr(a['nameAr']) ?? '',
      accountEn: asStr(a['nameEn']) ?? '',
      currency: asStr(m['currency']) ?? '',
      amountMinor: asInt(m['amountMinor']),
      usdMinor: asInt(m['usdMinor']),
      note: asStr(m['note']),
      reversed: asBool(m['reversed']),
    );
  }
}

class MoneyOutMonth {
  const MoneyOutMonth({required this.month, required this.booksStarted, required this.rows, required this.totalUsdMinor, required this.count});
  final String month;
  final bool booksStarted;
  final List<MoneyOutRow> rows;
  final int totalUsdMinor;
  final int count;

  factory MoneyOutMonth.fromJson(Object? json) {
    final m = asMap(json);
    final t = asMap(m['totals']);
    return MoneyOutMonth(
      month: asStr(m['month']) ?? '',
      booksStarted: m['booksStarted'] != false,
      rows: [for (final r in asMapList(m['rows'])) MoneyOutRow.fromJson(r)],
      totalUsdMinor: asInt(t['usdMinor']),
      count: asInt(t['count']),
    );
  }
}

/// `ready` | `books_not_started` | `before_books_start`.
enum MonthState {
  ready,
  booksNotStarted,
  beforeBooksStart;

  static MonthState parse(String? s) => switch (s) {
    'books_not_started' => booksNotStarted,
    'before_books_start' => beforeBooksStart,
    _ => ready,
  };
}

class ResultFigures {
  const ResultFigures({
    required this.key,
    required this.nameAr,
    required this.nameEn,
    required this.moneyInUsd,
    required this.outUsd,
    required this.adsUsd,
    required this.toolsUsd,
    required this.otherUsd,
    required this.salariesUsd,
    required this.resultUsd,
  });
  final String key;
  final String nameAr;
  final String nameEn;
  final int moneyInUsd;
  final int outUsd;
  final int adsUsd;
  final int toolsUsd;
  final int otherUsd;
  final int salariesUsd;
  final int resultUsd;

  factory ResultFigures.fromJson(Object? json) {
    final m = asMap(json);
    return ResultFigures(
      key: asStr(m['key']) ?? '',
      nameAr: asStr(m['nameAr']) ?? '',
      nameEn: asStr(m['nameEn']) ?? '',
      moneyInUsd: asInt(m['moneyInUsd']),
      outUsd: asInt(m['outUsd']),
      adsUsd: asInt(m['adsUsd']),
      toolsUsd: asInt(m['toolsUsd']),
      otherUsd: asInt(m['otherUsd']),
      salariesUsd: asInt(m['salariesUsd']),
      resultUsd: asInt(m['resultUsd']),
    );
  }
}

class MonthResultView {
  const MonthResultView({
    required this.month,
    required this.state,
    required this.locked,
    required this.lockedAt,
    required this.departments,
    required this.total,
    required this.perStudentUsd,
    required this.newStudents,
  });
  final String month;
  final MonthState state;
  final bool locked;
  final String? lockedAt;
  final List<ResultFigures> departments;
  final ResultFigures? total;
  final int? perStudentUsd;
  final int newStudents;

  factory MonthResultView.fromJson(Object? json) {
    final m = asMap(json);
    final cost = m['costPerStudent'];
    return MonthResultView(
      month: asStr(m['month']) ?? '',
      state: MonthState.parse(asStr(m['state'])),
      locked: asBool(m['locked']),
      lockedAt: asStr(m['lockedAt']),
      departments: [for (final d in asMapList(m['departments'])) ResultFigures.fromJson(d)],
      total: m['total'] is Map ? ResultFigures.fromJson(m['total']) : null,
      perStudentUsd: cost is Map ? asIntOrNull(cost['perStudentUsd']) : null,
      newStudents: cost is Map ? asInt(cost['students']) : 0,
    );
  }
}
