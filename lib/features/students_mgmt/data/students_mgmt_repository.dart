import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';

/// The management accounts' STUDENT PAGE and STUDENTS LIST, read from the same routes the Admin Web reads:
/// `GET /learners` (PD-60, apps/api/src/lessons/student-directory.service.ts), `GET /learners/:id/profile` (PD-17) and
/// `GET /learners/:id/subscription` (PD-30). The server decides who may open which student and what each answer
/// carries; nothing here is a role check. The teacher's own Student Profile (lib/features/student_profile) is a
/// different screen with a different type and is untouched.
///
/// Privacy (G-07): a parent appears here by id and NAME only, so the family file can be opened; no phone, e-mail or
/// money is modelled, and no administration-only family or payment path is named in this folder.

/// `active`, `paused` (a temporary suspension) or `stopped` (a permanent one).
enum StudentStatus { active, paused, stopped }

class StudentRow {
  const StudentRow({
    required this.id,
    required this.name,
    required this.familyName,
    this.teacherId,
    this.teacherName,
    this.supervisorName,
    this.status = StudentStatus.active,
    this.returnOn,
    this.weeklySlots = 0,
  });

  final String id;
  final String name;
  final String familyName;
  final String? teacherId;
  final String? teacherName;
  final String? supervisorName;
  final StudentStatus status;

  /// The day a pause ends (YYYY-MM-DD), when paused.
  final String? returnOn;
  final int weeklySlots;
}

class NamedRef {
  const NamedRef({required this.id, required this.name});
  final String id;
  final String name;
}

class StudentList {
  const StudentList({required this.page, required this.limit, required this.total, required this.students, this.teachers = const [], this.supervisors = const []});

  final int page;
  final int limit;
  final int total;
  final List<StudentRow> students;

  /// The filter choices the server offers this viewer.
  final List<NamedRef> teachers;
  final List<NamedRef> supervisors;

  bool get hasMore => page * limit < total;
}

/// What the list asks: the server filters, pages and bounds it.
class StudentQuery {
  const StudentQuery({this.q = '', this.teacher = '', this.supervisor = '', this.status, this.page = 1});

  final String q;

  /// A teacher id, `none`, or '' for all.
  final String teacher;
  final String supervisor;
  final StudentStatus? status;
  final int page;

  StudentQuery copyWith({String? q, String? teacher, String? supervisor, Object? status = _keep, int? page}) => StudentQuery(
        q: q ?? this.q,
        teacher: teacher ?? this.teacher,
        supervisor: supervisor ?? this.supervisor,
        status: identical(status, _keep) ? this.status : status as StudentStatus?,
        page: page ?? this.page,
      );

  @override
  bool operator ==(Object other) =>
      other is StudentQuery && other.q == q && other.teacher == teacher && other.supervisor == supervisor && other.status == status && other.page == page;

  @override
  int get hashCode => Object.hash(q, teacher, supervisor, status, page);
}

const Object _keep = Object();

class StudentSlot {
  const StudentSlot({required this.weekday, required this.start, required this.durationMinutes, this.timezone, this.nextStartsAt, this.subjectName});

  /// ISO weekday 1 (Monday)..7.
  final int weekday;
  final String start;
  final int durationMinutes;
  final String? timezone;
  final DateTime? nextStartsAt;
  final String? subjectName;
}

class StudentParent {
  const StudentParent({required this.id, required this.name});

  /// The contact id the family file opens by.
  final String id;
  final String name;
}

/// The administration's view of one student (`viewer: staff`), named facts only.
class MgmtStudent {
  const MgmtStudent({
    required this.id,
    required this.name,
    this.avatarUrl,
    this.age,
    this.birthDate,
    this.joinedOn,
    this.courseName,
    this.teacherId,
    this.teacherName,
    this.schedule = const [],
    this.requestedTimes = const [],
    this.familyName,
    this.parents = const [],
    this.familyTimeZone,
  });

  final String id;
  final String name;
  final String? avatarUrl;
  final int? age;

  /// YYYY-MM-DD; only when the server sends it to this viewer.
  final String? birthDate;
  final String? joinedOn;
  final String? courseName;
  final String? teacherId;
  final String? teacherName;
  final List<StudentSlot> schedule;

  /// Times asked for at registration that could not be set yet.
  final List<StudentSlot> requestedTimes;
  final String? familyName;
  final List<StudentParent> parents;
  final String? familyTimeZone;
}

class LedgerLine {
  const LedgerLine({required this.id, required this.lessonsIncluded, required this.startsOn, this.planMonths, this.source, this.note, this.voided = false});
  final String id;
  final int lessonsIncluded;
  final String startsOn;
  final int? planMonths;
  final String? source;
  final String? note;
  final bool voided;
}

class ExceptionLine {
  const ExceptionLine({required this.id, required this.kind, required this.reason, required this.validUntil, required this.active});
  final String id;
  final String kind;
  final String reason;
  final String validUntil;
  final bool active;
}

/// One student's lessons bought, used and left, the lock and its reasons, the subscriptions and exceptions
/// (`GET /learners/:id/subscription`). Read only here. The server refuses viewers who may not read it; then nothing
/// is drawn.
class StudentSubscription {
  const StudentSubscription({
    required this.state,
    this.enforced = true,
    this.lessonsIncluded,
    this.lessonsUsed,
    this.lessonsLeft,
    this.graceLeft,
    this.lockReasons = const [],
    this.overdueLabel,
    this.overdueDueDate,
    this.held = false,
    this.subscriptions = const [],
    this.exceptions = const [],
  });

  /// `open`, `grace` or `locked`.
  final String state;
  final bool enforced;
  final int? lessonsIncluded;
  final int? lessonsUsed;
  final int? lessonsLeft;
  final int? graceLeft;

  /// `balance` and/or `overdue`.
  final List<String> lockReasons;
  final String? overdueLabel;
  final String? overdueDueDate;
  final bool held;
  final List<LedgerLine> subscriptions;
  final List<ExceptionLine> exceptions;

  /// With nothing bought and nothing holding it back there is no subscription to describe (the web's rule).
  bool get describes => state != 'open' || lessonsIncluded != null;
}

abstract interface class StudentsMgmtRepository {
  Future<StudentList> list(StudentQuery query);
  Future<MgmtStudent> profile(String learnerId);

  /// Null when the server has no standing for this student; throws when it refuses this viewer.
  Future<StudentSubscription?> subscription(String learnerId);
}

class NoStudentsMgmtRepository implements StudentsMgmtRepository {
  const NoStudentsMgmtRepository();
  static Never _none() => throw UnsupportedError('no students server in this build');
  @override
  Future<StudentList> list(StudentQuery query) async => _none();
  @override
  Future<MgmtStudent> profile(String learnerId) async => _none();
  @override
  Future<StudentSubscription?> subscription(String learnerId) async => _none();
}

/// Overridden with [HttpStudentsMgmtRepository] by the real composition root.
final studentsMgmtRepositoryProvider = Provider<StudentsMgmtRepository>((ref) => const NoStudentsMgmtRepository());

/// Page size of the list; the server bounds it at 100 whatever is asked.
const int studentsPageSize = 25;

class HttpStudentsMgmtRepository implements StudentsMgmtRepository {
  HttpStudentsMgmtRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  static Map<String, Object?> _body(Object? d) => d is Map ? Map<String, Object?>.from(d) : const {};
  static List<Map<String, Object?>> _list(Object? v) => [for (final x in (v is List ? v : const [])) if (x is Map) Map<String, Object?>.from(x)];
  static String? _s(Object? v) => v is String && v.trim().isNotEmpty ? v : null;
  static int? _n(Object? v) => v is num ? v.toInt() : null;
  static String _e(String id) => Uri.encodeComponent(id);

  static StudentStatus _status(Object? v) => switch (v) {
        'paused' => StudentStatus.paused,
        'stopped' => StudentStatus.stopped,
        _ => StudentStatus.active,
      };

  @override
  Future<StudentList> list(StudentQuery query) async {
    final d = _body((await _client.get<Object?>('/learners', query: {
      if (query.q.trim().isNotEmpty) 'q': query.q.trim(),
      if (query.teacher.isNotEmpty) 'teacher': query.teacher,
      if (query.supervisor.isNotEmpty) 'supervisor': query.supervisor,
      if (query.status != null) 'status': query.status!.name,
      'page': query.page,
      'limit': studentsPageSize,
    })).data);
    final filters = _body(d['filters']);
    List<NamedRef> refs(Object? v) => [for (final x in _list(v)) if (_s(x['id']) != null) NamedRef(id: x['id']! as String, name: _s(x['name']) ?? '')];
    return StudentList(
      page: _n(d['page']) ?? query.page,
      limit: _n(d['limit']) ?? studentsPageSize,
      total: _n(d['total']) ?? 0,
      teachers: refs(filters['teachers']),
      supervisors: refs(filters['supervisors']),
      students: [
        for (final s in _list(d['students']))
          if (_s(s['id']) != null)
            StudentRow(
              id: s['id']! as String,
              name: _s(s['name']) ?? '',
              familyName: _s(_body(s['family'])['displayName']) ?? '',
              teacherId: _s(_body(s['teacher'])['id']),
              teacherName: _s(_body(s['teacher'])['name']),
              supervisorName: _s(_body(s['supervisor'])['name']),
              status: _status(s['status']),
              returnOn: _s(s['returnOn']),
              weeklySlots: _n(s['weeklySlots']) ?? 0,
            ),
      ],
    );
  }

  StudentSlot _slot(Map<String, Object?> s) => StudentSlot(
        weekday: _n(s['weekday']) ?? 1,
        start: _s(s['start']) ?? '',
        durationMinutes: _n(s['durationMinutes']) ?? 0,
        timezone: _s(s['timezone']),
        nextStartsAt: _s(s['nextStartsAt']) == null ? null : DateTime.tryParse(s['nextStartsAt']! as String),
        subjectName: _s(_body(s['subject'])['name']),
      );

  @override
  Future<MgmtStudent> profile(String learnerId) async {
    final d = _body((await _client.get<Object?>('/learners/${_e(learnerId)}/profile')).data);
    final family = d['family'] is Map ? _body(d['family']) : null;
    return MgmtStudent(
      id: _s(d['id']) ?? learnerId,
      name: _s(d['name']) ?? '',
      avatarUrl: _s(d['avatarUrl']),
      age: _n(d['age']),
      birthDate: _s(d['birthDate']),
      joinedOn: _s(d['joinedOn']),
      courseName: _s(_body(d['course'])['name']),
      teacherId: _s(_body(d['teacher'])['id']),
      teacherName: _s(_body(d['teacher'])['name']),
      schedule: [for (final s in _list(d['schedule'])) _slot(s)],
      requestedTimes: [for (final s in _list(d['requestedTimes'])) _slot(s)],
      familyName: _s(family?['name']),
      parents: [for (final p in _list(family?['parents'])) if (_s(p['id']) != null) StudentParent(id: p['id']! as String, name: _s(p['name']) ?? '')],
      familyTimeZone: _s(d['familyTimeZone']) ?? _s(d['familyTimeZoneEstimate']),
    );
  }

  @override
  Future<StudentSubscription?> subscription(String learnerId) async {
    final d = _body((await _client.get<Object?>('/learners/${_e(learnerId)}/subscription')).data);
    final st = d['standing'];
    if (st is! Map) return null;
    final standing = Map<String, Object?>.from(st);
    final overdue = _body(standing['overdue']);
    return StudentSubscription(
      state: _s(standing['state']) ?? 'open',
      enforced: d['enforced'] != false,
      lessonsIncluded: _n(standing['lessonsIncluded']),
      lessonsUsed: _n(standing['lessonsUsed']),
      lessonsLeft: _n(standing['lessonsLeft']),
      graceLeft: _n(standing['graceLeft']),
      lockReasons: [for (final r in (standing['lockReasons'] is List ? standing['lockReasons']! as List : const [])) if (r is String) r],
      overdueLabel: _s(overdue['label']),
      overdueDueDate: _s(overdue['dueDate']),
      held: standing['held'] == true,
      subscriptions: [
        for (final r in _list(d['subscriptions']))
          if (_s(r['id']) != null)
            LedgerLine(
              id: r['id']! as String,
              lessonsIncluded: _n(r['lessonsIncluded']) ?? 0,
              startsOn: _s(r['startsOn']) ?? '',
              planMonths: _n(r['planMonths']),
              source: _s(r['source']),
              note: _s(r['note']),
              voided: r['voided'] != null,
            ),
      ],
      exceptions: [
        for (final x in _list(d['exceptions']))
          if (_s(x['id']) != null)
            ExceptionLine(id: x['id']! as String, kind: _s(x['kind']) ?? '', reason: _s(x['reason']) ?? '', validUntil: _s(x['validUntil']) ?? '', active: x['active'] == true),
      ],
    );
  }
}
