/// New teachers (`/teacher-applications`, PD-92) and new staff (`/hiring-applications`, PD-95/96/101): the wire contract
/// read by the native screens. Mirrors apps/admin-web/src/features/{teacher-applicants,hiring}/api.ts. What a viewer may
/// do is read ONLY from the server's `moves` and `can` flags, never from a role name. Applicant details are never
/// logged: nothing in this file prints a value.
library;

/// The two circles share one screen set; only the route base and a few extra fields differ.
enum ApplicantCircle {
  teachers('/teacher-applications'),
  hiring('/hiring-applications');

  const ApplicantCircle(this.base);
  final String base;
}

/// The stages both circles use. The server's own label (`stageLabel`, `moves[].label`) is shown where it sends one;
/// these keys only choose the app's translated name for history lines and filters.
const applicantStages = <String>[
  'received',
  'practical_task',
  'first_interview',
  'second_interview',
  'training',
  'management_meeting',
  'probation',
  'contract',
  'rejected',
];

String? _s(Object? v) => v is String && v.isNotEmpty ? v : null;
Map<String, Object?> _m(Object? v) => v is Map ? Map<String, Object?>.from(v) : const {};
List<Object?> _l(Object? v) => v is List ? v : const [];
bool _b(Object? v) => v == true;
int? _i(Object? v) => v is num ? v.toInt() : null;

class ApplicantAccess {
  const ApplicantAccess({required this.canView, required this.canManage});
  factory ApplicantAccess.fromJson(Map<String, Object?> j) =>
      ApplicantAccess(canView: _b(j['canView']), canManage: _b(j['canManage']));
  final bool canView;
  final bool canManage;
}

class ApplicantRow {
  const ApplicantRow({
    required this.id,
    required this.name,
    required this.stage,
    required this.stageLabel,
    required this.subtitle,
    this.interviewAt,
    this.interviewTimeZone,
    this.hasVideo = false,
    this.createdAt,
  });

  factory ApplicantRow.fromJson(Map<String, Object?> j, ApplicantCircle circle) {
    final subject = _m(j['subjectName']);
    return ApplicantRow(
      id: j['id'] as String,
      name: _s(j['name']) ?? '',
      stage: _s(j['stage']) ?? '',
      stageLabel: _s(j['stageLabel']) ?? '',
      // Teachers: the subject; staff: the job and its department.
      subtitle: circle == ApplicantCircle.teachers
          ? (_s(subject['ar']) ?? _s(j['subject']) ?? '')
          : [_s(j['jobTitle']), _s(j['departmentLabel'])].whereType<String>().join(' · '),
      interviewAt: DateTime.tryParse(_s(j['interviewAt']) ?? ''),
      interviewTimeZone: _s(j['interviewTimeZone']),
      hasVideo: _b(j['hasVideo']),
      createdAt: DateTime.tryParse(_s(j['createdAt']) ?? ''),
    );
  }

  final String id;
  final String name;
  final String stage;
  final String stageLabel;
  final String subtitle;
  final DateTime? interviewAt;
  final String? interviewTimeZone;
  final bool hasVideo;
  final DateTime? createdAt;
}

class ApplicantList {
  const ApplicantList({required this.items, required this.counts, required this.total});
  factory ApplicantList.fromJson(Map<String, Object?> j, ApplicantCircle circle) => ApplicantList(
    items: [
      for (final r in _l(j['items']))
        if (r is Map && r['id'] is String) ApplicantRow.fromJson(Map<String, Object?>.from(r), circle),
    ],
    counts: {
      for (final e in _m(j['counts']).entries)
        if (e.value is num) e.key: (e.value! as num).toInt(),
    },
    total: _i(j['total']) ?? 0,
  );
  final List<ApplicantRow> items;
  final Map<String, int> counts;
  final int total;
}

class ApplicantFile {
  const ApplicantFile({required this.fileId, required this.kind, required this.name, required this.mimeType, required this.byteSize});
  static ApplicantFile? tryParse(Object? v) {
    final j = _m(v);
    final id = _s(j['fileId']) ?? _s(j['id']);
    if (id == null) return null;
    return ApplicantFile(
      fileId: id,
      kind: _s(j['kind']) ?? '',
      name: _s(j['name']),
      mimeType: _s(j['mimeType']) ?? '',
      byteSize: _i(j['byteSize']) ?? 0,
    );
  }

  final String fileId;
  final String kind;
  final String? name;
  final String mimeType;
  final int byteSize;
  bool get isImage => mimeType.startsWith('image/');
  bool get isVideo => mimeType.startsWith('video/') || kind == 'video';
  bool get isAudio => mimeType.startsWith('audio/') || kind == 'audio';
}

class ApplicantAnswer {
  const ApplicantAnswer({required this.key, required this.label, required this.kind, required this.step, required this.value, required this.files, required this.links});
  factory ApplicantAnswer.fromJson(Map<String, Object?> j) => ApplicantAnswer(
    key: _s(j['key']) ?? '',
    label: _s(j['label']) ?? '',
    kind: _s(j['kind']) ?? 'text',
    step: _i(j['step']) ?? 1,
    value: j['value'],
    files: [for (final f in _l(j['files'])) ?ApplicantFile.tryParse(f)],
    links: [for (final l in _l(j['links'])) if (l is String) l],
  );
  final String key;
  final String label;
  final String kind;
  final int step;
  final Object? value;
  final List<ApplicantFile> files;
  final List<String> links;

  bool get isMedia => kind == 'files' || kind == 'video' || kind == 'audio';
}

/// One button the server offers for this viewer and this stage. The flags say what the move asks for.
class ApplicantMove {
  const ApplicantMove({
    required this.to,
    required this.label,
    required this.needsInterview,
    required this.isRejection,
    required this.createsAccount,
    required this.needsDisableChoice,
    required this.restricted,
    required this.sendsTasks,
    required this.skipsMeeting,
  });
  factory ApplicantMove.fromJson(Map<String, Object?> j) => ApplicantMove(
    to: _s(j['to']) ?? '',
    label: _s(j['label']) ?? '',
    needsInterview: _b(j['needsInterview']),
    isRejection: _b(j['isRejection']),
    createsAccount: _b(j['createsAccount']),
    needsDisableChoice: _b(j['needsDisableChoice']),
    // Teachers: `managerOnly`; staff: `ownerOnly`. Only a hint the server sends for a badge.
    restricted: _b(j['managerOnly']) || _b(j['ownerOnly']),
    sendsTasks: _b(j['sendsTasks']),
    skipsMeeting: _b(j['skipsMeeting']),
  );
  final String to;
  final String label;
  final bool needsInterview;
  final bool isRejection;
  final bool createsAccount;
  final bool needsDisableChoice;
  final bool restricted;
  final bool sendsTasks;
  final bool skipsMeeting;
}

class ApplicantInterview {
  const ApplicantInterview({required this.at, required this.timeZone, required this.meetingLink, required this.display});
  static ApplicantInterview? tryParse(Object? v) {
    final j = _m(v);
    final at = DateTime.tryParse(_s(j['at']) ?? '');
    if (at == null) return null;
    return ApplicantInterview(at: at, timeZone: _s(j['timeZone']) ?? 'Africa/Cairo', meetingLink: _s(j['meetingLink']), display: _s(j['display']) ?? '');
  }

  final DateTime at;
  final String timeZone;
  final String? meetingLink;

  /// The server's own wording of the time ("الأحد 3 يناير 5:00 م"), in the applicant's zone.
  final String display;
}

class ApplicantEvent {
  const ApplicantEvent({required this.id, required this.kind, this.fromStage, this.toStage, this.by, this.body, this.at});
  factory ApplicantEvent.fromJson(Map<String, Object?> j) => ApplicantEvent(
    id: _s(j['id']) ?? '',
    kind: _s(j['kind']) ?? '',
    fromStage: _s(j['fromStage']),
    toStage: _s(j['toStage']),
    by: _s(j['by']),
    body: _s(j['body']),
    at: DateTime.tryParse(_s(j['at']) ?? ''),
  );
  final String id;
  final String kind;
  final String? fromStage;
  final String? toStage;
  final String? by;
  final String? body;
  final DateTime? at;
}

class ApplicantTaskSubmission {
  const ApplicantTaskSubmission({required this.text, required this.links, required this.files, required this.late, this.at});
  factory ApplicantTaskSubmission.fromJson(Map<String, Object?> j) => ApplicantTaskSubmission(
    text: _s(j['text']),
    links: [for (final l in _l(j['links'])) if (l is String) l],
    files: [for (final f in _l(j['files'])) ?ApplicantFile.tryParse(f)],
    late: _b(j['late']),
    at: DateTime.tryParse(_s(j['at']) ?? ''),
  );
  final String? text;
  final List<String> links;
  final List<ApplicantFile> files;
  final bool late;
  final DateTime? at;
}

/// The practical task that was sent (staff only).
class ApplicantTask {
  const ApplicantTask({required this.id, required this.body, required this.edited, this.dueAt, required this.submissions});
  factory ApplicantTask.fromJson(Map<String, Object?> j) => ApplicantTask(
    id: _s(j['id']) ?? '',
    body: _s(j['body']) ?? '',
    edited: _b(j['edited']),
    dueAt: DateTime.tryParse(_s(j['dueAt']) ?? ''),
    submissions: [for (final s in _l(j['submissions'])) if (s is Map) ApplicantTaskSubmission.fromJson(Map<String, Object?>.from(s))],
  );
  final String id;
  final String body;
  final bool edited;
  final DateTime? dueAt;
  final List<ApplicantTaskSubmission> submissions;
}

class ApplicantTemplate {
  const ApplicantTemplate({required this.id, required this.body});
  final String id;
  final String body;
}

class ApplicantEvaluation {
  const ApplicantEvaluation({this.opinion, this.opinionBy, this.trainingRating, this.trainingNote});
  factory ApplicantEvaluation.fromJson(Object? v) {
    final j = _m(v);
    return ApplicantEvaluation(opinion: _s(j['opinion']), opinionBy: _s(j['opinionBy']), trainingRating: _i(j['trainingRating']), trainingNote: _s(j['trainingNote']));
  }
  final String? opinion;
  final String? opinionBy;
  final int? trainingRating;
  final String? trainingNote;
  bool get isEmpty => opinion == null && trainingRating == null && trainingNote == null;
}

class ApplicantMeeting {
  const ApplicantMeeting({this.assigneeId, this.assigneeName, this.note, this.held = false, this.canAssign = false, this.canNote = false});
  factory ApplicantMeeting.fromJson(Object? v) {
    final j = _m(v);
    return ApplicantMeeting(
      assigneeId: _s(j['assigneeId']),
      assigneeName: _s(j['assigneeName']),
      note: _s(j['note']),
      held: _b(j['held']),
      canAssign: _b(j['canAssign']),
      canNote: _b(j['canNote']),
    );
  }
  final String? assigneeId;
  final String? assigneeName;
  final String? note;
  final bool held;
  final bool canAssign;
  final bool canNote;
}

/// What the server lets this viewer do with this applicant, as flags (`can`).
class ApplicantCan {
  const ApplicantCan({this.move = false, this.manage = false, this.note = false, this.evaluate = false, this.addTask = false});
  factory ApplicantCan.fromJson(Object? v) {
    final j = _m(v);
    return ApplicantCan(move: _b(j['move']), manage: _b(j['manage']), note: _b(j['note']), evaluate: _b(j['evaluate']), addTask: _b(j['addTask']));
  }
  final bool move;
  final bool manage;
  final bool note;
  final bool evaluate;
  final bool addTask;
}

class ApplicantDetail {
  const ApplicantDetail({
    required this.id,
    required this.circle,
    required this.name,
    required this.email,
    required this.whatsapp,
    required this.stage,
    required this.stageLabel,
    required this.headline,
    required this.answers,
    required this.history,
    required this.notes,
    required this.moves,
    required this.can,
    required this.evaluation,
    required this.meeting,
    required this.tasks,
    required this.templates,
    required this.mailAvailable,
    required this.hasAccount,
    this.country,
    this.interview,
    this.rejection,
    this.createdAt,
    this.taskDueAt,
    this.disablePending = false,
  });

  factory ApplicantDetail.fromJson(Map<String, Object?> j, ApplicantCircle circle) {
    final subject = _m(j['subjectName']);
    final job = _m(j['job']);
    final rejection = j['rejection'];
    return ApplicantDetail(
      id: j['id'] as String,
      circle: circle,
      name: _s(j['name']) ?? '',
      email: _s(j['email']) ?? '',
      whatsapp: _s(j['whatsapp']) ?? '',
      country: _s(j['country']),
      stage: _s(j['stage']) ?? '',
      stageLabel: _s(j['stageLabel']) ?? '',
      headline: circle == ApplicantCircle.teachers
          ? (_s(subject['ar']) ?? _s(j['subject']) ?? '')
          : [_s(job['title']), _s(job['departmentLabel'])].whereType<String>().join(' · '),
      createdAt: DateTime.tryParse(_s(j['createdAt']) ?? ''),
      interview: ApplicantInterview.tryParse(j['interview']),
      answers: [for (final a in _l(j['answers'])) if (a is Map) ApplicantAnswer.fromJson(Map<String, Object?>.from(a))],
      history: [for (final e in _l(j['history'])) if (e is Map) ApplicantEvent.fromJson(Map<String, Object?>.from(e))],
      notes: [for (final e in _l(j['notes'])) if (e is Map) ApplicantEvent.fromJson({...Map<String, Object?>.from(e), 'kind': 'note'})],
      moves: [for (final m in _l(j['moves'])) if (m is Map) ApplicantMove.fromJson(Map<String, Object?>.from(m))],
      can: ApplicantCan.fromJson(j['can']),
      evaluation: ApplicantEvaluation.fromJson(j['evaluation']),
      meeting: ApplicantMeeting.fromJson(j['meeting']),
      tasks: [for (final t in _l(j['tasks'])) if (t is Map) ApplicantTask.fromJson(Map<String, Object?>.from(t))],
      templates: [
        for (final t in _l(j['taskTemplates']))
          if (t is Map && t['id'] is String) ApplicantTemplate(id: t['id'] as String, body: _s(t['body']) ?? ''),
      ],
      taskDueAt: DateTime.tryParse(_s(j['taskDueAt']) ?? ''),
      mailAvailable: _b(j['mailAvailable']),
      hasAccount: j['hasAccount'] == true || _s(j['accountStaffId']) != null || _s(j['teacherId']) != null,
      disablePending: _b(j['disablePending']),
      rejection: rejection is Map
          ? (
              visibleReason: _s(rejection['visibleReason']),
              internalReason: _s(rejection['internalReason']),
            )
          : null,
    );
  }

  final String id;
  final ApplicantCircle circle;
  final String name;
  final String email;
  final String whatsapp;
  final String? country;
  final String stage;
  final String stageLabel;

  /// Teachers: the subject; staff: the job and department.
  final String headline;
  final DateTime? createdAt;
  final ApplicantInterview? interview;
  final List<ApplicantAnswer> answers;
  final List<ApplicantEvent> history;
  final List<ApplicantEvent> notes;
  final List<ApplicantMove> moves;
  final ApplicantCan can;
  final ApplicantEvaluation evaluation;
  final ApplicantMeeting meeting;
  final List<ApplicantTask> tasks;
  final List<ApplicantTemplate> templates;
  final DateTime? taskDueAt;
  final bool mailAvailable;
  final bool hasAccount;
  final bool disablePending;
  final ({String? visibleReason, String? internalReason})? rejection;

  /// Whether the server shows this viewer an evaluation form or a finished evaluation.
  bool get showsEvaluation => can.evaluate || !evaluation.isEmpty;
}

/// What a stage move sends. Only what the server's `move` entry asked for is filled.
class ApplicantMoveRequest {
  const ApplicantMoveRequest({
    required this.to,
    this.interviewAt,
    this.timeZone,
    this.meetingLink,
    this.visibleReason,
    this.internalReason,
    this.disableAccount,
    this.sendEmail,
    this.taskDueAt,
    this.taskIds,
  });
  final String to;
  final DateTime? interviewAt;
  final String? timeZone;
  final String? meetingLink;
  final String? visibleReason;
  final String? internalReason;
  final bool? disableAccount;
  final bool? sendEmail;
  final DateTime? taskDueAt;
  final List<String>? taskIds;

  Map<String, Object?> toJson() => {
    'to': to,
    if (interviewAt != null) 'interviewAt': interviewAt!.toUtc().toIso8601String(),
    'timeZone': ?timeZone,
    if (meetingLink != null && meetingLink!.isNotEmpty) 'meetingLink': meetingLink,
    'visibleReason': ?visibleReason,
    'internalReason': ?internalReason,
    'disableAccount': ?disableAccount,
    'sendEmail': ?sendEmail,
    if (taskDueAt != null) 'taskDueAt': taskDueAt!.toUtc().toIso8601String(),
    if (taskIds != null) 'tasks': [for (final id in taskIds!) {'taskId': id}],
  };
}

class ApplicantAssignee {
  const ApplicantAssignee({required this.id, required this.name});
  final String id;
  final String name;
}

/// The answer of a move: the new view and whether the e-mail went (null: none was asked for or possible).
class ApplicantMoveResult {
  const ApplicantMoveResult({required this.detail, required this.emailed, this.firstLogin});
  final ApplicantDetail detail;
  final bool? emailed;

  /// The sign-in of an account this move made (a new teacher's), shown once and never stored or logged.
  final ApplicantFirstLogin? firstLogin;
}

class ApplicantFirstLogin {
  const ApplicantFirstLogin({required this.signIn, this.code, this.expiresAt, this.emailed = false, this.alreadyIssued = false});
  static ApplicantFirstLogin? tryParse(Object? account) {
    final a = _m(account);
    final f = _m(a['firstLogin']);
    final signIn = _s(a['signIn']);
    if (signIn == null || f.isEmpty) return null;
    return ApplicantFirstLogin(
      signIn: signIn,
      code: _s(f['code']),
      expiresAt: DateTime.tryParse(_s(f['expiresAt']) ?? ''),
      emailed: _b(f['emailed']),
      alreadyIssued: _b(f['alreadyIssued']),
    );
  }

  final String signIn;
  final String? code;
  final DateTime? expiresAt;
  final bool emailed;
  final bool alreadyIssued;
}
