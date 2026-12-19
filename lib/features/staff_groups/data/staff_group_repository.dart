import '../../../core/data/wire/wire_mappers.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/network/api_client.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/models/user_role.dart';

/// One person who can be put in a staff group: active staff or a teacher (never a parent).
class StaffGroupPerson {
  const StaffGroupPerson({
    required this.actorId,
    required this.actorKind,
    required this.name,
    this.department,
    this.roleLabel,
  });

  final String actorId;

  /// `staff` or `teacher`. Nothing else is ever accepted.
  final String actorKind;
  final String name;
  final String? department;
  final String? roleLabel;

  bool get isTeacher => actorKind == 'teacher';

  /// The wire body for a member entry, and for `POST /conversations/:id/members`.
  Map<String, Object?> toMember() => {'actorId': actorId, 'actorKind': actorKind};

  /// A person row from the server; null for anything that is not staff or a teacher (a parent is dropped here too).
  static StaffGroupPerson? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['actorId'];
    final kind = raw['actorKind'];
    final name = raw['name'];
    if (id is! String || id.isEmpty || name is! String) return null;
    if (kind != 'staff' && kind != 'teacher') return null;
    String? text(Object? v) => v is String && v.trim().isNotEmpty ? v.trim() : null;
    return StaffGroupPerson(
      actorId: id,
      actorKind: kind as String,
      name: name,
      department: text(raw['department']),
      roleLabel: text(raw['roleLabel']),
    );
  }
}

/// The staff-group endpoints. The server decides everything (who may create, who may be added, the flag); this only asks.
abstract interface class StaffGroupRepository {
  /// `GET /conversations/staff-groups/access`: whether the `staff_groups` flag is on for the caller.
  Future<bool> access();

  /// `GET /conversations/staff-groups/candidates`: active staff and teachers, the caller excluded.
  Future<List<StaffGroupPerson>> candidates();

  /// `POST /conversations/staff-group`: the new group (the creator is its admin).
  Future<Conversation> create({required String title, required List<StaffGroupPerson> members});

  /// `PATCH /conversations/:id/title`.
  Future<void> rename(String conversationId, String title);

  /// `POST /conversations/:id/staff-group-members` with `action: add`.
  Future<void> addMember(String conversationId, StaffGroupPerson person);

  /// `POST /conversations/:id/staff-group-members` with `action: remove`.
  Future<void> removeMember(String conversationId, StaffGroupPerson person);

  /// `POST /conversations/:id/leave`.
  Future<void> leave(String conversationId);
}

/// The default where no session is wired (a widget test, a fixture build): the feature is off, so nothing shows.
class DisabledStaffGroupRepository implements StaffGroupRepository {
  const DisabledStaffGroupRepository();

  @override
  Future<bool> access() async => false;

  static Never _off() => throw const AppError(AppErrorKind.forbidden, code: 'staff_groups_off');

  @override
  Future<List<StaffGroupPerson>> candidates() async => _off();
  @override
  Future<Conversation> create({required String title, required List<StaffGroupPerson> members}) async => _off();
  @override
  Future<void> rename(String conversationId, String title) async => _off();
  @override
  Future<void> addMember(String conversationId, StaffGroupPerson person) async => _off();
  @override
  Future<void> removeMember(String conversationId, StaffGroupPerson person) async => _off();
  @override
  Future<void> leave(String conversationId) async => _off();
}

class HttpStaffGroupRepository implements StaffGroupRepository {
  HttpStaffGroupRepository({
    required ApiClient client,
    required UserRole Function() viewerRole,
    String Function()? viewerActorId,
  })  : _client = client,
        _viewerRole = viewerRole,
        _viewerActorId = viewerActorId ?? (() => '');

  final ApiClient _client;
  final UserRole Function() _viewerRole;
  final String Function() _viewerActorId;

  @override
  Future<bool> access() async {
    final response = await _client.get<Map<String, Object?>>('/conversations/staff-groups/access');
    return response.data?['enabled'] == true;
  }

  @override
  Future<List<StaffGroupPerson>> candidates() async {
    final response = await _client.get<Map<String, Object?>>('/conversations/staff-groups/candidates');
    final people = response.data?['people'];
    return [
      if (people is List)
        for (final row in people) ?StaffGroupPerson.fromJson(row),
    ];
  }

  @override
  Future<Conversation> create({required String title, required List<StaffGroupPerson> members}) async {
    final response = await _client.post<Map<String, Object?>>(
      '/conversations/staff-group',
      data: {
        'title': title.trim(),
        'members': [for (final m in members) m.toMember()],
      },
    );
    final data = response.data;
    if (data == null || (data['id'] as String?)?.isNotEmpty != true) {
      throw const AppError(
        AppErrorKind.server,
        code: 'malformed_conversation_response',
        debugDetail: 'staff group create carried no conversation id',
      );
    }
    return WireMappers.conversation(data, viewerRole: _viewerRole(), viewerActorId: _viewerActorId());
  }

  @override
  Future<void> rename(String conversationId, String title) async {
    await _client.patch<Object?>('/conversations/$conversationId/title', data: {'title': title.trim()});
  }

  Future<void> _members(String id, String action, StaffGroupPerson p) async {
    await _client.post<Object?>(
      '/conversations/$id/staff-group-members',
      data: {'action': action, 'actorId': p.actorId, 'actorKind': p.actorKind},
    );
  }

  @override
  Future<void> addMember(String conversationId, StaffGroupPerson person) => _members(conversationId, 'add', person);

  @override
  Future<void> removeMember(String conversationId, StaffGroupPerson person) =>
      _members(conversationId, 'remove', person);

  @override
  Future<void> leave(String conversationId) async {
    await _client.post<Object?>('/conversations/$conversationId/leave');
  }
}
