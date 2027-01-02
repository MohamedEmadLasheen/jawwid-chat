import '../../../core/network/api_client.dart';
import '../domain/saved_schedule_view.dart';

/// The person's saved schedule filters (`apps/api/src/schedule-views`): `GET/POST /me/schedule-views`,
/// `POST /me/schedule-views/import`, `PATCH/DELETE /me/schedule-views/:id`.
///
/// Only the caller's own: another person's id is a 404 (`COMM.SCHEDULE_VIEW_NOT_FOUND`). The server's refusals
/// (`COMM.SCHEDULE_VIEW_INVALID` 400, `COMM.SCHEDULE_VIEW_LIMIT` 409) reach the caller as the [AppError] the client maps.
abstract interface class ScheduleViewsRepository {
  Future<List<SavedScheduleView>> list();

  /// [clientKey] makes the call idempotent: the same key twice is one view.
  Future<SavedScheduleView> create(SavedScheduleView view, {String? clientKey});

  Future<SavedScheduleView> rename(String id, String name);

  Future<void> remove(String id);

  /// Moves up views kept elsewhere (each named by its own key). Idempotent; one refused view never stops the others.
  Future<ScheduleViewsImportResult> importViews(
    Map<String, SavedScheduleView> byKey,
  );
}

/// Before a real backend is wired in (the fixture build, most tests): no views, and nothing to save.
class NoScheduleViewsRepository implements ScheduleViewsRepository {
  const NoScheduleViewsRepository();

  @override
  Future<List<SavedScheduleView>> list() async => const [];

  @override
  Future<SavedScheduleView> create(
    SavedScheduleView view, {
    String? clientKey,
  }) async => view;

  @override
  Future<SavedScheduleView> rename(String id, String name) async =>
      SavedScheduleView(id: id, name: name, kind: ScheduleViewKind.day);

  @override
  Future<void> remove(String id) async {}

  @override
  Future<ScheduleViewsImportResult> importViews(
    Map<String, SavedScheduleView> byKey,
  ) async => const ScheduleViewsImportResult(
    imported: [],
    existing: [],
    skipped: {},
    views: [],
  );
}

class HttpScheduleViewsRepository implements ScheduleViewsRepository {
  HttpScheduleViewsRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<List<SavedScheduleView>> list() async {
    final response = await _client.get<Map<String, Object?>>(
      '/me/schedule-views',
    );
    final raw = response.data?['views'];
    return [
      if (raw is List)
        for (final v in raw) ?SavedScheduleView.fromWire(v),
    ];
  }

  @override
  Future<SavedScheduleView> create(
    SavedScheduleView view, {
    String? clientKey,
  }) async {
    final response = await _client.post<Map<String, Object?>>(
      '/me/schedule-views',
      data: view.toWire(clientKey: clientKey),
    );
    return SavedScheduleView.fromWire(response.data?['view']) ?? view;
  }

  @override
  Future<SavedScheduleView> rename(String id, String name) async {
    final response = await _client.patch<Map<String, Object?>>(
      '/me/schedule-views/${Uri.encodeComponent(id)}',
      data: {'name': name.trim()},
    );
    return SavedScheduleView.fromWire(response.data?['view']) ??
        SavedScheduleView(id: id, name: name, kind: ScheduleViewKind.day);
  }

  @override
  Future<void> remove(String id) async {
    await _client.delete<Object?>(
      '/me/schedule-views/${Uri.encodeComponent(id)}',
    );
  }

  @override
  Future<ScheduleViewsImportResult> importViews(
    Map<String, SavedScheduleView> byKey,
  ) async {
    final response = await _client.post<Map<String, Object?>>(
      '/me/schedule-views/import',
      data: {
        'views': [
          for (final e in byKey.entries) e.value.toWire(clientKey: e.key),
        ],
      },
    );
    return ScheduleViewsImportResult.fromWire(response.data);
  }
}
