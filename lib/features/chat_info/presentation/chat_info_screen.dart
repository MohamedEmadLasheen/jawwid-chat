import 'dart:async';

import 'package:collection/collection.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../../app/router.dart';
import '../../../core/errors/app_error.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/management_kind.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../profile/presentation/profile_screen.dart' show ConversationProfileScreen;
import '../../sales_payments/data/family_money_repository.dart';
import '../application/chat_info_providers.dart';
import '../data/chat_info_repository.dart';
import '../domain/chat_info_models.dart';
import 'family_tab.dart';
import 'group_times_sheet.dart';
import 'info_common.dart';
import 'lesson_panel_section.dart';
import 'teacher_supervisor_sheets.dart';

/// Chat information for a management account (checklist 3.6), mirrored from the Admin Web's `ConversationInfo`.
///
/// Two tabs where the server offers the family's money: the Family tab (money, children, parent) leads, then the
/// conversation itself (the gallery, members with their roles, mute / pin / archive, each child's package and
/// lessons, the lesson times, the teacher and the supervisor). Where the server refuses the family there is no
/// Family tab at all. Every button follows a server answer: `canRecord`, the panel's `canAct` and per-lesson
/// `acts`, and the account's own server facts (`GET /me`, `GET /lessons/access`); each write is decided again by
/// the server and its refusal is shown.
class ChatInfoScreen extends ConsumerStatefulWidget {
  const ChatInfoScreen({super.key, required this.conversationId});

  final String conversationId;

  @override
  ConsumerState<ChatInfoScreen> createState() => _ChatInfoScreenState();
}

enum _InfoTab { family, conversation }

class _ChatInfoScreenState extends ConsumerState<ChatInfoScreen> {
  _InfoTab? _chosen;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final conversation = ref.watch(infoConversationProvider(widget.conversationId));
    return Scaffold(
      appBar: AppBar(title: Text(conversation.value?.isLessonGroup == true ? l10n.groupInfoTitle : l10n.profileTitle)),
      body: switch (conversation) {
        AsyncLoading() => const JawwidLoadingView(),
        AsyncError(:final error) => JawwidErrorView(
            title: refusalText(error, l10n),
            retryLabel: l10n.retryAction,
            onRetry: () => ref.invalidate(infoConversationProvider(widget.conversationId)),
          ),
        AsyncData(:final value) => _body(context, value),
      },
    );
  }

  Widget _body(BuildContext context, InfoConversation c) {
    final l10n = L10n.of(context);
    final familyId = c.familyId;
    // The money is the server's answer or it is not shown: a refusal, or no answer yet, leaves no Family tab.
    final money = familyId == null ? null : ref.watch(infoFamilyMoneyProvider(familyId));
    final FamilyMoney? offered = money?.value;
    final hasFamily = offered != null && (offered.totals.isNotEmpty || offered.canRecord || offered.planMonths != null || offered.last != null);
    final tab = hasFamily ? _chosen ?? _InfoTab.family : _InfoTab.conversation;
    return Column(
      children: [
        if (hasFamily)
          Padding(
            padding: const EdgeInsets.all(Spacing.spacing3),
            child: SegmentedButton<_InfoTab>(
              key: const ValueKey('ci-tabs'),
              segments: [
                ButtonSegment(value: _InfoTab.family, label: Text(l10n.ciTabFamily)),
                ButtonSegment(value: _InfoTab.conversation, label: Text(l10n.ciTabConversation)),
              ],
              selected: {tab},
              onSelectionChanged: (s) => setState(() => _chosen = s.first),
            ),
          ),
        Expanded(
          child: tab == _InfoTab.family
              ? FamilyTab(conversation: c, money: offered!, repository: ref.watch(familyMoneyRepositoryProvider))
              : _ConversationTab(conversation: c),
        ),
      ],
    );
  }
}

/// Who may change what, read from the account's own server facts (`GET /me`, `GET /lessons/access`). The server
/// decides each write again; these only decide which buttons are drawn.
class InfoAccess {
  const InfoAccess({required this.mayChangeTimes, required this.mayChangeTeacher, required this.mayChangeSupervisor});

  /// Any management account is offered the times sheet; the server decides (super admin, Operations and Sales
  /// managers in their department, Teachers manager and teachers' supervisors, supervisors for their own learners).
  final bool mayChangeTimes;

  /// Web rule: the super admin, the Teachers department, Operations.
  final bool mayChangeTeacher;

  /// Web rule: the super admin and the Operations manager.
  final bool mayChangeSupervisor;

  static InfoAccess of(WidgetRef ref) {
    final user = ref.watch(authControllerProvider).user;
    if (user == null) return const InfoAccess(mayChangeTimes: false, mayChangeTeacher: false, mayChangeSupervisor: false);
    final kind = user.managementKind;
    final superAdmin = user.staffRole == 'super_admin' || user.isSuperAdmin;
    return InfoAccess(
      mayChangeTimes: kind != null,
      mayChangeTeacher: superAdmin || user.access.lessonManager || user.access.operations,
      mayChangeSupervisor: kind == ManagementKind.superAdmin || kind == ManagementKind.operationsManager,
    );
  }
}

class _ConversationTab extends ConsumerStatefulWidget {
  const _ConversationTab({required this.conversation});

  final InfoConversation conversation;

  @override
  ConsumerState<_ConversationTab> createState() => _ConversationTabState();
}

class _ConversationTabState extends ConsumerState<_ConversationTab> {
  String? _notice;

  String _kindName(L10n l10n, String kind) => switch (kind) {
        'contact' => l10n.ciRoleParent,
        'teacher' => l10n.ciRoleTeacher,
        _ => l10n.ciRoleStaff,
      };

  Future<void> _toggle(Future<void> Function() run) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await run();
    } on AppError catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(refusalText(error, l10n))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.conversation;
    final l10n = L10n.of(context);
    final access = InfoAccess.of(ref);
    final repo = ref.watch(chatInfoRepositoryProvider);
    final controller = ref.read(conversationsControllerProvider.notifier);
    final listed = ref.watch(conversationsControllerProvider).value?.expand((s) => s.conversations).firstWhereOrNull((x) => x.id == c.id);
    final name = c.title ?? c.members.where((m) => m.actorKind == 'contact').map((m) => m.displayName).firstOrNull ?? '';
    final lesson = c.isLessonGroup;

    return ListView(
      key: const ValueKey('ci-conversation-tab'),
      padding: const EdgeInsets.only(bottom: Spacing.spacing6),
      children: [
        ListTile(
          key: const ValueKey('ci-media'),
          leading: const Icon(Icons.photo_library_outlined),
          title: Text(l10n.mediaAndFilesTitle),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => context.push(Routes.conversationMedia(c.id)),
        ),
        if (c.isLessonGroup)
          ListTile(
            key: const ValueKey('ci-more'),
            leading: const Icon(Icons.groups_outlined),
            title: Text(l10n.ciGroupDetails),
            subtitle: Text(l10n.ciGroupDetailsHint),
            trailing: const Icon(Icons.chevron_right),
            // The classic group page (photo, add a member, each child's card): pushed directly, never through the route that chose this screen.
            onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ConversationProfileScreen(conversationId: c.id))),
          ),
        InfoSection(
          title: l10n.ciMembers,
          children: [
            for (final m in c.members)
              ListTile(
                key: ValueKey('ci-member-${m.actorId}'),
                contentPadding: EdgeInsets.zero,
                leading: JawwidAvatar(displayName: m.displayName, imageUrl: m.avatarUrl, size: Sizes.avatarSm),
                title: Text(m.displayName),
                subtitle: Text([_kindName(l10n, m.actorKind), if (m.isGroupAdmin) l10n.staffGroupAdminBadge].join(' · ')),
                // A parent in the members list opens the family file, as on the web (owner decision 2027-01-02);
                // the server decides again who may read it and words its own refusal.
                onTap: m.actorKind == 'contact' ? () => context.push(Routes.parentFile(m.actorId), extra: m.displayName) : null,
              ),
          ],
        ),
        InfoSection(
          title: l10n.ciNotifications,
          children: [
            if (listed == null)
              InfoNote(l10n.ciListNotLoaded)
            else ...[
              SwitchListTile(
                key: const ValueKey('ci-mute'),
                contentPadding: EdgeInsets.zero,
                secondary: const Icon(Icons.notifications_off_outlined),
                title: Text(l10n.notificationsMuted),
                value: listed.isMuted,
                onChanged: (v) => _toggle(() => controller.setMuted(c.id, v)),
              ),
              ListTile(
                key: const ValueKey('ci-pin'),
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.push_pin_outlined),
                title: Text(listed.isPinned ? l10n.ciUnpin : l10n.ciPin),
                onTap: () => _toggle(() => controller.setPinned(c.id, !listed.isPinned)),
              ),
              ListTile(
                key: const ValueKey('ci-archive'),
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.archive_outlined),
                title: Text(listed.isArchived ? l10n.ciUnarchive : l10n.ciArchive),
                onTap: () => _toggle(() => controller.setArchived(c.id, !listed.isArchived)),
              ),
            ],
          ],
        ),
        if (_notice != null) Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: InfoNote(_notice!)),
        if (lesson) LessonPanelSection(conversationId: c.id),
        if (lesson && access.mayChangeTimes)
          InfoSection(
            title: l10n.ciTimesSection,
            trailing: TextButton.icon(
              key: const ValueKey('ci-change-times'),
              icon: const Icon(Icons.calendar_month_outlined),
              label: Text(l10n.ciTimesChange),
              onPressed: () async {
                final changed = await showInfoSheet<int>(context, (_) => GroupTimesSheet(conversationId: c.id, name: name, repository: repo));
                if (changed != null && mounted) {
                  setState(() => _notice = l10n.ciTimesDone);
                  ref.invalidate(infoLessonPanelProvider(c.id));
                }
              },
            ),
            children: const [],
          ),
        if (lesson && access.mayChangeTeacher)
          InfoSection(
            title: l10n.ciTeacherSection,
            trailing: TextButton.icon(
              key: const ValueKey('ci-change-teacher'),
              icon: const Icon(Icons.school_outlined),
              label: Text(l10n.ciChangeTeacher),
              onPressed: () async {
                final done = await showInfoSheet<bool>(context, (_) => ChangeTeacherSheet(conversationId: c.id, name: name, repository: repo));
                if (done == true && mounted) {
                  setState(() => _notice = l10n.ciTeacherDone);
                  ref.invalidate(infoLessonPanelProvider(c.id));
                  ref.invalidate(infoConversationProvider(c.id));
                }
              },
            ),
            children: const [],
          ),
        if (lesson && access.mayChangeSupervisor)
          InfoSection(
            title: l10n.ciSupervisorSection,
            trailing: TextButton.icon(
              key: const ValueKey('ci-change-supervisor'),
              icon: const Icon(Icons.swap_horiz),
              label: Text(l10n.ciChangeSupervisor),
              onPressed: () async {
                final said = await showInfoSheet<String>(
                  context,
                  (_) => ChangeSupervisorSheet(
                    conversationId: c.id,
                    name: name,
                    currentId: c.supervisorId,
                    currentName: c.supervisorName,
                    repository: repo,
                  ),
                );
                if (said != null && mounted) {
                  setState(() => _notice = said);
                  ref.invalidate(infoConversationProvider(c.id));
                  unawaited(controller.refresh());
                }
              },
            ),
            children: [Text(c.supervisorName ?? '—', key: const ValueKey('ci-supervisor-name'))],
          ),
      ],
    );
  }
}
