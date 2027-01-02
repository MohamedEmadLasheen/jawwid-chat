import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/user_role.dart';
import '../../management/application/role_tabs_flag.dart';
import '../data/new_chat_repository.dart';

/// The new-chat endpoints. Defaults to "nothing offered" so a build with no session (a widget test) shows none of it.
final newChatRepositoryProvider = Provider<NewChatRepository>((ref) => const DisabledNewChatRepository());

/// Whether the chat list carries the management "new chat" entry. Management accounts only (the app's staff role is
/// Sales, the super admin included) and only while role tabs are on ([kRoleTabs]); a teacher or a parent never sees it.
/// A provider so a test can turn it on without a compile-time define.
final newChatEntryEnabledProvider = Provider<bool>(
  (ref) => kRoleTabs && ref.watch(currentRoleProvider) == UserRole.sales,
);

/// Who the new direct chat lists before anything is typed. Like the web: where the server answers `GET /admin/users`
/// (the super admin) the full list of teachers and parents; where it refuses (a 403), what `GET
/// /conversations/direct-candidates` gives (teachers and colleagues; parents are then found by typing a name). The
/// server decides; the app tries and draws only what it is given. Any other failure (offline) is shown with a retry.
final directCandidatesProvider = FutureProvider.autoDispose<List<DirectCandidate>>((ref) async {
  ref.watch(principalIdProvider);
  final repo = ref.watch(newChatRepositoryProvider);
  try {
    // By name, like the web.
    return [...await repo.directoryPeople()]..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
  } on Object catch (e) {
    if (asAppErrorOf(e).kind != AppErrorKind.forbidden) rethrow;
  }
  return repo.directCandidates();
});

/// The families this viewer may open a family group for (`GET /org/group-candidates`).
final familyCandidatesProvider = FutureProvider.autoDispose<List<FamilyCandidate>>((ref) {
  ref.watch(principalIdProvider);
  return ref.watch(newChatRepositoryProvider).familyCandidates();
});

/// The entry "new family group" is offered while the server answers with at least one family (a 403 hides it).
final canCreateFamilyGroupProvider = FutureProvider.autoDispose<bool>((ref) async {
  try {
    return (await ref.watch(familyCandidatesProvider.future)).isNotEmpty;
  } catch (_) {
    return false;
  }
});

/// Groups of the viewer's teachers they may join (`GET /seats/candidates`), filtered by [query].
final seatCandidatesProvider = FutureProvider.autoDispose.family<List<SeatGroup>, String>((ref, query) {
  ref.watch(principalIdProvider);
  return ref.watch(newChatRepositoryProvider).seatCandidates(query: query);
});

/// The entry "join a group" is offered while the server lists any group of the viewer's teachers.
final canJoinSeatProvider = FutureProvider.autoDispose<bool>((ref) async {
  try {
    return (await ref.watch(seatCandidatesProvider('').future)).isNotEmpty;
  } catch (_) {
    return false;
  }
});

/// What to tell the person when the server refused or failed: its own sentence for a refusal (forbidden, invalid), the
/// standard wording otherwise. Never a generic "did not work" for a refusal the server explained.
String refusalText(Object error, L10n l10n) {
  final e = asAppErrorOf(error);
  final own = e.serverMessage?.trim();
  if ((e.kind == AppErrorKind.forbidden || e.kind == AppErrorKind.validation) && own != null && own.isNotEmpty) {
    return own;
  }
  final m = ErrorPresenter.present(e, l10n);
  return m.body ?? m.title;
}
