import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../sales_payments/data/family_money_repository.dart';
import '../data/chat_info_repository.dart';
import '../domain/chat_info_models.dart';

/// The conversation as the information screen reads it. Session-bound, so one account's answer is never shown to the next.
final infoConversationProvider = FutureProvider.autoDispose.family<InfoConversation, String>((ref, conversationId) {
  ref.watch(principalIdProvider);
  return ref.watch(chatInfoRepositoryProvider).conversation(conversationId);
});

/// A family's money. A refusal (the viewer is not offered the family's money) is an error here, and the screen shows no Family tab.
final infoFamilyMoneyProvider = FutureProvider.autoDispose.family<FamilyMoney, String>((ref, familyId) {
  ref.watch(principalIdProvider);
  return ref.watch(familyMoneyRepositoryProvider).money(familyId);
});

/// The supervisor's lesson panel of a group: each child's package, pause, apologies and lessons.
final infoLessonPanelProvider = FutureProvider.autoDispose.family<LessonPanel, String>((ref, conversationId) {
  ref.watch(principalIdProvider);
  return ref.watch(chatInfoRepositoryProvider).lessonPanel(conversationId);
});
