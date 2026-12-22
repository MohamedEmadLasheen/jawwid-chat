import 'conversation.dart';

/// Why the archive holds a chat back from the main list (server `archiveKind`).
enum ArchiveKind {
  /// Nobody is left to answer: a member left, or an account was removed or deactivated.
  dead,

  /// Still two live members, but no message for 30 days. A new message brings it back to the main list.
  idle;

  /// An unknown or absent value reads as [idle]: the milder claim, and it never offers anything the server did not.
  static ArchiveKind parse(Object? raw) => raw == 'dead' ? ArchiveKind.dead : ArchiveKind.idle;
}

/// One row of the staff archive: the chat as the list shows it, why it is archived, and whether THIS viewer may delete
/// it for good. Both extras come from the server; the client decides neither.
class ArchivedConversation {
  const ArchivedConversation({
    required this.conversation,
    required this.kind,
    required this.mayDelete,
  });

  final Conversation conversation;
  final ArchiveKind kind;
  final bool mayDelete;
}
