import 'dart:async';

import '../../../core/network/api_client.dart';
import '../../../core/realtime/chat_signal.dart' show ChatActivity;

/// "This person is typing / recording here" -- over HTTP, because the app's realtime
/// transport only receives. The server applies the socket's rules: anyone who may write
/// in the conversation, heard by everyone who may read it (chat-basics contract §1).
abstract interface class TypingRepository {
  bool get isAvailable;

  /// `true` while the draft changes (throttled by TypingSender), `false` to stop.
  Future<void> typing(String conversationId, bool typing, {ChatActivity activity = ChatActivity.typing});

  /// "recording audio…" for the voice recorder: `true` when a recording starts, `false` when it
  /// ends (sent, cancelled or abandoned). The implementation keeps renewing it while it lasts.
  Future<void> setRecording(String conversationId, bool recording);
}

/// A harmless default: a build without the route says nothing.
class NoTypingRepository implements TypingRepository {
  const NoTypingRepository();

  @override
  bool get isAvailable => false;

  @override
  Future<void> typing(String conversationId, bool typing, {ChatActivity activity = ChatActivity.typing}) async {}

  @override
  Future<void> setRecording(String conversationId, bool recording) async {}
}

class HttpTypingRepository implements TypingRepository {
  HttpTypingRepository({required ApiClient client, this.renewEvery = const Duration(seconds: 3)}) : _client = client;

  final ApiClient _client;

  /// The server lets an indicator lapse unless it is renewed; a recording lasts longer than a
  /// keystroke burst, so it is re-sent at this pace until stopped.
  final Duration renewEvery;
  final _renewals = <String, Timer>{};

  @override
  bool get isAvailable => true;

  @override
  Future<void> typing(String conversationId, bool typing, {ChatActivity activity = ChatActivity.typing}) {
    return _client.post<Object?>(
      '/conversations/$conversationId/typing',
      data: {'typing': typing, 'activity': activity.wire},
    );
  }

  @override
  Future<void> setRecording(String conversationId, bool recording) async {
    _renewals.remove(conversationId)?.cancel();
    if (recording) {
      _renewals[conversationId] = Timer.periodic(renewEvery, (_) {
        unawaited(typing(conversationId, true, activity: ChatActivity.recording).catchError((Object _) {}));
      });
    }
    await typing(conversationId, recording, activity: ChatActivity.recording);
  }
}
