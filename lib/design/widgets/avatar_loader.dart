import 'dart:async';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

/// Fetches the bytes of one avatar link.
typedef AvatarFetch = Future<Uint8List> Function(String url);

/// Loads generated avatars reliably: from memory, else from disk, else from the network with a few
/// quick retries.
///
/// Why this exists: the server serves an avatar as a signed link that is re-authorised on every read
/// and `Image.network` neither retries a failed request nor keeps anything on disk. One request lost to a
/// deploy restart or a slow moment left letters on screen until the screen was rebuilt, and every cold
/// start downloaded every picture again. A picture is small (about 7 KB) and its link carries a
/// fingerprint of the picture (`k`), so the disk key ignores the signature and a changed picture is a
/// new entry.
class AvatarLoader {
  AvatarLoader._();

  static const attempts = 3;

  /// Pauses before the 2nd and 3rd attempt.
  @visibleForTesting
  static List<Duration> retryDelays = const [Duration(milliseconds: 300), Duration(milliseconds: 900)];

  @visibleForTesting
  static AvatarFetch? fetcher;

  /// Where files are kept; null = the system temporary directory.
  @visibleForTesting
  static Directory? directoryOverride;

  static final _memory = <String, Uint8List>{};
  static const _memoryCap = 300;
  static final _inFlight = <String, Future<Uint8List?>>{};
  static Directory? _dir;

  static final Dio _dio = Dio(BaseOptions(
    connectTimeout: const Duration(seconds: 10),
    receiveTimeout: const Duration(seconds: 15),
    responseType: ResponseType.bytes,
  ));

  /// The same picture, whatever the hour's signature: the path plus its fingerprint.
  @visibleForTesting
  static String keyOf(String url) {
    final uri = Uri.tryParse(url);
    final stable = uri == null ? url : '${uri.path}|${uri.queryParameters['k'] ?? ''}';
    return sha1.convert(stable.codeUnits).toString();
  }

  /// The picture's bytes, or null once every attempt has failed. Never throws.
  static Future<Uint8List?> load(String url) {
    final key = keyOf(url);
    final hit = _memory.remove(key);
    if (hit != null) {
      _memory[key] = hit;
      return Future.value(hit);
    }
    return _inFlight[key] ??= _fetch(url, key).whenComplete(() {
      _inFlight.remove(key);
    });
  }

  static Future<Uint8List?> _fetch(String url, String key) async {
    final cached = await _readDisk(key);
    if (cached != null) return _remember(key, cached);
    for (var attempt = 0; attempt < attempts; attempt++) {
      if (attempt > 0) await Future<void>.delayed(retryDelays[(attempt - 1).clamp(0, retryDelays.length - 1)]);
      try {
        final bytes = await (fetcher ?? _network)(url);
        if (bytes.isEmpty) continue;
        unawaited(_writeDisk(key, bytes));
        return _remember(key, bytes);
      } catch (_) {
        // Try again; the last failure is the caller's letters.
      }
    }
    return null;
  }

  static Uint8List _remember(String key, Uint8List bytes) {
    _memory[key] = bytes;
    while (_memory.length > _memoryCap) {
      _memory.remove(_memory.keys.first);
    }
    return bytes;
  }

  static Future<Uint8List> _network(String url) async {
    final r = await _dio.get<List<int>>(url);
    return Uint8List.fromList(r.data ?? const []);
  }

  static Future<File?> _file(String key) async {
    try {
      var dir = _dir ?? directoryOverride;
      if (dir == null) {
        final tmp = await getTemporaryDirectory();
        dir = Directory('${tmp.path}/avatars');
      }
      if (!await dir.exists()) await dir.create(recursive: true);
      _dir = dir;
      return File('${dir.path}/$key');
    } catch (_) {
      return null;
    }
  }

  static Future<Uint8List?> _readDisk(String key) async {
    try {
      final f = await _file(key);
      if (f == null || !await f.exists()) return null;
      final bytes = await f.readAsBytes();
      return bytes.isEmpty ? null : bytes;
    } catch (_) {
      return null;
    }
  }

  static Future<void> _writeDisk(String key, Uint8List bytes) async {
    try {
      final f = await _file(key);
      await f?.writeAsBytes(bytes, flush: true);
    } catch (_) {
      // A cache that cannot be written is only a cache.
    }
  }

  @visibleForTesting
  static void reset() {
    _memory.clear();
    _inFlight.clear();
    _dir = null;
    fetcher = null;
    directoryOverride = null;
    retryDelays = const [Duration(milliseconds: 300), Duration(milliseconds: 900)];
  }
}
