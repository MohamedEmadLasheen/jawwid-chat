import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../domain/app_update.dart';

abstract interface class AppUpdateRepository {
  /// `GET /app-update/notice?platform=ios|android` -- null when no notice is set. Throws when the server cannot be reached.
  Future<AppUpdateNotice?> notice(String platform);
}

/// A build with no server: no notice.
class NoAppUpdateRepository implements AppUpdateRepository {
  const NoAppUpdateRepository();

  @override
  Future<AppUpdateNotice?> notice(String platform) async => null;
}

class HttpAppUpdateRepository implements AppUpdateRepository {
  HttpAppUpdateRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<AppUpdateNotice?> notice(String platform) async =>
      AppUpdateNotice.tryParse(
        (await _client.get<Map<String, Object?>>(
          '/app-update/notice',
          query: {'platform': platform},
        )).data,
      );
}

/// Overridden at startup with [HttpAppUpdateRepository].
final appUpdateRepositoryProvider = Provider<AppUpdateRepository>(
  (ref) => const NoAppUpdateRepository(),
);
