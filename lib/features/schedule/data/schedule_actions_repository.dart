import '../../../core/network/api_client.dart';
import '../../../shared/utils/app_clock.dart';

/// `GET /lessons/:id/move-slots`: the free times of one lesson and, when the server will not move it, why.
class MoveSlotsOffer {
  const MoveSlotsOffer({required this.startsAt, required this.durationMinutes, required this.slots, this.leaveSlots = const {}, this.locked, this.refusal});

  final DateTime startsAt;
  final int durationMinutes;

  /// The free starts, in the reader's clock.
  final List<DateTime> slots;

  /// Offered starts on a day the teacher is on leave: a note, never a refusal.
  final Set<int> leaveSlots;

  /// PD-30: the child's lessons are paused for payment.
  final String? locked;

  /// `started | not_movable | family_already_moved | family_monthly_limit | too_late`, or null when it can move.
  final String? refusal;

  static MoveSlotsOffer parse(Object? raw) {
    final m = raw is Map ? raw : const {};
    DateTime? at(Object? v) => v is String ? AppClock.parse(v) : null;
    return MoveSlotsOffer(
      startsAt: at(m['startsAt']) ?? AppClock.now(),
      durationMinutes: (m['durationMinutes'] as num?)?.toInt() ?? 0,
      slots: [for (final s in (m['slots'] as List?) ?? const []) ?at(s)],
      leaveSlots: {for (final s in (m['leaveSlots'] as List?) ?? const []) ?at(s)?.millisecondsSinceEpoch},
      locked: m['locked'] as String?,
      refusal: m['refusal'] as String?,
    );
  }
}

class TeacherDayOff {
  const TeacherDayOff({required this.date, this.reason});
  final String date;
  final String? reason;
}

/// One group lesson as the server tells it to staff (`GET /lessons/:id/group`).
class GroupLessonInfo {
  const GroupLessonInfo({required this.name, required this.students, required this.canManage, this.suggestedSubstituteId});

  final String name;
  final List<({String name, bool? present})> students;

  /// Whether THIS viewer may postpone the lesson or put a substitute in. The server's word.
  final bool canManage;
  final String? suggestedSubstituteId;

  static GroupLessonInfo parse(Object? raw) {
    final m = raw is Map ? raw : const {};
    final group = m['group'] is Map ? m['group'] as Map : const {};
    final sub = m['suggestedSubstitute'];
    return GroupLessonInfo(
      name: (group['name'] ?? m['groupName']) as String? ?? '',
      canManage: m['canManage'] == true,
      suggestedSubstituteId: sub is Map ? sub['id'] as String? : null,
      students: [
        for (final s in (m['students'] as List?) ?? const [])
          if (s is Map) (name: (s['name'] as String?) ?? '', present: s['present'] is bool ? s['present'] as bool : null),
      ],
    );
  }
}

class PickTeacher {
  const PickTeacher({required this.id, required this.name});
  final String id;
  final String name;
}

/// A booked trial as `GET /trials/:id` says it.
class TrialBrief {
  const TrialBrief({
    required this.id,
    required this.name,
    required this.teacherId,
    required this.teacherName,
    required this.startsAt,
    required this.durationMinutes,
  });
  final String id;
  final String name;
  final String teacherId;
  final String teacherName;
  final DateTime startsAt;
  final int durationMinutes;
}

class TrialStudentDraft {
  const TrialStudentDraft({required this.name, this.level});
  final String name;
  final String? level;
}

/// The schedule's lesson actions, one endpoint each. NO AUTHORIZATION LIVES HERE: the server decides and its own words
/// reach the caller (`AppError.serverMessage`). Pause, return, make-up and the group's roster reuse the repositories
/// that already exist (`ChatInfoRepository`, `LessonRepository`).
abstract interface class ScheduleActionsRepository {
  Future<MoveSlotsOffer> moveSlots(String lessonId);
  Future<void> move(String lessonId, DateTime startsAt);
  Future<void> cancel(String lessonId, String reason);
  Future<void> teacherNoShow(String lessonId, String note);

  /// `GET /teachers/:id/availability`: the days the teacher is off, from yesterday on.
  Future<List<TeacherDayOff>> daysOff(String teacherId);
  Future<void> addDayOff(String teacherId, String date, String? reason);
  Future<void> removeDayOff(String teacherId, String date);

  Future<GroupLessonInfo> group(String lessonId);
  Future<void> postpone(String lessonId);
  Future<void> substitute(String lessonId, String teacherId);
  Future<List<PickTeacher>> substituteTeachers();

  Future<TrialBrief> trial(String trialId);
  Future<List<PickTeacher>> trialTeachers();

  /// `GET /trials/slots`: every start of the next days, as instants (a teacher's lesson never closes one).
  Future<List<DateTime>> trialSlots(String teacherId, int minutes, {String? from});
  Future<void> bookTrial({required List<TrialStudentDraft> students, required String teacherId, required DateTime startsAt, required int minutes});
  Future<void> rescheduleTrial(String trialId, {required String teacherId, required DateTime startsAt, required int minutes});
  Future<void> cancelTrial(String trialId, String reason);
}

/// Before a real backend is wired in (the fixture build, most tests): nothing.
class NoScheduleActionsRepository implements ScheduleActionsRepository {
  const NoScheduleActionsRepository();

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnsupportedError('no schedule server in this build');
}

class HttpScheduleActionsRepository implements ScheduleActionsRepository {
  HttpScheduleActionsRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Future<Map<String, Object?>> _get(String path, [Map<String, Object?>? query]) async =>
      (await _client.get<Map<String, Object?>>(path, query: query)).data ?? const {};

  Future<void> _post(String path, [Object? body]) async {
    await _client.post<Object?>(path, data: body ?? const <String, Object?>{});
  }

  @override
  Future<MoveSlotsOffer> moveSlots(String lessonId) async => MoveSlotsOffer.parse(await _get('/lessons/$lessonId/move-slots'));

  @override
  Future<void> move(String lessonId, DateTime startsAt) => _post('/lessons/$lessonId/move', {'startsAt': startsAt.toUtc().toIso8601String()});

  @override
  Future<void> cancel(String lessonId, String reason) => _post('/lessons/$lessonId/cancel', {'reason': reason.trim()});

  @override
  Future<void> teacherNoShow(String lessonId, String note) => _post('/lessons/$lessonId/teacher-no-show', {'note': note.trim()});

  @override
  Future<List<TeacherDayOff>> daysOff(String teacherId) async => [
    for (final d in (await _get('/teachers/$teacherId/availability'))['daysOff'] as List? ?? const [])
      if (d is Map && d['date'] is String) TeacherDayOff(date: d['date'] as String, reason: d['reason'] as String?),
  ];

  @override
  Future<void> addDayOff(String teacherId, String date, String? reason) =>
      _post('/teachers/$teacherId/days-off', {'date': date, if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim()});

  @override
  Future<void> removeDayOff(String teacherId, String date) => _post('/teachers/$teacherId/days-off/$date/remove');

  @override
  Future<GroupLessonInfo> group(String lessonId) async => GroupLessonInfo.parse(await _get('/lessons/$lessonId/group'));

  @override
  Future<void> postpone(String lessonId) => _post('/lessons/$lessonId/postpone');

  @override
  Future<void> substitute(String lessonId, String teacherId) => _post('/lessons/$lessonId/substitute', {'teacherId': teacherId});

  List<PickTeacher> _teachers(Map<String, Object?> d, {bool activeOnly = false}) => [
    for (final t in (d['teachers'] as List?) ?? const [])
      if (t is Map && t['id'] is String && (!activeOnly || t['isActive'] != false)) PickTeacher(id: t['id'] as String, name: (t['name'] as String?) ?? ''),
  ];

  @override
  Future<List<PickTeacher>> substituteTeachers() async => _teachers(await _get('/teachers/candidates'), activeOnly: true);

  @override
  Future<TrialBrief> trial(String trialId) async {
    final d = await _get('/trials/$trialId');
    final prospect = d['prospect'] is Map ? d['prospect'] as Map : const {};
    final teacher = d['teacher'] is Map ? d['teacher'] as Map : const {};
    return TrialBrief(
      id: trialId,
      name: (prospect['displayName'] as String?) ?? '',
      teacherId: (teacher['id'] as String?) ?? '',
      teacherName: (teacher['name'] as String?) ?? '',
      startsAt: AppClock.parse(d['startsAt']) ?? AppClock.now(),
      durationMinutes: (d['durationMinutes'] as num?)?.toInt() ?? 30,
    );
  }

  @override
  Future<List<PickTeacher>> trialTeachers() async => _teachers(await _get('/trials/teachers'));

  @override
  Future<List<DateTime>> trialSlots(String teacherId, int minutes, {String? from}) async {
    final d = await _get('/trials/slots', {'teacherId': teacherId, 'durationMinutes': '$minutes', 'days': '14', 'from': ?from});
    return [
      for (final day in (d['days'] as List?) ?? const [])
        if (day is Map)
          for (final t in (day['times'] as List?) ?? const [])
            if (t is Map) ?AppClock.parse(t['startsAt']),
    ];
  }

  @override
  Future<void> bookTrial({required List<TrialStudentDraft> students, required String teacherId, required DateTime startsAt, required int minutes}) =>
      _post('/trials', {
        'students': [
          for (final s in students) {'name': s.name.trim(), if (s.level != null && s.level!.trim().isNotEmpty) 'level': s.level!.trim()},
        ],
        'teacherId': teacherId,
        'startsAt': startsAt.toUtc().toIso8601String(),
        'durationMinutes': minutes,
      });

  @override
  Future<void> rescheduleTrial(String trialId, {required String teacherId, required DateTime startsAt, required int minutes}) =>
      _post('/trials/$trialId/reschedule', {'teacherId': teacherId, 'startsAt': startsAt.toUtc().toIso8601String(), 'durationMinutes': minutes});

  @override
  Future<void> cancelTrial(String trialId, String reason) => _post('/trials/$trialId/cancel', {'reason': reason.trim()});
}
