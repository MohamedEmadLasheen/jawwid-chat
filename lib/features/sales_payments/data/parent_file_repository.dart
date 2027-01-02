import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';

/// The FAMILY FILE for management accounts: a parent's record as the Admin Web's Parent Profile page reads it
/// (`GET /parent-profiles/:contactId`, written by `POST /parent-profiles/:contactId`).
///
/// Owner decision, 2027-01-02: "the family file opens in full for the supervisor, as on the web". This is the ONE
/// file under lib/ allowed to name the parent DETAIL route (G-07 in `student_profile_privacy_guard_test`, which
/// names this exact path and keeps the ban for every other file). The record carries a phone number and an
/// e-mail address, so:
///  * nothing here logs, prints or stringifies them ([ParentContact.toString] is fixed text);
///  * nothing here puts them in a notification, a push payload or a crash report;
///  * the screen is reachable only for management accounts, and the server still decides who may read and edit.
///
/// NO AUTHORIZATION LIVES HERE: the server's refusal reaches the caller intact, and [ParentFile.canEdit] is its
/// own answer.
class ParentContact {
  const ParentContact({this.phone, this.email, this.countryCode, this.subdivisionCode, this.locationAr, this.locationEn, this.subdivisionLabelAr, this.subdivisionLabelEn, this.oldRegion, this.countryAr, this.countryEn, this.appZone, this.estimatedZone, this.zoneMismatch = false});

  final String? phone;
  final String? email;
  final String? countryCode;
  final String? subdivisionCode;
  final String? locationAr;
  final String? locationEn;

  /// What the second location field is called for this country (Governorate, Emirate, State...).
  final String? subdivisionLabelAr;
  final String? subdivisionLabelEn;
  final String? countryAr;
  final String? countryEn;

  /// Read-only time zone facts: the app's clock, the clock the country implies, and whether they differ.
  final String? appZone;
  final String? estimatedZone;
  final bool zoneMismatch;

  /// The free text from before PD-45: read-only.
  final String? oldRegion;

  /// Never the number or the address: a stray `print`, log line or crash report of this object says nothing.
  @override
  String toString() => 'ParentContact(redacted)';
}

class ParentChild {
  const ParentChild({required this.id, required this.name});
  final String id;
  final String name;
}

class ParentFile {
  const ParentFile({
    required this.id,
    required this.name,
    required this.familyId,
    required this.familyName,
    this.relationship,
    this.isActive = true,
    this.avatarUrl,
    this.contact = const ParentContact(),
    this.adminNote,
    this.children = const [],
    this.canEdit = false,
  });

  final String id;
  final String name;
  final String familyId;
  final String familyName;
  final String? relationship;
  final bool isActive;
  final String? avatarUrl;
  final ParentContact contact;

  /// The administration's note; the parent never sees it.
  final String? adminNote;
  final List<ParentChild> children;

  /// The server's own answer: may this viewer edit the file.
  final bool canEdit;

  static ParentFile? parse(Map<String, Object?> d) {
    String? text(Object? v) => v is String && v.trim().isNotEmpty ? v : null;
    Map<String, Object?> map(Object? v) => v is Map ? Map<String, Object?>.from(v) : const {};
    final id = text(d['id']);
    if (id == null) return null;
    final family = map(d['family']);
    final c = map(d['contact']);
    final loc = map(c['location']);
    final country = map(loc['country']);
    final sub = map(loc['subdivision']);
    String? names(String key) {
      final parts = [text(sub[key]), text(country[key])].whereType<String>();
      return parts.isEmpty ? null : parts.join('، ');
    }

    return ParentFile(
      id: id,
      name: text(d['name']) ?? '',
      familyId: text(family['id']) ?? '',
      familyName: text(family['name']) ?? '',
      relationship: text(d['relationship']),
      isActive: d['isActive'] != false,
      avatarUrl: text(d['avatarUrl']),
      contact: ParentContact(
        phone: text(c['phone']),
        email: text(c['email']),
        countryCode: text(c['countryCode']),
        subdivisionCode: text(c['subdivisionCode']),
        locationAr: names('ar'),
        locationEn: names('en'),
        subdivisionLabelAr: text(map(loc['label'])['ar']),
        subdivisionLabelEn: text(map(loc['label'])['en']),
        oldRegion: text(c['region']),
        countryAr: text(country['ar']),
        countryEn: text(country['en']),
        appZone: text(map(d['timeZone'])['app']),
        estimatedZone: text(map(d['timeZone'])['estimate']),
        zoneMismatch: map(d['timeZone'])['mismatch'] == true,
      ),
      adminNote: text(d['adminNote']),
      children: [
        if (d['children'] is List)
          for (final k in d['children'] as List)
            if (k is Map && text(k['id']) != null) ParentChild(id: k['id'] as String, name: text(k['name']) ?? ''),
      ],
      canEdit: map(d['access'])['canEdit'] == true,
    );
  }
}

abstract interface class ParentFileRepository {
  /// `GET /parent-profiles/:contactId`. A refusal (teacher, parent, a family out of reach) is thrown as the server worded it.
  Future<ParentFile> file(String contactId);

  /// `POST /parent-profiles/:contactId`, partial; an empty string clears. Answers the file as it now is.
  ///
  /// [location] true sends [countryCode] and [subdivisionCode] (null clears), as the web's contact edit does.
  Future<ParentFile> update(String contactId,
      {String? name, String? phone, String? email, String? adminNote, bool location = false, String? countryCode, String? subdivisionCode});

  /// `POST /family-intake/families/:familyId/sign-in-email`: sets the parent's sign-in e-mail (the server decides who may).
  Future<void> setSignInLogin(String familyId, String login);
}

class NoParentFileRepository implements ParentFileRepository {
  const NoParentFileRepository();

  static Never _none() => throw UnsupportedError('no family-file server in this build');

  @override
  Future<ParentFile> file(String contactId) async => _none();
  @override
  Future<ParentFile> update(String contactId,
          {String? name, String? phone, String? email, String? adminNote, bool location = false, String? countryCode, String? subdivisionCode}) async =>
      _none();
  @override
  Future<void> setSignInLogin(String familyId, String login) async => _none();
}

/// Overridden with [HttpParentFileRepository] by the real composition root.
final parentFileRepositoryProvider = Provider<ParentFileRepository>((ref) => const NoParentFileRepository());

class HttpParentFileRepository implements ParentFileRepository {
  HttpParentFileRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  ParentFile _parsed(Object? data) {
    final file = ParentFile.parse(data is Map ? Map<String, Object?>.from(data) : const {});
    if (file == null) throw StateError('the family file answered no record');
    return file;
  }

  @override
  Future<ParentFile> file(String contactId) async =>
      _parsed((await _client.get<Object?>('/parent-profiles/${Uri.encodeComponent(contactId)}')).data);

  @override
  Future<ParentFile> update(String contactId,
      {String? name, String? phone, String? email, String? adminNote, bool location = false, String? countryCode, String? subdivisionCode}) async {
    // null clears on the server; an untouched field is simply not sent.
    Object? clear(String v) => v.trim().isEmpty ? null : v.trim();
    return _parsed((await _client.post<Object?>('/parent-profiles/${Uri.encodeComponent(contactId)}', data: {
      if (name != null) 'name': name.trim(),
      if (phone != null) 'phone': clear(phone),
      if (email != null) 'email': clear(email),
      if (adminNote != null) 'adminNote': clear(adminNote),
      if (location) ...{'countryCode': countryCode, 'subdivisionCode': subdivisionCode},
    })).data);
  }

  @override
  Future<void> setSignInLogin(String familyId, String login) async {
    await _client.post<Object?>('/family-intake/families/${Uri.encodeComponent(familyId)}/sign-in-email', data: {'email': login.trim()});
  }
}
