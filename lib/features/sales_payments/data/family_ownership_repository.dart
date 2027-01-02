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

abstract interface class FamilyOwnershipRepository {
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
}
