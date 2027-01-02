import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';

/// The family file's Ownership, History and Feedback sections (the Admin Web's `OwnershipSection`,
/// `FamilyHistorySection` and `FamilyFeedbackSection`), on the same endpoints and payloads. NO AUTHORIZATION LIVES
/// HERE: [FamilyOwnership.canAssignSupervisor] and the rest are the server's own answers, and a refusal is shown
/// as the server worded it.
class StaffChoice {
  const StaffChoice({required this.id, required this.name});
  final String id;
  final String name;
}

class FamilyOwnership {
  const FamilyOwnership({
    required this.familyId,
    this.hasSignIn = false,
    this.supervisorName,
    this.needsSupervisor = false,
    this.salesOwnerId,
    this.salesOwnerName,
    this.suggestionName,
    this.suggestionId,
    this.canSetSignIn = false,
    this.canAddChild = false,
    this.canAssignSupervisor = false,
    this.canSuggestSupervisor = false,
    this.canChangeSalesOwner = false,
    this.supervisorChoices = const [],
    this.salesOwnerChoices = const [],
  });

  final String familyId;
  final bool hasSignIn;
  final String? supervisorName;
  final bool needsSupervisor;
  final String? salesOwnerId;
  final String? salesOwnerName;
  final String? suggestionId;
  final String? suggestionName;
  final bool canSetSignIn;

  /// The family's own answer about adding a child (the web shows "Add child" only when it is true).
  final bool canAddChild;
  final bool canAssignSupervisor;
  final bool canSuggestSupervisor;
  final bool canChangeSalesOwner;
  final List<StaffChoice> supervisorChoices;
  final List<StaffChoice> salesOwnerChoices;

  static FamilyOwnership parse(Map<String, Object?> d, String familyId) {
    String? text(Object? v) => v is String && v.isNotEmpty ? v : null;
    Map<String, Object?> map(Object? v) => v is Map ? Map<String, Object?>.from(v) : const {};
    List<StaffChoice> choices(Object? v) => [
          if (v is List)
            for (final e in v)
              if (e is Map && text(e['id']) != null) StaffChoice(id: e['id'] as String, name: text(e['name']) ?? ''),
        ];
    final can = map(d['can']);
    return FamilyOwnership(
      familyId: text(d['familyId']) ?? familyId,
      hasSignIn: d['signIn'] == true,
      supervisorName: text(map(d['supervisor'])['name']),
      needsSupervisor: d['needsOperationsSupervisor'] == true,
      salesOwnerId: text(map(d['salesOwner'])['id']),
      salesOwnerName: text(map(d['salesOwner'])['name']),
      suggestionId: text(map(d['suggestion'])['id']),
      suggestionName: text(map(d['suggestion'])['name']),
      canSetSignIn: can['setSignInEmail'] == true,
      canAddChild: can['addChild'] == true,
      canAssignSupervisor: can['assignOperationsSupervisor'] == true,
      canSuggestSupervisor: can['suggestSupervisor'] == true,
      canChangeSalesOwner: can['changeSalesOwner'] == true,
      supervisorChoices: choices(d['supervisorChoices']),
      salesOwnerChoices: choices(d['salesOwnerChoices']),
    );
  }
}

class HistoryEntry {
  const HistoryEntry({required this.id, required this.action, required this.at, this.actorName, this.subjectName, this.facts = const [], this.reason});
  final String id;

  /// The audited action key (`family.entered`...), worded by the screen.
  final String action;
  final DateTime? at;
  final String? actorName;
  final String? subjectName;

  /// Names and figures the entry carries (supervisor, from -> to, package numbers), as plain text runs.
  final List<String> facts;
  final String? reason;
}

class FeedbackEntry {
  const FeedbackEntry({required this.id, required this.category, required this.body, required this.status, this.parentName, this.childName, this.teacherName, this.response, this.createdAt});
  final String id;
  final String category;
  final String body;
  final String status;
  final String? parentName;
  final String? childName;
  final String? teacherName;
  final String? response;
  final DateTime? createdAt;
}

/// `GET /family-intake/options`: who may enter what, and the teachers a child can be given.
class IntakeOptions {
  const IntakeOptions({this.ready = false, this.manager = false, this.teachers = const []});
  final bool ready;

  /// May enter completed lessons above a package.
  final bool manager;
  final List<StaffChoice> teachers;
}

/// One child of an add-child request, as the web sends it (`IntakeChildInput`).
class IntakeChild {
  const IntakeChild({
    required this.name,
    this.teacherId,
    this.course,
    this.age,
    this.birthDate,
    this.joinedOn,
    this.isArab,
    this.schedule = const [],
    this.durationMinutes = 30,
    this.carriedTotal,
    this.carriedCompleted,
    this.carriedPlanMonths,
  });

  final String name;
  final String? teacherId;
  final String? course;
  final int? age;
  final String? birthDate;
  final String? joinedOn;
  final bool? isArab;

  /// `(weekday, 'HH:MM')` pairs.
  final List<({int weekday, String time})> schedule;
  final int durationMinutes;
  final int? carriedTotal;
  final int? carriedCompleted;
  final int? carriedPlanMonths;

  Map<String, Object?> toJson() => {
        'name': name.trim(),
        'teacherId': teacherId,
        'course': course,
        'age': age,
        'birthDate': birthDate,
        'joinedOn': joinedOn,
        'isArab': isArab,
        'schedule': [for (final s in schedule) {'weekday': s.weekday, 'time': s.time}],
        'durationMinutes': durationMinutes,
        'carriedOver': carriedTotal != null && carriedCompleted != null ? {'total': carriedTotal, 'completed': carriedCompleted, 'planMonths': carriedPlanMonths} : null,
      };
}

/// What adding children answered: whether a supervisor is still needed, and the times that could not be set.
class AddChildrenResult {
  const AddChildrenResult({this.needsSupervisor = false, this.timesNotSet = const []});
  final bool needsSupervisor;
  final List<String> timesNotSet;
}

abstract interface class FamilyOwnershipRepository {
  /// `GET /family-intake/options`.
  Future<IntakeOptions> intakeOptions();

  /// `POST /family-intake/families/:id/children` `{intakeId, children, confirmDuplicate, confirmOver}`. [intakeId] is one
  /// per opened form, resent on every retry (the server writes it once).
  Future<AddChildrenResult> addChildren(String familyId, {required String intakeId, required List<IntakeChild> children, bool confirmDuplicate = false, bool confirmOver = false});

  /// `GET /family-intake/families/:id`. A refusal is thrown as the server worded it; the screen then shows nothing.
  Future<FamilyOwnership> ownership(String familyId);

  /// `GET /family-intake/families/:id/history`, oldest first.
  Future<List<HistoryEntry>> history(String familyId);

  /// `GET /families/:id/parent-feedback`, read only.
  Future<List<FeedbackEntry>> feedback(String familyId);

  /// `POST .../operations-supervisor` `{supervisorId}`.
  Future<void> assignSupervisor(String familyId, String supervisorId);

  /// `POST .../supervisor-suggestion` `{supervisorId}`.
  Future<void> suggestSupervisor(String familyId, String supervisorId);

  /// `POST .../sales-owner` `{staffId, reason}`.
  Future<void> changeSalesOwner(String familyId, {required String staffId, required String reason});
}

class NoFamilyOwnershipRepository implements FamilyOwnershipRepository {
  const NoFamilyOwnershipRepository();

  static Never _none() => throw UnsupportedError('no family server in this build');

  @override
  Future<IntakeOptions> intakeOptions() async => _none();
  @override
  Future<AddChildrenResult> addChildren(String familyId, {required String intakeId, required List<IntakeChild> children, bool confirmDuplicate = false, bool confirmOver = false}) async => _none();

  @override
  Future<FamilyOwnership> ownership(String familyId) async => _none();
  @override
  Future<List<HistoryEntry>> history(String familyId) async => _none();
  @override
  Future<List<FeedbackEntry>> feedback(String familyId) async => _none();
  @override
  Future<void> assignSupervisor(String familyId, String supervisorId) async => _none();
  @override
  Future<void> suggestSupervisor(String familyId, String supervisorId) async => _none();
  @override
  Future<void> changeSalesOwner(String familyId, {required String staffId, required String reason}) async => _none();
}

final familyOwnershipRepositoryProvider = Provider<FamilyOwnershipRepository>((ref) => const NoFamilyOwnershipRepository());

class HttpFamilyOwnershipRepository implements FamilyOwnershipRepository {
  HttpFamilyOwnershipRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Map<String, Object?> _body(Object? data) => data is Map ? Map<String, Object?>.from(data) : const {};
  String _base(String familyId) => '/family-intake/families/${Uri.encodeComponent(familyId)}';

  @override
  Future<FamilyOwnership> ownership(String familyId) async =>
      FamilyOwnership.parse(_body((await _client.get<Object?>(_base(familyId))).data), familyId);

  @override
  Future<List<HistoryEntry>> history(String familyId) async {
    String? text(Object? v) => v is String && v.isNotEmpty ? v : null;
    Map<String, Object?> map(Object? v) => v is Map ? Map<String, Object?>.from(v) : const {};
    final d = _body((await _client.get<Object?>('${_base(familyId)}/history')).data);
    return [
      for (final raw in (d['entries'] as List?) ?? const [])
        if (raw is Map && text(raw['id']) != null && text(raw['action']) != null)
          () {
            final e = Map<String, Object?>.from(raw);
            final det = map(e['details']);
            final subject = map(e['subject']);
            final from = text(map(det['from'])['name']);
            final to = text(map(det['to'])['name']);
            return HistoryEntry(
              id: e['id'] as String,
              action: e['action'] as String,
              at: DateTime.tryParse(text(e['at']) ?? ''),
              actorName: text(map(e['actor'])['name']),
              subjectName: subject['kind'] != 'family' ? text(subject['name']) : null,
              facts: [
                if (text(map(det['supervisor'])['name']) != null) text(map(det['supervisor'])['name'])!,
                if (from != null || to != null) [if (from != null) from, to ?? '—'].join(' → '),
                if (det['total'] is num && det['completed'] is num) '${det['total']} / ${det['completed']}',
                if (det['planMonths'] is num) '${det['planMonths']}',
                if (det['children'] is num && e['action'] == 'family.children_added') '${det['children']}',
              ],
              reason: text(e['reason']),
            );
          }(),
    ];
  }

  @override
  Future<List<FeedbackEntry>> feedback(String familyId) async {
    String? text(Object? v) => v is String && v.isNotEmpty ? v : null;
    Map<String, Object?> map(Object? v) => v is Map ? Map<String, Object?>.from(v) : const {};
    final d = _body((await _client.get<Object?>('/families/${Uri.encodeComponent(familyId)}/parent-feedback')).data);
    return [
      for (final raw in (d['feedback'] as List?) ?? const [])
        if (raw is Map && text(raw['id']) != null)
          FeedbackEntry(
            id: raw['id'] as String,
            category: text(raw['category']) ?? '',
            body: text(raw['body']) ?? '',
            status: text(raw['status']) ?? '',
            parentName: text(map(raw['parent'])['name']),
            childName: text(map(raw['child'])['name']),
            teacherName: text(map(raw['teacher'])['name']),
            response: text(raw['response']),
            createdAt: DateTime.tryParse(text(raw['createdAt']) ?? ''),
          ),
    ];
  }

  @override
  Future<void> assignSupervisor(String familyId, String supervisorId) async {
    await _client.post<Object?>('${_base(familyId)}/operations-supervisor', data: {'supervisorId': supervisorId});
  }

  @override
  Future<void> suggestSupervisor(String familyId, String supervisorId) async {
    await _client.post<Object?>('${_base(familyId)}/supervisor-suggestion', data: {'supervisorId': supervisorId});
  }

  @override
  Future<void> changeSalesOwner(String familyId, {required String staffId, required String reason}) async {
    await _client.post<Object?>('${_base(familyId)}/sales-owner', data: {'staffId': staffId, 'reason': reason.trim()});
  }

  @override
  Future<IntakeOptions> intakeOptions() async {
    final d = _body((await _client.get<Object?>('/family-intake/options')).data);
    return IntakeOptions(
      ready: d['ready'] == true,
      manager: d['manager'] == true,
      teachers: [
        if (d['teachers'] is List)
          for (final t in d['teachers'] as List)
            if (t is Map && t['id'] is String) StaffChoice(id: t['id'] as String, name: t['name'] is String ? t['name'] as String : ''),
      ],
    );
  }

  @override
  Future<AddChildrenResult> addChildren(String familyId, {required String intakeId, required List<IntakeChild> children, bool confirmDuplicate = false, bool confirmOver = false}) async {
    final d = _body((await _client.post<Object?>('${_base(familyId)}/children', data: {
      'intakeId': intakeId,
      'children': [for (final c in children) c.toJson()],
      'confirmDuplicate': confirmDuplicate,
      'confirmOver': confirmOver,
    })).data);
    return AddChildrenResult(
      needsSupervisor: d['supervision'] == 'needs_operations_supervisor',
      timesNotSet: [
        if (d['schedules'] is List)
          for (final s in d['schedules'] as List)
            if (s is Map && s['set'] == false) (s['reason'] is String ? s['reason'] as String : ''),
      ],
    );
  }
}
