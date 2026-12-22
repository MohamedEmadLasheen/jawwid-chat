import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/network/error_mapper.dart';
import '../../../shared/models/archived_conversation.dart';

/// The staff archive: the chats the main list holds back, in two groups ([ArchiveKind.dead], [ArchiveKind.idle]).
///
/// Loaded when the archive screen opens, not with the main list: it is a staff-only screen and nobody else pays for it.
class ChatArchiveController extends AsyncNotifier<List<ArchivedConversation>>
    with SessionScoped<List<ArchivedConversation>> {
  @override
  List<ArchivedConversation> get sessionEmptyValue => const [];

  @override
  Future<List<ArchivedConversation>> build() {
    bindToSession();
    return _load();
  }

  Future<List<ArchivedConversation>> _load() async {
    try {
      return await ref.read(conversationArchiveRepositoryProvider).list();
    } catch (error) {
      throw ErrorMapper.map(error);
    }
  }

  Future<void> refresh() async {
    final next = await AsyncValue.guard(_load);
    // A refresh that fails must not blank rows the person is looking at.
    if (next.hasError && state.hasValue) return;
    state = next;
  }

  /// Delete one archived chat for good. On success the row drops at once; on refusal the list is untouched and the
  /// mapped [AppError] is rethrown (it carries the server's message for the 409s).
  Future<void> deletePermanently(String conversationId) async {
    try {
      await ref.read(conversationArchiveRepositoryProvider).deletePermanently(conversationId);
    } catch (error) {
      throw ErrorMapper.map(error);
    }
    final current = state.value;
    if (current == null) return;
    state = AsyncData([
      for (final row in current)
        if (row.conversation.id != conversationId) row,
    ]);
  }
}

final chatArchiveControllerProvider =
    AsyncNotifierProvider<ChatArchiveController, List<ArchivedConversation>>(ChatArchiveController.new);

/// The two refusals whose own text is the answer (the chat is not archived any more; a record blocks the deletion).
bool archiveRefusalCarriesMessage(AppError error) =>
    error.serverMessage != null &&
    (error.code == 'COMM.ARCHIVE_DELETE_BLOCKED' || error.code == 'COMM.CONVERSATION_NOT_ARCHIVED');
