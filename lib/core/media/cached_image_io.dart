import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart';
import 'package:path_provider/path_provider.dart';

/// 1.0.5 speed: a chat photo is downloaded once and then read from the phone's own storage, with a size limit, so reopening a
/// chat on a weak connection shows its pictures at once instead of downloading them again (`Image.network` keeps nothing on
/// disk). The link is signed and changes every hour, so the key is the picture's path, never the signature.
///
/// Private to the signed-in account's use of the app: [MediaDiskCache.clearAll] runs on sign-out.
ImageProvider cachedNetworkImage(String url) => DiskCachedImage(url);

class MediaDiskCache {
  MediaDiskCache._();

  /// Total size kept; the oldest files go first.
  static const maxBytes = 150 * 1024 * 1024;
  static const attempts = 3;

  @visibleForTesting
  static Directory? directoryOverride;
  @visibleForTesting
  static Future<Uint8List> Function(String url)? fetcher;

  static Directory? _dir;
  static int _writes = 0;
  static final _inFlight = <String, Future<Uint8List>>{};
  static final Dio _dio = Dio(BaseOptions(
    connectTimeout: const Duration(seconds: 10),
    receiveTimeout: const Duration(seconds: 40),
    responseType: ResponseType.bytes,
  ));

  static String keyOf(String url) {
    final uri = Uri.tryParse(url);
    return sha1.convert((uri == null ? url : uri.path).codeUnits).toString();
  }

  static Future<Directory> _open() async {
    final existing = _dir;
    if (existing != null && existing.existsSync()) return existing;
    final base = directoryOverride ?? Directory('${(await getApplicationSupportDirectory()).path}/jawwid_media');
    if (!await base.exists()) await base.create(recursive: true);
    return _dir = base;
  }

  static Future<Uint8List> bytes(String url) {
    final key = keyOf(url);
    return _inFlight[key] ??= _get(url, key).whenComplete(() => _inFlight.remove(key));
  }

  static Future<Uint8List> _get(String url, String key) async {
    final dir = await _open();
    final file = File('${dir.path}/$key');
    try {
      if (await file.exists()) {
        final data = await file.readAsBytes();
        if (data.isNotEmpty) {
          unawaited(file.setLastModified(DateTime.now()).catchError((Object _) => null));
          return data;
        }
      }
    } catch (_) {}
    Object? last;
    for (var i = 0; i < attempts; i++) {
      if (i > 0) await Future<void>.delayed(Duration(milliseconds: 400 * i));
      try {
        final data = await (fetcher ?? _network)(url);
        if (data.isEmpty) continue;
        unawaited(_store(file, data, dir));
        return data;
      } catch (e) {
        last = e;
      }
    }
    throw last ?? StateError('image unavailable');
  }

  static Future<Uint8List> _network(String url) async {
    final r = await _dio.get<List<int>>(url);
    return Uint8List.fromList(r.data ?? const []);
  }

  static Future<void> _store(File file, Uint8List data, Directory dir) async {
    try {
      final tmp = File('${file.path}.tmp');
      await tmp.writeAsBytes(data, flush: true);
      await tmp.rename(file.path);
      if (++_writes % 15 == 0) await _trim(dir);
    } catch (_) {}
  }

  static Future<void> _trim(Directory dir) async {
    final files = <File, FileStat>{};
    var total = 0;
    await for (final e in dir.list()) {
      if (e is File && !e.path.endsWith('.tmp')) {
        final s = await e.stat();
        files[e] = s;
        total += s.size;
      }
    }
    if (total <= maxBytes) return;
    final oldest = files.entries.toList()..sort((a, b) => a.value.modified.compareTo(b.value.modified));
    for (final e in oldest) {
      if (total <= maxBytes * 0.8) break;
      try {
        await e.key.delete();
        total -= e.value.size;
      } catch (_) {}
    }
  }

  /// Sign-out: nothing of the previous account's pictures stays on the phone.
  static Future<void> clearAll() async {
    try {
      final dir = await _open();
      if (await dir.exists()) await dir.delete(recursive: true);
      _dir = null;
    } catch (_) {}
  }
}

class DiskCachedImage extends ImageProvider<DiskCachedImage> {
  const DiskCachedImage(this.url);
  final String url;

  @override
  Future<DiskCachedImage> obtainKey(ImageConfiguration configuration) => SynchronousFuture<DiskCachedImage>(this);

  @override
  ImageStreamCompleter loadImage(DiskCachedImage key, ImageDecoderCallback decode) {
    return MultiFrameImageStreamCompleter(
      codec: () async {
        final data = await MediaDiskCache.bytes(key.url);
        final buffer = await ui.ImmutableBuffer.fromUint8List(data);
        return decode(buffer);
      }(),
      scale: 1,
      debugLabel: 'DiskCachedImage',
    );
  }

  @override
  bool operator ==(Object other) => other is DiskCachedImage && MediaDiskCache.keyOf(other.url) == MediaDiskCache.keyOf(url);

  @override
  int get hashCode => MediaDiskCache.keyOf(url).hashCode;
}

Future<void> clearCachedImages() => MediaDiskCache.clearAll();
