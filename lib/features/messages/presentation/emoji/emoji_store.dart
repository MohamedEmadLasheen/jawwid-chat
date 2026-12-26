import 'dart:convert';

import 'emoji_store_stub.dart'
    if (dart.library.js_interop) 'emoji_store_web.dart'
    as impl;

/// What the picker remembers on this device: the emoji last used (newest first) and the skin tone chosen for each emoji.
/// In the browser it is the page's local storage (the same keys the Admin Web picker uses); elsewhere, memory.
abstract class EmojiStore {
  List<String> loadRecent();

  /// Puts [emoji] (as inserted, tone and all) first; returns the new list.
  List<String> pushRecent(String emoji);

  /// The base emoji -> tone (1..5), for the emoji a tone was chosen for.
  Map<String, int> loadTones();

  /// [tone] 0 = back to the default (yellow).
  Map<String, int> saveTone(String base, int tone);
}

const kRecentMax = 32;

/// Keeps the two lists in a plain key/value store: shared by the browser and the tests.
class KeyValueEmojiStore implements EmojiStore {
  KeyValueEmojiStore(this._read, this._write);

  static const recentKey = 'jawwid.emoji.recent';
  static const toneKey = 'jawwid.emoji.tones';
  final String? Function(String key) _read;
  final void Function(String key, String value) _write;

  Object? _json(String key) {
    try {
      final raw = _read(key);
      return raw == null ? null : _decode(raw);
    } on Object {
      return null; // a blocked or damaged store: the picker still works, it just forgets
    }
  }

  @override
  List<String> loadRecent() {
    final v = _json(recentKey);
    return v is List
        ? [
            for (final e in v)
              if (e is String) e,
          ].take(kRecentMax).toList()
        : [];
  }

  @override
  List<String> pushRecent(String emoji) {
    final next = [
      emoji,
      ...loadRecent().where((e) => e != emoji),
    ].take(kRecentMax).toList();
    _save(recentKey, next);
    return next;
  }

  @override
  Map<String, int> loadTones() {
    final v = _json(toneKey);
    return v is Map
        ? {
            for (final e in v.entries)
              if (e.key is String && e.value is int)
                e.key as String: e.value as int,
          }
        : {};
  }

  @override
  Map<String, int> saveTone(String base, int tone) {
    final next = {...loadTones()};
    if (tone > 0) {
      next[base] = tone;
    } else {
      next.remove(base);
    }
    _save(toneKey, next);
    return next;
  }

  void _save(String key, Object value) {
    try {
      _write(key, _encode(value));
    } on Object {
      /* a full or blocked store */
    }
  }
}

/// The store for this platform: local storage in the browser, memory elsewhere.
EmojiStore createEmojiStore() => impl.createEmojiStore();

/// A store that only lives as long as the page (and the tests').
class MemoryEmojiStore extends KeyValueEmojiStore {
  MemoryEmojiStore._(Map<String, String> data) : super((k) => data[k], (k, v) => data[k] = v);
  factory MemoryEmojiStore() => MemoryEmojiStore._({});
}

Object? _decode(String raw) => jsonDecode(raw);
String _encode(Object value) => jsonEncode(value);
