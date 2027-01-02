import '../../../core/network/api_client.dart';
import '../domain/management_feed.dart';
import '../domain/shift_handover.dart';

/// What only the management chat list needs beyond the main list: the supervisor tabs, the viewer's favourites, shift
/// handover, and the viewer's own cover. One small interface apart from `ConversationRepository`, so the many test doubles
/// of that one stay untouched.
///
/// Routes (all existing; `apps/api/src/communication/api/staff-tools.controller.ts`,
/// `apps/api/src/org/shift-handover.controller.ts`, `apps/api/src/org/supervisor-cover.controller.ts`):
/// `GET /me/supervisor-tabs`, `POST /conversations/:id/preferences {favorite}`, `GET/POST /org/shift-handovers`,
/// `GET /org/shift-handovers/candidates`, `POST /org/shift-handovers/:id/end`, `GET /me/cover`,
/// `POST /org/covers/:id/{extend,end}`. The server decides who may; a refusal keeps its own words.
abstract interface class ManagementChatRepository {
  Future<List<SupervisorTab>> supervisorTabs();

  Future<void> setFavorite(String conversationId, bool favorite);

  Future<List<ShiftHandover>> handovers();

  Future<HandoverCandidates> handoverCandidates();

  Future<void> startHandover({
    required String primaryStaffId,
    required String substituteStaffId,
  });

  Future<void> endHandover(String handoverId);

  Future<MyCover> myCover();

  Future<void> extendCover(String coverId);

  Future<void> endCover(String coverId);
}

/// Before a real backend is wired in (the fixture build, most tests): no tabs, no handovers, no cover.
class NoManagementChatRepository implements ManagementChatRepository {
  const NoManagementChatRepository();

  @override
  Future<List<SupervisorTab>> supervisorTabs() async => const [];

  @override
  Future<void> setFavorite(String conversationId, bool favorite) async {}

  @override
  Future<List<ShiftHandover>> handovers() async => const [];

  @override
  Future<HandoverCandidates> handoverCandidates() async =>
      const HandoverCandidates();

  @override
  Future<void> startHandover({
    required String primaryStaffId,
    required String substituteStaffId,
  }) async {}

  @override
  Future<void> endHandover(String handoverId) async {}

  @override
  Future<MyCover> myCover() async => const MyCover();

  @override
  Future<void> extendCover(String coverId) async {}

  @override
  Future<void> endCover(String coverId) async {}
}

class HttpManagementChatRepository implements ManagementChatRepository {
  HttpManagementChatRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<List<SupervisorTab>> supervisorTabs() async {
    final response = await _client.get<Map<String, Object?>>(
      '/me/supervisor-tabs',
    );
    final raw = response.data?['tabs'];
    return [
      if (raw is List)
        for (final t in raw)
          if (t is Map && t['id'] is String && t['name'] is String)
            SupervisorTab(
              id: t['id'] as String,
              name: t['name'] as String,
              canLabel: t['canLabel'] == true,
            ),
    ];
  }

  @override
  Future<void> setFavorite(String conversationId, bool favorite) async {
    await _client.post<Map<String, Object?>>(
      '/conversations/$conversationId/preferences',
      data: {'favorite': favorite},
    );
  }

  @override
  Future<List<ShiftHandover>> handovers() async {
    final response = await _client.get<Object>('/org/shift-handovers');
    final raw = response.data;
    return [
      if (raw is List)
        for (final h in raw) ?ShiftHandover.fromWire(h),
    ];
  }

  @override
  Future<HandoverCandidates> handoverCandidates() async {
    final response = await _client.get<Map<String, Object?>>(
      '/org/shift-handovers/candidates',
    );
    return HandoverCandidates.fromWire(response.data);
  }

  @override
  Future<void> startHandover({
    required String primaryStaffId,
    required String substituteStaffId,
  }) async {
    await _client.post<Object>(
      '/org/shift-handovers',
      data: {
        'primaryStaffId': primaryStaffId,
        'substituteStaffId': substituteStaffId,
      },
    );
  }

  @override
  Future<void> endHandover(String handoverId) async {
    await _client.post<Object>(
      '/org/shift-handovers/${Uri.encodeComponent(handoverId)}/end',
      data: const {},
    );
  }

  @override
  Future<MyCover> myCover() async {
    final response = await _client.get<Map<String, Object?>>('/me/cover');
    return MyCover.fromWire(response.data);
  }

  @override
  Future<void> extendCover(String coverId) async {
    await _client.post<Object>(
      '/org/covers/${Uri.encodeComponent(coverId)}/extend',
      data: const {},
    );
  }

  @override
  Future<void> endCover(String coverId) async {
    await _client.post<Object>(
      '/org/covers/${Uri.encodeComponent(coverId)}/end',
      data: const {},
    );
  }
}
