import '../../../core/errors/app_error.dart';
import '../../../core/network/api_client.dart';

/// A person this viewer may open a 1:1 with: a teacher or a colleague from `GET /conversations/direct-candidates`, or a
/// teacher or a parent (`contact`) from `GET /admin/users`.
class DirectCandidate {
  const DirectCandidate({required this.id, required this.kind, required this.name, this.staffRole});

  final String id;

  /// `staff`, `teacher` or `contact` (a parent).
  final String kind;
  final String name;
  final String? staffRole;

  bool get isTeacher => kind == 'teacher';

  static DirectCandidate? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    final name = raw['displayName'];
    final kind = raw['kind'];
    if (id is! String || id.isEmpty || name is! String || (kind != 'staff' && kind != 'teacher')) return null;
    return DirectCandidate(id: id, kind: kind as String, name: name, staffRole: raw['staffRole'] as String?);
  }

  /// One row of `GET /admin/users` as NewDirectChatDialog.tsx reads it: an ACTIVE teacher or parent; never staff.
  static DirectCandidate? fromAdminUser(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    final name = raw['displayName'];
    final kind = raw['principalKind'];
    if (id is! String || id.isEmpty || name is! String || (kind != 'teacher' && kind != 'contact')) return null;
    if (raw['isActive'] != true) return null;
    return DirectCandidate(id: id, kind: kind as String, name: name);
  }
}

class NamedRef {
  const NamedRef(this.id, this.name);
  final String id;
  final String name;

  static NamedRef? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    final name = raw['name'];
    return id is String && id.isNotEmpty && name is String ? NamedRef(id, name) : null;
  }
}

class FamilyChild {
  const FamilyChild({required this.id, required this.name, required this.supervisor, this.teacher});
  final String id;
  final String name;
  final NamedRef supervisor;
  final NamedRef? teacher;
}

/// One family in `GET /org/group-candidates`: the parents who may be messaged and the children the viewer acts for.
class FamilyCandidate {
  const FamilyCandidate({
    required this.familyId,
    required this.displayName,
    required this.parents,
    required this.children,
  });
  final String familyId;
  final String displayName;
  final List<NamedRef> parents;
  final List<FamilyChild> children;

  static FamilyCandidate? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['familyId'];
    final name = raw['displayName'];
    if (id is! String || id.isEmpty || name is! String) return null;
    final children = <FamilyChild>[];
    for (final c in (raw['children'] as List?) ?? const []) {
      final ref = NamedRef.fromJson(c);
      final sup = c is Map ? NamedRef.fromJson(c['supervisor']) : null;
      if (ref == null || sup == null) continue;
      children.add(
        FamilyChild(id: ref.id, name: ref.name, supervisor: sup, teacher: NamedRef.fromJson((c as Map)['teacher'])),
      );
    }
    return FamilyCandidate(
      familyId: id,
      displayName: name,
      parents: [for (final p in (raw['parents'] as List?) ?? const []) ?NamedRef.fromJson(p)],
      children: children,
    );
  }
}

/// The body of `POST /conversations/family-group`.
class NewFamilyGroup {
  const NewFamilyGroup({required this.learnerIds, required this.contactIds, required this.teacherIds, this.title});
  final List<String> learnerIds;
  final List<String> contactIds;
  final List<String> teacherIds;
  final String? title;

  Map<String, Object?> toJson() => {
    'learnerIds': learnerIds,
    'contactIds': contactIds,
    'teacherIds': teacherIds,
    if (title != null && title!.trim().isNotEmpty) 'title': title!.trim(),
  };
}

/// One row of `GET /seats/candidates`: a group of the viewer's teachers that they may join.
class SeatGroup {
  const SeatGroup({
    required this.conversationId,
    required this.type,
    required this.title,
    required this.teacherName,
    required this.learners,
    required this.membership,
  });
  final String conversationId;
  final String type;
  final String? title;
  final String teacherName;
  final List<String> learners;

  /// `none` (may join), `seated` (joined, may leave) or `member` (a member in their own right).
  final String membership;

  String get displayTitle => (title != null && title!.trim().isNotEmpty) ? title! : learners.join('، ');

  static SeatGroup? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['conversationId'];
    if (id is! String || id.isEmpty) return null;
    final teacher = raw['teacher'];
    return SeatGroup(
      conversationId: id,
      type: (raw['type'] as String?) ?? '',
      title: raw['title'] as String?,
      teacherName: teacher is Map && teacher['name'] is String ? teacher['name'] as String : '',
      learners: [
        for (final l in (raw['learners'] as List?) ?? const [])
          if (l is String) l,
      ],
      membership: (raw['membership'] as String?) ?? 'none',
    );
  }
}

/// The new-chat endpoints. The server decides who may do what (a refusal arrives as an [AppError] the caller shows);
/// this only asks, and an entry is offered only while the server answers for it.
abstract interface class NewChatRepository {
  /// `GET /conversations/direct-candidates`: teachers and colleagues. Empty for an account that may not.
  Future<List<DirectCandidate>> directCandidates();

  /// `GET /admin/users`: every active teacher and parent, as the web offers the super admin. The server
  /// refuses everyone else (a 403 is the answer "not for you"): the caller then falls back to [directCandidates].
  Future<List<DirectCandidate>> directoryPeople();

  /// `GET /org/group-candidates`: the families this viewer may open a family group for. Throws on 403.
  Future<List<FamilyCandidate>> familyCandidates();

  /// `POST /conversations/family-group`: the new group's id.
  Future<String> createFamilyGroup(NewFamilyGroup body);

  /// `PATCH /conversations/:id/title`.
  Future<void> renameGroup(String conversationId, String title);

  /// `GET /seats/candidates`.
  Future<List<SeatGroup>> seatCandidates({String? query});

  /// `POST /conversations/:id/join` with `reason: supervision`.
  Future<void> joinSeat(String conversationId);
}

/// The default where no session is wired (a widget test, a fixture build): nothing is offered.
class DisabledNewChatRepository implements NewChatRepository {
  const DisabledNewChatRepository();

  static Never _off() => throw const AppError(AppErrorKind.forbidden, code: 'new_chat_off');

  @override
  Future<List<DirectCandidate>> directCandidates() async => const [];
  @override
  Future<List<DirectCandidate>> directoryPeople() async => _off();
  @override
  Future<List<FamilyCandidate>> familyCandidates() async => _off();
  @override
  Future<String> createFamilyGroup(NewFamilyGroup body) async => _off();
  @override
  Future<void> renameGroup(String conversationId, String title) async => _off();
  @override
  Future<List<SeatGroup>> seatCandidates({String? query}) async => const [];
  @override
  Future<void> joinSeat(String conversationId) async => _off();
}

class HttpNewChatRepository implements NewChatRepository {
  HttpNewChatRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<List<DirectCandidate>> directCandidates() async {
    final r = await _client.get<Map<String, Object?>>('/conversations/direct-candidates');
    return [for (final row in (r.data?['people'] as List?) ?? const []) ?DirectCandidate.fromJson(row)];
  }

  @override
  Future<List<DirectCandidate>> directoryPeople() async {
    final r = await _client.get<Map<String, Object?>>('/admin/users');
    return [for (final row in (r.data?['users'] as List?) ?? const []) ?DirectCandidate.fromAdminUser(row)];
  }

  @override
  Future<List<FamilyCandidate>> familyCandidates() async {
    final r = await _client.get<Map<String, Object?>>('/org/group-candidates');
    return [for (final row in (r.data?['families'] as List?) ?? const []) ?FamilyCandidate.fromJson(row)];
  }

  @override
  Future<String> createFamilyGroup(NewFamilyGroup body) async {
    final r = await _client.post<Map<String, Object?>>('/conversations/family-group', data: body.toJson());
    final id = r.data?['id'];
    if (id is! String || id.isEmpty) {
      throw const AppError(
        AppErrorKind.server,
        code: 'malformed_conversation_response',
        debugDetail: 'family group create carried no conversation id',
      );
    }
    return id;
  }

  @override
  Future<void> renameGroup(String conversationId, String title) async {
    await _client.patch<Object?>('/conversations/$conversationId/title', data: {'title': title.trim()});
  }

  @override
  Future<List<SeatGroup>> seatCandidates({String? query}) async {
    final q = query?.trim() ?? '';
    final r = await _client.get<Map<String, Object?>>('/seats/candidates', query: q.isEmpty ? null : {'q': q});
    return [for (final row in (r.data?['groups'] as List?) ?? const []) ?SeatGroup.fromJson(row)];
  }

  @override
  Future<void> joinSeat(String conversationId) async {
    await _client.post<Object?>('/conversations/$conversationId/join', data: {'reason': 'supervision'});
  }
}
