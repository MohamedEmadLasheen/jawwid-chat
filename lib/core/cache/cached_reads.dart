import '../../shared/models/auth.dart';
import '../../shared/models/conversation.dart';
import '../../shared/models/message.dart';
import '../data/repositories.dart' show Page;

/// A conversation repository that can also answer from the phone's own storage (1.0.5 speed).
/// Implemented by the HTTP repository only; fakes and tests are untouched.
abstract interface class CachedConversationReads {
  /// The list this account last received, or null when there is none (never opened, signed out, other account).
  Future<List<Conversation>?> cachedList({bool includeArchived = false});
}

/// A message repository that can also answer from the phone's own storage.
abstract interface class CachedMessageReads {
  /// The newest page this account last received for the chat, or null.
  Future<Page<Message>?> cachedHistory(String conversationId);

  /// The chat can no longer be opened by this account (403/404): forget it.
  Future<void> forgetCached(String conversationId);
}

/// The signed-in person as `/me` last described them, from the phone's own storage (null: none).
abstract interface class CachedPrincipalReads {
  Future<AuthUser?> cachedCurrentUser();
}
