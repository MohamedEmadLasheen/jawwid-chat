import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';

/// A parent's birth and joining dates (PD-74), as the family file's "dates" edit reads and writes them: `GET` and
/// `PATCH /occasions/people/contact/:id`. The server answers `COMM.OCCASION_FORBIDDEN` to anyone but the super admin
/// and managers; the screen offers the edit only where this read answers, and shows the refusal text otherwise.
class OccasionDates {
  const OccasionDates({this.birth, this.joinedOn});

  /// `YYYY-MM-DD`, or null when nothing (or no year) is kept.
  final String? birth;
  final String? joinedOn;
}

abstract interface class FamilyOccasionRepository {
  Future<OccasionDates> dates(String contactId);

  /// Only changed fields are sent; an emptied one is sent as null and clears the date.
  Future<void> update(String contactId, {bool setBirth = false, String? birth, bool setJoined = false, String? joinedOn});
}

class NoFamilyOccasionRepository implements FamilyOccasionRepository {
  const NoFamilyOccasionRepository();

  @override
  Future<OccasionDates> dates(String contactId) async => throw UnsupportedError('no occasions server in this build');
  @override
  Future<void> update(String contactId, {bool setBirth = false, String? birth, bool setJoined = false, String? joinedOn}) async =>
      throw UnsupportedError('no occasions server in this build');
}

final familyOccasionRepositoryProvider = Provider<FamilyOccasionRepository>((ref) => const NoFamilyOccasionRepository());

class HttpFamilyOccasionRepository implements FamilyOccasionRepository {
  HttpFamilyOccasionRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  String _path(String id) => '/occasions/people/contact/${Uri.encodeComponent(id)}';

  @override
  Future<OccasionDates> dates(String contactId) async {
    final raw = (await _client.get<Object?>(_path(contactId))).data;
    final d = raw is Map ? Map<String, Object?>.from(raw) : const <String, Object?>{};
    final b = d['birth'];
    String? birth;
    if (b is Map && b['year'] is num && b['month'] is num && b['day'] is num) {
      birth = '${(b['year'] as num).toInt().toString().padLeft(4, '0')}-${(b['month'] as num).toInt().toString().padLeft(2, '0')}-${(b['day'] as num).toInt().toString().padLeft(2, '0')}';
    }
    return OccasionDates(birth: birth, joinedOn: d['joinedOn'] is String ? d['joinedOn'] as String : null);
  }

  @override
  Future<void> update(String contactId, {bool setBirth = false, String? birth, bool setJoined = false, String? joinedOn}) async {
    await _client.patch<Object?>(_path(contactId), data: {
      if (setBirth) 'birthDate': birth,
      if (setJoined) 'joinedOn': joinedOn,
    });
  }
}
