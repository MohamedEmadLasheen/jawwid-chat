import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../domain/hiring_stage.dart';

abstract interface class HiringStageRepository {
  /// `GET /hiring-stage/me`. Throws when the server cannot be reached.
  Future<HiringStageAnswer> me();

  /// `POST /hiring-stage/me/celebration-seen`: the celebration never shows again for this account, on any phone.
  Future<void> celebrationSeen();
}

/// A build with no server: nothing to show.
class NoHiringStageRepository implements HiringStageRepository {
  const NoHiringStageRepository();

  @override
  Future<HiringStageAnswer> me() async => HiringStageAnswer.nothing;

  @override
  Future<void> celebrationSeen() async {}
}

class HttpHiringStageRepository implements HiringStageRepository {
  HttpHiringStageRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<HiringStageAnswer> me() async => HiringStageAnswer.tryParse(
    (await _client.get<Map<String, Object?>>('/hiring-stage/me')).data,
  );

  @override
  Future<void> celebrationSeen() async {
    await _client.post<Object?>('/hiring-stage/me/celebration-seen');
  }
}

/// Overridden at startup with [HttpHiringStageRepository].
final hiringStageRepositoryProvider = Provider<HiringStageRepository>(
  (ref) => const NoHiringStageRepository(),
);
