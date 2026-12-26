import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/push/push_opens.dart';
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/features/notifications/application/push_reply_handler.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/message.dart';

import 'push_registration_test.dart' as h;

Conversation _conv({bool readOnly = false, PaymentLock? lock, PackageClosure? closure}) => Conversation(
      id: 'c1',
      kind: ConversationKind.studentGroup,
      title: 'Group',
      updatedAt: DateTime(2026, 12, 19),
      isReadOnly: readOnly,
      paymentLock: lock,
      packageClosure: closure,
    );

class _Conversations implements ConversationRepository {
  @override
  Future<void> setMarkedUnread(String conversationId, bool unread) async {}

  _Conversations(this.conversation);
  final Conversation conversation;
  @override
  Future<Conversation> byId(String conversationId) async => conversation;
  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError();
}

class _Messages implements MessageRepository {
  final sent = <OutgoingMessage>[];
  AppError? failWith;
  @override
  Future<Message> send(OutgoingMessage message) async {
    if (failWith != null) throw failWith!;
    sent.add(message);
    return Message(
      id: 'm1',
      clientMessageId: message.clientMessageId,
      conversationId: message.conversationId,
      kind: MessageKind.text,
      body: message.body,
      createdAt: DateTime(2026, 12, 19),
      deliveryState: DeliveryState.sent,
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError();
}

const _raw = {'conversationId': 'c1', 'text': '  Thanks!  ', 'clientMessageId': 'key-1'};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('PushReply.fromPlatform', () {
    test('trims the text and keeps the native idempotency key', () {
      final r = PushReply.fromPlatform(_raw)!;
      expect(r.text, 'Thanks!');
      expect(r.conversationId, 'c1');
      expect(r.clientMessageId, 'key-1');
    });

    test('an empty text, a path-shaped id or a non-map is not a reply', () {
      expect(PushReply.fromPlatform({..._raw, 'text': '   '}), isNull);
      expect(PushReply.fromPlatform({..._raw, 'conversationId': '../x'}), isNull);
      expect(PushReply.fromPlatform({..._raw, 'clientMessageId': 'a b'}), isNull);
      expect(PushReply.fromPlatform('hi'), isNull);
    });

    test('the text is capped at the composer limit', () {
      final r = PushReply.fromPlatform({..._raw, 'text': 'x' * 5000})!;
      expect(r.text.length, PushReply.maxCharacters);
    });
  });

  test('a conversation takes a reply by the composer\'s own rules', () {
    expect(conversationAcceptsReply(_conv()), isTrue);
    expect(conversationAcceptsReply(_conv(readOnly: true)), isFalse);
    expect(conversationAcceptsReply(_conv(lock: const PaymentLock(readOnly: true, canPay: true))), isFalse);
    expect(conversationAcceptsReply(_conv(closure: const PackageClosure(canWrite: false, canRenew: true))), isFalse);
  });

  group('PushReplyHandler', () {
    late h.ScriptedAuth auth;
    late _Messages messages;
    late ProviderContainer container;

    void build({Conversation? conversation, AuthState initial = const AuthSignedOut()}) {
      auth = h.ScriptedAuth(initial);
      messages = _Messages();
      container = ProviderContainer(overrides: [
        authControllerProvider.overrideWith(() => auth),
        conversationRepositoryProvider.overrideWithValue(_Conversations(conversation ?? _conv())),
        messageRepositoryProvider.overrideWithValue(messages),
      ]);
      addTearDown(container.dispose);
      container.read(authControllerProvider);
    }

    final reply = PushReply.fromPlatform(_raw)!;

    test('signed in: sends the text as a message with the native key', () async {
      build();
      auth.authenticate('a1');
      expect(await PushReplyHandler(container).handle(reply), PushReplyResult.sent);
      expect(messages.sent.single.body, 'Thanks!');
      expect(messages.sent.single.conversationId, 'c1');
      expect(messages.sent.single.clientMessageId, 'key-1');
      expect(messages.sent.single.kind, MessageKind.text);
    });

    test('signed out: dropped, nothing sent', () async {
      build();
      expect(await PushReplyHandler(container).handle(reply), PushReplyResult.dropped);
      expect(messages.sent, isEmpty);
    });

    test('a chat the viewer cannot write in: dropped, nothing sent', () async {
      build(conversation: _conv(readOnly: true));
      auth.authenticate('a1');
      expect(await PushReplyHandler(container).handle(reply), PushReplyResult.dropped);
      expect(messages.sent, isEmpty);
    });

    test('session still restoring: waits, then sends once it is back', () async {
      build(initial: const AuthUnknown());
      final pending = PushReplyHandler(container).handle(reply);
      await Future<void>.delayed(const Duration(milliseconds: 20));
      auth.authenticate('a1');
      expect(await pending, PushReplyResult.sent);
    });

    test('session never restored in time: retry (kept for later), nothing sent', () async {
      build(initial: const AuthUnknown());
      final r = await PushReplyHandler(container, sessionWait: const Duration(milliseconds: 30)).handle(reply);
      expect(r, PushReplyResult.retry);
      expect(messages.sent, isEmpty);
    });

    test('network trouble is retried; a refusal is final', () async {
      build();
      auth.authenticate('a1');
      messages.failWith = const AppError(AppErrorKind.network);
      expect(await PushReplyHandler(container).handle(reply), PushReplyResult.retry);
      messages.failWith = const AppError(AppErrorKind.forbidden);
      expect(await PushReplyHandler(container).handle(reply), PushReplyResult.dropped);
    });
  });

  test('PlatformPushOpens answers onReply through its handler; no handler means retry', () async {
    final opens = PlatformPushOpens(channel: const MethodChannel('jawwid/push_opens_test'));
    addTearDown(opens.dispose);
    Future<String?> fromNative(Object? args) async {
      final out = await TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.handlePlatformMessage(
        'jawwid/push_opens_test',
        const StandardMethodCodec().encodeMethodCall(MethodCall('onReply', args)),
        (_) {},
      );
      return out == null ? null : const StandardMethodCodec().decodeEnvelope(out) as String?;
    }

    expect(await fromNative(_raw), 'retry');
    opens.onReply = (r) async => PushReplyResult.sent;
    expect(await fromNative(_raw), 'sent');
    expect(await fromNative('junk'), 'dropped');
    opens.onReply = (r) async => throw StateError('boom');
    expect(await fromNative(_raw), 'retry');
  });
}
