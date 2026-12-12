import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/conversations/application/conversations_controller.dart';
import 'package:jawwid_chat/features/conversations/domain/conversation_list.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';

class _Fixed extends ConversationsController {
  _Fixed(this.sections);
  final List<ConversationSection> sections;
  @override
  Future<List<ConversationSection>> build() async => sections;
}

Conversation _c(String id, ConversationKind kind) =>
    Conversation(id: id, kind: kind, title: 't', updatedAt: DateTime(2026, 12, 12));

void main() {
  /// Owner, 2026-12-12: a one-to-one call is never labelled "Group call". The server types a call `group` whenever the
  /// conversation seats more than two people; the WORDING follows the conversation's own kind.
  test('a one-to-one conversation is never worded as a group call, whatever type the server gave the call', () async {
    final container = ProviderContainer(overrides: [
      conversationsControllerProvider.overrideWith(() => _Fixed([
            ConversationSection(key: 'staff', conversations: [_c('direct', ConversationKind.adminDirect), _c('group', ConversationKind.studentGroup)]),
          ])),
    ]);
    addTearDown(container.dispose);
    await container.read(conversationsControllerProvider.future);

    expect(container.read(callWordingIsGroupProvider((conversationId: 'direct', serverIsGroup: true))), isFalse);
    expect(container.read(callWordingIsGroupProvider((conversationId: 'group', serverIsGroup: false))), isTrue);
  });

  test('a conversation not in the list falls back to the type the server gave the call', () async {
    final container = ProviderContainer(overrides: [
      conversationsControllerProvider.overrideWith(() => _Fixed(const [])),
    ]);
    addTearDown(container.dispose);
    await container.read(conversationsControllerProvider.future);

    expect(container.read(callWordingIsGroupProvider((conversationId: 'unknown', serverIsGroup: true))), isTrue);
    expect(container.read(callWordingIsGroupProvider((conversationId: null, serverIsGroup: false))), isFalse);
  });
}
