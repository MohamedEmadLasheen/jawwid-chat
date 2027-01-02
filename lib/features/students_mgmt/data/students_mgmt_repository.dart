import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../chat_info/domain/chat_info_models.dart' show TeacherPreview, WeeklyTime;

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
    this.canEditDates = false,
  });

  final String id;
  final String name;
  final String? avatarUrl;

  /// Staff only: whether the server lets THIS viewer edit the birth and joining dates.
  final bool canEditDates;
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
  const LedgerLine({required this.id, required this.lessonsIncluded, required this.startsOn, this.planMonths, this.source, this.note, this.voided = false, this.createdBy, this.voidReason});
  final String? createdBy;
  final String? voidReason;
  final String id;
  final int lessonsIncluded;
  final String startsOn;
  final int? planMonths;
  final String? source;
  final String? note;
  final bool voided;
}

class ExceptionLine {
  const ExceptionLine({required this.id, required this.kind, required this.reason, required this.validUntil, required this.active, this.revoked = false, this.grantedBy});
  final bool revoked;
  final String? grantedBy;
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
    this.canRecord = false,
    this.canAddSubscription = false,
    this.canGrantException = false,
    this.canGrantExtraLessons = false,
    this.currentLessons,
    this.currentPlanMonths,
  });

  /// The server's own flags for THIS viewer: void a subscription, add one, grant or revoke an exception, reopen with
  /// exceptional lessons. Buttons are drawn from these and nothing else.
  final bool canRecord;
  final bool canAddSubscription;
  final bool canGrantException;
  final bool canGrantExtraLessons;
  final int? currentLessons;
  final int? currentPlanMonths;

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

/// A subject of a student (PD-97), main first.
class StudentSubjectRow {
  const StudentSubjectRow({
    required this.id,
    required this.isPrimary,
    this.courseName,
    this.teacherId,
    this.teacherName = '',
    this.supervisorId,
    this.supervisorName,
    this.included,
    this.used,
    this.left,
    this.packageState = 'none',
    this.extrasLeft = 0,
    this.times = const [],
    this.durationMinutes,
    this.hasChat = false,
  });
  final String id;
  final bool isPrimary;

  /// The subject already has a chat (a new subject may share the student's own only then).
  final bool hasChat;
  final String? courseName;
  final String? teacherId;
  final String teacherName;
  final String? supervisorId;
  final String? supervisorName;
  final int? included;
  final int? used;
  final int? left;

  /// `open`, `closed` or `none`.
  final String packageState;
  final int extrasLeft;
  final List<WeeklyTime> times;

  /// The length of one of its lessons, when the server says (the web reads 30 when it does not).
  final int? durationMinutes;
}

/// What `POST /learners/:id/subjects` takes (PD-97 + PD-102): the course, teacher and chat, the first package and the
/// weekly times, saved together.
class NewSubject {
  const NewSubject({
    required this.courseId,
    required this.teacherId,
    this.supervisorId,
    this.sameChat = false,
    required this.lessons,
    this.planMonths,
    this.startsOn,
    this.note,
    required this.times,
    required this.durationMinutes,
  });
  final String courseId;
  final String teacherId;
  final String? supervisorId;
  final bool sameChat;
  final int lessons;
  final int? planMonths;
  final String? startsOn;
  final String? note;
  final List<WeeklyTime> times;
  final int durationMinutes;
}

/// The package carried over from Jawwid Core (PD-42), as entered, and what the server lets this viewer do with it.
class CarriedOver {
  const CarriedOver({this.total, this.completed, this.remaining, this.planMonths, this.enteredBy, this.enteredAt, this.canCarryOver = false, this.canCorrect = false});
  final int? total;
  final int? completed;
  final int? remaining;
  final int? planMonths;
  final String? enteredBy;
  final String? enteredAt;
  final bool canCarryOver;
  final bool canCorrect;
  bool get hasPackage => total != null;
}

/// A student's active temporary pause, from the pause list.
class ActivePause {
  const ActivePause({required this.id, this.returnOn});
  final String id;
  final String? returnOn;
}

abstract interface class StudentsMgmtRepository {
  Future<StudentList> list(StudentQuery query);
  Future<MgmtStudent> profile(String learnerId);

  /// Null when the server has no standing for this student; throws when it refuses this viewer.
  Future<StudentSubscription?> subscription(String learnerId);

  /// Change teacher (PD-31), one student: `GET /learners/:id/transfer-preview`, then `POST /learners/:id/transfer`.
  Future<TeacherPreview> teacherPreview(String learnerId, {required String toTeacherId});
  Future<void> changeTeacher(String learnerId, {required String toTeacherId, required String reason, String? handoverNote, List<WeeklyTime> slots = const []});

  /// The student's active temporary pause, or null (`GET /suspensions`, temporary and active). Throws when refused.
  Future<ActivePause?> activePause(String learnerId);

  /// `POST /learners/:id/enrollment`: only the fields named here are sent (a null value clears the date).
  Future<void> setDates(String learnerId, {bool setBirth = false, String? birth, bool setJoined = false, String? joinedOn});

  /// PD-30 writes. Each answers nothing the page keeps; the page reads the subscription again.
  Future<void> addSubscription(String learnerId, {required int lessons, required String reason, int? planMonths, String? startsOn});
  Future<void> voidSubscription(String subscriptionId, String reason);
  Future<void> grantException(String learnerId, {required String kind, required String reason, required String validUntil});
  Future<void> revokeException(String exceptionId, String reason);
  Future<void> extraLessons(String learnerId, {required int lessons, required String reason});

  /// PD-97. Null when the server does not answer this viewer.
  Future<List<StudentSubjectRow>> subjects(String learnerId);
  Future<void> updateSubject(String subjectId, {String? teacherId, bool setSupervisor = false, String? supervisorId});

  /// PD-102: `schedule` + `durationMinutes` replace the subject's weekly times with the package (omit both to keep them).
  Future<void> addSubjectPackage(String subjectId, {required int lessons, int? planMonths, String? startsOn, String? note, List<WeeklyTime>? times, int? durationMinutes});

  /// `POST /learners/:id/subjects`: no commission on an added subject (PD-97); the server checks and refuses in its words.
  Future<void> addSubject(String learnerId, NewSubject subject);

  /// `GET /courses`: the active courses, for the picker of a new subject. Throws when refused.
  Future<List<NamedRef>> courses();
  Future<void> subjectExtraLessons(String subjectId, {required int lessons, required String reason});

  /// PD-42.
  Future<CarriedOver?> carriedOver(String learnerId);
  Future<void> carryOver(String learnerId, {required int total, required int completed, int? planMonths, bool confirmOver = false});
  Future<void> voidCarryOver(String learnerId, String reason);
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
  @override
  Future<TeacherPreview> teacherPreview(String learnerId, {required String toTeacherId}) async => _none();
  @override
  Future<void> changeTeacher(String learnerId, {required String toTeacherId, required String reason, String? handoverNote, List<WeeklyTime> slots = const []}) async => _none();
  @override
  Future<ActivePause?> activePause(String learnerId) async => _none();
  @override
  Future<void> setDates(String learnerId, {bool setBirth = false, String? birth, bool setJoined = false, String? joinedOn}) async => _none();
  @override
  Future<void> addSubscription(String learnerId, {required int lessons, required String reason, int? planMonths, String? startsOn}) async => _none();
  @override
  Future<void> voidSubscription(String subscriptionId, String reason) async => _none();
  @override
  Future<void> grantException(String learnerId, {required String kind, required String reason, required String validUntil}) async => _none();
  @override
  Future<void> revokeException(String exceptionId, String reason) async => _none();
  @override
  Future<void> extraLessons(String learnerId, {required int lessons, required String reason}) async => _none();
  @override
  Future<List<StudentSubjectRow>> subjects(String learnerId) async => _none();
  @override
  Future<void> updateSubject(String subjectId, {String? teacherId, bool setSupervisor = false, String? supervisorId}) async => _none();
  @override
  Future<void> addSubjectPackage(String subjectId, {required int lessons, int? planMonths, String? startsOn, String? note, List<WeeklyTime>? times, int? durationMinutes}) async => _none();
  @override
  Future<void> addSubject(String learnerId, NewSubject subject) async => _none();
  @override
  Future<List<NamedRef>> courses() async => _none();
  @override
  Future<void> subjectExtraLessons(String subjectId, {required int lessons, required String reason}) async => _none();
  @override
  Future<CarriedOver?> carriedOver(String learnerId) async => _none();
  @override
  Future<void> carryOver(String learnerId, {required int total, required int completed, int? planMonths, bool confirmOver = false}) async => _none();
  @override
  Future<void> voidCarryOver(String learnerId, String reason) async => _none();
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
      canEditDates: d['canEditDates'] == true,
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
      canRecord: d['canRecord'] == true,
      canAddSubscription: d['canAddSubscription'] == true,
      canGrantException: d['canGrantException'] == true,
      canGrantExtraLessons: _body(d['packageLock'])['canGrantExtraLessons'] == true,
      currentLessons: _n(_body(standing['current'])['lessonsIncluded']),
      currentPlanMonths: _n(_body(standing['current'])['planMonths']),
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
              createdBy: _s(_body(r['createdBy'])['name']),
              voidReason: _s(_body(r['voided'])['reason']),
            ),
      ],
      exceptions: [
        for (final x in _list(d['exceptions']))
          if (_s(x['id']) != null)
            ExceptionLine(id: x['id']! as String, kind: _s(x['kind']) ?? '', reason: _s(x['reason']) ?? '', validUntil: _s(x['validUntil']) ?? '', active: x['active'] == true, revoked: x['revoked'] != null, grantedBy: _s(_body(x['grantedBy'])['name'])),
      ],
    );
  }

  Future<Map<String, Object?>> _post(String path, [Object? data]) async => _body((await _client.post<Object?>(path, data: data)).data);

  @override
  Future<TeacherPreview> teacherPreview(String learnerId, {required String toTeacherId}) async =>
      TeacherPreview.parse(_body((await _client.get<Object?>('/learners/${_e(learnerId)}/transfer-preview', query: {'toTeacherId': toTeacherId})).data));

  @override
  Future<void> changeTeacher(String learnerId, {required String toTeacherId, required String reason, String? handoverNote, List<WeeklyTime> slots = const []}) async {
    await _post('/learners/${_e(learnerId)}/transfer', {
      'toTeacherId': toTeacherId,
      'reason': reason,
      if (handoverNote != null && handoverNote.trim().isNotEmpty) 'handoverNote': handoverNote.trim(),
      if (slots.isNotEmpty) 'slots': [for (final t in slots) {'weekday': t.weekday, 'start': t.time}],
    });
  }

  @override
  Future<ActivePause?> activePause(String learnerId) async {
    final d = _body((await _client.get<Object?>('/suspensions', query: {'kind': 'temporary', 'status': 'active'})).data);
    for (final x in _list(d['suspensions'])) {
      if (_s(_body(x['learner'])['id']) == learnerId && _s(x['id']) != null) return ActivePause(id: x['id']! as String, returnOn: _s(x['returnOn']));
    }
    return null;
  }

  @override
  Future<void> setDates(String learnerId, {bool setBirth = false, String? birth, bool setJoined = false, String? joinedOn}) async {
    await _post('/learners/${_e(learnerId)}/enrollment', {if (setBirth) 'birthDate': birth, if (setJoined) 'joinedOn': joinedOn});
  }

  @override
  Future<void> addSubscription(String learnerId, {required int lessons, required String reason, int? planMonths, String? startsOn}) async {
    await _post('/learners/${_e(learnerId)}/subscriptions', {'lessonsIncluded': lessons, 'reason': reason.trim(), 'planMonths': planMonths, if (startsOn != null) 'startsOn': startsOn});
  }

  @override
  Future<void> voidSubscription(String subscriptionId, String reason) async {
    await _post('/subscriptions/${_e(subscriptionId)}/void', {'reason': reason.trim()});
  }

  @override
  Future<void> grantException(String learnerId, {required String kind, required String reason, required String validUntil}) async {
    await _post('/learners/${_e(learnerId)}/subscription-exceptions', {'kind': kind, 'reason': reason.trim(), 'validUntil': validUntil});
  }

  @override
  Future<void> revokeException(String exceptionId, String reason) async {
    await _post('/subscription-exceptions/${_e(exceptionId)}/revoke', {'reason': reason.trim()});
  }

  @override
  Future<void> extraLessons(String learnerId, {required int lessons, required String reason}) async {
    await _post('/learners/${_e(learnerId)}/extra-lessons', {'lessons': lessons, 'reason': reason.trim()});
  }

  @override
  Future<List<StudentSubjectRow>> subjects(String learnerId) async {
    final raw = (await _client.get<Object?>('/learners/${_e(learnerId)}/subjects')).data;
    return [
      for (final x in _list(raw is List ? raw : _body(raw)['subjects']))
        if (_s(x['id']) != null)
          StudentSubjectRow(
            id: x['id']! as String,
            isPrimary: x['isPrimary'] == true,
            courseName: _s(_body(x['course'])['name']),
            teacherId: _s(_body(x['teacher'])['id']),
            teacherName: _s(_body(x['teacher'])['name']) ?? '',
            supervisorId: _s(_body(x['supervisor'])['id']),
            supervisorName: _s(_body(x['supervisor'])['name']),
            included: _n(_body(x['package'])['included']),
            used: _n(_body(x['package'])['used']),
            left: _n(_body(x['package'])['left']),
            packageState: _s(_body(x['package'])['state']) ?? 'none',
            extrasLeft: _n(x['extrasLeft']) ?? 0,
            times: [for (final t in _list(x['times'])) WeeklyTime(_n(t['weekday']) ?? 1, _s(t['time']) ?? '')],
            durationMinutes: _n(x['durationMinutes']),
            hasChat: _s(x['conversationId']) != null,
          ),
    ]..sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0));
  }

  @override
  Future<void> updateSubject(String subjectId, {String? teacherId, bool setSupervisor = false, String? supervisorId}) async {
    await _client.patch<Object?>('/learner-subjects/${_e(subjectId)}', data: {'teacherId': ?teacherId, if (setSupervisor) 'supervisorId': supervisorId});
  }

  @override
  Future<void> addSubjectPackage(String subjectId, {required int lessons, int? planMonths, String? startsOn, String? note, List<WeeklyTime>? times, int? durationMinutes}) async {
    // `schedule` replaces the subject's times; without it the subject keeps them (the server refuses one that has none).
    await _post('/learner-subjects/${_e(subjectId)}/packages', {
      'lessons': lessons,
      'planMonths': ?planMonths,
      'startsOn': ?startsOn,
      if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
      if (times != null) 'schedule': [for (final t in times) {'weekday': t.weekday, 'time': t.time}],
      if (times != null) 'durationMinutes': ?durationMinutes,
    });
  }

  @override
  Future<void> addSubject(String learnerId, NewSubject subject) async {
    final note = subject.note?.trim();
    await _post('/learners/${_e(learnerId)}/subjects', {
      'courseId': subject.courseId,
      'teacherId': subject.teacherId,
      if (subject.supervisorId != null) 'supervisorId': subject.supervisorId,
      'sameChat': subject.sameChat,
      'lessons': subject.lessons,
      'planMonths': ?subject.planMonths,
      'startsOn': ?subject.startsOn,
      if (note != null && note.isNotEmpty) 'note': note,
      'schedule': [for (final t in subject.times) {'weekday': t.weekday, 'time': t.time}],
      'durationMinutes': subject.durationMinutes,
    });
  }

  @override
  Future<List<NamedRef>> courses() async {
    final raw = (await _client.get<Object?>('/courses')).data;
    return [
      for (final x in _list(raw is List ? raw : _body(raw)['courses']))
        if (_s(x['id']) != null && x['isActive'] != false) NamedRef(id: x['id']! as String, name: _s(x['name']) ?? ''),
    ];
  }

  @override
  Future<void> subjectExtraLessons(String subjectId, {required int lessons, required String reason}) async {
    await _post('/learner-subjects/${_e(subjectId)}/extra-lessons', {'lessons': lessons, 'reason': reason.trim()});
  }

  @override
  Future<CarriedOver?> carriedOver(String learnerId) async {
    final d = _body((await _client.get<Object?>('/learners/${_e(learnerId)}/carried-over')).data);
    final p = d['package'] is Map ? _body(d['package']) : null;
    final can = _body(d['can']);
    return CarriedOver(
      total: _n(p?['total']),
      completed: _n(p?['completed']),
      remaining: _n(p?['remaining']),
      planMonths: _n(p?['planMonths']),
      enteredBy: _s(_body(p?['enteredBy'])['name']),
      enteredAt: _s(p?['enteredAt']),
      canCarryOver: can['carryOver'] == true,
      canCorrect: can['correct'] == true,
    );
  }

  @override
  Future<void> carryOver(String learnerId, {required int total, required int completed, int? planMonths, bool confirmOver = false}) async {
    await _post('/learners/${_e(learnerId)}/carried-over', {'total': total, 'completed': completed, 'planMonths': planMonths, if (confirmOver) 'confirmOver': true});
  }

  @override
  Future<void> voidCarryOver(String learnerId, String reason) async {
    await _post('/learners/${_e(learnerId)}/carried-over/void', {'reason': reason.trim()});
  }
}
