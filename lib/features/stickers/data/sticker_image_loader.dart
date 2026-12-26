import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

/// Fetches the bytes behind a (signed, self-authorizing) picture link.
typedef StickerFetch = Future<Uint8List> Function(String url);

Future<Uint8List> _dioFetch(String url) async {
  // A plain client on purpose: the link is signed, and the account's bearer token must not be
  // sent to the storage host it points at.
  final response = await Dio(BaseOptions(connectTimeout: const Duration(seconds: 15))).get<List<int>>(
    url,
    options: Options(
      responseType: ResponseType.bytes,
      sendTimeout: const Duration(seconds: 15),
      receiveTimeout: const Duration(seconds: 20),
    ),
  );
  return Uint8List.fromList(response.data ?? const []);
}

/// Small previews for the picker: 600+ stickers must open fast on a weak connection.
///
/// Keyed by sticker id, NOT by link, because the links are signed and change every hour while a
/// sticker's picture never does. Three layers: a bounded in-memory LRU, a folder on the phone
/// (not in the browser), then the network -- once per sticker, however many tiles ask at once.
class StickerImageLoader {
  StickerImageLoader({
    StickerFetch? fetch,
    Future<Directory?> Function()? folder,
    this.memoryEntries = 400,
    this.loadTimeout = const Duration(seconds: 30),
  })
      : _fetch = fetch ?? _dioFetch,
        _folder = folder ?? _defaultFolder;

  final StickerFetch _fetch;
  final Future<Directory?> Function() _folder;
  final int memoryEntries;
  final Duration loadTimeout;

  final _memory = <String, Uint8List>{};
  final _inFlight = <String, Future<Uint8List?>>{};

  static Future<Directory?> _defaultFolder() async {
    if (kIsWeb) return null;
    try {
      final base = await getTemporaryDirectory();
      final dir = Directory(p.join(base.path, 'sticker-previews'));
      if (!await dir.exists()) await dir.create(recursive: true);
      return dir;
    } on Object {
      return null;
    }
  }

  /// In memory only, synchronously: lets a tile paint in the same frame when it was seen before.
  Uint8List? peek(String key) {
    final hit = _memory.remove(key);
    if (hit != null) _memory[key] = hit;
    return hit;
  }

  Future<Uint8List?> load(String key, String url) {
    final cached = peek(key);
    if (cached != null) return Future.value(cached);
    // The cleanup must be a BLOCK body: `() => _inFlight.remove(key)` returns the very future being completed, and
    // `whenComplete` waits for a returned future, so every load waited on itself forever (blank tiles on every phone).
    // The time limit makes sure a stuck connection ends as "failed" (a mark the person can see), never as a blank.
    return _inFlight[key] ??= _loadSlow(key, url).timeout(loadTimeout, onTimeout: () => null).whenComplete(() {
      _inFlight.remove(key);
    });
  }

  Future<Uint8List?> _loadSlow(String key, String url) async {
    final safe = key.replaceAll(RegExp(r'[^0-9A-Za-z_.-]'), '_');
    File? file;
    try {
      final dir = await _folder();
      if (dir != null) {
        file = File(p.join(dir.path, safe));
        if (await file.exists()) {
          final bytes = await file.readAsBytes();
          if (bytes.isNotEmpty) return _remember(key, bytes);
        }
      }
    } on Object {
      file = null;
    }
    try {
      final bytes = await _fetch(url);
      if (bytes.isEmpty) return null;
      _remember(key, bytes);
      if (file != null) {
        // A failed write only means it is fetched again next time.
        unawaited(file.writeAsBytes(bytes, flush: false).then<void>((_) {}).catchError((Object _) {}));
      }
      return bytes;
    } on Object {
      return null;
    }
  }

  Uint8List _remember(String key, Uint8List bytes) {
    _memory[key] = bytes;
    while (_memory.length > memoryEntries) {
      _memory.remove(_memory.keys.first);
    }
    return bytes;
  }
}
