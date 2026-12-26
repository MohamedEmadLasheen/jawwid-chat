/// "A new version is available": what the academy says is live in this phone's store, and how hard to push.
enum AppUpdateType { normal, required }

class AppUpdateNotice {
  const AppUpdateNotice({required this.version, required this.type});

  /// The latest version live in the store, e.g. `1.0.3`.
  final String version;
  final AppUpdateType type;

  /// `{ "notice": { "version": "1.0.3", "type": "normal" | "required" } | null }` -> the notice, or null for "no notice".
  /// Anything malformed is "no notice": a notice that cannot be read must never get in the way.
  static AppUpdateNotice? tryParse(Object? raw) {
    final notice = raw is Map ? raw['notice'] : null;
    if (notice is! Map) return null;
    final version = notice['version'];
    if (version is! String || parseVersion(version) == null) return null;
    final type = switch (notice['type']) {
      'required' => AppUpdateType.required,
      'normal' => AppUpdateType.normal,
      _ => null,
    };
    return type == null ? null : AppUpdateNotice(version: version, type: type);
  }
}

/// `1.0.10` -> [1, 0, 10]: 2 to 4 dot-separated numbers. Null for anything else (a build suffix, text, empty).
List<int>? parseVersion(String raw) {
  final v = raw.trim();
  if (!RegExp(r'^\d{1,6}(\.\d{1,6}){1,3}$').hasMatch(v)) return null;
  return [for (final p in v.split('.')) int.parse(p)];
}

/// -1 / 0 / 1, number by number (so `1.0.10` is newer than `1.0.9`); a missing part counts as 0 (`1.0` equals `1.0.0`).
/// Null when either side is not a version: unknown is never "older".
int? compareVersions(String a, String b) {
  final x = parseVersion(a);
  final y = parseVersion(b);
  if (x == null || y == null) return null;
  for (var i = 0; i < (x.length > y.length ? x.length : y.length); i++) {
    final d = (i < x.length ? x[i] : 0) - (i < y.length ? y[i] : 0);
    if (d != 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/// True only when [installed] is clearly older than [latest].
bool isOlderVersion(String installed, String latest) =>
    compareVersions(installed, latest) == -1;
