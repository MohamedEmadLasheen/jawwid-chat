import 'dart:async';

import 'package:collection/collection.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../new_chat/application/new_chat_providers.dart';
import '../../new_chat/presentation/family_group_rename_tile.dart';
import '../../../app/providers.dart';
import '../../../app/router.dart';
import '../../../core/data/repositories.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../core/policy/communication_policy.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/state_views.dart';
import '../../../design/widgets/trial_badge.dart';
import '../../../design/widgets/verified_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/user_role.dart';
import '../../../shared/utils/text_direction.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../conversations/application/open_direct_controller.dart';
import '../../group_staff/presentation/add_staff_to_group_tile.dart';
import '../../lessons/presentation/child_progress_card.dart';
import '../../lessons/presentation/group_children_section.dart';
import '../../materials/presentation/child_materials_entry.dart';
import '../../messages/presentation/chat_screen_route.dart' show conversationRouteProvider;
import '../../moderation/application/direct_counterpart.dart';
import '../../moderation/data/moderation_repository.dart';
import '../../moderation/presentation/block_actions.dart';
import '../../moderation/presentation/report_sheet.dart';
import '../../teacher_profile/presentation/teacher_profile_screen.dart';
import '../application/profile_controller.dart';
import '../domain/profile_view.dart';
import 'group_members_search.dart';
import 'group_photo_actions.dart';
import 'my_profile_screen.dart';
import 'profile_photos_section.dart';
import 'profile_sections.dart';

/// A person's profile, or a group's info.
///
/// Reached only by tapping an avatar or a name — from a conversation row or from the chat
/// header — the way people already expect. There is no Profile tab, and this screen is not
/// a destination anyone can land on without having been looking at that conversation.
///
/// It reads as a messaging profile, not an admin record: one large avatar, the name, then a
/// short stack of sections.
///
/// A member row may carry a **message** action, and only where
/// `CommunicationPolicy.allowsDirectContactFromGroupMember` vouches for the role
/// pair — today that is a Jawwid staff member and nothing else. **There is still
/// no teacher↔parent 1:1 affordance here**: PD-7 (2026-10-14) forbids the pairing
/// outright (BR-1). Under PD-6 it was allowed for an authorized relationship that a
/// role pair cannot express; either way this client offers nothing
/// (`handoff-mobile.md` §5.7, `student-group.md` §1).
///
/// There is no **call** action: calling arrives with the call UI, and an
/// affordance with no screen behind it is worse than none. Both absences are
/// absences, never disabled controls.
class ConversationProfileScreen extends ConsumerWidget {
  const ConversationProfileScreen({super.key, required this.conversationId});

  final String conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final state = ref.watch(conversationProfileProvider(conversationId));

    return Scaffold(
      appBar: AppBar(
        title: Text(
          switch (state) {
            AsyncData(:final value) when value.isGroup => l10n.groupInfoTitle,
            _ => l10n.profileTitle,
          },
        ),
      ),
      body: switch (state) {
        AsyncLoading() => const JawwidLoadingView(),
        AsyncError(:final error) => _Error(
            error: error,
            onRetry: () =>
                ref.invalidate(conversationProfileProvider(conversationId)),
          ),
        AsyncData(:final value) => ProfileBody(
            view: value,
            // The conversation-scoped controls. They sit on this screen and not
            // on MyAccountScreen because they belong to a conversation, not to
            // a person: muting yourself is not a thing.
            actions: [
              ConversationActions(conversationId: conversationId),
              // PD-57: report the person on a 1:1 profile (a group reports its members). The
              // profile's subject is the CONVERSATION, so the person is resolved from its
              // members; nothing is offered until they are known.
              if (!value.isGroup) ConversationReportTile(conversationId: conversationId),
              // PD-57 (WP-2B): block the same person (never the academy's official
              // conversation, never a group: a group blocks its members).
              if (!value.isGroup) ConversationBlockTile(conversationId: conversationId),
              // A supervisor brings any staff member into the group; absent unless the server allows it.
              if (value.isGroup) AddStaffToGroupTile(conversationId: conversationId),
              // A family group's name, for whoever the server says manages it (`viewerMayRename`).
              if (value.isGroup && value.mayRename && ref.watch(newChatEntryEnabledProvider))
                FamilyGroupRenameTile(conversationId: conversationId, currentTitle: value.subject.displayName),
              // PD-15: each child of the group -- age, course, times, package. A family
              // group names no single learner, so each child's progress and Materials
              // come with that child's card here (a learner group shows them below).
              if (value.isGroup)
                GroupChildrenSection(
                  conversationId: conversationId,
                  withChildEntries: value.learner == null || value.learner!.id.isEmpty,
                ),
            ],
          ),
      },
    );
  }
}

/// The signed-in user's own account, reached from Settings.
///
/// A separate entry point from [ConversationProfileScreen] on purpose: "my account" and
/// "someone else's profile" are different things with different audiences, and collapsing
/// them into one screen with a flag is how a viewer check eventually gets missed.
///
/// ONE profile screen per account (owner 2026-10-24). A TEACHER's account IS their
/// professional profile ([TeacherProfileScreen]); a PARENT's is their own editable
/// profile with each child's ([MyProfileScreen]) -- one photo control per person, and
/// the children as the server lists them (PD-17). What is left here is staff's.
class MyAccountScreen extends ConsumerWidget {
  const MyAccountScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    switch (ref.watch(currentRoleProvider)) {
      case UserRole.teacher:
        return const TeacherProfileScreen();
      case UserRole.parent:
        return const MyProfileScreen();
      case _:
    }
    final l10n = L10n.of(context);
    final state = ref.watch(myAccountProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.myAccountTitle)),
      body: switch (state) {
        AsyncLoading() => const JawwidLoadingView(),
        AsyncError(:final error) => _Error(
            error: error,
            onRetry: () => ref.invalidate(myAccountProvider),
          ),
        // Staff set their photo on their staff profile in Admin Web (PD-20: the server
        // refuses a staff member's own photo writes here), so no photo controls.
        AsyncData(:final value) => ProfileBody(
            view: value,
            // The one photo, from the one place it is kept (`GET /me/photo`): the
            // session's user carries none, so this header used to show initials
            // even after a photo was set.
            headerAvatarUrl: ref.watch(myPhotosProvider).value?.avatarUrl ?? value.subject.avatarUrl,
          ),
      },
    );
  }
}

/// The shared body: header, then whatever sections this viewer is entitled to.
class ProfileBody extends ConsumerWidget {
  const ProfileBody({super.key, required this.view, this.actions = const [], this.headerAvatarUrl});

  final ProfileView view;

  /// The viewer's own photo on their own account, read fresh; null elsewhere.
  final String? headerAvatarUrl;

  /// Conversation-scoped controls, rendered under the header. Empty on an
  /// account profile, which has no conversation to act on.
  final List<Widget> actions;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);

    return ListView(
      padding: const EdgeInsets.only(bottom: Spacing.spacing9),
      children: [
        ProfileHeader(view: view, avatarUrl: headerAvatarUrl),

        // PD-71: the group's own photo, for the people the server says may change it.
        if (view.isGroup && view.mayChangePhoto)
          GroupPhotoActions(groupId: view.subject.id, hasOwnPhoto: view.hasOwnPhoto),

        if (actions.isNotEmpty) ...[
          const ProfileDivider(),
          ...actions,
        ],

        // Owner only, and empty today — there is no contact file in this system. Rendered
        // as a named section saying so rather than omitted, so the gap is visible to the
        // person it belongs to and invisible to everyone else.
        if (view.maySeeContactFile) ...[
          const ProfileDivider(),
          ProfileSectionHeading(text: l10n.contactInfoTitle),
          ProfileNote(text: l10n.contactInfoUnavailable),
        ],

        if (view.maySeeChildren) ...[
          const ProfileDivider(),
          ProfileSectionHeading(text: l10n.childrenTitle),
          if (view.children.isEmpty)
            ProfileNote(text: l10n.childrenEmpty)
          else
            for (final child in view.children) ChildTile(child: child),
        ],

        // PD-10: the child's progress, for the family and the child's teacher.
        // The server decides who may read it.
        if (view.isGroup && view.learner != null && view.learner!.id.isNotEmpty) ...[
          const ProfileDivider(),
          ChildProgressCard(learnerId: view.learner!.id),
          // PD-29: the child's Materials -- library, practice this week, memorization map.
          ChildMaterialsEntry(learnerId: view.learner!.id, childName: view.learner!.displayName),
        ],

        if (view.isGroup) ...[
          const ProfileDivider(),
          ProfileSectionHeading(text: l10n.groupMembersTitle),
          // PD-36: asked in, not (yet) members -- first, highlighted, with who asked and when.
          for (final person in view.summoned) SummonedTile(person: person),
          // Search the roster by name once it is long enough to need it. Rows are the same rows:
          // the same message button, report and block, filtered only by what the viewer typed.
          GroupMembersSearch(
            members: view.members,
            itemBuilder: (member) => MemberTile(
              member: member,
              // ONE place decides whether to offer this, and it decides from the
              // role pair only. `CommunicationPolicy` returns false for
              // teacher↔parent in both directions — since PD-7 because the
              // product forbids it (BR-1); under PD-6 because a role pair cannot
              // express "authorized". Either way: no affordance.
              onMessage: _mayOffer(ref, member)
                  ? () => _openDirect(context, ref, member)
                  : null,
              isOpening: ref
                  .watch(openDirectControllerProvider)
                  .isOpening(member.id),
              onReport: _mayReport(ref, member)
                  ? () => showReportSheet(
                        context,
                        target: PersonReportTarget(kind: reportActorKind(member)!, id: member.id),
                      )
                  : null,
              // PD-57 (WP-2B): Block beside Report; the button hides itself where not offered.
              withBlock: true,
            ),
          ),
          if (view.requiresApproval)
            ProfileNote(text: l10n.groupApprovalNotice),
        ],
      ],
    );
  }

  /// PD-57: Report is offered for another person this client knows the kind of, in a build
  /// that reaches the report route. Whether the report is accepted is the server's answer.
  bool _mayReport(WidgetRef ref, ProfilePerson member) =>
      ref.watch(moderationRepositoryProvider).isAvailable &&
      mayReportPerson(person: member, viewerId: ref.watch(principalIdProvider));

  /// Whether this client may *offer* a direct channel to [member].
  ///
  /// Two sources, and the offer needs only one of them to say yes:
  ///
  /// * `member.canOpenDirect` — the server's advisory, computed by the same
  ///   `AuthorizationService.canOpenDirect` the request will run. Since PD-7 it
  ///   is false for every teacher↔parent pair; under PD-6 it was the only thing
  ///   that could authorize one.
  /// * `allowsDirectContactFromGroupMember` — the role rule, kept so a server
  ///   that does not send the field yet still offers the channels that ARE
  ///   decidable from roles (today: a member whose role is `admin`).
  ///
  /// Being in a group together still grants no 1:1 channel: neither source says
  /// yes merely because two people share a roster, so membership does not become
  /// a directory (§25). There is no "is this me" check because the server refuses
  /// a self-pair and the role rule refuses a viewer's own role.
  ///
  /// None of this is permission. Permission is the server's, on the request — an
  /// offer shown in error becomes a refusal the user sees, never an unauthorized
  /// conversation.
  bool _mayOffer(WidgetRef ref, ProfilePerson member) {
    final viewer = ref.watch(currentRoleProvider);
    final role = member.role;
    if (viewer == null || role == null || member.id.isEmpty) return false;

    return member.canOpenDirect ||
        CommunicationPolicy.allowsDirectContactFromGroupMember(viewer, role);
  }

  /// Open the channel, then go to it.
  ///
  /// Navigation happens only on success. A refusal or a dropped connection shows
  /// what happened and stays put — pushing a chat screen for a conversation that
  /// was never created is the one failure mode worth writing code to avoid.
  Future<void> _openDirect(
    BuildContext context,
    WidgetRef ref,
    ProfilePerson member,
  ) async {
    // Read off the context BEFORE the await: using a BuildContext across an
    // async gap is how a disposed widget becomes a crash. The router is the one
    // exception and is read after, behind a mounted check — acquiring it up
    // front would make this method require a router even on the paths that
    // never navigate.
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);

    final conversation =
        await ref.read(openDirectControllerProvider.notifier).open(member.id);

    if (conversation != null) {
      // The list holds a conversation that did not exist a moment ago, and the
      // badge and ordering are computed from it. Refreshing is not cosmetic: the
      // new channel would otherwise be missing from Chats until the next load.
      ref.invalidate(conversationsControllerProvider);
      // A cached or errored copy of this id (from an earlier look at the contact) must not be what the
      // chat opens with: the chat reads its conversation afresh, so it renders its composer.
      ref.invalidate(conversationRouteProvider(conversation.id));
      ref.invalidate(conversationProfileProvider(conversation.id));
      if (context.mounted) {
        unawaited(GoRouter.of(context).push(Routes.conversation(conversation.id)));
      }
      return;
    }

    final failure = ref.read(openDirectControllerProvider).failure;
    if (failure == null) return; // A duplicate tap, already in flight.

    final message = ErrorPresenter.present(failure, l10n);
    messenger.showSnackBar(
      SnackBar(content: Text(message.body ?? message.title)),
    );
    ref.read(openDirectControllerProvider.notifier).acknowledge();
  }
}

/// Large avatar, name, and one quiet line of role or context.
class ProfileHeader extends StatelessWidget {
  const ProfileHeader({super.key, required this.view, this.avatarUrl});

  final ProfileView view;

  /// Overrides the subject's photo link (own account: the fresh one).
  final String? avatarUrl;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);

    final subtitle = switch (view) {
      ProfileView(isGroup: true, learner: final learner?) =>
        '${l10n.groupLearnerLabel} · ${learner.displayName}',
      ProfileView(handledByLabel: final handled?) => l10n.handledBy(handled),
      ProfileView(subject: ProfilePerson(role: final role?)) =>
        roleLabel(role, l10n),
      _ => null,
    };

    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: Spacing.spacing5,
        vertical: Spacing.spacing7,
      ),
      child: Column(
        children: [
          JawwidAvatar(
            displayName: view.subject.displayName,
            imageUrl: avatarUrl ?? view.subject.avatarUrl,
            size: Sizes.avatarXl,
          ),
          const SizedBox(height: Spacing.spacing5),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Flexible(
                child: ContentText(
                  view.subject.displayName,
                  textAlign: TextAlign.center,
                  style: theme.textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              if (view.subject.verified) ...[
                const SizedBox(width: Spacing.spacing2),
                const VerifiedBadge(size: 18),
              ],
            ],
          ),
          // PD-32: a trial group says so under its name.
          if (view.isTrialGroup) ...[
            const SizedBox(height: Spacing.spacing2),
            const TrialBadge(),
          ],
          if (subtitle != null) ...[
            const SizedBox(height: Spacing.spacing2),
            ContentText(
              subtitle,
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium
                  ?.copyWith(color: tokens.colorTextSecondary),
            ),
          ],
        ],
      ),
    );
  }
}

/// A group member: name, role, avatar — and, where the pairing permits one, a way
/// to message them.
///
/// **The action is absent, never disabled.** A greyed-out button tells a teacher
/// that a channel to this parent exists and is being withheld; nothing tells them
/// anything. [onMessage] null means no affordance at all, and the caller decides
/// that from `CommunicationPolicy` — which answers "may this client offer it",
/// not "is it allowed". The server decides allowed, per action.
/// PD-36: someone asked to step in who is not a member yet -- "Mentioned -- waiting".
class SummonedTile extends StatelessWidget {
  const SummonedTile({super.key, required this.person});

  final SummonedPerson person;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final role = switch (person.staffRole) {
      'super_admin' => l10n.roleSuperAdmin,
      'manager' => l10n.mentionStaffManager,
      'admin' => l10n.mentionStaffSupervisor,
      'coverage' => l10n.mentionStaffCoverage,
      _ => '',
    };
    final when = MaterialLocalizations.of(context).formatMediumDate(person.at.toLocal());
    final note = [
      l10n.mentionWaiting,
      l10n.mentionAskedBy(person.mentionedByName ?? l10n.mentionSomeoneHere, when),
    ].join(' · ');

    return Container(
      margin: const EdgeInsets.symmetric(horizontal: Spacing.spacing3, vertical: Spacing.spacing1),
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3, vertical: Spacing.spacing3),
      decoration: BoxDecoration(
        color: tokens.colorAccentSubtle,
        borderRadius: const BorderRadius.all(Radii.radiusMd),
        border: BorderDirectional(start: BorderSide(color: tokens.colorAccent, width: 3)),
      ),
      child: Semantics(
        label: '${person.displayName}. $role. $note',
        child: ExcludeSemantics(
          child: Row(
            children: [
              JawwidAvatar(displayName: person.displayName, size: Sizes.avatarMd),
              const SizedBox(width: Spacing.spacing4),
              Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ContentText(
                      person.displayName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleSmall,
                    ),
                    if (role.isNotEmpty)
                      Text(role, style: theme.textTheme.labelSmall?.copyWith(color: tokens.colorTextSecondary)),
                    Text(note, style: theme.textTheme.labelSmall?.copyWith(color: tokens.colorAccentStrong)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class MemberTile extends StatelessWidget {
  const MemberTile({
    super.key,
    required this.member,
    this.onMessage,
    this.onReport,
    this.isOpening = false,
    this.withBlock = false,
  });

  final ProfilePerson member;

  /// PD-57 (WP-2B): offer Block / Unblock on this row (the button decides whether it may).
  final bool withBlock;

  /// PD-57: null when this person cannot be reported from here (yourself, an unknown kind).
  final VoidCallback? onReport;

  /// Null when this client cannot establish that the pairing is offerable.
  final VoidCallback? onMessage;

  /// True only for the row whose channel is being opened, so one round trip does
  /// not put a spinner on every member.
  final bool isOpening;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);

    // Over HTTP the member payload carries no display name (gap O3). Falling back to the
    // actor id would put an internal identifier on a family surface, so the fallback is a
    // neutral role word instead.
    final name =
        member.hasResolvedName ? member.displayName : l10n.groupMemberUnresolved;
    final role = member.role;

    // The name and role are ONE announcement, so a screen reader says
    // "Umm Yusuf. Parent" rather than reading two fragments. The action is
    // deliberately outside that: it is a separate, focusable control and must
    // keep its own label, which `ExcludeSemantics` would otherwise swallow.
    final identity = Semantics(
      label: role == null ? name : '$name. ${roleLabel(role, l10n)}',
      child: ExcludeSemantics(
        child: Row(
          children: [
            JawwidAvatar(
              displayName: name,
              imageUrl: member.avatarUrl,
              size: Sizes.avatarMd,
            ),
            const SizedBox(width: Spacing.spacing4),
            Expanded(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: ContentText(
                          name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.titleSmall,
                        ),
                      ),
                      if (member.verified) ...[
                        const SizedBox(width: Spacing.spacing1),
                        const VerifiedBadge(),
                      ],
                    ],
                  ),
                  if (role != null)
                    Text(
                      roleLabel(role, l10n),
                      style: theme.textTheme.labelSmall
                          ?.copyWith(color: tokens.colorTextSecondary),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );

    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: Spacing.spacing5,
        vertical: Spacing.spacing3,
      ),
      child: Row(
        children: [
          // Tapping the person opens their private chat when one may be offered, the same as the
          // chat icon: a row that only shows data and does nothing reads as "no way to write".
          Expanded(
            child: (onMessage != null && !isOpening)
                ? InkWell(onTap: onMessage, child: identity)
                : identity,
          ),
          if (onReport != null)
            IconButton(
              key: ValueKey('member-report-${member.id}'),
              onPressed: onReport,
              icon: const Icon(Icons.flag_outlined),
              tooltip: '${l10n.reportMemberAction}: $name',
            ),
          if (withBlock) MemberBlockButton(member: member, name: name),
          // No call action here: calling arrives with the call UI, and an
          // affordance with no screen behind it is worse than none.
          if (isOpening)
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: Spacing.spacing4),
              child: SizedBox(
                width: Spacing.spacing6,
                height: Spacing.spacing6,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
            )
          else if (onMessage != null)
            IconButton(
              onPressed: onMessage,
              icon: const Icon(Icons.chat_bubble_outline),
              // Who, not just what: a bare "Message" gives a screen-reader user
              // no way to tell which row's button has focus.
              tooltip: '${l10n.memberMessageAction}: $name',
            ),
        ],
      ),
    );
  }
}

String roleLabel(ParticipantRole role, L10n l10n) => switch (role) {
      ParticipantRole.parent => l10n.groupMemberRoleParent,
      ParticipantRole.teacher => l10n.groupMemberRoleTeacher,
      ParticipantRole.admin => l10n.groupMemberRoleAdmin,
      ParticipantRole.system || ParticipantRole.unknown => '',
    };

class _Error extends StatelessWidget {
  const _Error({required this.error, required this.onRetry});

  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final message = ErrorPresenter.present(asAppError(error), l10n);

    return JawwidErrorView(
      title: message.title,
      body: message.body,
      retryLabel: message.canRetry ? l10n.retryAction : null,
      onRetry: message.canRetry ? onRetry : null,
    );
  }
}


/// Mute, and the way in to what has been shared here.
///
/// Three things the brief asks Conversation Info to carry (§28): mute, search
/// and media. Two of them are here. **Search is absent rather than disabled**
/// because there is no message-search endpoint on this API — offering a search
/// box that finds nothing would be worse than not offering one, and a greyed-out
/// row is an invitation to keep tapping it.
class ConversationActions extends ConsumerWidget {
  const ConversationActions({super.key, required this.conversationId});

  final String conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final sections = ref.watch(conversationsControllerProvider).value;

    final conversation = sections
        ?.expand((section) => section.conversations)
        .firstWhereOrNull((c) => c.id == conversationId);

    return Column(
      children: [
        // Only once the list has loaded. A toggle rendered before its own state
        // is known shows "Mute" on an already-muted conversation, and the user
        // taps it to unmute and mutes it instead.
        if (conversation != null)
          SwitchListTile(
            secondary: Icon(
              conversation.isMuted
                  ? Icons.notifications_off_outlined
                  : Icons.notifications_active_outlined,
            ),
            title: Text(l10n.notificationsMuted),
            // Muting silences notifications and nothing else (§5). Saying so
            // here is what stops a parent muting a conversation and then
            // believing they stopped receiving their child's messages.
            subtitle: Text(l10n.notificationsMutedExplainer),
            value: conversation.isMuted,
            onChanged: (muted) => _setMuted(context, ref, muted: muted),
          ),
        ListTile(
          leading: const Icon(Icons.photo_library_outlined),
          title: Text(l10n.mediaAndFilesTitle),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => context.push(Routes.conversationMedia(conversationId)),
        ),
      ],
    );
  }

  Future<void> _setMuted(
    BuildContext context,
    WidgetRef ref, {
    required bool muted,
  }) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);

    try {
      await ref
          .read(conversationsControllerProvider.notifier)
          .setMuted(conversationId, muted);
    } on AppError catch (error) {
      // The controller rolls the switch back on failure, so without this the
      // toggle would flip and flip back on its own.
      final message = ErrorPresenter.present(error, l10n);
      messenger.showSnackBar(SnackBar(content: Text(message.title)));
    }
  }
}

/// PD-57: "Report this person" on a one-to-one profile. Absent for yourself, for a person
/// whose kind is unknown, and in a build without the report route.
class ReportPersonTile extends ConsumerWidget {
  const ReportPersonTile({super.key, required this.person});

  final ProfilePerson person;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(moderationRepositoryProvider).isAvailable) return const SizedBox.shrink();
    if (!mayReportPerson(person: person, viewerId: ref.watch(principalIdProvider))) {
      return const SizedBox.shrink();
    }
    return ListTile(
      key: const ValueKey('profile-report-person'),
      leading: const Icon(Icons.flag_outlined),
      title: Text(L10n.of(context).reportPersonAction),
      onTap: () => showReportSheet(
        context,
        target: PersonReportTarget(kind: reportActorKind(person)!, id: person.id),
      ),
    );
  }
}

/// PD-57: "Report this person" on a one-to-one profile, for the conversation's other person
/// ([directCounterpartProvider]) -- their actor id and kind, never the conversation's id.
/// Absent while that person is unknown, when they cannot be established (a group, the
/// academy's official conversation, an unclear member list), and in a build without the
/// report route.
class ConversationReportTile extends ConsumerWidget {
  const ConversationReportTile({super.key, required this.conversationId});

  final String conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(moderationRepositoryProvider).isAvailable) return const SizedBox.shrink();
    final person = ref.watch(directCounterpartProvider(conversationId)).value;
    if (person == null) return const SizedBox.shrink();
    return ReportPersonTile(person: person);
  }
}
