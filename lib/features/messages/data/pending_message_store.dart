import 'dart:async';
import 'dart:convert';

import '../../../core/storage/browser_storage.dart';
import '../../../core/storage/secure_token_store.dart';
import '../../../shared/models/message.dart' show MessageMention;

/// One TEXT message that has been composed but not yet confirmed by the server.
///
/// Photos, files and voice notes are not kept (their bytes live in a temporary file that the system may remove);
/// text is what a person types in a hurry and cannot retype, and it is small.
class PendingText {
  const PendingText({
    required this.clientMessageId,
    required this.conversationId,
    required this.body,
    required this.createdAt,
    this.replyToMessageId,
    this.mentions = const [],
    this.internal = false,
  });

  /// Assigned at compose time and never changed: re-sending it after a restart is the SAME message to the server,
  /// which deduplicates by it (a message that did arrive before the app was killed is not delivered twice).
  final String clientMessageId;
  final String conversationId;
  final String body;
  final DateTime createdAt;
  final String? replyToMessageId;

  /// The "@..." spans of [body]: kept with it, so a message sent after a restart still pings the people it named.
  final List<MessageMention> mentions;

  /// An internal note: kept as one, so a note that survives a restart is never sent to the family as a message.
  final bool internal;

  Map<String, Object?> toJson() => {
        'c': conversationId,
        'b': body,
        't': createdAt.toUtc().toIso8601String(),
        if (replyToMessageId != null) 'r': replyToMessageId,
        if (mentions.isNotEmpty) 'm': [for (final m in mentions) m.toWire()],
        if (internal) 'n': true,
      };

  static PendingText? fromJson(String clientMessageId, Object? json) {
    if (json is! Map || json['c'] is! String || json['b'] is! String || json['t'] is! String) return null;
    final at = DateTime.tryParse(json['t'] as String);
    if (at == null) return null;
    return PendingText(
      clientMessageId: clientMessageId,
      conversationId: json['c'] as String,
      body: json['b'] as String,
      createdAt: at,
      replyToMessageId: json['r'] is String ? json['r'] as String : null,
      internal: json['n'] == true,
      mentions: [
        if (json['m'] is List)
          for (final m in json['m'] as List)
            if (m is Map && m['start'] is int && m['length'] is int)
              MessageMention(
                start: m['start'] as int,
                length: m['length'] as int,
                actorId: m['actorId'] is String ? m['actorId'] as String : null,
                role: m['role'] is String ? m['role'] as String : null,
              ),
      ],
    );
  }
}

/// Unsent text messages, per account, kept on THIS device only (the phone's secure storage) so that a message typed
/// while offline -- or just before the app was killed -- is sent when the app comes back.
///
/// One entry per account: one person's unsent words are never loaded, let alone sent, as another's on a shared phone.
/// Sign-out forgets every account's ([clearAll]).
abstract interface class PendingMessageStore {
  /// The unsent texts of [principalId] for one conversation, oldest first.
  Future<List<PendingText>> forConversation(String principalId, String conversationId);

  Future<void> add(String principalId, PendingText message);

  Future<void> remove(String principalId, String clientMessageId);

  Future<void> clearAll();
}

Map<String, PendingText> _decode(String? raw) {
  if (raw == null) return {};
  try {
    final decoded = jsonDecode(raw);
    if (decoded is! Map) return {};
    final out = <String, PendingText>{};
    for (final e in decoded.entries) {
      if (e.key is! String) continue;
      final p = PendingText.fromJson(e.key as String, e.value);
      if (p != null) out[e.key as String] = p;
    }
    return out;
  } on FormatException {
    return {}; // a damaged entry is dropped, never sent
  }
}

String _encode(Map<String, PendingText> all) => jsonEncode({for (final e in all.entries) e.key: e.value.toJson()});

/// The shared read-modify-write, one at a time: two quick changes never overwrite each other.
mixin _Serial {
  Future<void> _last = Future.value();

  Future<T> serial<T>(Future<T> Function() job) {
    final next = _last.then((_) => job());
    _last = next.then((_) {}, onError: (_) {});
    return next;
  }
}

class SecurePendingMessageStore with _Serial implements PendingMessageStore {
  SecurePendingMessageStore({DeviceKeychain keychain = const SecureDeviceKeychain()}) : _keychain = keychain;

  static const _prefix = 'jawwid.pending.';
  static String _key(String principalId) => '$_prefix$principalId';

  final DeviceKeychain _keychain;

  @override
  Future<List<PendingText>> forConversation(String principalId, String conversationId) => serial(() async {
        final all = _decode(await _keychain.read(_key(principalId)));
        return all.values.where((p) => p.conversationId == conversationId).toList()
          ..sort((a, b) => a.createdAt.compareTo(b.createdAt));
      });

  @override
  Future<void> add(String principalId, PendingText message) => serial(() async {
        final all = _decode(await _keychain.read(_key(principalId)));
        all[message.clientMessageId] = message;
        await _keychain.write(_key(principalId), _encode(all));
      });

  @override
  Future<void> remove(String principalId, String clientMessageId) => serial(() async {
        final all = _decode(await _keychain.read(_key(principalId)));
        if (all.remove(clientMessageId) == null) return;
        if (all.isEmpty) {
          await _keychain.delete(_key(principalId));
        } else {
          await _keychain.write(_key(principalId), _encode(all));
        }
      });

  @override
  Future<void> clearAll() => serial(() async {
        for (final key in (await _keychain.keys()).where((k) => k.startsWith(_prefix)).toList()) {
          await _keychain.delete(key);
        }
      });
}

/// In memory only: the web, fixture builds and tests. Lost when the app closes (which a test restarts by building a new
/// controller over the SAME store).
class InMemoryPendingMessageStore implements PendingMessageStore {
  final byPrincipal = <String, Map<String, PendingText>>{};

  @override
  Future<List<PendingText>> forConversation(String principalId, String conversationId) async =>
      (byPrincipal[principalId]?.values.where((p) => p.conversationId == conversationId).toList() ?? [])
        ..sort((a, b) => a.createdAt.compareTo(b.createdAt));

  @override
  Future<void> add(String principalId, PendingText message) async =>
      (byPrincipal[principalId] ??= {})[message.clientMessageId] = message;

  @override
  Future<void> remove(String principalId, String clientMessageId) async => byPrincipal[principalId]?.remove(clientMessageId);

  @override
  Future<void> clearAll() async => byPrincipal.clear();
}

PendingMessageStore platformPendingMessageStore() =>
    browserBindings() == null ? SecurePendingMessageStore() : InMemoryPendingMessageStore();
