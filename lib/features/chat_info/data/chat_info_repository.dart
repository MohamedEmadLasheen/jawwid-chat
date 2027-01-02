import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../domain/chat_info_models.dart';

/// Every request the management information screen makes, one method per endpoint of the Admin Web's
/// `ConversationInfo`. NO AUTHORIZATION LIVES HERE: the server decides each one and its refusal reaches the
/// screen intact (`AppError.serverMessage`). Money is not here: a family's billing and the two payment writes go
/// through the sales-payments repository, which is the one place the administration money paths may be named.
abstract interface class ChatInfoRepository {
  /// `GET /conversations/:id`.
  Future<InfoConversation> conversation(String id);

  /// `GET /conversations/:id/lesson-panel`.
  Future<LessonPanel> lessonPanel(String conversationId);

  /// `POST /learners/:id/suspensions` (a temporary pause of the package).
  Future<void> pause(String learnerId, {required String reason, String? note, required String startsOn, required String returnOn});

  /// `POST /suspensions/:id/extend`.
  Future<void> movePause(String pauseId, String returnOn);

  /// `POST /suspensions/:id/end`.
  Future<void> endPause(String pauseId);

  /// `GET /lesson-reasons?kind=counting&action=`: the reasons one counting decision may be filed under.
  Future<List<CountingReason>> countingReasons(String action);

  /// `POST /lessons/:id/counting`: `count`, `not_count` or `rewrite` (the supervisor's ruling on a lesson).
  Future<void> decide(String lessonId, {required String action, required String reasonCode, String? note});

  /// `GET /lessons/:id/length`.
  Future<LengthOptions> lengthOptions(String lessonId);

  /// `POST /lessons/:id/length`: `merge`, or `extend` by [minutes] for this lesson or the rest.
  Future<void> changeLength(String lessonId, {required String mode, int? minutes, String? scope, String? reason});

  /// `POST /lessons/:id/length/undo`.
  Future<void> undoLength(String lessonId);

  /// `GET /conversations/:id/learners` and `GET /learners/:id/subjects`: every child and subject with its weekly times.
  Future<List<TimesUnit>> timesUnits(String conversationId);

  /// `POST /schedule-batch`: all of [items] together or none. Answers how many changed.
  Future<int> saveTimes(List<TimesChange> items);

  /// `GET /teachers/candidates`.
  Future<List<TeacherCandidate>> teacherCandidates();

  /// `GET /conversations/:id/teacher-preview`.
  Future<TeacherPreview> teacherPreview(String conversationId, {required String toTeacherId, String? fromTeacherId});

  /// `GET /learners/:id/schedule-options?teacherId=`.
  Future<List<ScheduleOption>> scheduleOptions(String learnerId, String teacherId);

  /// `POST /conversations/:id/teacher`.
  Future<void> changeTeacher(
    String conversationId, {
    required String toTeacherId,
    required String reason,
    String? fromTeacherId,
    String? handoverNote,
    Map<String, List<WeeklyTime>> slots = const {},
  });

  /// `GET /org/structure`, the Operations department's supervisors.
  Future<List<SupervisorOption>> supervisors();

  /// `POST /org/conversations/:id/supervisor`. Answers the names moved.
  Future<({bool changed, List<String> names})> changeSupervisor(String conversationId, {required String supervisorId, required String reason});
}

/// One child and subject whose times are saved by [ChatInfoRepository.saveTimes].
class TimesChange {
  const TimesChange({required this.learnerId, this.subjectId, required this.times, required this.durationMinutes, this.effectiveFrom});

  final String learnerId;
  final String? subjectId;
  final List<WeeklyTime> times;
  final int durationMinutes;

  /// `YYYY-MM-DD`; null means from now.
  final String? effectiveFrom;
}

/// The build with no server: refuses rather than answering "empty".
class NoChatInfoRepository implements ChatInfoRepository {
  const NoChatInfoRepository();

  static Never _none() => throw UnsupportedError('no chat information server in this build');

  @override
  Future<InfoConversation> conversation(String id) async => _none();
  @override
  Future<LessonPanel> lessonPanel(String conversationId) async => _none();
  @override
  Future<void> pause(String learnerId, {required String reason, String? note, required String startsOn, required String returnOn}) async => _none();
  @override
  Future<void> movePause(String pauseId, String returnOn) async => _none();
  @override
  Future<void> endPause(String pauseId) async => _none();
  @override
  Future<List<CountingReason>> countingReasons(String action) async => _none();
  @override
  Future<void> decide(String lessonId, {required String action, required String reasonCode, String? note}) async => _none();
  @override
  Future<LengthOptions> lengthOptions(String lessonId) async => _none();
  @override
  Future<void> changeLength(String lessonId, {required String mode, int? minutes, String? scope, String? reason}) async => _none();
  @override
  Future<void> undoLength(String lessonId) async => _none();
  @override
  Future<List<TimesUnit>> timesUnits(String conversationId) async => _none();
  @override
  Future<int> saveTimes(List<TimesChange> items) async => _none();
  @override
  Future<List<TeacherCandidate>> teacherCandidates() async => _none();
  @override
  Future<TeacherPreview> teacherPreview(String conversationId, {required String toTeacherId, String? fromTeacherId}) async => _none();
  @override
  Future<List<ScheduleOption>> scheduleOptions(String learnerId, String teacherId) async => _none();
  @override
  Future<void> changeTeacher(String conversationId,
          {required String toTeacherId, required String reason, String? fromTeacherId, String? handoverNote, Map<String, List<WeeklyTime>> slots = const {}}) async =>
      _none();
  @override
  Future<List<SupervisorOption>> supervisors() async => _none();
  @override
  Future<({bool changed, List<String> names})> changeSupervisor(String conversationId, {required String supervisorId, required String reason}) async => _none();
}

/// Overridden with [HttpChatInfoRepository] by the real composition root.
final chatInfoRepositoryProvider = Provider<ChatInfoRepository>((ref) => const NoChatInfoRepository());

Map<String, Object?> _map(Object? v) => v is Map ? Map<String, Object?>.from(v) : const {};
List<Map<String, Object?>> _list(Object? v) => [
      if (v is List)
        for (final e in v)
          if (e is Map) Map<String, Object?>.from(e),
    ];
String? _s(Object? v) => v is String && v.isNotEmpty ? v : null;

class HttpChatInfoRepository implements ChatInfoRepository {
  HttpChatInfoRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Future<Map<String, Object?>> _get(String path, {Map<String, Object?>? query}) async =>
      _map((await _client.get<Object?>(path, query: query)).data);

  Future<Map<String, Object?>> _post(String path, [Object? body]) async =>
      _map((await _client.post<Object?>(path, data: body ?? const <String, Object?>{})).data);

  @override
  Future<InfoConversation> conversation(String id) async => InfoConversation.parse(await _get('/conversations/$id'));

  @override
  Future<LessonPanel> lessonPanel(String conversationId) async => LessonPanel.parse(await _get('/conversations/$conversationId/lesson-panel'));

  @override
  Future<void> pause(String learnerId, {required String reason, String? note, required String startsOn, required String returnOn}) async {
    await _post('/learners/$learnerId/suspensions', {
      'kind': 'temporary',
      'reason': reason,
      if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
      'startsOn': startsOn,
      'returnOn': returnOn,
    });
  }

  @override
  Future<void> movePause(String pauseId, String returnOn) async {
    await _post('/suspensions/$pauseId/extend', {'returnOn': returnOn});
  }

  @override
  Future<void> endPause(String pauseId) async {
    await _post('/suspensions/$pauseId/end');
  }

  @override
  Future<List<CountingReason>> countingReasons(String action) async => [
        for (final r in _list((await _get('/lesson-reasons', query: {'kind': 'counting', 'action': action}))['reasons']))
          if (_s(r['code']) != null)
            CountingReason(code: r['code'] as String, labelAr: _s(r['labelAr']) ?? '', labelEn: _s(r['labelEn']) ?? '', requiresText: r['requiresText'] == true),
      ];

  @override
  Future<void> decide(String lessonId, {required String action, required String reasonCode, String? note}) async {
    await _post('/lessons/$lessonId/counting', {
      'action': action,
      'reasonCode': reasonCode,
      if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
    });
  }

  @override
  Future<LengthOptions> lengthOptions(String lessonId) async => LengthOptions.parse(await _get('/lessons/$lessonId/length'));

  @override
  Future<void> changeLength(String lessonId, {required String mode, int? minutes, String? scope, String? reason}) async {
    await _post('/lessons/$lessonId/length', {
      'mode': mode,
      if (mode == 'extend') 'minutes': minutes,
      if (mode == 'extend') 'scope': scope ?? 'this',
      if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
    });
  }

  @override
  Future<void> undoLength(String lessonId) async {
    await _post('/lessons/$lessonId/length/undo');
  }

  @override
  Future<List<TimesUnit>> timesUnits(String conversationId) async {
    final learners = _list((await _get('/conversations/$conversationId/learners'))['learners']);
    final units = <TimesUnit>[];
    for (final l in learners) {
      final id = _s(l['id']);
      if (id == null) continue;
      final name = _s(l['name']) ?? '';
      List<Map<String, Object?>> subjects = const [];
      try {
        final raw = (await _client.get<Object?>('/learners/$id/subjects')).data;
        subjects = _list(raw);
      } catch (_) {
        // A child whose subjects cannot be read still has the main subject's times from the group's own payload.
      }
      if (subjects.isEmpty) {
        final schedule = _list(l['schedule']);
        units.add(TimesUnit(
          learnerId: id,
          learnerName: name,
          subjectName: _s(_map(l['course'])['name']),
          times: [for (final s in schedule) WeeklyTime((s['weekday'] as num?)?.toInt() ?? 1, _s(s['start']) ?? '')],
          durationMinutes: schedule.isEmpty ? 30 : (schedule.first['durationMinutes'] as num?)?.toInt() ?? 30,
        ));
        continue;
      }
      for (final s in subjects) {
        units.add(TimesUnit(
          learnerId: id,
          learnerName: name,
          subjectId: s['isPrimary'] == true ? null : _s(s['id']),
          subjectName: _s(_map(s['course'])['name']),
          times: [for (final t in _list(s['times'])) WeeklyTime((t['weekday'] as num?)?.toInt() ?? 1, _s(t['time']) ?? '')],
          durationMinutes: (s['durationMinutes'] as num?)?.toInt() ?? 30,
        ));
      }
    }
    return units;
  }

  @override
  Future<int> saveTimes(List<TimesChange> items) async {
    final d = await _post('/schedule-batch', {
      'items': [
        for (final i in items)
          {
            'learnerId': i.learnerId,
            if (i.subjectId != null) 'subjectId': i.subjectId,
            'slots': [
              for (final t in i.times) {'weekday': t.weekday, 'start': t.time, 'durationMinutes': i.durationMinutes},
            ],
            if (i.effectiveFrom != null) 'effectiveFrom': i.effectiveFrom,
          },
      ],
    });
    return (d['changed'] as num?)?.toInt() ?? items.length;
  }

  @override
  Future<List<TeacherCandidate>> teacherCandidates() async => [
        for (final t in _list((await _get('/teachers/candidates'))['teachers']))
          if (TeacherCandidate.tryParse(t) case final c?) c,
      ];

  @override
  Future<TeacherPreview> teacherPreview(String conversationId, {required String toTeacherId, String? fromTeacherId}) async =>
      TeacherPreview.parse(await _get('/conversations/$conversationId/teacher-preview', query: {
        'toTeacherId': toTeacherId,
        if (fromTeacherId != null) 'fromTeacherId': fromTeacherId,
      }));

  @override
  Future<List<ScheduleOption>> scheduleOptions(String learnerId, String teacherId) async => [
        for (final o in _list((await _get('/learners/$learnerId/schedule-options', query: {'teacherId': teacherId}))['options']))
          ScheduleOption(weekday: (o['weekday'] as num?)?.toInt() ?? 1, start: _s(o['start']) ?? '', nextStartsAt: _s(o['nextStartsAt']) ?? ''),
      ];

  @override
  Future<void> changeTeacher(
    String conversationId, {
    required String toTeacherId,
    required String reason,
    String? fromTeacherId,
    String? handoverNote,
    Map<String, List<WeeklyTime>> slots = const {},
  }) async {
    await _post('/conversations/$conversationId/teacher', {
      'toTeacherId': toTeacherId,
      'reason': reason,
      if (handoverNote != null && handoverNote.trim().isNotEmpty) 'handoverNote': handoverNote.trim(),
      if (fromTeacherId != null) 'fromTeacherId': fromTeacherId,
      if (slots.isNotEmpty)
        'slots': {
          for (final e in slots.entries) e.key: [for (final t in e.value) {'weekday': t.weekday, 'start': t.time}],
        },
    });
  }

  @override
  Future<List<SupervisorOption>> supervisors() async {
    final departments = _list((await _get('/org/structure'))['departments']);
    final ops = departments.where((d) => d['kind'] == 'operations');
    return [
      for (final d in ops)
        for (final m in _list(d['members']))
          if (m['position'] == 'supervisor' && m['isActive'] != false && _s(m['id']) != null)
            SupervisorOption(id: m['id'] as String, name: _s(m['name']) ?? '', learnerCount: (m['learnerCount'] as num?)?.toInt() ?? 0),
    ];
  }

  @override
  Future<({bool changed, List<String> names})> changeSupervisor(String conversationId, {required String supervisorId, required String reason}) async {
    final d = await _post('/org/conversations/$conversationId/supervisor', {'supervisorId': supervisorId, 'reason': reason.trim()});
    return (changed: d['changed'] == true, names: [for (final l in _list(d['learners'])) _s(l['name']) ?? '']);
  }
}
