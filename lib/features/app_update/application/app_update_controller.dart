import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../data/app_update_repository.dart';
import '../domain/app_update.dart';

/// Which notice is on screen: nothing, the small closable bar, or the full screen.
enum AppUpdateMode { none, bar, required }

class AppUpdateState {
  const AppUpdateState({this.mode = AppUpdateMode.none, this.version});

  final AppUpdateMode mode;

  /// The store version the notice is about.
  final String? version;
}

/// The wire name of this phone's store, or null where there is none to point at (the browser portal, a desktop build).
final appUpdatePlatformProvider = Provider<String?>((ref) {
  if (kIsWeb) return null;
  return switch (defaultTargetPlatform) {
    TargetPlatform.iOS => 'ios',
    TargetPlatform.android => 'android',
    _ => null,
  };
});

/// The installed version ("1.0.2", without the build number); null when the platform cannot say. Overridden in tests.
final installedVersionProvider = FutureProvider<String?>((ref) async {
  try {
    final v = (await PackageInfo.fromPlatform()).version.trim();
    return v.isEmpty ? null : v;
  } catch (_) {
    return null;
  }
});

/// Remembers the day the small bar was last offered, so it shows at most once a day.
abstract interface class AppUpdateDayStore {
  Future<String?> lastShownDay();
  Future<void> markShown(String day);
}

class SharedPreferencesAppUpdateDayStore implements AppUpdateDayStore {
  const SharedPreferencesAppUpdateDayStore();

  static const _key = 'jawwid.app_update.bar_day';

  @override
  Future<String?> lastShownDay() async =>
      (await SharedPreferences.getInstance()).getString(_key);

  @override
  Future<void> markShown(String day) async =>
      (await SharedPreferences.getInstance()).setString(_key, day);
}

final appUpdateDayStoreProvider = Provider<AppUpdateDayStore>(
  (ref) => const SharedPreferencesAppUpdateDayStore(),
);

/// How long the small bar stays when nobody touches it, counted from the moment it appears. Overridden in tests.
final appUpdateBarLifetimeProvider = Provider<Duration>(
  (ref) => const Duration(minutes: 3),
);

/// The clock the bar's lifetime is measured on (a phone's timers stop while the app is in the background). Overridden in tests.
final appUpdateClockProvider = Provider<DateTime Function()>(
  (ref) => DateTime.now,
);

/// The local calendar day, `2026-12-25`. Overridden in tests.
final appUpdateTodayProvider = Provider<String Function()>(
  (ref) => () {
    final n = DateTime.now();
    return '${n.year.toString().padLeft(4, '0')}-${n.month.toString().padLeft(2, '0')}-${n.day.toString().padLeft(2, '0')}';
  },
);

/// Package id and (optional) numeric App Store id. The Apple id is the app's numeric id from App Store Connect
/// (`--dart-define=IOS_APP_STORE_ID=…`); without it the iPhone button opens an App Store search for the app's name.
const _androidPackage = 'com.jawwid.jawwid_chat';
const _iosStoreId = String.fromEnvironment('IOS_APP_STORE_ID');

/// The app's page in the store this platform ships to.
Uri storeUriFor(String platform, {String iosStoreId = _iosStoreId}) {
  if (platform == 'ios') {
    final id = iosStoreId.trim();
    return id.isNotEmpty && RegExp(r'^\d+$').hasMatch(id)
        ? Uri.parse('https://apps.apple.com/app/id$id')
        : Uri.parse('https://apps.apple.com/search?term=Jawwid');
  }
  return Uri.parse(
    'https://play.google.com/store/apps/details?id=$_androidPackage',
  );
}

/// Opens a URL outside the app. Overridden in tests.
final appUpdateLauncherProvider = Provider<Future<bool> Function(Uri)>(
  (ref) =>
      (uri) => launchUrl(uri, mode: LaunchMode.externalApplication),
);

/// Decides what to show from what the server says is live and what is installed.
///
///  * Only an installed version OLDER than the platform's own row triggers anything.
///  * `normal`: the bar, at most once a day (the day is recorded when it first appears), not again once closed, and gone by
///    itself after [appUpdateBarLifetimeProvider] if nobody touches it.
///  * `required`: the full screen, every time, until the app is updated or the setting is switched back.
///  * A check that fails (offline, server down, malformed answer) changes nothing and shows nothing: the app works as usual.
///    Nothing here ever signs anybody out.
class AppUpdateController extends Notifier<AppUpdateState> {
  bool _checking = false;
  String? _closedFor;
  Timer? _barTimer;
  DateTime? _barShownAt;

  @override
  AppUpdateState build() {
    ref.onDispose(_cancelBarTimer);
    return const AppUpdateState();
  }

  void _cancelBarTimer() {
    _barTimer?.cancel();
    _barTimer = null;
    _barShownAt = null;
  }

  /// The bar came up: it leaves by itself after its lifetime if nobody closed it. The day is already recorded, so it does
  /// not come back today.
  void _startBarTimer() {
    _cancelBarTimer();
    _barShownAt = ref.read(appUpdateClockProvider)();
    _barTimer = Timer(ref.read(appUpdateBarLifetimeProvider), _expireBar);
  }

  void _expireBar() {
    _cancelBarTimer();
    if (state.mode == AppUpdateMode.bar) state = const AppUpdateState();
  }

  /// Back from the background: the timer may not have run while the phone slept, so the clock decides.
  bool _barIsStale() {
    final shownAt = _barShownAt;
    if (state.mode != AppUpdateMode.bar || shownAt == null) return false;
    final age = ref.read(appUpdateClockProvider)().difference(shownAt);
    return age >= ref.read(appUpdateBarLifetimeProvider);
  }

  Future<void> check() async {
    if (_checking) return;
    _checking = true;
    try {
      final platform = ref.read(appUpdatePlatformProvider);
      if (platform == null) return;
      final installed = await ref.read(installedVersionProvider.future);
      if (installed == null) return;
      final notice = await ref
          .read(appUpdateRepositoryProvider)
          .notice(platform);
      if (_barIsStale()) _expireBar();
      state = await _decide(installed, notice);
    } on Object {
      // Offline, or the server said no: nothing to show, nothing to break.
    } finally {
      _checking = false;
    }
  }

  Future<AppUpdateState> _decide(
    String installed,
    AppUpdateNotice? notice,
  ) async {
    if (notice == null || !isOlderVersion(installed, notice.version)) {
      _cancelBarTimer();
      return const AppUpdateState();
    }
    if (notice.type == AppUpdateType.required) {
      _cancelBarTimer();
      return AppUpdateState(
        mode: AppUpdateMode.required,
        version: notice.version,
      );
    }
    if (_closedFor == notice.version) return const AppUpdateState();
    if (state.mode == AppUpdateMode.bar && state.version == notice.version) {
      return state;
    }
    final store = ref.read(appUpdateDayStoreProvider);
    final today = ref.read(appUpdateTodayProvider)();
    if (await store.lastShownDay() == today) return const AppUpdateState();
    await store.markShown(today);
    _startBarTimer();
    return AppUpdateState(mode: AppUpdateMode.bar, version: notice.version);
  }

  /// The bar's close button.
  void close() {
    if (state.mode != AppUpdateMode.bar) return;
    _closedFor = state.version;
    _cancelBarTimer();
    state = const AppUpdateState();
  }

  /// Signed out: nothing about the last account's check stays on screen.
  void reset() {
    _cancelBarTimer();
    state = const AppUpdateState();
  }

  /// "حدّث": the app's page in this phone's store.
  Future<void> openStore() async {
    final platform = ref.read(appUpdatePlatformProvider);
    if (platform == null) return;
    try {
      await ref.read(appUpdateLauncherProvider)(storeUriFor(platform));
    } on Object {
      // No store app to open: the notice stays; the person can update by hand.
    }
  }
}

final appUpdateControllerProvider =
    NotifierProvider<AppUpdateController, AppUpdateState>(
      AppUpdateController.new,
    );
