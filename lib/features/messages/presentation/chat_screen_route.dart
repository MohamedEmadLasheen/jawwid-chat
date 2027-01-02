import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../group_staff/presentation/supervision_seat_bar.dart';
import '../../new_chat/application/new_chat_providers.dart';
import '../../../app/providers.dart';
import '../../../app/router.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/conversation.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../conversations/domain/conversation_list.dart';
import '../../group_staff/presentation/added_staff_seat_bar.dart';
import '../../trials/presentation/trial_group_join_banner.dart';
import 'chat_screen.dart';

/// Resolves a conversation id — which may have arrived from a deep link or a notification —
/// into the header data [ChatScreen] needs.
///
/// The lookup goes to the backend rather than to a local cache so an unauthorized or deleted
/// id fails here, with a safe error, instead of opening an empty thread (§52, §74).
///
/// It belongs to the signed-in person (PARENT-013): the answer carries their own look for
/// the chat (`viewerState.theme`, the wallpaper), kept on the server for the account. Cached
/// past a sign-out, the next sign-in -- the same person or another -- reopened the chat with
/// the look as it was when first opened, after this session's choices were rightly dropped.
/// So it is dropped with the session ([principalIdProvider]'s invariant: listen and
/// invalidate without reload, never watch) and read again for whoever signs in.
final conversationRouteProvider =
    FutureProvider.autoDispose.family<Conversation, String>((ref, conversationId) {
  ref.listen(principalIdProvider, (previous, next) {
    if (previous != next) ref.invalidateSelf(asReload: false);
  });
  return ref.read(conversationRepositoryProvider).byId(conversationId);
});

class ChatScreenRoute extends ConsumerWidget {
  Conversation? _listedRow(WidgetRef ref) {
    final sections = ref.read(conversationsControllerProvider).value;
    return sections == null ? null : _listedRowIn(sections, conversationId);
  }

  const ChatScreenRoute({
    super.key,
    required this.conversationId,
    this.focusMessageId,
    this.startVoiceRecording = false,
  });

  final String conversationId;

  /// Open at this message (a search hit); see [ChatScreen.focusMessageId].
  final String? focusMessageId;

  /// Opened by "Record voice message" on the call screen (`?voice=1`).
  final bool startVoiceRecording;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final conversation = ref.watch(conversationRouteProvider(conversationId));
    // A chat that does not exist, or that this account may not open (a stale notification, a link meant for
    // someone else, a group left): go home and say so, rather than stranding the person on an error page.
    ref.listen(conversationRouteProvider(conversationId), (previous, next) {
      final error = next.error;
      if (!next.hasError || error == null) return;
      final kind = asAppErrorOf(error).kind;
      if (kind != AppErrorKind.notFound && kind != AppErrorKind.forbidden) return;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!context.mounted) return;
        final router = GoRouter.of(context);
        final messenger = ScaffoldMessenger.maybeOf(context);
        // Back to where the person was when there is a page under this one; the chat list when this was the way in.
        if (router.canPop()) {
          router.pop();
        } else {
          router.go(Routes.chats);
        }
        messenger?.showSnackBar(SnackBar(content: Text(l10n.chatUnavailable)));
      });
    });

    // 1.0.5 speed: the chat list the person just tapped in already describes this chat, so it opens at once on that row and the
    // fuller answer (`GET /conversations/:id`: package closure, banners) replaces it a moment later. No full-page spinner.
    final listed = conversation.hasValue ? null : _listedRow(ref);
    return switch (conversation) {
      AsyncLoading() when listed != null => _chat(context, ref, l10n, listed),
      AsyncLoading() => Scaffold(
          appBar: AppBar(),
          body: const JawwidLoadingView(),
        ),
      AsyncError(:final error) => Scaffold(
          appBar: AppBar(),
          body: Builder(
            builder: (context) {
              final message = ErrorPresenter.present(asAppErrorOf(error), l10n);
              return JawwidErrorView(
                title: message.title,
                body: message.body,
                // Always offered: a chat that was refused a moment ago (left, removed, re-added)
                // may open now, and "no way back in" is worse than one more try.
                retryLabel: l10n.retryAction,
                onRetry: () => ref.invalidate(conversationRouteProvider(conversationId)),
              );
            },
          ),
        ),
      AsyncData(:final value) => _chat(context, ref, l10n, value),
    };
  }

  Widget _chat(BuildContext context, WidgetRef ref, L10n l10n, Conversation value) {
    return ChatScreen(
          conversationId: conversationId,
          focusMessageId: focusMessageId,
          conversation: value,
          // PD-12: the server titles a supervision conversation for its staff side;
          // the teacher reads it as their supervision chat.
          title: value.displayTitle(l10n.supervisionChatTitle, trialGroupLabel: l10n.trialGroupTitle),
          avatarUrl: value.avatarUrl,
          isTeacherSupervision: value.isTeacherSupervision,
          isTrialGroup: value.isTrialGroup,
          onOpenProfile: () => context.push(
            value.isStaffGroup ? Routes.staffGroupInfo(conversationId) : Routes.conversationProfile(conversationId),
          ),
          // Two different things, and never invented.
          //
          // On the family's own thread with Jawwid: "Handled by …", supplied by
          // the backend verbatim. The client never derives it and never shows an
          // internal handler id (decision D3). This is what tells a parent that
          // the Academy conversation is currently being answered by their
          // assigned supervisor — the product has one persistent family thread,
          // not an Academy one and a Supervisor one, and the header says which
          // person is behind it right now.
          //
          // On a Student Group: which child it is about. A parent with two
          // children must never have to work that out from a title (§27). Null
          // when the backend has not said — `ConversationDto` carries no
          // learner today — rather than guessed at from the title string.
          subtitle: switch (value) {
            Conversation(isTeacherSupervision: true) => l10n.supervisionChatSubtitle,
            Conversation(isTrialGroup: true) => l10n.trialGroupSubtitle,
            // PD-33: the supervisor is away; the parent is told who answers (never until when).
            Conversation(cover: final cover?) =>
              l10n.conversationCoverLine(cover.coverName),
            Conversation(handledByLabel: final handler?) =>
              l10n.handledBy(handler),
            Conversation(learner: final learner?) =>
              '${l10n.groupLearnerLabel} · ${learner.displayName}',
            _ => null,
          },
          kind: value.kind,
          requiresApproval: value.requiresApproval,
          isReadOnly: value.isReadOnly,
          startVoiceRecording: startVoiceRecording,
          // PD-30: a parent's way out of a locked group -- the Subscriptions tab, at
          // the child. `go`, not `push`: Subscriptions is a tab, not a page over this.
          onOpenSubscriptions: (childId) => context.go(Routes.subscriptionsFor(childId)),
          // A staff member a supervisor added to this group: members see them, they may leave at any time.
          addedStaffBar: value.isAddedStaffSeat
              ? AddedStaffSeatBar(conversationId: conversationId)
              // PD-35: a teacher's supervisor who joined a student's group by choice (management only).
              : value.viewerSeatReason != null && !value.isTrialGroup && ref.watch(newChatEntryEnabledProvider)
              ? SupervisionSeatBar(conversationId: conversationId)
              : null,
          // PD-20: Sales sees every trial group but must join one to take part in it.
          banner: value.isObserved
              ? _ObservedBanner(key: const ValueKey('observed-banner'), text: l10n.conversationObservedBanner)
              : value.isTrialGroup
              ? TrialGroupJoinBanner(
                  conversationId: conversationId,
                  onJoined: () => ref.invalidate(conversationRouteProvider(conversationId)),
                )
              : null,
        );
  }
}

/// The row of this chat in the chat list this account already holds, or null.
Conversation? _listedRowIn(List<ConversationSection> sections, String id) {
  for (final section in sections) {
    for (final c in section.conversations) {
      if (c.id == id) return c;
    }
  }
  return null;
}

/// The strip above a private chat the viewer only reads: whose it is, and that they cannot write in it.
class _ObservedBanner extends StatelessWidget {
  const _ObservedBanner({super.key, required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      width: double.infinity,
      color: theme.colorScheme.tertiaryContainer,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        children: [
          Icon(Icons.visibility_outlined, size: 18, color: theme.colorScheme.onTertiaryContainer),
          const SizedBox(width: 8),
          Expanded(child: Text(text, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onTertiaryContainer))),
        ],
      ),
    );
  }
}
