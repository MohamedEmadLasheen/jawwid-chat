import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

import 'snapshot_store.dart';

/// Files under the app's private support directory (not the OS cache folder, which the system may empty or back up).
class FileSnapshotStore implements SnapshotStore {
  FileSnapshotStore({Future<Directory> Function()? root, this.maxEntries = 60}) : _root = root ?? _defaultRoot;

  final Future<Directory> Function() _root;
  final int maxEntries;
  Directory? _dir;

  static Future<Directory> _defaultRoot() async {
    final base = await getApplicationSupportDirectory();
    return Directory('${base.path}/jawwid_snapshots');
  }

  Future<Directory> _open() async {
    final existing = _dir;
    if (existing != null) return existing;
    final dir = await _root();
    if (!await dir.exists()) await dir.create(recursive: true);
    return _dir = dir;
  }

  static final _unsafe = RegExp(r'[^A-Za-z0-9_\-]');
  static String _name(String actorId, String key) => '${actorId.replaceAll(_unsafe, '_')}__${key.replaceAll(_unsafe, '_')}.json';

  @override
  Future<String?> read(String actorId, String key) async {
    if (actorId.isEmpty) return null;
    try {
      final file = File('${(await _open()).path}/${_name(actorId, key)}');
      if (!await file.exists()) return null;
      final env = jsonDecode(await file.readAsString());
      if (env is! Map || env['a'] != actorId || env['k'] != key) return null;
      final data = env['d'];
      return data is String ? data : null;
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> write(String actorId, String key, String json) async {
    if (actorId.isEmpty) return;
    try {
      final dir = await _open();
      final target = File('${dir.path}/${_name(actorId, key)}');
      final tmp = File('${target.path}.tmp');
      await tmp.writeAsString(jsonEncode({'v': 1, 'a': actorId, 'k': key, 'd': json}), flush: true);
      await tmp.rename(target.path);
      await _trim(dir);
    } catch (e) {
      debugPrint('snapshot write skipped: ${e.runtimeType}');
    }
  }

  Future<void> _trim(Directory dir) async {
    final files = <File, DateTime>{};
    await for (final e in dir.list()) {
      if (e is File && e.path.endsWith('.json')) files[e] = (await e.stat()).modified;
    }
    if (files.length <= maxEntries) return;
    final oldest = files.entries.toList()..sort((a, b) => a.value.compareTo(b.value));
    for (final e in oldest.take(files.length - maxEntries)) {
      await _quietDelete(e.key);
    }
  }

  Future<void> _quietDelete(File f) async {
    try {
      await f.delete();
    } catch (_) {}
  }

  @override
  Future<void> delete(String actorId, String key) async {
    try {
      await _quietDelete(File('${(await _open()).path}/${_name(actorId, key)}'));
    } catch (_) {}
  }

  @override
  Future<void> retain(String actorId, String prefix, Set<String> keep) async {
    try {
      final dir = await _open();
      final head = '${actorId.replaceAll(_unsafe, '_')}__${prefix.replaceAll(_unsafe, '_')}';
      final keepNames = {for (final k in keep) _name(actorId, k)};
      await for (final e in dir.list()) {
        if (e is! File) continue;
        final name = e.uri.pathSegments.last;
        if (name.startsWith(head) && !keepNames.contains(name)) await _quietDelete(e);
      }
    } catch (_) {}
  }

  @override
  Future<void> clearAll() async {
    try {
      final dir = await _root();
      if (await dir.exists()) await dir.delete(recursive: true);
      _dir = null;
    } catch (_) {}
  }
}

SnapshotStore platformSnapshotStore() => FileSnapshotStore();
