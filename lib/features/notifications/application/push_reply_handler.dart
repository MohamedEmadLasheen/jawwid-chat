import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/data/repositories.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/push/push_opens.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/models/message.dart';
import '../../auth/domain/auth_state.dart';

/// Whether this conversation takes a typed message from the viewer, by the SAME rules the composer shows: not read-only
/// (archived, an observed or teacher-parent direct chat), no payment lock, no closed package. The server stays the
/// authority (it refuses anything else); this only avoids a doomed send.
bool conversationAcceptsReply(Conversation c) =>
    !c.isReadOnly && c.paymentLock?.readOnly != true && (c.packageClosure?.canWrite ?? true);

/// Sends a reply typed into a chat notification, as the signed-in user, without opening the app.
///
/// THE SINGLE-TOKEN-AUTHORITY RULE holds: this never reads or refreshes a token. It goes through the same
/// [MessageRepository] (hence the same shared token provider and single-flighted refresh) as the composer, in the
/// app's own isolate (Android: the live engine; iOS: the engine the AppDelegate starts, which also runs for a
/// background wake). The native side mints the idempotency key ([PushReply.clientMessageId]) once per typed reply, so
/// a re-delivery is the same send to the server.
class PushReplyHandler {
  PushReplyHandler(
    this._container, {
    this.sessionWait = const Duration(seconds: 12),
  });

  final ProviderContainer _container;

  /// How long to wait for a restoring session before asking the native side to keep the reply for later.
  final Duration sessionWait;

  Future<PushReplyResult> handle(PushReply reply) async {
    final auth = await _settledAuth();
    if (auth == null) return PushReplyResult.retry;
    // Signed out, or someone signing in by hand: never the account the notification was for.
    if (auth is! AuthAuthenticated) return PushReplyResult.dropped;
    try {
      final conversation = await _container.read(conversationRepositoryProvider).byId(reply.conversationId);
      if (!conversationAcceptsReply(conversation)) return PushReplyResult.dropped;
      await _container.read(messageRepositoryProvider).send(
            OutgoingMessage(
              clientMessageId: reply.clientMessageId,
              conversationId: reply.conversationId,
              kind: MessageKind.text,
              body: reply.text,
            ),
          );
      return PushReplyResult.sent;
    } on AppError catch (e) {
      return switch (e.kind) {
        AppErrorKind.network || AppErrorKind.timeout || AppErrorKind.server => PushReplyResult.retry,
        _ => PushReplyResult.dropped,
      };
    }
  }

  /// The auth state once the stored session is no longer being restored; null if that does not happen in time.
  Future<AuthState?> _settledAuth() async {
    bool pending(AuthState s) => s is AuthUnknown || s is AuthUnreachable;
    final now = _container.read(authControllerProvider);
    if (!pending(now)) return now;
    final done = Completer<AuthState?>();
    final sub = _container.listen<AuthState>(authControllerProvider, (_, next) {
      if (!pending(next) && !done.isCompleted) done.complete(next);
    });
    final timer = Timer(sessionWait, () {
      if (!done.isCompleted) done.complete(null);
    });
    try {
      return await done.future;
    } finally {
      timer.cancel();
      sub.close();
    }
  }
}
