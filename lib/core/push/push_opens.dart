import 'dart:async';

import 'package:flutter/services.dart';

/// A tap on an ordinary push notification (PD-32 amendment, 2026-11-03).
///
/// What the native side hands over when the person taps a notification the system drew:
/// the push's routing data, and nothing else. It is read defensively -- only the known
/// keys, only values shaped like ids -- because a payload is data from outside the app,
/// and an id here is a pointer, never a permission: every screen it opens re-reads the
/// item through the signed-in account's own authorized route.
///
/// A CALL is never routed here. Calls keep their own path (PushKit and CallKit on iOS,
/// the realtime connection everywhere); [isCall] makes the coordinator ignore one that
/// arrives anyway.
class PushOpen {
  const PushOpen({
    required this.eventType,
    this.notificationId,
    this.actionKind,
    this.feedbackId,
    this.conversationId,
    this.learnerId,
    this.lessonId,
    this.taskId,
  });

  /// The server's event type (`feedback_replied`, `message_published`, ...).
  final String eventType;

  /// The delivery's id, for `POST /notifications/:id/opened`.
  final String? notificationId;

  /// The Notification Center entry's button kind (`open_feedback`, ...), when it has one.
  final String? actionKind;
  final String? feedbackId;
  final String? conversationId;
  final String? learnerId;
  final String? lessonId;
  final String? taskId;

  /// Matches the server's `CALL_EVENT_TYPES` (call-push-routing.ts).
  static const callEventTypes = {'call_started', 'group_call_started'};

  bool get isCall => callEventTypes.contains(eventType);

  static final _id = RegExp(r'^[0-9A-Za-z-]{1,64}$');
  static final _kind = RegExp(r'^[a-z][a-z0-9_]{0,39}$');

  /// Null when [raw] is not a push this app sent: no event type, or not a map.
  static PushOpen? fromPlatform(Object? raw) {
    if (raw is! Map) return null;
    String? id(String key) {
      final v = raw[key];
      return v is String && _id.hasMatch(v) ? v : null;
    }

    final eventType = raw['eventType'];
    if (eventType is! String || !_kind.hasMatch(eventType)) return null;
    final kind = raw['actionKind'];
    return PushOpen(
      eventType: eventType,
      notificationId: id('notificationId'),
      actionKind: kind is String && _kind.hasMatch(kind) ? kind : null,
      feedbackId: id('feedbackId'),
      conversationId: id('conversationId'),
      learnerId: id('learnerId'),
      lessonId: id('lessonId'),
      taskId: id('taskId'),
    );
  }
}

/// THE PUSH-OPEN SEAM, beside [PushTokens] and as narrow.
///
/// Above it is Jawwid's, tested without a device; below it is
/// `UNUserNotificationCenterDelegate` (iOS) and the notification's tap intent (Android).
abstract interface class PushOpens {
  /// Tell the native side Dart is listening. Taps that arrived before -- the one that
  /// launched a closed app -- are delivered now, once.
  Future<void> start();

  /// Every tap, in order.
  Stream<PushOpen> opens();

  /// Remove this app's notifications from the tray / Notification Center (sign-out: the
  /// next person on this phone does not see the previous account's).
  Future<void> clearDelivered();
}

/// [PushOpens] over the `jawwid/push_opens` channel the native side answers.
class PlatformPushOpens implements PushOpens {
  PlatformPushOpens({MethodChannel? channel}) : _channel = channel ?? const MethodChannel(channelName) {
    _channel.setMethodCallHandler(_handle);
  }

  /// Shared with `AppDelegate.swift` and `MainActivity.kt`.
  static const channelName = 'jawwid/push_opens';

  final MethodChannel _channel;
  final _opens = StreamController<PushOpen>.broadcast();

  /// Who answers a reply typed into a notification (null: nobody yet -- the native side keeps it for later).
  Future<PushReplyResult> Function(PushReply reply)? onReply;

  Future<Object?> _handle(MethodCall call) async {
    if (call.method == 'onReply') {
      final reply = PushReply.fromPlatform(call.arguments);
      final handler = onReply;
      if (reply == null) return PushReplyResult.dropped.wire;
      if (handler == null) return PushReplyResult.retry.wire;
      try {
        return (await handler(reply)).wire;
      } catch (_) {
        return PushReplyResult.retry.wire;
      }
    }
    if (call.method != 'onOpen') return null;
    final open = PushOpen.fromPlatform(call.arguments);
    if (open != null) _opens.add(open);
    return null;
  }

  @override
  Future<void> start() async {
    try {
      await _channel.invokeMethod<void>('listen');
    } on MissingPluginException {
      // A platform with no native side (the web build, a test): no taps to deliver.
    } on PlatformException {
      // Never fatal: the app works without push.
    }
  }

  @override
  Stream<PushOpen> opens() => _opens.stream;

  @override
  Future<void> clearDelivered() async {
    try {
      await _channel.invokeMethod<void>('clearDelivered');
    } on MissingPluginException {
      // Nothing native to clear.
    } on PlatformException {
      // Never fatal.
    }
  }

  void dispose() {
    _channel.setMethodCallHandler(null);
    unawaited(_opens.close());
  }
}

/// A typed reply to a chat notification (Reply action, Android RemoteInput / iOS text input).
///
/// Data from outside the app, read defensively like [PushOpen]: a conversation id shaped like an id, a text the person typed,
/// and the idempotency key the NATIVE side minted when the reply was typed, so a re-delivery (the app was not ready, the
/// network dropped) reaches the server as the same send and never as a second message.
class PushReply {
  const PushReply({required this.conversationId, required this.text, required this.clientMessageId});

  final String conversationId;
  final String text;
  final String clientMessageId;

  /// The composer's own limit (MessageComposer.maxCharacters).
  static const maxCharacters = 4000;
  static final _id = RegExp(r'^[0-9A-Za-z-]{1,64}$');

  /// Null when [raw] is not a usable reply: not a map, a bad id, or nothing but whitespace.
  static PushReply? fromPlatform(Object? raw) {
    if (raw is! Map) return null;
    final conversation = raw['conversationId'];
    final text = raw['text'];
    final key = raw['clientMessageId'];
    if (conversation is! String || !_id.hasMatch(conversation)) return null;
    if (key is! String || !_id.hasMatch(key)) return null;
    if (text is! String) return null;
    final trimmed = text.trim();
    if (trimmed.isEmpty) return null;
    return PushReply(
      conversationId: conversation,
      text: trimmed.length > maxCharacters ? trimmed.substring(0, maxCharacters) : trimmed,
      clientMessageId: key,
    );
  }
}

/// What became of a [PushReply]; the native side clears or keeps the notification's "sending" state from it.
enum PushReplyResult {
  /// The server has the message (or already had it: same key).
  sent,

  /// Refused for good: no session, a chat this person cannot write in, or the server said no. Never retried.
  dropped,

  /// Could not be sent now (no network, session still restoring). Android keeps it and tries again at the next start.
  retry;

  String get wire => name;
}
