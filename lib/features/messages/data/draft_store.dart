import 'dart:convert';

import 'package:collection/collection.dart';

import '../../../core/storage/browser_storage.dart';
import '../../../core/storage/browser_token_store.dart' show BrowserKeyValue;
import '../../../core/storage/secure_token_store.dart';
import '../../../shared/models/message.dart';
import '../domain/mentions.dart';
import 'message_draft_repository.dart';

/// PD-95: the one photo or finished recording a draft carries. It is in one of three states: still only on this
/// device ([localPath]), uploaded but not yet saved with the draft ([objectKey]), or kept by the server ([id]).
class DraftMedia {
  const DraftMedia({
    required this.kind,
    required this.mimeType,
    required this.byteSize,
    this.durationMs,
    this.fileName,
    this.localPath,
    this.objectKey,
    this.id,
    this.url,
  });

  final MessageKind kind;
  final String mimeType;
  final int byteSize;
  final int? durationMs;
  final String? fileName;

  /// On this device only (a file path; a blob URL in the browser), waiting to be uploaded.
  final String? localPath;

  /// Uploaded to storage, not yet saved with the draft.
  final String? objectKey;

  /// Kept by the server with the draft.
  final String? id;

  /// A signed link to show it, from the server; never stored on the device.
  final String? url;

  bool get isVoice => kind == MessageKind.voice;

  /// Where to show it from: the local file while there is one, otherwise the server's link.
  String? get source => localPath ?? url;

  DraftMedia copyWith({String? localPath, String? objectKey, String? id, String? url, bool clearLocal = false}) => DraftMedia(
        kind: kind,
        mimeType: mimeType,
        byteSize: byteSize,
        durationMs: durationMs,
        fileName: fileName,
        localPath: clearLocal ? null : (localPath ?? this.localPath),
        objectKey: objectKey ?? this.objectKey,
        id: id ?? this.id,
        url: url ?? this.url,
      );

  factory DraftMedia.fromServer(DraftAttachmentInfo a) => DraftMedia(
        kind: a.kind,
        mimeType: a.mimeType ?? '',
        byteSize: a.byteSize ?? 0,
        durationMs: a.durationMs,
        fileName: a.originalName,
        id: a.id,
        url: a.url,
      );

  Map<String, Object?> toJson() => {
        'kind': DraftAttachmentInfo.kindToWire(kind),
        'mimeType': mimeType,
        'byteSize': byteSize,
        if (durationMs != null) 'durationMs': durationMs,
        if (fileName != null) 'fileName': fileName,
        if (localPath != null) 'localPath': localPath,
        if (objectKey != null) 'objectKey': objectKey,
        if (id != null) 'id': id,
      };

  static DraftMedia? fromJson(Object? json) {
    if (json is! Map || json['mimeType'] is! String) return null;
    return DraftMedia(
      kind: DraftAttachmentInfo.kindFromWire(json['kind']),
      mimeType: json['mimeType'] as String,
      byteSize: (json['byteSize'] as num?)?.toInt() ?? 0,
      durationMs: (json['durationMs'] as num?)?.toInt(),
      fileName: json['fileName'] as String?,
      localPath: json['localPath'] as String?,
      objectKey: json['objectKey'] as String?,
      id: json['id'] as String?,
    );
  }

  /// The same attachment (not the same signed link).
  @override
  bool operator ==(Object other) =>
      other is DraftMedia && other.id == id && other.localPath == localPath && other.objectKey == objectKey && other.kind == kind;

  @override
  int get hashCode => Object.hash(id, localPath, objectKey, kind);
}

/// PD-37 / PD-95: one conversation's unsent message -- its text, the people or roles picked from the @ list in it
/// (so a restored "@Name" is still a mention when it is sent), the message being replied to, and one photo or
/// recording. [serverRev], [draftId] and [dirty] are the sync bookkeeping and are not part of what the draft IS
/// ([==] ignores them).
class Draft {
  const Draft(
    this.text, {
    this.mentions = const [],
    this.replyToMessageId,
    this.media,
    this.serverRev = 0,
    this.draftId,
    this.dirty = false,
    this.internal = false,
  });

  final String text;
  final List<PickedMention> mentions;
  final String? replyToMessageId;
  final DraftMedia? media;

  /// The server revision this copy came from or was last saved as; 0 = the server has never seen it.
  final int serverRev;
  final String? draftId;

  /// Changed on this device and not yet saved to the server.
  final bool dirty;

  /// An internal note (staff only): the draft is saved to the server as one and comes back as one, never as a message
  /// to the family.
  final bool internal;

  bool get isBlank => text.trim().isEmpty && media == null;

  Draft copyWith({
    String? text,
    List<PickedMention>? mentions,
    String? replyToMessageId,
    bool clearReply = false,
    DraftMedia? media,
    bool clearMedia = false,
    int? serverRev,
    String? draftId,
    bool clearDraftId = false,
    bool? dirty,
    bool? internal,
  }) =>
      Draft(
        text ?? this.text,
        mentions: mentions ?? this.mentions,
        replyToMessageId: clearReply ? null : (replyToMessageId ?? this.replyToMessageId),
        media: clearMedia ? null : (media ?? this.media),
        serverRev: serverRev ?? this.serverRev,
        draftId: clearDraftId ? null : (draftId ?? this.draftId),
        dirty: dirty ?? this.dirty,
        internal: internal ?? this.internal,
      );

  Map<String, Object?> toJson() => {
        'text': text,
        if (mentions.isNotEmpty)
          'mentions': [
            for (final m in mentions)
              {'label': m.label, if (m.actorId != null) 'actorId': m.actorId, if (m.role != null) 'role': m.role},
          ],
        if (replyToMessageId != null) 'replyTo': replyToMessageId,
        if (media != null) 'media': media!.toJson(),
        if (serverRev > 0) 'rev': serverRev,
        if (draftId != null) 'draftId': draftId,
        if (dirty) 'dirty': true,
        if (internal) 'internal': true,
      };

  /// Null for anything that is not a draft: a damaged entry is dropped, never shown.
  static Draft? fromJson(Object? json) {
    if (json is! Map || json['text'] is! String) return null;
    final mentions = <PickedMention>[];
    final raw = json['mentions'];
    if (raw is List) {
      for (final m in raw) {
        if (m is! Map || m['label'] is! String) continue;
        final label = m['label'] as String;
        if (m['actorId'] is String) {
          mentions.add(PickedMention.person(label, m['actorId'] as String));
        } else if (m['role'] is String) {
          mentions.add(PickedMention.role(label, m['role'] as String));
        }
      }
    }
    return Draft(
      json['text'] as String,
      mentions: mentions,
      replyToMessageId: json['replyTo'] as String?,
      media: DraftMedia.fromJson(json['media']),
      serverRev: (json['rev'] as num?)?.toInt() ?? 0,
      draftId: json['draftId'] as String?,
      dirty: json['dirty'] == true,
      internal: json['internal'] == true,
    );
  }

  @override
  bool operator ==(Object other) =>
      other is Draft &&
      other.text == text &&
      other.replyToMessageId == replyToMessageId &&
      other.media == media &&
      other.internal == internal &&
      const ListEquality<String>().equals(_keys(other.mentions), _keys(mentions));

  @override
  int get hashCode => Object.hash(text, replyToMessageId, media, internal, Object.hashAll(_keys(mentions)));

  static List<String> _keys(List<PickedMention> ms) => [for (final m in ms) '${m.label}|${m.actorId}|${m.role}'];
}

/// PD-37: unsent drafts, per account and per conversation, kept on this device
/// only -- they never reach the server. One entry per account, so one person's
/// drafts are never loaded for another on a shared phone.
abstract interface class DraftStore {
  Future<Map<String, Draft>> load(String principalId);

  /// Writes [drafts] -- unless the store was cleared since [generation] was
  /// read, so a save that was already waiting when the person signed out can
  /// never bring their drafts back.
  Future<void> save(String principalId, Map<String, Draft> drafts, {required int generation});

  /// Sign-out: forget every account's drafts on this device.
  Future<void> clearAll();

  /// Moves on at every [clearAll]; read it when the text is typed.
  int get generation;

  /// Called at the start of every [clearAll]. Returns the unsubscribe.
  void Function() onCleared(void Function() listener);
}

/// The generation and the clear listeners, shared by both stores.
mixin _ClearGenerations {
  int _generation = 0;
  final _listeners = <void Function()>[];

  int get generation => _generation;

  void Function() onCleared(void Function() listener) {
    _listeners.add(listener);
    return () => _listeners.remove(listener);
  }

  /// First, and synchronously: from here no earlier save may write.
  void _markCleared() {
    _generation++;
    for (final l in List.of(_listeners)) {
      l();
    }
  }
}

Map<String, Draft> _decode(String? raw) {
  if (raw == null) return const {};
  try {
    final decoded = jsonDecode(raw);
    if (decoded is! Map) return const {};
    return {
      for (final e in decoded.entries)
        if (e.key is String && Draft.fromJson(e.value) != null) e.key as String: Draft.fromJson(e.value)!,
    };
  } on FormatException {
    return const {}; // a damaged entry is dropped, never shown
  }
}

String _encode(Map<String, Draft> drafts) => jsonEncode({for (final e in drafts.entries) e.key: e.value.toJson()});

/// The phone's secure storage: the Keychain (this device only, never in a
/// backup) and Android's Keystore-backed storage -- where the session tokens
/// already live, and through the same one door (DeviceKeychain). A child's
/// unsent words are kept no less carefully.
class SecureDraftStore with _ClearGenerations implements DraftStore {
  SecureDraftStore({DeviceKeychain keychain = const SecureDeviceKeychain()}) : _keychain = keychain;

  static const _prefix = 'jawwid.drafts.';
  static String _key(String principalId) => '$_prefix$principalId';

  final DeviceKeychain _keychain;

  @override
  Future<Map<String, Draft>> load(String principalId) async => _decode(await _keychain.read(_key(principalId)));

  @override
  Future<void> save(String principalId, Map<String, Draft> drafts, {required int generation}) async {
    if (generation != _generation) return;
    if (drafts.isEmpty) {
      await _keychain.delete(_key(principalId));
    } else {
      await _keychain.write(_key(principalId), _encode(drafts));
    }
  }

  @override
  Future<void> clearAll() async {
    _markCleared();
    final keys = (await _keychain.keys()).where((k) => k.startsWith(_prefix)).toList();
    for (final key in keys) {
      await _keychain.delete(key);
    }
  }
}

/// Drafts in memory only: the web (a browser profile is not a place for a
/// child's unsent words), fixture builds and tests. Lost when the app closes.
class InMemoryDraftStore with _ClearGenerations implements DraftStore {
  final saved = <String, Map<String, Draft>>{};

  @override
  Future<Map<String, Draft>> load(String principalId) async => Map.of(saved[principalId] ?? const {});

  @override
  Future<void> save(String principalId, Map<String, Draft> drafts, {required int generation}) async {
    if (generation != _generation) return;
    saved[principalId] = Map.of(drafts);
  }

  @override
  Future<void> clearAll() async {
    _markCleared();
    saved.clear();
  }
}

/// PD-95: the browser's own storage (the teacher/parent web portal): unsent text survives a reload, closing the tab
/// and a lost connection, like the phone's. One entry per account, and sign-out forgets them all. The server keeps
/// the draft too, so this is only the offline copy. `localStorage` where the browser allows it, else this tab's.
class BrowserDraftStore with _ClearGenerations implements DraftStore {
  BrowserDraftStore(this._storage);

  static const _prefix = 'jawwid.drafts.';
  static const _index = 'jawwid.drafts.index';

  final BrowserKeyValue _storage;

  static String _key(String principalId) => '$_prefix$principalId';

  List<String> _principals() {
    try {
      final raw = _storage.read(_index);
      if (raw == null) return const [];
      final decoded = jsonDecode(raw);
      return decoded is List ? [for (final p in decoded) if (p is String) p] : const [];
    } on FormatException {
      return const [];
    }
  }

  @override
  Future<Map<String, Draft>> load(String principalId) async => _decode(_storage.read(_key(principalId)));

  @override
  Future<void> save(String principalId, Map<String, Draft> drafts, {required int generation}) async {
    if (generation != _generation) return;
    try {
      final known = _principals();
      if (drafts.isEmpty) {
        _storage.remove(_key(principalId));
        if (known.contains(principalId)) _storage.write(_index, jsonEncode(known.where((p) => p != principalId).toList()));
      } else {
        _storage.write(_key(principalId), _encode(drafts));
        if (!known.contains(principalId)) _storage.write(_index, jsonEncode([...known, principalId]));
      }
    } on Object {
      // Storage full or blocked: the server copy still holds the draft.
    }
  }

  @override
  Future<void> clearAll() async {
    _markCleared();
    try {
      for (final p in _principals()) {
        _storage.remove(_key(p));
      }
      _storage.remove(_index);
    } on Object {
      // Nothing more can be done in a browser that refuses storage.
    }
  }
}

/// The store this platform keeps drafts in.
DraftStore platformDraftStore() {
  final browser = browserBindings();
  if (browser == null) return SecureDraftStore();
  final storage = browser.device ?? browser.tab;
  return storage == null ? InMemoryDraftStore() : BrowserDraftStore(storage);
}
