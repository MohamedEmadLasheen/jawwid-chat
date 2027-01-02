import '../../../../core/errors/app_error.dart';
import '../../../../core/network/api_client.dart';
import '../domain/department_models.dart';

/// What the three department tabs read and the few things they write. Every method is one endpoint; NO AUTHORIZATION
/// LIVES HERE: the server decides, and its refusal reaches the caller as an [AppError] carrying the server's own words.
abstract interface class DepartmentRepository {
  /// `GET /org/structure`: the manager's own department (the super admin gets all of them; the server scopes it).
  Future<List<OrgDepartment>> structure();

  /// `GET /trials/new-students`.
  Future<List<NewStudentRow>> newStudents();

  /// `GET /sales-pipeline/leads`.
  Future<LeadPage> leads({String? stage, bool followUpDue = false, String? query, int offset = 0});

  /// `GET /sales-pipeline/leads/:id`.
  Future<LeadDetailData> lead(String id);

  /// `POST /sales-pipeline/leads/:id/contacted`.
  Future<LeadDetailData> markContacted(String id);

  /// `POST /sales-pipeline/leads/:id/convert`: the outcome (`linked | intake_required | awaiting_enrolment`) and the
  /// family when linked.
  Future<({String outcome, String? familyId})> convertLead(String id);

  /// `GET /trials` (the server's own window).
  Future<List<TrialRow>> trials();

  /// `GET /teacher-files`.
  Future<TeacherFilesData> teacherFiles();

  /// `GET /teacher-records/access`.
  Future<TeacherRecordsAccess> teacherRecordsAccess();

  /// `GET /hiring-applications/access`: may this account view applicants.
  Future<bool> hiringCanView();
}

/// The build with no server (fixtures): everything absent.
class NoDepartmentRepository implements DepartmentRepository {
  const NoDepartmentRepository();
  static const _none = AppError(AppErrorKind.notFound);

  @override
  Future<List<OrgDepartment>> structure() async => throw _none;
  @override
  Future<List<NewStudentRow>> newStudents() async => throw _none;
  @override
  Future<LeadPage> leads({String? stage, bool followUpDue = false, String? query, int offset = 0}) async => throw _none;
  @override
  Future<LeadDetailData> lead(String id) async => throw _none;
  @override
  Future<LeadDetailData> markContacted(String id) async => throw _none;
  @override
  Future<({String outcome, String? familyId})> convertLead(String id) async => throw _none;
  @override
  Future<List<TrialRow>> trials() async => throw _none;
  @override
  Future<TeacherFilesData> teacherFiles() async => throw _none;
  @override
  Future<TeacherRecordsAccess> teacherRecordsAccess() async => throw _none;
  @override
  Future<bool> hiringCanView() async => throw _none;
}

class HttpDepartmentRepository implements DepartmentRepository {
  HttpDepartmentRepository({required ApiClient client}) : _client = client;
  final ApiClient _client;

  static String _enc(String id) => Uri.encodeComponent(id);

  @override
  Future<List<OrgDepartment>> structure() async =>
      OrgDepartment.parseStructure((await _client.get<Object?>('/org/structure')).data);

  @override
  Future<List<NewStudentRow>> newStudents() async =>
      NewStudentRow.parseList((await _client.get<Object?>('/trials/new-students')).data);

  @override
  Future<LeadPage> leads({String? stage, bool followUpDue = false, String? query, int offset = 0}) async {
    final response = await _client.get<Object?>(
      '/sales-pipeline/leads',
      query: {
        if (stage != null && stage.isNotEmpty) 'stage': stage,
        if (followUpDue) 'followUp': 'due',
        if (query != null && query.trim().isNotEmpty) 'q': query.trim(),
        'limit': '50',
        if (offset > 0) 'offset': '$offset',
      },
    );
    return LeadPage.parse(response.data);
  }

  LeadDetailData _detail(Object? body) =>
      LeadDetailData.parse(body) ?? (throw const AppError(AppErrorKind.server));

  @override
  Future<LeadDetailData> lead(String id) async => _detail((await _client.get<Object?>('/sales-pipeline/leads/${_enc(id)}')).data);

  @override
  Future<LeadDetailData> markContacted(String id) async =>
      _detail((await _client.post<Object?>('/sales-pipeline/leads/${_enc(id)}/contacted', data: const <String, Object?>{})).data);

  @override
  Future<({String outcome, String? familyId})> convertLead(String id) async {
    final body = (await _client.post<Object?>('/sales-pipeline/leads/${_enc(id)}/convert', data: const <String, Object?>{})).data;
    final m = body is Map ? body : const {};
    final family = m['familyId'];
    return (outcome: m['outcome'] is String ? m['outcome'] as String : 'linked', familyId: family is String ? family : null);
  }

  @override
  Future<List<TrialRow>> trials() async => TrialRow.parseList((await _client.get<Object?>('/trials')).data);

  @override
  Future<TeacherFilesData> teacherFiles() async => TeacherFilesData.parse((await _client.get<Object?>('/teacher-files')).data);

  @override
  Future<TeacherRecordsAccess> teacherRecordsAccess() async =>
      TeacherRecordsAccess.parse((await _client.get<Object?>('/teacher-records/access')).data);

  @override
  Future<bool> hiringCanView() async {
    final body = (await _client.get<Object?>('/hiring-applications/access')).data;
    return body is Map && body['canView'] == true;
  }
}
