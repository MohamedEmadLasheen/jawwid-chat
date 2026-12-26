import '../../../core/errors/app_error.dart';
import '../../../core/network/api_client.dart';
import '../../staff_groups/data/staff_group_repository.dart';

/// Bringing a staff member (any department) into a student or family group, and that member leaving it by themselves.
///
/// The server decides everything: who may ask for the candidates (`chat.manage` and being in charge of the group), who
/// may be added, and whether the caller may leave. This only asks, and a refusal reaches the caller as an [AppError].
abstract interface class GroupStaffRepository {
  /// `GET /conversations/:id/staff-candidates`: every live staff member the caller may add here, minus those already in
  /// the group. 403/404 when the caller does not manage this group's members.
  Future<List<StaffGroupPerson>> addableStaff(String conversationId);

  /// `POST /conversations/:id/members` with `action: add`. A reason is required by the server and recorded.
  Future<void> addStaff(
    String conversationId,
    StaffGroupPerson person, {
    required String reason,
  });

  /// `POST /conversations/:id/leave`: the added staff member leaves (ends only their own membership).
  Future<void> leave(String conversationId);
}

/// The default where no session is wired (a widget test, a fixture build): nothing can be added, and nothing shows.
class DisabledGroupStaffRepository implements GroupStaffRepository {
  const DisabledGroupStaffRepository();

  static Never _off() =>
      throw const AppError(AppErrorKind.forbidden, code: 'group_staff_off');

  @override
  Future<List<StaffGroupPerson>> addableStaff(String conversationId) async =>
      _off();
  @override
  Future<void> addStaff(
    String conversationId,
    StaffGroupPerson person, {
    required String reason,
  }) async => _off();
  @override
  Future<void> leave(String conversationId) async => _off();
}

class HttpGroupStaffRepository implements GroupStaffRepository {
  HttpGroupStaffRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<List<StaffGroupPerson>> addableStaff(String conversationId) async {
    final response = await _client.get<Map<String, Object?>>(
      '/conversations/$conversationId/staff-candidates',
    );
    final people = response.data?['people'];
    return [
      if (people is List)
        for (final row in people)
          // Staff only: anything else a build does not know is dropped, never guessed.
          if (StaffGroupPerson.fromJson(row) case final person?
              when person.actorKind == 'staff')
            person,
    ];
  }

  @override
  Future<void> addStaff(
    String conversationId,
    StaffGroupPerson person, {
    required String reason,
  }) async {
    await _client.post<Object?>(
      '/conversations/$conversationId/members',
      data: {
        'action': 'add',
        'actorId': person.actorId,
        'actorKind': 'staff',
        'memberRole': 'admin',
        'reason': reason.trim(),
      },
    );
  }

  @override
  Future<void> leave(String conversationId) async {
    await _client.post<Object?>('/conversations/$conversationId/leave');
  }
}
