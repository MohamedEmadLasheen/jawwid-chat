/// What the department tabs (العمليات، المبيعات، المعلمون) read from the server, as plain values. Every parser is
/// tolerant: a field the server leaves out is absent here, never a made-up zero, and a malformed row is dropped.
library;

String? _s(Object? v) => v is String && v.isNotEmpty ? v : null;
int _i(Object? v) => v is num ? v.toInt() : 0;
DateTime? _t(Object? v) => v is String ? DateTime.tryParse(v)?.toLocal() : null;
List<Map<String, Object?>> _rows(Object? v) => v is List ? [for (final e in v) if (e is Map) Map<String, Object?>.from(e)] : const [];

/// A person on the organization page (`GET /org/structure`).
class OrgPerson {
  const OrgPerson({required this.id, required this.name, this.active = true});
  final String id;
  final String name;
  final bool active;

  static OrgPerson? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final id = _s(raw['id']);
    if (id == null) return null;
    return OrgPerson(id: id, name: _s(raw['name']) ?? '', active: raw['isActive'] != false);
  }
}

/// A supervisor or backup supervisor of a department, with how many students they hold.
class OrgMember {
  const OrgMember({required this.person, required this.isBackupPosition, required this.studentCount});
  final OrgPerson person;
  final bool isBackupPosition;
  final int studentCount;
}

/// One backup link: who covers whom, and the link's state as the server names it.
class BackupLink {
  const BackupLink({required this.id, required this.primary, required this.backup, required this.status, this.activeUntil});
  final String id;
  final OrgPerson? primary;
  final OrgPerson? backup;

  /// `dormant | active | expired | deactivated | ended`.
  final String status;
  final DateTime? activeUntil;
}

class OrgDepartment {
  const OrgDepartment({required this.id, required this.kind, required this.name, required this.manager, required this.members, required this.backups});
  final String id;

  /// `operations | teachers | sales | general`.
  final String kind;
  final String name;
  final OrgPerson? manager;
  final List<OrgMember> members;
  final List<BackupLink> backups;

  static List<OrgDepartment> parseStructure(Object? body) {
    if (body is! Map) return const [];
    final out = <OrgDepartment>[];
    for (final d in _rows(body['departments'])) {
      final id = _s(d['id']);
      if (id == null) continue;
      out.add(
        OrgDepartment(
          id: id,
          kind: _s(d['kind']) ?? 'general',
          name: _s(d['displayName']) ?? '',
          manager: OrgPerson.tryParse(d['manager']),
          members: [
            for (final m in _rows(d['members']))
              if (OrgPerson.tryParse(m) case final p?)
                OrgMember(person: p, isBackupPosition: m['position'] == 'backup_supervisor', studentCount: _i(m['learnerCount'])),
          ],
          backups: [
            for (final b in _rows(d['backups']))
              if (_s(b['id']) case final bid?)
                BackupLink(
                  id: bid,
                  primary: OrgPerson.tryParse(b['primary']),
                  backup: OrgPerson.tryParse(b['backup']),
                  status: _s(b['status']) ?? 'dormant',
                  activeUntil: _t(b['activeUntil']),
                ),
          ],
        ),
      );
    }
    return out;
  }
}

/// A child on a new-student subscription.
class NewStudentChild {
  const NewStudentChild({required this.name, required this.age, required this.course, required this.teacherName, required this.subjectCount});
  final String name;
  final int age;
  final String course;
  final String teacherName;

  /// More than one subject (PD-97); zero or one is a plain student.
  final int subjectCount;
}

/// One subscription on the New Students page (`GET /trials/new-students`), as Sales recorded it.
class NewStudentRow {
  const NewStudentRow({
    required this.trialId,
    required this.prospectName,
    required this.recordedAt,
    required this.recordedByName,
    required this.parentName,
    required this.parentPhone,
    required this.children,
    required this.supervisor,
    required this.assigned,
    required this.groupConversationId,
    required this.signupState,
    this.trialTeacherName,
  });

  final String trialId;
  final String prospectName;
  final DateTime? recordedAt;
  final String recordedByName;
  final String parentName;
  final String? parentPhone;
  final List<NewStudentChild> children;
  final OrgPerson? supervisor;

  /// Operations has set the family up (the server's `enrolment` block is present).
  final bool assigned;
  final String? groupConversationId;

  /// `not_started | code_waiting | signed_up`, or null when the server does not say.
  final String? signupState;
  final String? trialTeacherName;

  static List<NewStudentRow> parseList(Object? body) {
    if (body is! Map) return const [];
    final out = <NewStudentRow>[];
    for (final r in _rows(body['students'])) {
      final id = _s(r['trialId']);
      if (id == null) continue;
      final parent = r['parent'] is Map ? Map<String, Object?>.from(r['parent'] as Map) : const <String, Object?>{};
      final enrol = r['enrolment'] is Map ? Map<String, Object?>.from(r['enrolment'] as Map) : null;
      final signup = enrol?['parentSignup'] is Map ? (enrol!['parentSignup'] as Map)['state'] : null;
      out.add(
        NewStudentRow(
          trialId: id,
          prospectName: _s(r['prospectName']) ?? '',
          recordedAt: _t(r['recordedAt']),
          recordedByName: _s((r['recordedBy'] as Map?)?['name']) ?? '',
          parentName: _s(parent['name']) ?? '',
          parentPhone: _s(parent['phone']),
          trialTeacherName: _s((r['trialTeacher'] as Map?)?['name']),
          children: [
            for (final c in _rows(r['children']))
              NewStudentChild(
                name: _s(c['name']) ?? '',
                age: _i(c['age']),
                course: _s(c['course']) ?? '',
                teacherName: _s((c['teacher'] as Map?)?['name']) ?? '',
                subjectCount: c['subjects'] is List ? (c['subjects'] as List).length : 0,
              ),
          ],
          supervisor: OrgPerson.tryParse(enrol?['supervisor']),
          assigned: enrol != null,
          groupConversationId: _s(enrol?['groupConversationId']),
          signupState: signup is String ? signup : null,
        ),
      );
    }
    return out;
  }
}

/// The stages of the sales pipeline, in the web's order.
const leadStages = ['new_lead', 'contacted', 'trial_booked', 'trial_completed', 'converted', 'lost'];

class LeadRow {
  const LeadRow({
    required this.id,
    required this.name,
    required this.stage,
    required this.level,
    required this.ownerName,
    required this.followUpDue,
    required this.nextFollowUpOn,
    required this.lastContactedAt,
  });
  final String id;
  final String name;
  final String stage;
  final String? level;
  final String? ownerName;
  final bool followUpDue;
  final String? nextFollowUpOn;
  final DateTime? lastContactedAt;
}

class LeadPage {
  const LeadPage({required this.leads, required this.total, required this.counts, required this.dueCount, required this.truncated});
  final List<LeadRow> leads;
  final int total;
  final Map<String, int> counts;
  final int dueCount;
  final bool truncated;

  static LeadPage parse(Object? body) {
    final m = body is Map ? Map<String, Object?>.from(body) : const <String, Object?>{};
    final counts = <String, int>{};
    if (m['counts'] is Map) {
      (m['counts'] as Map).forEach((k, v) {
        if (k is String) counts[k] = _i(v);
      });
    }
    return LeadPage(
      leads: [
        for (final r in _rows(m['leads']))
          if (_s(r['id']) case final id?)
            LeadRow(
              id: id,
              name: _s(r['displayName']) ?? '',
              stage: _s(r['stage']) ?? 'new_lead',
              level: _s(r['level']),
              ownerName: _s((r['owner'] as Map?)?['name']),
              followUpDue: r['followUpDue'] == true,
              nextFollowUpOn: _s(r['nextFollowUpOn']),
              lastContactedAt: _t(r['lastContactedAt']),
            ),
      ],
      total: _i(m['total']),
      counts: counts,
      dueCount: _i(m['dueCount']),
      truncated: m['truncated'] == true,
    );
  }
}

class LeadContactInfo {
  const LeadContactInfo({this.parentName, this.phone, this.whatsapp, this.email});
  final String? parentName;
  final String? phone;
  final String? whatsapp;
  final String? email;
}

class LeadDetailData {
  const LeadDetailData({
    required this.row,
    required this.note,
    required this.followUpNote,
    required this.canConvert,
    required this.familyId,
    required this.trialStartsAt,
    required this.trialResult,
    required this.contact,
  });
  final LeadRow row;
  final String? note;
  final String? followUpNote;
  final bool canConvert;
  final String? familyId;
  final DateTime? trialStartsAt;
  final String? trialResult;
  final LeadContactInfo? contact;

  static LeadDetailData? parse(Object? body) {
    if (body is! Map) return null;
    final id = _s(body['id']);
    if (id == null) return null;
    final c = body['contact'] is Map ? Map<String, Object?>.from(body['contact'] as Map) : null;
    final trial = body['trial'] is Map ? Map<String, Object?>.from(body['trial'] as Map) : null;
    return LeadDetailData(
      row: LeadRow(
        id: id,
        name: _s(body['displayName']) ?? '',
        stage: _s(body['stage']) ?? 'new_lead',
        level: _s(body['level']),
        ownerName: _s((body['owner'] as Map?)?['name']),
        followUpDue: body['followUpDue'] == true,
        nextFollowUpOn: _s(body['nextFollowUpOn']),
        lastContactedAt: _t(body['lastContactedAt']),
      ),
      note: _s(body['note']),
      followUpNote: _s(body['followUpNote']),
      canConvert: body['canConvert'] == true,
      familyId: _s(body['familyId']),
      trialStartsAt: _t(trial?['startsAt']),
      trialResult: _s(trial?['result']),
      contact: c == null ? null : LeadContactInfo(parentName: _s(c['parentName']), phone: _s(c['phone']), whatsapp: _s(c['whatsapp']), email: _s(c['email'])),
    );
  }
}

/// A trial booking (`GET /trials`).
class TrialRow {
  const TrialRow({
    required this.id,
    required this.prospectName,
    required this.studentNames,
    required this.teacherName,
    required this.startsAt,
    required this.durationMinutes,
    required this.outcome,
    this.reportCovered,
    this.outcomeReason,
  });
  final String id;
  final String prospectName;
  final List<String> studentNames;
  final String teacherName;
  final DateTime? startsAt;
  final int durationMinutes;

  /// `upcoming | awaiting | no_show | subscribed | not_subscribed | cancelled`.
  final String outcome;
  final String? reportCovered;
  final String? outcomeReason;

  static List<TrialRow> parseList(Object? body) {
    if (body is! Map) return const [];
    return [
      for (final r in _rows(body['trials']))
        if (_s(r['id']) case final id?)
          TrialRow(
            id: id,
            prospectName: _s((r['prospect'] as Map?)?['displayName']) ?? '',
            studentNames: [for (final s in _rows(r['students'])) ?_s(s['name'])],
            teacherName: _s((r['teacher'] as Map?)?['name']) ?? '',
            startsAt: _t(r['startsAt']),
            durationMinutes: _i(r['durationMinutes']),
            outcome: _s(r['outcome']) ?? 'upcoming',
            reportCovered: _s((r['report'] as Map?)?['covered']),
            outcomeReason: _s((r['outcomeDetail'] as Map?)?['reason']),
          ),
    ]..sort((a, b) => (b.startsAt ?? DateTime(0)).compareTo(a.startsAt ?? DateTime(0)));
  }
}

/// One teacher of the Teacher files list (`GET /teacher-files`).
class TeacherRow {
  const TeacherRow({
    required this.id,
    required this.name,
    required this.active,
    required this.studentCount,
    required this.openComplaints,
    required this.setupMissing,
    required this.awayKind,
    required this.awayUntil,
  });
  final String id;
  final String name;
  final bool active;
  final int studentCount;
  final int openComplaints;
  final int setupMissing;

  /// `leave | suspended | day_off` while the teacher is away today.
  final String? awayKind;
  final String? awayUntil;
}

class TeacherFilesData {
  const TeacherFilesData({required this.teachers, required this.canViewFinance, required this.payHidden});
  final List<TeacherRow> teachers;

  /// The server offers pay (the super admin, the Teachers manager). Never decided here.
  final bool canViewFinance;
  final bool payHidden;

  static TeacherFilesData parse(Object? body) {
    final m = body is Map ? Map<String, Object?>.from(body) : const <String, Object?>{};
    final access = m['access'] is Map ? Map<String, Object?>.from(m['access'] as Map) : const <String, Object?>{};
    return TeacherFilesData(
      canViewFinance: access['canViewFinance'] == true,
      payHidden: access['payHidden'] == true,
      teachers: [
        for (final r in _rows(m['teachers']))
          if (_s(r['id']) case final id?)
            TeacherRow(
              id: id,
              name: _s(r['name']) ?? '',
              active: r['isActive'] != false,
              studentCount: _i(r['studentCount']),
              openComplaints: _i(r['openComplaints']),
              setupMissing: _i(r['setupMissing']),
              awayKind: _s((r['away'] as Map?)?['kind']),
              awayUntil: _s((r['away'] as Map?)?['until']),
            ),
      ],
    );
  }
}

/// What `GET /teacher-records/access` says (attendance and grants pages).
class TeacherRecordsAccess {
  const TeacherRecordsAccess({required this.attendance, required this.grants});
  final bool attendance;
  final bool grants;

  static TeacherRecordsAccess parse(Object? body) {
    final m = body is Map ? body : const {};
    bool view(Object? v) => v is Map && v['view'] == true;
    return TeacherRecordsAccess(attendance: view(m['attendance']), grants: view(m['grants']));
  }
}
