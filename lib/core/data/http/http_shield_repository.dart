import '../../network/api_client.dart';
import '../repositories.dart';

/// `ShieldRepository` over the PD-80 contract (docs/product/pd-registry/PD-80.md).
class HttpShieldRepository implements ShieldRepository {
  HttpShieldRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<ShieldOutcome> decide({
    required String conversationId,
    required String messageId,
    required ShieldDecision decision,
  }) async {
    final response = await _client.post<Map<String, Object?>>(
      '/conversations/$conversationId/messages/$messageId/shield-decision',
      data: {'decision': decision.wire},
    );
    return switch (response.data?['status']) {
      'rejected' => ShieldOutcome.rejected,
      'rejected_warned' => ShieldOutcome.rejectedWarned,
      'released' => ShieldOutcome.released,
      // An answer this client cannot read: the request succeeded, so say what was asked.
      _ => switch (decision) {
          ShieldDecision.release => ShieldOutcome.released,
          ShieldDecision.reject => ShieldOutcome.rejected,
          ShieldDecision.rejectWarn => ShieldOutcome.rejectedWarned,
        },
    };
  }

  @override
  Future<void> setLessonLink({required String conversationId, required String? url}) async {
    await _client.put<Object?>(
      '/conversations/$conversationId/lesson-link',
      data: {'url': url},
    );
  }
}
