import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/data/repositories.dart';
import '../../../core/policy/communication_policy.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/utils/search_fold.dart';
import '../data/people_search_repository.dart';
import 'conversations_controller.dart';

/// How many of the viewer's groups are read for members when searching people. A phone searches a
/// name, not a directory: the cap keeps a first search from fanning out into dozens of requests.
const int kPeopleRosterGroups = 30;

/// The members of one of the viewer's own groups, as the group's own screen reads them (the server
/// decides who is listed, so a parent never sees a supervisor cover here). Cached per group.
final groupRosterProvider = FutureProvider.family<StudentGroup?, String>((ref, conversationId) async {
  ref.watch(principalIdProvider);
  try {
    return await ref.read(groupRepositoryProvider).group(conversationId);
  } catch (_) {
    return null; // one unreadable group must not hide everyone else
  }
});

/// People the viewer may chat with whose name matches [term], from two sources: the server's people
/// search (staff accounts) and the rosters of the viewer's own groups. A roster member counts only
/// when the same rule that offers the message button on the group screen says so
/// (`canOpenDirect` from the server, or the role rule); nothing here widens who may be contacted,
/// and the server still checks every open.
final peopleSearchProvider = FutureProvider.autoDispose.family<List<PersonHit>, String>((ref, term) async {
  final viewerId = ref.watch(principalIdProvider);
  final role = ref.watch(currentRoleProvider);
  if (!isSearchable(term)) return const [];

  final hits = <String, PersonHit>{};

  // 1. The server's search (answers for staff accounts; an empty list for everyone else).
  final repo = ref.watch(peopleSearchRepositoryProvider);
  if (repo.isAvailable) {
    try {
      for (final hit in await repo.search(term)) {
        if (hit.id != viewerId) hits[hit.id] = hit;
      }
    } catch (_) {
      // The roster below can still answer.
    }
  }

  // 2. People in the viewer's own groups.
  final sections = ref.watch(conversationsControllerProvider).value ?? const [];
  final groups = [
    for (final s in sections)
      for (final c in s.conversations)
        if (c.kind == ConversationKind.studentGroup) c.id,
  ].take(kPeopleRosterGroups);
  final rosters = await Future.wait([for (final id in groups) ref.watch(groupRosterProvider(id).future)]);
  for (final group in rosters.whereType<StudentGroup>()) {
    for (final m in group.members) {
      if (m.id.isEmpty || m.id == viewerId || hits.containsKey(m.id)) continue;
      if (m.displayName.trim().isEmpty || searchMatchRanges(m.displayName, term).isEmpty) continue;
      final offered = m.canOpenDirect || (role != null && CommunicationPolicy.allowsDirectContactFromGroupMember(role, m.role));
      if (!offered) continue;
      hits[m.id] = PersonHit(id: m.id, displayName: m.displayName);
    }
  }
  return hits.values.toList();
});
