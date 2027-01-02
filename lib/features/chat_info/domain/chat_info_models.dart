/// Chat information for management accounts (checklist 3.6), mirrored from the Admin Web's
/// `ConversationInfo`, `FamilyContext`, `GroupTimesDialog`, `lesson-panel` and `ChangeTeacherDialog`.
///
/// Every value here is the server's answer, read by hand and only as far as a screen shows it. Nothing in
/// this file decides who may do what: a flag the server did not send is false, and a refusal on write is
/// shown as the server worded it.
library;

String? _text(Object? v) => v is String && v.isNotEmpty ? v : null;
int? _int(Object? v) => v is num ? v.toInt() : null;
List<Map<String, Object?>> _maps(Object? v) => [
      if (v is List)
        for (final e in v)
          if (e is Map) Map<String, Object?>.from(e),
    ];

/// One member of the conversation, with the role the server gives them.
class InfoMember {
  const InfoMember({required this.actorId, required this.actorKind, required this.displayName, this.avatarUrl, this.isGroupAdmin = false});

  final String actorId;

  /// `contact` (a parent), `teacher`, `staff`.
  final String actorKind;
  final String displayName;
  final String? avatarUrl;
  final bool isGroupAdmin;

  static InfoMember? tryParse(Map<String, Object?> j) {
    final id = _text(j['actorId']);
    if (id == null) return null;
    return InfoMember(
      actorId: id,
      actorKind: _text(j['actorKind']) ?? 'staff',
      displayName: _text(j['displayName']) ?? '',
      avatarUrl: _text(j['avatarUrl']),
      isGroupAdmin: j['isGroupAdmin'] == true,
    );
  }
}

/// `GET /conversations/:id`, as far as the information screen reads it.
class InfoConversation {
  const InfoConversation({
    required this.id,
    required this.type,
    this.title,
    this.familyId,
    this.members = const [],
    this.supervisorId,
    this.supervisorName,
    this.viewerMayRename = false,
    this.viewerMayChangePhoto = false,
    this.subjectName,
  });

  final String id;

  /// `direct`, `student_group`, `family_group`, `staff_group`, ...
  final String type;
  final String? title;
  final String? familyId;
  final List<InfoMember> members;
  final String? supervisorId;
  final String? supervisorName;
  final bool viewerMayRename;
  final bool viewerMayChangePhoto;
  final String? subjectName;

  /// A chat that holds a family's children and lessons.
  bool get isLessonGroup => type == 'student_group' || type == 'family_group';

  static InfoConversation parse(Map<String, Object?> j) {
    final supervisor = j['supervisor'] is Map ? Map<String, Object?>.from(j['supervisor'] as Map) : null;
    final subject = j['subject'] is Map ? Map<String, Object?>.from(j['subject'] as Map) : null;
    return InfoConversation(
      id: _text(j['id']) ?? '',
      type: _text(j['type']) ?? 'direct',
      title: _text(j['title']),
      familyId: _text(j['familyId']),
      members: [
        for (final m in _maps(j['members']))
          if (InfoMember.tryParse(m) case final parsed?) parsed,
      ],
      supervisorId: _text(supervisor?['id']),
      supervisorName: _text(supervisor?['name']),
      viewerMayRename: j['viewerMayRename'] == true,
      viewerMayChangePhoto: j['viewerMayChangePhoto'] == true,
      subjectName: _text(subject?['name']),
    );
  }
}

/// One lesson of the supervisor's panel.
class PanelLesson {
  const PanelLesson({
    required this.id,
    required this.startsAt,
    required this.state,
    this.subjectName,
    this.marker,
    this.mayChangeLength = false,
    this.mayUndoLength = false,
    this.mayCount = false,
    this.mayNotCount = false,
    this.mayRewrite = false,
    this.counts = false,
  });

  final String id;
  final DateTime startsAt;

  /// Whether the lesson counts against the package now, and which counting decisions the server offers on it.
  final bool counts;
  final bool mayCount;
  final bool mayNotCount;
  final bool mayRewrite;

  /// The server's state word: `upcoming`, `waiting_report`, `counted`, `not_counted`, `paused`, ...
  final String state;
  final String? subjectName;

  /// The server's own words for a merged or extended lesson (`labelAr` / `labelEn`), by reader language.
  final ({String ar, String en})? marker;
  final bool mayChangeLength;
  final bool mayUndoLength;
}

class PanelPause {
  const PanelPause({required this.id, required this.startsOn, this.returnOn, required this.active});

  final String id;
  final String startsOn;
  final String? returnOn;
  final bool active;
}

/// One child (and subject) of the lesson panel: package, pause, apologies and lessons.
class PanelChild {
  const PanelChild({
    required this.learnerId,
    required this.learnerName,
    this.subjectName,
    this.lessonsIncluded,
    this.lessonsUsed,
    this.lessonsLeft,
    this.endsOn,
    this.finished = false,
    this.packageState,
    this.pause,
    this.apologiesUsed = 0,
    this.apologyAllowance = 0,
    this.lessons = const [],
  });

  final String learnerId;
  final String learnerName;
  final String? subjectName;
  final int? lessonsIncluded;
  final int? lessonsUsed;
  final int? lessonsLeft;
  final String? endsOn;
  final bool finished;

  /// `open`, `grace`, `locked`, or null when the child has no package.
  final String? packageState;
  final PanelPause? pause;
  final int apologiesUsed;
  final int apologyAllowance;
  final List<PanelLesson> lessons;
}

class LessonPanel {
  const LessonPanel({required this.canAct, required this.children});

  /// Whether the server lets this viewer use the panel's actions (`lessons.manage`).
  final bool canAct;
  final List<PanelChild> children;

  static LessonPanel parse(Map<String, Object?> j) {
    final kids = <PanelChild>[];
    for (final c in _maps(j['children'])) {
      final learner = c['learner'] is Map ? Map<String, Object?>.from(c['learner'] as Map) : const <String, Object?>{};
      final pkg = c['package'] is Map ? Map<String, Object?>.from(c['package'] as Map) : null;
      final pause = c['pause'] is Map ? Map<String, Object?>.from(c['pause'] as Map) : null;
      final ap = c['apologies'] is Map ? Map<String, Object?>.from(c['apologies'] as Map) : const <String, Object?>{};
      final subject = c['subject'] is Map ? Map<String, Object?>.from(c['subject'] as Map) : null;
      final id = _text(learner['id']);
      if (id == null) continue;
      kids.add(PanelChild(
        learnerId: id,
        learnerName: _text(learner['name']) ?? '',
        subjectName: _text(subject?['name']),
        lessonsIncluded: _int(pkg?['lessonsIncluded']),
        lessonsUsed: _int(pkg?['lessonsUsed']),
        lessonsLeft: _int(pkg?['lessonsLeft']),
        endsOn: _text(pkg?['endsOnWithPauses']) ?? _text(pkg?['endsOn']),
        finished: pkg?['finished'] == true,
        packageState: _text(pkg?['state']),
        pause: pause == null || _text(pause['id']) == null
            ? null
            : PanelPause(
                id: pause['id'] as String,
                startsOn: _text(pause['startsOn']) ?? '',
                returnOn: _text(pause['returnOn']),
                active: pause['state'] == 'active',
              ),
        apologiesUsed: _int(ap['used']) ?? 0,
        apologyAllowance: _int(ap['allowance']) ?? 0,
        lessons: [
          for (final l in _maps(c['lessons']))
            if (_text(l['id']) != null && DateTime.tryParse(_text(l['startsAt']) ?? '') != null)
              PanelLesson(
                id: l['id'] as String,
                startsAt: DateTime.parse(l['startsAt'] as String),
                state: _text(l['state']) ?? '',
                subjectName: l['subject'] is Map ? _text((l['subject'] as Map)['name']) : null,
                marker: l['lengthMarker'] is Map
                    ? (ar: _text((l['lengthMarker'] as Map)['labelAr']) ?? '', en: _text((l['lengthMarker'] as Map)['labelEn']) ?? '')
                    : null,
                mayChangeLength: l['acts'] is Map && (l['acts'] as Map)['changeLength'] == true,
                mayUndoLength: l['acts'] is Map && (l['acts'] as Map)['undoLength'] == true,
                mayCount: l['acts'] is Map && (l['acts'] as Map)['count'] == true,
                mayNotCount: l['acts'] is Map && (l['acts'] as Map)['notCount'] == true,
                mayRewrite: l['acts'] is Map && (l['acts'] as Map)['rewrite'] == true,
                counts: l['counts'] == true,
              ),
        ],
      ));
    }
    return LessonPanel(canAct: j['canAct'] == true, children: kids);
  }
}

/// A reason the supervisor files a counting decision under (`GET /lesson-reasons?kind=counting`); the server writes the words.
class CountingReason {
  const CountingReason({required this.code, required this.labelAr, required this.labelEn, this.requiresText = false});

  final String code;
  final String labelAr;
  final String labelEn;
  final bool requiresText;
}

/// What "change the lesson length" may do on one lesson now (`GET /lessons/:id/length`); every refusal is the server's.
class LengthOptions {
  const LengthOptions({
    required this.minutes,
    required this.minMinutes,
    required this.maxMinutes,
    required this.mergeAvailable,
    this.mergeRefusal,
    required this.extendAvailable,
    this.extendRefusal,
    this.active,
  });

  final int minutes;
  final int minMinutes;
  final int maxMinutes;
  final bool mergeAvailable;
  final String? mergeRefusal;
  final bool extendAvailable;
  final String? extendRefusal;

  /// `merge` or `extend` when the lesson already has a change.
  final String? active;

  static LengthOptions parse(Map<String, Object?> j) {
    final limits = j['limits'] is Map ? Map<String, Object?>.from(j['limits'] as Map) : const <String, Object?>{};
    final merge = j['merge'] is Map ? Map<String, Object?>.from(j['merge'] as Map) : const <String, Object?>{};
    final extend = j['extend'] is Map ? Map<String, Object?>.from(j['extend'] as Map) : const <String, Object?>{};
    final active = j['active'] is Map ? (j['active'] as Map)['kind'] : null;
    return LengthOptions(
      minutes: _int(j['minutes']) ?? 30,
      minMinutes: _int(limits['minMinutes']) ?? 15,
      maxMinutes: _int(limits['maxMinutes']) ?? 240,
      mergeAvailable: merge['available'] == true,
      mergeRefusal: _text(merge['refusal']),
      extendAvailable: extend['available'] == true,
      extendRefusal: _text(extend['refusal']),
      active: active is String ? active : null,
    );
  }
}

/// A weekly time: ISO weekday 1 (Monday) .. 7 (Sunday) and `HH:MM` on the teacher's clock.
class WeeklyTime {
  const WeeklyTime(this.weekday, this.time);

  final int weekday;
  final String time;

  @override
  bool operator ==(Object other) => other is WeeklyTime && other.weekday == weekday && other.time == time;

  @override
  int get hashCode => Object.hash(weekday, time);
}

/// One child and subject whose weekly times can change together with the others (PD-102).
class TimesUnit {
  const TimesUnit({
    required this.learnerId,
    required this.learnerName,
    this.subjectId,
    this.subjectName,
    this.times = const [],
    this.durationMinutes = 30,
  });

  final String learnerId;
  final String learnerName;

  /// Null for the child's main subject.
  final String? subjectId;
  final String? subjectName;
  final List<WeeklyTime> times;
  final int durationMinutes;

  String get key => '$learnerId:${subjectId ?? ''}';
}

/// A teacher the new one may be chosen from (`GET /teachers/candidates`).
class TeacherCandidate {
  const TeacherCandidate({required this.id, required this.name, this.isActive = true, this.suspendedUntil, this.onLeaveUntil});

  final String id;
  final String name;
  final bool isActive;
  final String? suspendedUntil;
  final String? onLeaveUntil;

  /// Leave is a note, never a reason to refuse; a suspension or an inactive teacher cannot be picked.
  bool get pickable => isActive && suspendedUntil == null;

  static TeacherCandidate? tryParse(Map<String, Object?> j) {
    final id = _text(j['id']);
    if (id == null) return null;
    final away = j['away'] is Map ? Map<String, Object?>.from(j['away'] as Map) : null;
    return TeacherCandidate(
      id: id,
      name: _text(j['name']) ?? '',
      isActive: j['isActive'] != false,
      suspendedUntil: away?['kind'] == 'suspended' ? _text(away?['until']) ?? '' : null,
      onLeaveUntil: away?['kind'] == 'leave' ? _text(away?['until']) : null,
    );
  }
}

class PreviewSlot {
  const PreviewSlot({required this.weekday, required this.start, required this.nextStartsAt, required this.free, this.keptAs});

  final int weekday;
  final String start;
  final String nextStartsAt;
  final bool free;

  /// The same time on the new teacher's clock, when the server could keep it exactly.
  final WeeklyTime? keptAs;
}

class PreviewLearner {
  const PreviewLearner({required this.id, required this.name, this.fromTeacherName, this.slots = const [], this.futureLessons = 0});

  final String id;
  final String name;
  final String? fromTeacherName;
  final List<PreviewSlot> slots;
  final int futureLessons;

  bool get hasBusy => slots.any((s) => !s.free);
}

/// `GET /conversations/:id/teacher-preview`: per child, whether the new teacher is free at each weekly time.
class TeacherPreview {
  const TeacherPreview({required this.toTeacherName, required this.locked, this.groupTeachers = const [], this.learners = const []});

  final String toTeacherName;

  /// `balance`, `overdue`, `other` or null: the children are locked for payment and nothing can move.
  final String? locked;

  /// More than one means the caller must say which teacher is replaced.
  final List<({String id, String name})> groupTeachers;
  final List<PreviewLearner> learners;

  static TeacherPreview parse(Map<String, Object?> j) {
    final to = j['toTeacher'] is Map ? Map<String, Object?>.from(j['toTeacher'] as Map) : const <String, Object?>{};
    return TeacherPreview(
      toTeacherName: _text(to['name']) ?? '',
      locked: _text(j['locked']),
      groupTeachers: [
        for (final t in _maps(j['groupTeachers']))
          if (_text(t['id']) != null) (id: t['id'] as String, name: _text(t['name']) ?? ''),
      ],
      learners: [
        for (final l in _maps(j['learners']))
          if (_text(l['id']) != null)
            PreviewLearner(
              id: l['id'] as String,
              name: _text(l['name']) ?? '',
              fromTeacherName: l['fromTeacher'] is Map ? _text((l['fromTeacher'] as Map)['name']) : null,
              futureLessons: _int(l['futureLessons']) ?? 0,
              slots: [
                for (final s in _maps(l['slots']))
                  PreviewSlot(
                    weekday: _int(s['weekday']) ?? 1,
                    start: _text(s['start']) ?? '',
                    nextStartsAt: _text(s['nextStartsAt']) ?? '',
                    free: s['free'] == true,
                    keptAs: s['keptAs'] is Map
                        ? WeeklyTime(_int((s['keptAs'] as Map)['weekday']) ?? 1, _text((s['keptAs'] as Map)['start']) ?? '')
                        : null,
                  ),
              ],
            ),
      ],
    );
  }
}

/// A free weekly time of the new teacher (`GET /learners/:id/schedule-options?teacherId=`).
class ScheduleOption {
  const ScheduleOption({required this.weekday, required this.start, required this.nextStartsAt});

  final int weekday;
  final String start;
  final String nextStartsAt;
}

/// A supervisor a group may be handed to (the Operations department of `GET /org/structure`).
class SupervisorOption {
  const SupervisorOption({required this.id, required this.name, this.learnerCount = 0});

  final String id;
  final String name;
  final int learnerCount;
}
