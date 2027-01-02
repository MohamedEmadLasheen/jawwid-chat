import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';

/// PD-37: "Hide my last seen" (staff only; the server refuses anyone else). On: nobody sees this person's last seen
/// and they see nobody's. Online stays visible either way.
abstract interface class PresencePrivacyRepository {
  bool get isAvailable;

  Future<bool> hideLastSeen();

  /// Returns the value the server now holds.
  Future<bool> setHideLastSeen(bool hide);
}

class NoPresencePrivacyRepository implements PresencePrivacyRepository {
  const NoPresencePrivacyRepository();

  @override
  bool get isAvailable => false;
  @override
  Future<bool> hideLastSeen() async => false;
  @override
  Future<bool> setHideLastSeen(bool hide) async => hide;
}

/// A harmless default: a build without the routes offers no switch. Overridden at startup.
final presencePrivacyRepositoryProvider = Provider<PresencePrivacyRepository>(
  (ref) => const NoPresencePrivacyRepository(),
);

class HttpPresencePrivacyRepository implements PresencePrivacyRepository {
  HttpPresencePrivacyRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  bool get isAvailable => true;

  @override
  Future<bool> hideLastSeen() async {
    final response = await _client.get<Map<String, Object?>>('/me/presence');
    return response.data?['hideLastSeen'] == true;
  }

  @override
  Future<bool> setHideLastSeen(bool hide) async {
    final response = await _client.patch<Map<String, Object?>>('/me/presence', data: {'hideLastSeen': hide});
    return response.data?['hideLastSeen'] == true;
  }
}
