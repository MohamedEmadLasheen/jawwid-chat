import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../management/application/role_tabs_flag.dart';
import '../../profile/presentation/profile_screen.dart';
import 'chat_info_screen.dart';

/// The one place `/chats/:id/info` chooses its screen.
///
/// A management account with the role tabs on (the [kRoleTabs] flag, off by default) gets [ChatInfoScreen], which carries
/// the family money, the lesson panel and the times / teacher / supervisor changes of checklist 3.6. EVERYONE ELSE
/// (parents, teachers, a management account with the flag off) gets the screen they always had, untouched.
class ConversationInfoEntry extends ConsumerWidget {
  const ConversationInfoEntry({super.key, required this.conversationId, this.roleTabs = kRoleTabs});

  final String conversationId;

  /// Overridable so a test can prove both paths without a compile-time define.
  final bool roleTabs;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final management = ref.watch(authControllerProvider.select((s) => s.user?.managementKind != null));
    if (roleTabs && management) return ChatInfoScreen(conversationId: conversationId);
    return ConversationProfileScreen(conversationId: conversationId);
  }
}
