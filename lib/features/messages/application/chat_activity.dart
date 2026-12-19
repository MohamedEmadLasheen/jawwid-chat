import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/realtime/chat_signal.dart';
import '../../../shared/utils/app_clock.dart';

/// One person doing something in one chat ("Omar is typing…", "Noura is recording audio…").
class ChatActivityEntry {
  const ChatActivityEntry({required this.actorId, required this.name, required this.activity, required this.until});

  final String actorId;
  final String name;
  final ChatActivity activity;

  /// An indicator not renewed by then lapses, so a lost `typing.stopped` cannot leave it up.
  final DateTime until;
}

/// What a chat shows right now: the activity (recording wins over typing, as in WhatsApp)
/// and the people doing it.
class ChatActivitySummary {
  const ChatActivitySummary(this.activity, this.names);

  final ChatActivity activity;
  final List<String> names;
}

/// Who is typing or recording, per conversation, live. ONE source for the chat header, the
/// line above the composer and the chat list row: all read this, so they never disagree.
///
/// Ephemeral, never stored; fed only by the session's socket through [ChatTypingChannel].
class ChatActivityNotifier extends Notifier<Map<String, List<ChatActivityEntry>>> {
  /// How long an indicator stays without a renewal.
  static const showFor = Duration(seconds: 8);

  StreamSubscription<TypingSignal>? _sub;
  Timer? _lapse;

  @override
  Map<String, List<ChatActivityEntry>> build() {
    final channel = ref.watch(chatTypingChannelProvider);
    _sub = channel?.signals.listen(_onSignal);
    ref.onDispose(() {
      _lapse?.cancel();
      final sub = _sub;
      if (sub != null) unawaited(sub.cancel());
    });
    return const {};
  }

  void _onSignal(TypingSignal signal) {
    // Another device of this same account: not "someone else".
    if (signal.actorId == ref.read(viewerActorIdProvider)?.call()) return;
    final mine = [...?state[signal.conversationId]]..removeWhere((e) => e.actorId == signal.actorId);
    if (signal.typing) {
      mine.add(ChatActivityEntry(
        actorId: signal.actorId,
        name: signal.displayName,
        activity: signal.activity,
        until: AppClock.now().add(showFor),
      ));
    }
    final next = {...state};
    if (mine.isEmpty) {
      next.remove(signal.conversationId);
    } else {
      next[signal.conversationId] = mine;
    }
    state = next;
    _scheduleLapse();
  }

  /// WhatsApp: a person's "typing…" ends the moment their message lands, without waiting for the
  /// server's `typing.stopped` (which may be late or lost).
  void clear(String conversationId, String actorId) {
    final list = state[conversationId];
    if (list == null || !list.any((e) => e.actorId == actorId)) return;
    final mine = [for (final e in list) if (e.actorId != actorId) e];
    final next = {...state};
    if (mine.isEmpty) {
      next.remove(conversationId);
    } else {
      next[conversationId] = mine;
    }
    state = next;
    _scheduleLapse();
  }

  void _scheduleLapse() {
    _lapse?.cancel();
    final all = [for (final list in state.values) ...list];
    if (all.isEmpty) return;
    final soonest = all.map((e) => e.until).reduce((a, b) => a.isBefore(b) ? a : b);
    final wait = soonest.difference(AppClock.now());
    _lapse = Timer(wait.isNegative ? Duration.zero : wait, () {
      // The timer fired because [soonest] was reached: whatever was due by then has lapsed.
      final now = soonest;
      final next = <String, List<ChatActivityEntry>>{};
      state.forEach((id, list) {
        final live = [for (final e in list) if (e.until.isAfter(now)) e];
        if (live.isNotEmpty) next[id] = live;
      });
      state = next;
      _scheduleLapse();
    });
  }
}

final chatActivityProvider =
    NotifierProvider<ChatActivityNotifier, Map<String, List<ChatActivityEntry>>>(ChatActivityNotifier.new);

/// The summary for one conversation, or null when nobody is doing anything there.
ChatActivitySummary? summarizeActivity(List<ChatActivityEntry>? entries) {
  if (entries == null || entries.isEmpty) return null;
  final recording = entries.where((e) => e.activity == ChatActivity.recording).toList();
  final chosen = recording.isNotEmpty ? recording : entries;
  return ChatActivitySummary(
    recording.isNotEmpty ? ChatActivity.recording : ChatActivity.typing,
    [for (final e in chosen) e.name],
  );
}
