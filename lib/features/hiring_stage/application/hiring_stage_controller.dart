import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../data/hiring_stage_repository.dart';
import '../domain/hiring_stage.dart';

/// What is on screen: the quiet bar (or nothing) and the celebration (or nothing).
class HiringStageState {
  const HiringStageState({this.bar, this.celebration});

  final HiringStageBar? bar;
  final HiringCelebration? celebration;

  bool get isEmpty => bar == null && celebration == null;
}

/// Remembers, per account, which stage's closable bar the person closed. It stays closed until their stage changes.
abstract interface class HiringBarClosedStore {
  Future<String?> closedStage(String accountId);
  Future<void> markClosed(String accountId, String stage);
}

class SharedPreferencesHiringBarClosedStore implements HiringBarClosedStore {
  const SharedPreferencesHiringBarClosedStore();

  static String _key(String accountId) => 'jawwid.hiring_stage.closed.$accountId';

  @override
  Future<String?> closedStage(String accountId) async =>
      (await SharedPreferences.getInstance()).getString(_key(accountId));

  @override
  Future<void> markClosed(String accountId, String stage) async {
    await (await SharedPreferences.getInstance()).setString(_key(accountId), stage);
  }
}

final hiringBarClosedStoreProvider = Provider<HiringBarClosedStore>(
  (ref) => const SharedPreferencesHiringBarClosedStore(),
);

/// How often a signed-in, foreground app asks again, so a stage moved by staff shows up without reopening the app.
final hiringStageRefreshProvider = Provider<Duration>(
  (ref) => const Duration(minutes: 2),
);

/// Decides what to show from what the server says.
///
///  * A bar of type `normal` can be closed; it stays closed until the stage changes. `important` has no close and ignores
///    any earlier close.
///  * The celebration shows until the person presses its button, which tells the server (so it never returns, on any phone).
///  * A check that fails (offline, server down, a setting that cannot be read) shows NO bar: nothing here ever invents one.
///    Nothing here ever signs anybody out.
class HiringStageController extends Notifier<HiringStageState> {
  bool _checking = false;
  bool _again = false;
  String? _accountId;
  Timer? _timer;

  @override
  HiringStageState build() {
    ref.onDispose(() => _timer?.cancel());
    return const HiringStageState();
  }

  /// Ask the server for [accountId]'s answer and apply it. Calls that overlap are folded into one follow-up.
  Future<void> check(String accountId) async {
    _accountId = accountId;
    if (_checking) {
      _again = true;
      return;
    }
    _checking = true;
    try {
      do {
        _again = false;
        await _checkOnce(accountId);
      } while (_again && _accountId == accountId);
    } finally {
      _checking = false;
    }
  }

  Future<void> _checkOnce(String accountId) async {
    HiringStageAnswer answer;
    try {
      answer = await ref.read(hiringStageRepositoryProvider).me();
    } on Object {
      if (_accountId == accountId) state = const HiringStageState();
      return;
    }
    if (_accountId != accountId) return;
    var bar = answer.bar;
    if (bar != null && bar.type == HiringBarType.normal) {
      final closed = await ref.read(hiringBarClosedStoreProvider).closedStage(accountId);
      if (closed == bar.stage.name) bar = null;
    }
    if (_accountId != accountId) return;
    state = HiringStageState(bar: bar, celebration: answer.celebration);
  }

  /// Keep asking every [hiringStageRefreshProvider] while the app is in front; [stopPolling] when it is not.
  void startPolling() {
    _timer?.cancel();
    final id = _accountId;
    if (id == null) return;
    _timer = Timer.periodic(ref.read(hiringStageRefreshProvider), (_) {
      final current = _accountId;
      if (current != null) unawaited(check(current));
    });
  }

  void stopPolling() {
    _timer?.cancel();
    _timer = null;
  }

  /// The bar's X. Only a `normal` bar closes.
  Future<void> close() async {
    final bar = state.bar;
    final id = _accountId;
    if (bar == null || bar.type != HiringBarType.normal || id == null) return;
    state = HiringStageState(celebration: state.celebration);
    try {
      await ref.read(hiringBarClosedStoreProvider).markClosed(id, bar.stage.name);
    } on Object {
      // Could not remember it: it is closed for now and may come back on the next check.
    }
  }

  /// The celebration's button: gone now, and the server is told so it never returns on any phone.
  Future<void> continueFromCelebration() async {
    if (state.celebration == null) return;
    state = HiringStageState(bar: state.bar);
    try {
      await ref.read(hiringStageRepositoryProvider).celebrationSeen();
    } on Object {
      // Not recorded: the celebration may show once more on the next check, which is better than losing it.
    }
  }

  /// Signed out: nothing about the last account stays on screen.
  void reset() {
    _timer?.cancel();
    _timer = null;
    _accountId = null;
    state = const HiringStageState();
  }
}

final hiringStageControllerProvider =
    NotifierProvider<HiringStageController, HiringStageState>(
      HiringStageController.new,
    );
