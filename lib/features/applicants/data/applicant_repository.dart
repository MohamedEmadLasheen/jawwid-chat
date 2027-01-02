import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../domain/applicant_models.dart';

/// The applicant routes of both circles. Every write answers the new detail, which the screen draws in place of the old.
/// The server decides each call; its refusal text is shown as sent (`AppError.serverMessage`).
abstract interface class ApplicantRepository {
  Future<ApplicantAccess> access(ApplicantCircle circle);
  Future<ApplicantList> list(ApplicantCircle circle, {String? stage, String? search});
  Future<ApplicantDetail> detail(ApplicantCircle circle, String id);
  Future<ApplicantDetail> addNote(ApplicantCircle circle, String id, String body);
  Future<ApplicantMoveResult> move(ApplicantCircle circle, String id, ApplicantMoveRequest request);

  /// `PATCH :id/interview`: change the time or link while the applicant is at an interview stage.
  Future<ApplicantDetail> setInterview(ApplicantCircle circle, String id, {required DateTime at, required String timeZone, String? meetingLink});
  Future<ApplicantDetail> saveEvaluation(ApplicantCircle circle, String id, {String? opinion, int? trainingRating, String? trainingNote});
  Future<ApplicantDetail> saveMeetingNote(ApplicantCircle circle, String id, String note);
  Future<ApplicantDetail> assignMeeting(ApplicantCircle circle, String id, String? staffId);
  Future<List<ApplicantAssignee>> assignees(ApplicantCircle circle);

  /// A short-lived link for one private file (never stored, never logged).
  Future<String> fileUrl(ApplicantCircle circle, String id, String fileId);
}

class NoApplicantRepository implements ApplicantRepository {
  const NoApplicantRepository();
  Never _no() => throw UnsupportedError('applicants need the server');
  @override
  Future<ApplicantAccess> access(ApplicantCircle circle) async => const ApplicantAccess(canView: false, canManage: false);
  @override
  Future<ApplicantList> list(ApplicantCircle circle, {String? stage, String? search}) async => _no();
  @override
  Future<ApplicantDetail> detail(ApplicantCircle circle, String id) async => _no();
  @override
  Future<ApplicantDetail> addNote(ApplicantCircle circle, String id, String body) async => _no();
  @override
  Future<ApplicantMoveResult> move(ApplicantCircle circle, String id, ApplicantMoveRequest request) async => _no();
  @override
  Future<ApplicantDetail> setInterview(ApplicantCircle circle, String id, {required DateTime at, required String timeZone, String? meetingLink}) async => _no();
  @override
  Future<ApplicantDetail> saveEvaluation(ApplicantCircle circle, String id, {String? opinion, int? trainingRating, String? trainingNote}) async => _no();
  @override
  Future<ApplicantDetail> saveMeetingNote(ApplicantCircle circle, String id, String note) async => _no();
  @override
  Future<ApplicantDetail> assignMeeting(ApplicantCircle circle, String id, String? staffId) async => _no();
  @override
  Future<List<ApplicantAssignee>> assignees(ApplicantCircle circle) async => _no();
  @override
  Future<String> fileUrl(ApplicantCircle circle, String id, String fileId) async => _no();
}

class HttpApplicantRepository implements ApplicantRepository {
  HttpApplicantRepository({required ApiClient client}) : _client = client;
  final ApiClient _client;

  Map<String, Object?> _body(Object? data) => data is Map ? Map<String, Object?>.from(data) : const {};
  String _p(ApplicantCircle c, String id) => '${c.base}/${Uri.encodeComponent(id)}';
  ApplicantDetail _detail(ApplicantCircle c, Object? data) => ApplicantDetail.fromJson(_body(data), c);

  @override
  Future<ApplicantAccess> access(ApplicantCircle circle) async =>
      ApplicantAccess.fromJson(_body((await _client.get<Object?>('${circle.base}/access')).data));

  @override
  Future<ApplicantList> list(ApplicantCircle circle, {String? stage, String? search}) async => ApplicantList.fromJson(
    _body((await _client.get<Object?>(circle.base, query: {
      if (stage != null && stage.isNotEmpty) 'stage': stage,
      if (search != null && search.trim().isNotEmpty) 'q': search.trim(),
    })).data),
    circle,
  );

  @override
  Future<ApplicantDetail> detail(ApplicantCircle circle, String id) async =>
      _detail(circle, (await _client.get<Object?>(_p(circle, id))).data);

  @override
  Future<ApplicantDetail> addNote(ApplicantCircle circle, String id, String body) async =>
      _detail(circle, (await _client.post<Object?>('${_p(circle, id)}/notes', data: {'body': body})).data);

  @override
  Future<ApplicantMoveResult> move(ApplicantCircle circle, String id, ApplicantMoveRequest request) async {
    final data = (await _client.post<Object?>('${_p(circle, id)}/stage', data: request.toJson())).data;
    final emailed = _body(data)['emailed'];
    return ApplicantMoveResult(
      detail: _detail(circle, data),
      emailed: emailed is bool ? emailed : null,
      firstLogin: ApplicantFirstLogin.tryParse(_body(data)['account']),
    );
  }

  @override
  Future<ApplicantDetail> setInterview(ApplicantCircle circle, String id, {required DateTime at, required String timeZone, String? meetingLink}) async =>
      _detail(circle, (await _client.patch<Object?>('${_p(circle, id)}/interview', data: {
        'interviewAt': at.toUtc().toIso8601String(),
        'timeZone': timeZone,
        'meetingLink': ?meetingLink,
      })).data);

  @override
  Future<ApplicantDetail> saveEvaluation(ApplicantCircle circle, String id, {String? opinion, int? trainingRating, String? trainingNote}) async =>
      _detail(circle, (await _client.put<Object?>('${_p(circle, id)}/evaluation', data: {
        'opinion': ?opinion,
        'trainingRating': trainingRating,
        'trainingNote': ?trainingNote,
      })).data);

  @override
  Future<ApplicantDetail> saveMeetingNote(ApplicantCircle circle, String id, String note) async =>
      _detail(circle, (await _client.put<Object?>('${_p(circle, id)}/meeting/note', data: {'note': note})).data);

  @override
  Future<ApplicantDetail> assignMeeting(ApplicantCircle circle, String id, String? staffId) async =>
      _detail(circle, (await _client.put<Object?>('${_p(circle, id)}/meeting/assignee', data: {'staffId': staffId})).data);

  @override
  Future<List<ApplicantAssignee>> assignees(ApplicantCircle circle) async {
    final items = _body((await _client.get<Object?>('${circle.base}/meeting/assignees')).data)['items'];
    return [
      for (final a in (items is List ? items : const []))
        if (a is Map && a['id'] is String && a['name'] is String) ApplicantAssignee(id: a['id'] as String, name: a['name'] as String),
    ];
  }

  @override
  Future<String> fileUrl(ApplicantCircle circle, String id, String fileId) async {
    final url = _body((await _client.get<Object?>('${_p(circle, id)}/files/${Uri.encodeComponent(fileId)}/url')).data)['url'];
    if (url is! String || url.isEmpty) throw const FormatException('no file link');
    return url;
  }
}

final applicantRepositoryProvider = Provider<ApplicantRepository>((ref) => const NoApplicantRepository());
