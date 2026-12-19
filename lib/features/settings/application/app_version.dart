import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';

/// "1.0.0 (5)": the store version and the build number, for the line at the bottom of Settings (so a person, a
/// teacher or support can say exactly which build is installed). Just the version when the platform gives no build
/// number; null when the platform cannot say at all (the line is then not shown).
String? appVersionLabel(String version, String buildNumber) {
  final v = version.trim();
  if (v.isEmpty) return null;
  final b = buildNumber.trim();
  return b.isEmpty ? v : '$v ($b)';
}

/// Overridden in tests; the real one reads the installed package once.
final appVersionLabelProvider = FutureProvider<String?>((ref) async {
  try {
    final info = await PackageInfo.fromPlatform();
    return appVersionLabel(info.version, info.buildNumber);
  } catch (_) {
    return null;
  }
});
