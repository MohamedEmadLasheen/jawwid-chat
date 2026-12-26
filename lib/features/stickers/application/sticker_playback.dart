import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/sticker_clip_player.dart';

/// How many sticker clips may play at the same moment. A long chat full of video stickers stays
/// light: the rest show their still poster until one of these stops (scrolled away, app paused).
const kMaxStickerClipPlayers = 4;

/// Who is playing, and who has the sound. A small shared controller:
///  - at most [kMaxStickerClipPlayers] clips decode at once;
///  - at most ONE clip is un-muted: tapping the sound mark of another mutes the first.
class StickerPlayback extends ChangeNotifier {
  final _active = <Object>{};
  Object? _soundOwner;

  int get activeCount => _active.length;

  /// The clip that has the sound on, or null (everything is muted).
  Object? get soundOwner => _soundOwner;

  /// Asks for a player slot. False when [kMaxStickerClipPlayers] others hold one.
  bool acquire(Object token) {
    if (_active.contains(token)) return true;
    if (_active.length >= kMaxStickerClipPlayers) return false;
    _active.add(token);
    return true;
  }

  void release(Object token) {
    final removed = _active.remove(token);
    var changed = removed;
    if (_soundOwner == token) {
      _soundOwner = null;
      changed = true;
    }
    if (changed) _later();
  }

  /// [token] unmuted (true) or muted (false). Unmuting takes the sound from whoever had it.
  void setSound(Object token, {required bool on}) {
    if (on) {
      if (_soundOwner == token) return;
      _soundOwner = token;
    } else {
      if (_soundOwner != token) return;
      _soundOwner = null;
    }
    _later();
  }

  /// Listeners are told after the current frame's work, never in the middle of a build.
  void _later() => scheduleMicrotask(() {
        if (!_disposed) notifyListeners();
      });

  bool _disposed = false;

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  bool hasSound(Object token) => _soundOwner == token;
}

/// Listen to it with `addListener` (a `ChangeNotifier`); it is not a rebuilding provider, so a tap
/// on one sound mark does not rebuild the chat.
final stickerPlaybackProvider = Provider<StickerPlayback>((ref) {
  final hub = StickerPlayback();
  ref.onDispose(hub.dispose);
  return hub;
});

/// The seam widget tests replace, so none opens a platform player.
final stickerClipPlayerFactoryProvider = Provider<StickerClipPlayerFactory>(
  (ref) => VideoPlayerStickerClipPlayer.new,
);
