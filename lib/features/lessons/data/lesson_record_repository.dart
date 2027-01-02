import '../../../core/network/api_client.dart';
import '../../../shared/models/lesson.dart';
import '../../../shared/utils/app_clock.dart';

/// PD-15: a lesson's live report as the record shows it.
class LessonRecordReport {
  const LessonRecordReport({
    required this.draft,
    required this.version,
    this.deletedAt,
  });

  final LessonReportDraft draft;
  final int version;

  /// Set when the report was deleted and not resent.
  final DateTime? deletedAt;

  bool get isDeleted => deletedAt != null;
}

/// One lesson's record (`GET /lessons/:id`), as the management app reads it. The server decides who may open it.
class LessonRecord {
  const LessonRecord({
    required this.id,
    required this.learnerName,
    required this.teacherName,
    required this.startsAt,
    this.subjectName,
    this.outcome,
    this.apologyTiming,
    this.outcomeNote,
    this.excuseCategory,
    this.report,
  });

  final String id;
  final String learnerName;
  final String? subjectName;
  final String teacherName;
  final DateTime startsAt;

  /// `held`, `student_no_show`, `student_apology`, `teacher_apology`, `teacher_no_show`, `admin_cancelled`,
  /// `rescheduled`, `suspended`, `voided` or null (no outcome yet).
  final String? outcome;

  /// `before_start` | `after_start`, for a student's excuse.
  final String? apologyTiming;
  final String? outcomeNote;
  final String? excuseCategory;
  final LessonRecordReport? report;

  /// The lesson stands on a report that is still live.
  bool get hasLiveReport =>
      outcome == 'held' && report != null && !report!.isDeleted;

  /// An outcome exists and may be corrected (the web's rule; the server decides again).
  bool get isCorrectable =>
      outcome != null &&
      !const {'voided', 'rescheduled', 'suspended'}.contains(outcome);

  /// PD-35: the lesson started and has no report yet, so the teacher can be asked for it.
  bool reportOwed(DateTime now) =>
      (outcome == null || outcome == 'held') &&
      !hasLiveReport &&
      !startsAt.isAfter(now);
}

/// One line of a lesson's history: an outcome correction or a report revision.
class LessonHistoryEntry {
  const LessonHistoryEntry({
    required this.at,
    this.from,
    this.to,
    this.revision,
    this.reason,
  });

  final DateTime at;

  /// A correction: outcome codes.
  final String? from;
  final String? to;

  /// A report revision: `edit` | `delete` | `resend` | `restore`.
  final String? revision;
  final String? reason;
}

/// The lesson-record actions of the management app: one endpoint each. NO AUTHORIZATION LIVES HERE -- the server decides
/// (`lessons.manage` and the service's own rules) and its refusal reaches the caller intact
/// (`AppError.serverMessage`). Editing the report is [LessonRepository.editReport].
abstract interface class LessonRecordRepository {
  bool get isAvailable;

  /// `GET /lessons/:id`
  Future<LessonRecord> record(String lessonId);

  /// `GET /lessons/:id/history`, oldest first.
  Future<List<LessonHistoryEntry>> history(String lessonId);

  /// `POST /lessons/:id/correction` -- the outcome is rewritten with a [reason]; a held lesson with no report needs [report].
  Future<void> correct(
    String lessonId, {
    required String outcome,
    required String reason,
    String? apologyTiming,
    LessonReportDraft? report,
  });

  /// `POST /lessons/:id/report/delete` -- delete the report; with [resend] a corrected [report] is posted in its place.
  Future<void> deleteReport(
    String lessonId, {
    required String reason,
    required bool resend,
    LessonReportDraft? report,
  });

  /// `POST /lessons/:id/correction-requests` -- ask the teacher to correct (or, with [missing], file) the report.
  Future<void> requestCorrection(
    String lessonId, {
    required String reason,
    required bool missing,
  });
}

/// A build with no lesson server: offers nothing and refuses every write.
class NoLessonRecordRepository implements LessonRecordRepository {
  const NoLessonRecordRepository();

  static Never _no() =>
      throw UnsupportedError('no lesson server in this build');

  @override
  bool get isAvailable => false;
  @override
  Future<LessonRecord> record(String lessonId) async => _no();
  @override
  Future<List<LessonHistoryEntry>> history(String lessonId) async => _no();
  @override
  Future<void> correct(
    String lessonId, {
    required String outcome,
    required String reason,
    String? apologyTiming,
    LessonReportDraft? report,
  }) async => _no();
  @override
  Future<void> deleteReport(
    String lessonId, {
    required String reason,
    required bool resend,
    LessonReportDraft? report,
  }) async => _no();
  @override
  Future<void> requestCorrection(
    String lessonId, {
    required String reason,
    required bool missing,
  }) async => _no();
}

/// An in-memory lesson record, for tests and previews. It records every write and can refuse them.
class FakeLessonRecordRepository implements LessonRecordRepository {
  FakeLessonRecordRepository({
    required LessonRecord record,
    this.historyEntries = const [],
    this.refusal,
  }) : _initial = record;

  late LessonRecord current = _initial;
  final LessonRecord _initial;
  final List<LessonHistoryEntry> historyEntries;

  /// When set, every write and read throws it (the server's refusal).
  final Object? refusal;
  final calls = <String>[];
  final bodies = <Map<String, Object?>>[];

  @override
  bool get isAvailable => true;

  @override
  Future<LessonRecord> record(String lessonId) async {
    if (refusal != null) throw refusal!;
    return current;
  }

  @override
  Future<List<LessonHistoryEntry>> history(String lessonId) async {
    if (refusal != null) throw refusal!;
    return historyEntries;
  }

  @override
  Future<void> correct(
    String lessonId, {
    required String outcome,
    required String reason,
    String? apologyTiming,
    LessonReportDraft? report,
  }) async {
    calls.add('correct');
    bodies.add({
      'outcome': outcome,
      'reason': reason,
      'apologyTiming': apologyTiming,
      'report': report?.toJson(),
    });
    if (refusal != null) throw refusal!;
  }

  @override
  Future<void> deleteReport(
    String lessonId, {
    required String reason,
    required bool resend,
    LessonReportDraft? report,
  }) async {
    calls.add('delete');
    bodies.add({
      'reason': reason,
      'resend': resend,
      'report': report?.toJson(),
    });
    if (refusal != null) throw refusal!;
  }

  @override
  Future<void> requestCorrection(
    String lessonId, {
    required String reason,
    required bool missing,
  }) async {
    calls.add('request');
    bodies.add({'reason': reason, 'missing': missing});
    if (refusal != null) throw refusal!;
  }
}

class HttpLessonRecordRepository implements LessonRecordRepository {
  HttpLessonRecordRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  bool get isAvailable => true;

  static String? _text(Object? v) =>
      v is String && v.trim().isNotEmpty ? v : null;

  static List<String> _codes(Object? v) => [
    for (final c in (v as List?) ?? const [])
      if (c is String) c,
  ];

  @override
  Future<LessonRecord> record(String lessonId) async {
    final d =
        (await _client.get<Map<String, Object?>>('/lessons/$lessonId')).data ??
        const {};
    final learner = d['learner'] is Map ? d['learner'] as Map : const {};
    final teacher = d['teacher'] is Map ? d['teacher'] as Map : const {};
    final subject = d['subject'] is Map ? d['subject'] as Map : const {};
    final r = d['report'];
    return LessonRecord(
      id: d['id'] as String? ?? lessonId,
      learnerName: learner['name'] as String? ?? '',
      subjectName: _text(subject['name']),
      teacherName: teacher['name'] as String? ?? '',
      startsAt: AppClock.parse(d['startsAt']) ?? AppClock.now(),
      outcome: _text(d['outcome']),
      apologyTiming: _text(d['apologyTiming']),
      outcomeNote: _text(d['outcomeNote']),
      excuseCategory: _text(d['excuseCategory']),
      report: r is! Map
          ? null
          : LessonRecordReport(
              version: (r['version'] as num?)?.toInt() ?? 1,
              deletedAt: AppClock.parse(r['deletedAt']),
              draft: LessonReportDraft(
                lessonNumber: (r['lessonNumber'] as num?)?.toInt(),
                lessonTotal: (r['lessonTotal'] as num?)?.toInt(),
                coveredTopics: _codes(r['coveredTopics']),
                covered: r['covered'] as String?,
                rating: (r['rating'] as num?)?.toInt(),
                nextTasks: _codes(r['nextTasks']),
                homework: r['homework'] as String?,
                note: r['note'] as String?,
              ),
            ),
    );
  }

  @override
  Future<List<LessonHistoryEntry>> history(String lessonId) async {
    final d =
        (await _client.get<Map<String, Object?>>('/lessons/$lessonId/history'))
            .data ??
        const {};
    final out = <LessonHistoryEntry>[];
    for (final c in (d['corrections'] as List?) ?? const []) {
      final at = c is Map ? AppClock.parse(c['at']) : null;
      if (c is Map && at != null) {
        out.add(
          LessonHistoryEntry(
            at: at,
            from: c['from'] as String?,
            to: c['to'] as String?,
            reason: _text(c['reason']),
          ),
        );
      }
    }
    for (final r in (d['reportRevisions'] as List?) ?? const []) {
      final at = r is Map ? AppClock.parse(r['at']) : null;
      if (r is Map && at != null) {
        out.add(
          LessonHistoryEntry(
            at: at,
            revision: r['action'] as String?,
            reason: _text(r['reason']),
          ),
        );
      }
    }
    out.sort((a, b) => a.at.compareTo(b.at));
    return out;
  }

  @override
  Future<void> correct(
    String lessonId, {
    required String outcome,
    required String reason,
    String? apologyTiming,
    LessonReportDraft? report,
  }) async {
    await _client.post<Object?>(
      '/lessons/$lessonId/correction',
      data: {
        'outcome': outcome,
        'reason': reason,
        'apologyTiming': ?apologyTiming,
        if (report != null) 'report': report.toJson(),
      },
    );
  }

  @override
  Future<void> deleteReport(
    String lessonId, {
    required String reason,
    required bool resend,
    LessonReportDraft? report,
  }) async {
    await _client.post<Object?>(
      '/lessons/$lessonId/report/delete',
      data: {
        'reason': reason,
        'resend': resend,
        if (resend && report != null) 'report': report.toJson(),
      },
    );
  }

  @override
  Future<void> requestCorrection(
    String lessonId, {
    required String reason,
    required bool missing,
  }) async {
    await _client.post<Object?>(
      '/lessons/$lessonId/correction-requests',
      data: {'reason': reason, 'kind': missing ? 'missing' : 'correction'},
    );
  }
}
