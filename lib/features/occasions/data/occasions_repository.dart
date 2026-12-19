import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';

/// PD-74 in the app: one occasion (a birthday or a join anniversary) to celebrate today.
class OccasionToday {
  const OccasionToday({
    required this.id,
    required this.isBirthday,
    required this.subjectName,
    required this.isSelf,
    required this.title,
    required this.body,
    this.years,
  });

  /// Stable for one occasion of one person in one year: what the app remembers as "already shown".
  final String id;
  final bool isBirthday;
  final String subjectName;

  /// The signed-in person's own occasion (a teacher); false for a child of the family on a parent's account.
  final bool isSelf;

  /// The academy's own approved wording, in the account's language. The app writes none.
  final String title;
  final String body;
  final int? years;

  static OccasionToday? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    final occasion = raw['occasion'];
    final body = raw['body'];
    final subject = raw['subject'];
    if (id is! String || id.isEmpty || body is! String || body.trim().isEmpty) return null;
    if (occasion != 'birthday' && occasion != 'anniversary') return null;
    return OccasionToday(
      id: id,
      isBirthday: occasion == 'birthday',
      subjectName: subject is Map ? (subject['name'] as String? ?? '') : '',
      isSelf: subject is Map && subject['isSelf'] == true,
      title: (raw['title'] as String?) ?? '',
      body: body,
      years: (raw['years'] as num?)?.toInt(),
    );
  }
}

/// The signed-in person's own birth date, and whether they may edit it here (a teacher: yes).
class MyBirthDate {
  const MyBirthDate({required this.birthDate, required this.editable});

  final DateTime? birthDate;
  final bool editable;
}

abstract interface class OccasionsRepository {
  /// `GET /me/occasion-today` -- empty unless the academy's greeting switch is on.
  Future<List<OccasionToday>> today();

  /// `GET /me/birth-date`
  Future<MyBirthDate> birthDate();

  /// `PUT /me/birth-date` -- null clears it.
  Future<MyBirthDate> setBirthDate(DateTime? day);
}

/// A build with no server: nothing to celebrate, nothing to edit.
class NoOccasionsRepository implements OccasionsRepository {
  const NoOccasionsRepository();

  @override
  Future<List<OccasionToday>> today() async => const [];

  @override
  Future<MyBirthDate> birthDate() async => const MyBirthDate(birthDate: null, editable: false);

  @override
  Future<MyBirthDate> setBirthDate(DateTime? day) => throw UnsupportedError('no server in this build');
}

String birthDateWire(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

class HttpOccasionsRepository implements OccasionsRepository {
  HttpOccasionsRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<List<OccasionToday>> today() async {
    final d = (await _client.get<Map<String, Object?>>('/me/occasion-today')).data ?? const {};
    return [for (final o in (d['occasions'] as List?) ?? const []) ?OccasionToday.tryParse(o)];
  }

  @override
  Future<MyBirthDate> birthDate() async => _read((await _client.get<Map<String, Object?>>('/me/birth-date')).data);

  @override
  Future<MyBirthDate> setBirthDate(DateTime? day) async =>
      _read((await _client.put<Map<String, Object?>>('/me/birth-date', data: {'birthDate': day == null ? null : birthDateWire(day)})).data);

  MyBirthDate _read(Map<String, Object?>? d) {
    final raw = d?['birthDate'];
    final parsed = raw is String ? DateTime.tryParse(raw) : null;
    return MyBirthDate(
      birthDate: parsed == null ? null : DateTime(parsed.year, parsed.month, parsed.day),
      editable: d?['editable'] == true,
    );
  }
}

/// Overridden at startup with [HttpOccasionsRepository].
final occasionsRepositoryProvider = Provider<OccasionsRepository>((ref) => const NoOccasionsRepository());
