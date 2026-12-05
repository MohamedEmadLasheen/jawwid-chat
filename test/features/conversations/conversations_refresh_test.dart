import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/features/conversations/application/conversations_controller.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../calls/calls_page_fakes.dart';

/// A chat list that fails to refresh once keeps showing what it had: one dropped request on the 60 s
/// tick must not blank the list a person is looking at.
class _Flaky extends ListConversations {
  _Flaky(super.items);
  bool fail = false;

  @override
  Future<List<Conversation>> list({bool includeArchived = false}) async {
    if (fail) throw const AppError(AppErrorKind.network);
    return super.list(includeArchived: includeArchived);
  }
}

void main() {
  test('a failed background refresh keeps the list instead of blanking it', () async {
    final repo = _Flaky([conv('c1', 'Group')]);
    final c = ProviderContainer(overrides: [
      currentRoleProvider.overrideWithValue(UserRole.parent),
      conversationRepositoryProvider.overrideWithValue(repo),
    ]);
    addTearDown(c.dispose);
    final sub = c.listen(conversationsControllerProvider, (_, _) {});
    addTearDown(sub.close);

    await c.read(conversationsControllerProvider.future);
    expect(c.read(conversationsControllerProvider).hasValue, isTrue);

    repo.fail = true;
    await c.read(conversationsControllerProvider.notifier).refresh();

    final after = c.read(conversationsControllerProvider);
    expect(after.hasError, isFalse, reason: 'the list stays');
    expect(after.value, isNotEmpty);
  });
}
