import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Which occasion celebrations this device has already shown, so an occasion is celebrated once. The key names the
/// account and the occasion (`<account>|birthday:teacher:<id>:2026`), so the next year, another person and another
/// account on the same phone each get their own.
abstract interface class OccasionShownStore {
  Future<Set<String>> read();
  Future<void> add(String key);
}

class SharedPreferencesOccasionShownStore implements OccasionShownStore {
  const SharedPreferencesOccasionShownStore();

  static const _key = 'jawwid.occasions.shown';

  /// Years of occasions never pile up: the newest are kept.
  static const _keep = 60;

  @override
  Future<Set<String>> read() async => ((await SharedPreferences.getInstance()).getStringList(_key) ?? const []).toSet();

  @override
  Future<void> add(String key) async {
    final prefs = await SharedPreferences.getInstance();
    final list = [...(prefs.getStringList(_key) ?? const <String>[])];
    if (!list.contains(key)) list.add(key);
    await prefs.setStringList(_key, list.length > _keep ? list.sublist(list.length - _keep) : list);
  }
}

final occasionShownStoreProvider = Provider<OccasionShownStore>((ref) => const SharedPreferencesOccasionShownStore());
