import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../new_chat/presentation/new_chat_sheet.dart';
import '../../../app/providers.dart';
import '../../../app/router.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/models/message.dart';
import '../../../shared/models/user_role.dart';
import '../../../shared/utils/app_clock.dart';
import '../../../shared/utils/relative_time.dart';
import '../../../shared/utils/search_fold.dart';
import '../../../shared/utils/text_direction.dart';
import '../../management/application/role_tabs_flag.dart';
import '../../messages/application/chat_activity.dart';
import '../../messages/application/drafts_controller.dart';
import '../../messages/application/search_providers.dart';
import '../../messages/data/message_search_repository.dart';
import '../../messages/presentation/search_filter_bar.dart';
import '../../messages/presentation/starred_messages_screen.dart';
import '../../notifications/presentation/notification_center_screen.dart';
import '../../staff_groups/application/staff_groups_providers.dart';
import '../../stories/application/stories_controller.dart';
import '../../stories/presentation/stories_rail.dart';
import '../application/chat_archive_controller.dart';
import '../application/conversations_controller.dart';
import '../application/management_chat_providers.dart';
import '../application/open_direct_controller.dart';
import '../application/people_search_provider.dart';
import '../data/people_search_repository.dart';
import '../domain/chat_feed.dart';
import '../domain/conversation_list.dart';
import '../domain/management_feed.dart';
import 'chat_archive_screen.dart' show ArchiveTabsBody;
import 'chat_filter_bar.dart';
import 'chat_search_field.dart';
import 'conversation_tile.dart';
import 'handover_sheet.dart';
import 'management_chat_widgets.dart';

/// Chats — the whole signed-in product, in one place.
///
/// This replaces what used to be three competing destinations (Home, Jawwid, Groups). A
/// parent asking "where is my child's group?" now has one answer instead of three
/// plausible ones, and the answer is the screen they are already on.
///
/// The hierarchy, top to bottom, is the one people arrive already knowing:
/// header → search → stories → filters → conversations.
///
/// Loading, empty, and error states are all handled — §55 requires that no path here
/// renders a blank screen.
class ChatsScreen extends ConsumerStatefulWidget {
  const ChatsScreen({
    super.key,
    this.onOpenConversation,
    this.onOpenStory,
    this.onOpenMessage,
    this.initialFilter = ChatFilter.all,
    this.management,
    this.initialView = MgmtView.all,
    this.initialSupervisor,
  });

  /// Whether this is the MANAGEMENT list (supervisor tabs, the full filter set, labels, the server archive, handover and
  /// the banners). Null: on for a management account while the role-tabs flag ([kRoleTabs]) is on, off for everyone else,
  /// so a parent's and a teacher's list is exactly what it was. A test may force it.
  final bool? management;

  /// The management view the screen opens on (tests).
  final MgmtView initialView;

  /// The supervisor tab the management list opens on (a link from the home); ignored when the viewer has no such tab.
  final String? initialSupervisor;

  /// Overridable so widget tests can observe navigation without a router.
  final void Function(String conversationId)? onOpenConversation;

  /// Same, for a tap on the stories rail.
  final void Function(String storyId)? onOpenStory;

  /// Same, for a message search hit: open its chat at that message.
  final void Function(String conversationId, String messageId)? onOpenMessage;

  /// Which chip the screen opens on. Always [ChatFilter.all] in the app — the parameter
  /// exists so a test can assert what a given filter shows without driving a tap through
  /// a localised chip label.
  final ChatFilter initialFilter;

  @override
  ConsumerState<ChatsScreen> createState() => _ChatsScreenState();
}

class _ChatsScreenState extends ConsumerState<ChatsScreen> {
  final _searchController = TextEditingController();
  late ChatFilter _filter = widget.initialFilter;
  String _query = '';
  // Message filters (photos, files, voice, links, one day) for the search across chats.
  SearchKind? _kind;
  DateTime? _day;
  bool _showFilters = false;

  // Management list only.
  late MgmtView _view = widget.initialView;
  bool _starredOpen = false;
  late String? _supervisor = widget.initialSupervisor;
  String? _labelId;
  bool _archivedLoaded = false;

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  void _open(String conversationId) {
    final handler = widget.onOpenConversation;
    if (handler != null) {
      handler(conversationId);
      return;
    }
    context.push(Routes.conversation(conversationId));
  }

  void _openAt(String conversationId, String messageId) {
    final handler = widget.onOpenMessage;
    if (handler != null) {
      handler(conversationId, messageId);
      return;
    }
    context.push(Routes.conversationAt(conversationId, messageId));
  }

  void _openStory(String storyId) {
    final handler = widget.onOpenStory;
    if (handler != null) {
      handler(storyId);
      return;
    }
    // `push`, not `go`: the story sits on top of the chat list and closing it must return
    // the reader to exactly where they were, mid-scroll.
    context.push(Routes.story(storyId));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final state = ref.watch(conversationsControllerProvider);
    // The chats holding an unsent draft rise (just below the pinned ones), the draft written last on top.
    final drafts = ref.watch(draftPreviewsProvider);
    final role = ref.watch(currentRoleProvider);
    if (widget.management ?? (kRoleTabs && role == UserRole.sales))
      return _buildManagement(context, state, drafts);

    final sections = state.value ?? const <ConversationSection>[];
    // PD-32: Starred lives here now, for every role, behind the Settings row's old gate.
    final starredAvailable = ref.watch(messageMarksRepositoryProvider).isAvailable;
    final isStaff = role == UserRole.sales;
    final heldChats = isStaff ? ChatFeed.count(sections: sections, filter: ChatFilter.held) : 0;
    final filter = (_filter == ChatFilter.starred && !starredAvailable) || (_filter == ChatFilter.held && !isStaff)
        ? ChatFilter.all
        : _filter;
    final unreadChats =
        ChatFeed.count(sections: sections, filter: ChatFilter.unread);

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.tabChats),
        titleTextStyle: Theme.of(context).textTheme.titleLarge?.copyWith(
              fontWeight: FontWeight.w700,
            ),
        // PD-34: the Notification Center, with the unread count.
        actions: const [_ArchiveButton(), _NewStaffGroupButton(), NewChatButton(), NotificationBell(), _OverflowMenu()],
      ),
      body: Column(
        children: [
          // Search and the filter chips stay put while the list scrolls. On a phone the
          // alternative — letting them scroll away — means the one control people reach
          // for when a list is long is missing exactly when the list is long.
          ColoredBox(
            color: tokens.colorSurfaceDefault,
            child: Column(
              children: [
                ChatSearchField(
                  controller: _searchController,
                  onChanged: (value) => setState(() => _query = value),
                  onClear: () {
                    _searchController.clear();
                    setState(() => _query = '');
                    FocusScope.of(context).unfocus();
                  },
                  onFilters: ref.watch(messageSearchRepositoryProvider).isAvailable
                      ? () => setState(() {
                            _showFilters = !_showFilters;
                            if (!_showFilters) {
                              _kind = null;
                              _day = null;
                            }
                          })
                      : null,
                  filtersActive: _showFilters || _kind != null || _day != null,
                ),
                if (_showFilters || _kind != null || _day != null)
                  SearchFilterBar(
                    kind: _kind,
                    day: _day,
                    onKind: (kind) => setState(() => _kind = kind),
                    onPickDate: () async {
                      final day = await pickSearchDay(context, initial: _day);
                      if (day != null && mounted) setState(() => _day = day);
                    },
                    onClearDate: () => setState(() => _day = null),
                  ),
                ChatFilterBar(
                  selected: filter,
                  unreadCount: unreadChats,
                  showStarred: starredAvailable,
                  // PD-80: staff only, while something is held (or while this chip is open).
                  showHeld: isStaff && (heldChats > 0 || filter == ChatFilter.held),
                  heldCount: heldChats,
                  onSelected: (filter) => setState(() => _filter = filter),
                ),
                const SizedBox(height: Spacing.spacing2),
              ],
            ),
          ),
          Divider(height: 1, color: tokens.colorBorderSubtle),
          Expanded(
            // PD-32: the Starred chip shows the starred messages in place of the feed.
            child: filter == ChatFilter.starred
                ? StarredMessagesList(onOpen: _open)
                : switch (state) {
              AsyncLoading() => JawwidLoadingView(label: l10n.tabChats),
              AsyncError(:final error) => _ErrorState(error: error),
              AsyncData(:final value) => _Feed(
                  conversations: ChatFeed.build(
                    sections: value,
                    filter: filter,
                    query: _query,
                    draftsWrittenAt: {for (final e in drafts.entries) e.key: e.value.writtenAt},
                  ),
                  messageKind: _kind,
                  messageDay: _day,
                  all: [for (final section in value) ...section.conversations],
                  filter: filter,
                  query: _query,
                  role: role,
                  onOpen: _open,
                  onOpenMessage: _openAt,
                  onOpenStory: _openStory,
                ),
            },
          ),
        ],
      ),
    );
  }

  /// The management list: the same feed, drawn the way the web draws it for staff (`ConversationList.tsx`).
  Widget _buildManagement(
    BuildContext context,
    AsyncValue<List<ConversationSection>> state,
    Map<String, DraftPreview> drafts,
  ) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final viewerId = ref.watch(principalIdProvider);
    final tabs =
        ref.watch(supervisorTabsProvider).value ?? const <SupervisorTab>[];
    final canHandOver =
        (ref.watch(handoverCandidatesProvider).value?.primaries ?? const [])
            .isNotEmpty;
    final starredAvailable = ref
        .watch(messageMarksRepositoryProvider)
        .isAvailable;

    // Every chat the viewer has, archived by her included: the filters decide what shows (the archive of her own is a view).
    if (!_archivedLoaded) {
      _archivedLoaded = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted)
          ref
              .read(conversationsControllerProvider.notifier)
              .setIncludeArchived(true);
      });
    }
    final all = [
      for (final section in state.value ?? const <ConversationSection>[])
        ...section.conversations,
    ];
    final activeSupervisor =
        _supervisor != null && tabs.any((t) => t.id == _supervisor)
        ? _supervisor
        : null;
    final feed = ManagementFeed.build(
      conversations: all,
      viewerId: viewerId,
      view: _view,
      activeSupervisor: activeSupervisor,
      labelId: _labelId,
      query: _query,
      draftsWrittenAt: {
        for (final e in drafts.entries) e.key: e.value.writtenAt,
      },
    );
    final activeLabel =
        _labelId != null && feed.usedLabels.any((l) => l.id == _labelId)
        ? _labelId
        : null;

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.tabChats),
        titleTextStyle: Theme.of(context).textTheme.titleLarge
            ?.copyWith(fontWeight: FontWeight.w700),
        actions: [
          if (canHandOver)
            IconButton(
              key: const ValueKey('open-handover'),
              tooltip: l10n.handoverOpen,
              icon: const Icon(Icons.swap_horiz),
              onPressed: () => showHandoverSheet(context),
            ),
          const _NewStaffGroupButton(),
          const NotificationBell(),
        ],
      ),
      body: Column(
        children: [
          const ManagementBanners(),
          ColoredBox(
            color: tokens.colorSurfaceDefault,
            child: Column(
              children: [
                ChatSearchField(
                  controller: _searchController,
                  onChanged: (value) => setState(() => _query = value),
                  onClear: () {
                    _searchController.clear();
                    setState(() => _query = '');
                    FocusScope.of(context).unfocus();
                  },
                  onFilters:
                      ref.watch(messageSearchRepositoryProvider).isAvailable
                      ? () => setState(() {
                          _showFilters = !_showFilters;
                          if (!_showFilters) {
                            _kind = null;
                            _day = null;
                          }
                        })
                      : null,
                  filtersActive: _showFilters || _kind != null || _day != null,
                ),
                if (_showFilters || _kind != null || _day != null)
                  SearchFilterBar(
                    kind: _kind,
                    day: _day,
                    onKind: (kind) => setState(() => _kind = kind),
                    onPickDate: () async {
                      final day = await pickSearchDay(context, initial: _day);
                      if (day != null && mounted) setState(() => _day = day);
                    },
                    onClearDate: () => setState(() => _day = null),
                  ),
                SupervisorTabsBar(
                  tabs: tabs,
                  active: activeSupervisor,
                  unread: feed.supervisorUnread,
                  held: feed.supervisorHeld,
                  onSelect: (id) => setState(() {
                    _supervisor = id;
                    _labelId = null;
                  }),
                ),
                ManagementFilterBar(
                  selected: _view,
                  counts: feed.counts,
                  starredAvailable: starredAvailable,
                  starredSelected: _starredOpen,
                  onStarred: () => setState(() => _starredOpen = true),
                  onSelected: (view) => setState(() {
                    _view = view;
                    _starredOpen = false;
                  }),
                ),
                LabelFilterRow(
                  labels: feed.usedLabels,
                  active: activeLabel,
                  onSelect: (id) => setState(() => _labelId = id),
                ),
                const SizedBox(height: Spacing.spacing2),
              ],
            ),
          ),
          Divider(height: 1, color: tokens.colorBorderSubtle),
          Expanded(
            child: _starredOpen && starredAvailable
                ? StarredMessagesList(onOpen: _open)
                : _view == MgmtView.archive
                ? _ManagementArchive(query: _query, onOpen: _open)
                : switch (state) {
                    AsyncLoading() when all.isEmpty => JawwidLoadingView(
                      label: l10n.tabChats,
                    ),
                    AsyncError(:final error) when all.isEmpty => _ErrorState(
                      error: error,
                    ),
                    _ => _Feed(
                      conversations: feed.rows,
                      messageKind: _kind,
                      messageDay: _day,
                      all: all,
                      filter: ChatFilter.all,
                      query: _query,
                      role: UserRole.sales,
                      onOpen: _open,
                      onOpenMessage: _openAt,
                      onOpenStory: _openStory,
                      management: ManagementRowInfo(viewerId: viewerId),
                    ),
                  },
          ),
        ],
      ),
    );
  }
}

/// The server's archive as a view of the management list: its two tabs, the chats held back from the main list.
class _ManagementArchive extends ConsumerWidget {
  const _ManagementArchive({required this.query, required this.onOpen});

  final String query;
  final void Function(String conversationId) onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final state = ref.watch(chatArchiveControllerProvider);
    return switch (state) {
      AsyncLoading() => JawwidLoadingView(label: l10n.chatArchiveTitle),
      AsyncError(:final error) => _ErrorState(error: error),
      AsyncData(:final value) => ArchiveTabsBody(
        rows: value,
        onOpen: onOpen,
        query: query,
      ),
    };
  }
}

/// The scrolling half of the screen: stories, then conversations.
class _Feed extends ConsumerWidget {
  const _Feed({
    required this.conversations,
    required this.all,
    required this.onOpenMessage,
    required this.filter,
    required this.query,
    required this.role,
    required this.onOpen,
    required this.onOpenStory,
    this.messageKind,
    this.messageDay,
    this.management,
  });

  /// Management accounts only (see [ChatsScreen.management]): the extra facts on each row and the management actions.
  final ManagementRowInfo? management;

  /// A message filter in force (type and/or day): the feed shows only matching messages.
  final SearchKind? messageKind;
  final DateTime? messageDay;

  final List<Conversation> conversations;

  /// Every chat in the list, unfiltered: a message hit names the chat it is in.
  final List<Conversation> all;
  final void Function(String conversationId, String messageId) onOpenMessage;
  final ChatFilter filter;
  final String query;
  final UserRole? role;
  final void Function(String conversationId) onOpen;
  final void Function(String storyId) onOpenStory;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final now = AppClock.now();
    // PD-37: an unsent draft shows as "Draft: ..." on its chat's row.
    final drafts = ref.watch(draftPreviewsProvider);
    // The same box searches message text across every chat (owner decision
    // 2026-10-20) once there is a term worth sending.
    final term = query.trim();
    final filtered = messageKind != null || messageDay != null;
    final searchMessages =
        (filtered || isSearchable(term, min: searchAcrossMin)) && ref.watch(messageSearchRepositoryProvider).isAvailable;
    // With a message filter the chat rows step aside: the list is the matching messages.
    final conversations = filtered && searchMessages ? const <Conversation>[] : this.conversations;
    // People (teachers, parents, staff the viewer may chat with) matching the same term.
    final searchPeople = !filtered && isSearchable(term);
    final people = searchPeople ? (ref.watch(peopleSearchProvider(term)).value ?? const <PersonHit>[]) : const <PersonHit>[];

    return RefreshIndicator(
      // Both, together. The rail has no refresh control of its own precisely because this
      // one already exists, and a reader pulling the chat list plainly means "show me what
      // is new" rather than "show me what is new, except the stories".
      //
      // `Future.wait` rather than sequential awaits: one failing must not stop the other,
      // and the spinner should reflect the slower of the two, not their sum. Neither
      // refresh throws -- both capture their own error into provider state.
      onRefresh: () => Future.wait([
        ref.read(conversationsControllerProvider.notifier).refresh(),
        ref.read(storiesControllerProvider.notifier).refresh(),
      ]),
      child: CustomScrollView(
        // Always scrollable, so pull-to-refresh works on an empty list too.
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          // Part of the scrolling content rather than pinned above it: when stories exist
          // they should get out of the way as soon as someone starts reading their chats.
          // Renders nothing at all when there are none.
          SliverToBoxAdapter(
            child: StoriesRail(
              onOpenStory: (story) => onOpenStory(story.id),
            ),
          ),
          if (filtered && searchMessages)
            const SliverToBoxAdapter(child: SizedBox.shrink())
          else if (conversations.isEmpty && people.isNotEmpty)
            const SliverToBoxAdapter(child: SizedBox.shrink())
          else if (conversations.isEmpty && searchMessages)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.only(top: Spacing.spacing6),
                child: _EmptyState(
                  filter: filter,
                  query: query,
                  role: role,
                  management: management != null,
                ),
              ),
            )
          else if (conversations.isEmpty && people.isEmpty)
            SliverFillRemaining(
              hasScrollBody: false,
              // Biased towards the top rather than centred. Centring put the explanation
              // more than half a screen below the search field the user had just typed
              // into, which reads as a void rather than as an answer. `hasScrollBody`
              // stays false so the sliver still grows — and scrolls — if the copy wraps
              // at a large text size.
              //
              // The Column with a minimum main-axis size is load-bearing: JawwidEmptyView
              // wraps a Center, which fills whatever box it is handed, so aligning it to
              // the top on its own does nothing at all. Given unbounded height by the
              // Column, it shrinks to its content and the alignment takes effect.
              child: Align(
                alignment: Alignment.topCenter,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const SizedBox(height: Spacing.spacing9),
                    _EmptyState(
                      filter: filter,
                      query: query,
                      role: role,
                      management: management != null,
                    ),
                  ],
                ),
              ),
            )
          else
            SliverList.separated(
              itemCount: conversations.length,
              separatorBuilder: (context, index) => const _RowSeparator(),
              itemBuilder: (context, index) {
                final conversation = conversations[index];
                // Only THIS row rebuilds when someone starts or stops typing / recording in this chat.
                return Consumer(
                  builder: (context, ref, _) => ConversationTile(
                    conversation: conversation,
                    now: now,
                    draftPreview: drafts[conversation.id],
                    activity: summarizeActivity(
                      ref.watch(
                        chatActivityProvider.select(
                          (all) => all[conversation.id],
                        ),
                      ),
                    ),
                    management: management,
                    onTap: () => onOpen(conversation.id),
                    onLongPress: () => management != null
                        ? showManagementChatActions(context, ref, conversation)
                        : _showActions(context, ref, conversation),
                    // The web has no long-press: a visible menu button opens the same actions.
                    onMenu: kIsWeb || management != null
                        ? () => management != null
                              ? showManagementChatActions(
                                  context,
                                  ref,
                                  conversation,
                                )
                              : _showActions(context, ref, conversation)
                        : null,
                  ),
                );
              },
            ),
          if (people.isNotEmpty) _PeopleHits(people: people, query: term, onOpen: onOpen),
          if (searchMessages)
            _MessageHits(
              query: term,
              kind: messageKind,
              day: messageDay,
              conversations: all,
              now: now,
              onOpen: onOpenMessage,
            ),
          // Breathing room above the tab bar so the last row is never half-hidden
          // behind it, and the safe-area inset on a home-indicator phone.
          const SliverToBoxAdapter(child: SizedBox(height: Spacing.spacing5)),
        ],
      ),
    );
  }
}

/// People matching the search, under the chat rows. A tap opens the existing chat with them, or
/// starts one through the same open-direct call as the group screen's message button; whether the
/// pair may talk is the server's answer, and a refusal is shown, never hidden.
class _PeopleHits extends ConsumerWidget {
  const _PeopleHits({required this.people, required this.query, required this.onOpen});

  final List<PersonHit> people;
  final String query;
  final void Function(String conversationId) onOpen;

  Future<void> _open(BuildContext context, WidgetRef ref, PersonHit person) async {
    final existing = person.conversationId;
    if (existing != null) {
      onOpen(existing);
      return;
    }
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final conversation = await ref.read(openDirectControllerProvider.notifier).open(person.id);
    if (conversation != null) {
      ref.invalidate(conversationsControllerProvider);
      if (context.mounted) onOpen(conversation.id);
      return;
    }
    final failure = ref.read(openDirectControllerProvider).failure;
    if (failure == null) return; // a duplicate tap, already in flight
    final message = ErrorPresenter.present(failure, l10n);
    messenger.showSnackBar(SnackBar(content: Text(message.body ?? message.title)));
    ref.read(openDirectControllerProvider.notifier).acknowledge();
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final opening = ref.watch(openDirectControllerProvider);
    return SliverList.list(
      children: [
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing5, Spacing.spacing5, Spacing.spacing2),
          child: Text(
            l10n.searchPeopleSection,
            style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorTextSecondary),
          ),
        ),
        for (final person in people)
          ListTile(
            key: ValueKey('person-${person.id}'),
            leading: JawwidAvatar(displayName: person.displayName, size: Sizes.avatarSm),
            title: ContentText(
              person.displayName,
              highlight: query,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.titleSmall,
            ),
            subtitle: person.detail == null
                ? null
                : ContentText(
                    person.detail!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodyMedium?.copyWith(color: tokens.colorTextSecondary),
                  ),
            trailing: opening.isOpening(person.id)
                ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                : null,
            onTap: () => _open(context, ref, person),
          ),
      ],
    );
  }
}

/// Message matches across chats, under the chat rows, newest first. Only what
/// the server returned for this viewer; a tap opens the chat at the message.
class _MessageHits extends ConsumerWidget {
  const _MessageHits({
    required this.query,
    required this.conversations,
    required this.now,
    required this.onOpen,
    this.kind,
    this.day,
  });

  final String query;
  final SearchKind? kind;
  final DateTime? day;
  final List<Conversation> conversations;
  final DateTime now;
  final void Function(String conversationId, String messageId) onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final hits = ref.watch(messageSearchAllProvider((query: query, kind: kind, day: day)));
    final byId = {for (final c in conversations) c.id: c};

    final header = Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing5, Spacing.spacing5, Spacing.spacing2),
      child: Text(
        l10n.searchMessagesSection,
        style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorTextSecondary),
      ),
    );

    return switch (hits) {
      AsyncData(:final value) when value.isEmpty => SliverToBoxAdapter(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              header,
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
                child: Text(l10n.searchMessagesNone, style: theme.textTheme.bodyMedium?.copyWith(color: tokens.colorTextSecondary)),
              ),
            ],
          ),
        ),
      AsyncData(:final value) => SliverList.list(
          children: [
            header,
            for (final hit in value)
              ListTile(
                key: ValueKey('hit-${hit.message.id}'),
                leading: JawwidAvatar(
                  displayName: hit.message.authorName.isNotEmpty ? hit.message.authorName : (byId[hit.conversationId]?.title ?? '?'),
                  imageUrl: hit.message.authorAvatarUrl,
                  size: Sizes.avatarSm,
                ),
                title: Row(
                  children: [
                    Expanded(
                      child: ContentText(
                        byId[hit.conversationId]?.title ?? '',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.titleSmall,
                      ),
                    ),
                    Text(
                      RelativeTime.forListRow(
                        hit.message.createdAt,
                        now,
                        locale: Localizations.localeOf(context).toLanguageTag(),
                        todayLabel: l10n.todayLabel,
                        yesterdayLabel: l10n.yesterdayLabel,
                      ),
                      style: theme.textTheme.labelSmall?.copyWith(color: tokens.colorTextSecondary),
                    ),
                  ],
                ),
                subtitle: ContentText(
                  hit.message.body.trim().isEmpty
                      ? _kindLabel(l10n, hit.message.kind)
                      : snippetAround(hit.message.body, query),
                  highlight: query,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodyMedium?.copyWith(color: tokens.colorTextSecondary),
                ),
                onTap: hit.message.id == null ? null : () => onOpen(hit.conversationId, hit.message.id!),
              ),
          ],
        ),
      AsyncError() => const SliverToBoxAdapter(child: SizedBox.shrink()),
      _ => SliverToBoxAdapter(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [header, const LinearProgressIndicator(minHeight: 2)],
          ),
        ),
    };
  }
}

/// A hairline inset past the avatar, the way a chat list has always separated rows.
class _RowSeparator extends StatelessWidget {
  const _RowSeparator();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsetsDirectional.only(
        start: Spacing.spacing5 + Sizes.avatarLg + Spacing.spacing4,
      ),
      child: Divider(
        height: 1,
        color: JawwidTokens.of(context).colorBorderSubtle,
      ),
    );
  }
}

/// Long-press actions.
///
/// Every entry here calls a controller method that already existed and was, until now,
/// unreachable from the UI. Nothing new was invented: favourite is the per-user pin (§42),
/// and mute and archive are the preferences the backend contract already carries.
///
/// There is deliberately no "new chat", no "add member", and no "call" here. A parent or
/// teacher cannot create a conversation or change a group's membership — that is the
/// backend's (§24) — and offering the action would be a lie the user only discovers by
/// tapping it.
Future<void> _showActions(
  BuildContext context,
  WidgetRef ref,
  Conversation conversation,
) async {
  final l10n = L10n.of(context);
  final controller = ref.read(conversationsControllerProvider.notifier);
  final messenger = ScaffoldMessenger.of(context);

  await showModalBottomSheet<void>(
    context: context,
    // Presented on the root navigator, not the shell's. The shell's navigator lives inside
    // the Scaffold body, so a sheet from there is clipped to the body and the tab bar draws
    // over its last row — which is exactly what happened to "Archive".
    useRootNavigator: true,
    builder: (sheetContext) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: Spacing.spacing5,
              vertical: Spacing.spacing4,
            ),
            child: Semantics(
              header: true,
              child: ContentText(
                conversation.displayTitle(L10n.of(sheetContext).supervisionChatTitle, trialGroupLabel: L10n.of(sheetContext).trialGroupTitle),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(sheetContext).textTheme.titleSmall,
              ),
            ),
          ),
          const Divider(height: 1),
          // PD-91: for every chat the person can open, whatever their role.
          ListTile(
            key: const ValueKey('chat-action-mark-unread'),
            leading: Icon(
              conversation.hasUnread ? Icons.mark_chat_read_outlined : Icons.mark_chat_unread_outlined,
            ),
            title: Text(conversation.hasUnread ? l10n.markReadAction : l10n.markUnreadAction),
            onTap: () {
              Navigator.of(sheetContext).pop();
              _run(
                messenger,
                l10n,
                () => controller.setMarkedUnread(conversation.id, !conversation.hasUnread),
              );
            },
          ),
          ListTile(
            leading: Icon(
              conversation.isPinned ? Icons.star : Icons.star_outline,
            ),
            title: Text(
              conversation.isPinned
                  ? l10n.unfavoriteAction
                  : l10n.favoriteAction,
            ),
            onTap: () {
              Navigator.of(sheetContext).pop();
              _run(
                messenger,
                l10n,
                () => controller.setPinned(
                  conversation.id,
                  !conversation.isPinned,
                ),
              );
            },
          ),
          ListTile(
            leading: Icon(
              conversation.isMuted
                  ? Icons.notifications_active_outlined
                  : Icons.notifications_off_outlined,
            ),
            title: Text(
              conversation.isMuted ? l10n.unmuteAction : l10n.muteAction,
            ),
            onTap: () {
              Navigator.of(sheetContext).pop();
              _run(
                messenger,
                l10n,
                () => controller.setMuted(
                  conversation.id,
                  !conversation.isMuted,
                ),
              );
            },
          ),
          ListTile(
            leading: Icon(
              conversation.isArchived
                  ? Icons.unarchive_outlined
                  : Icons.archive_outlined,
            ),
            title: Text(
              conversation.isArchived
                  ? l10n.unarchiveAction
                  : l10n.archiveAction,
            ),
            onTap: () {
              Navigator.of(sheetContext).pop();
              _run(
                messenger,
                l10n,
                () => controller.setArchived(
                  conversation.id,
                  !conversation.isArchived,
                ),
              );
            },
          ),
        ],
      ),
    ),
  );
}

/// These preferences are applied optimistically and rolled back by the controller if the
/// backend refuses. When that happens the user must be told, or the row silently snapping
/// back reads as a bug.
Future<void> _run(
  ScaffoldMessengerState messenger,
  L10n l10n,
  Future<void> Function() action,
) async {
  try {
    await action();
  } on AppError catch (error) {
    final message = ErrorPresenter.present(error, l10n);
    messenger.showSnackBar(SnackBar(content: Text(message.title)));
  }
}

/// "الأرشيف": the staff archive, WhatsApp's "Archived". Staff only (the app's staff role is Sales, the super admin
/// included); the server refuses anyone else on its own.
class _ArchiveButton extends ConsumerWidget {
  const _ArchiveButton();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (ref.watch(currentRoleProvider) != UserRole.sales) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    return IconButton(
      key: const ValueKey('open-chat-archive'),
      tooltip: l10n.chatArchiveOpen,
      icon: const Icon(Icons.archive_outlined),
      onPressed: () => context.push(Routes.chatArchive),
    );
  }
}

/// "جروب جديد": shown only to staff, and only while the `staff_groups` flag is on for them.
class _NewStaffGroupButton extends ConsumerWidget {
  const _NewStaffGroupButton();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(canCreateStaffGroupProvider)) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    return IconButton(
      key: const ValueKey('new-staff-group'),
      tooltip: l10n.staffGroupNew,
      icon: const Icon(Icons.group_add_outlined),
      onPressed: () => context.push(Routes.newStaffGroup),
    );
  }
}

/// The archived toggle.
///
/// The only header action there is, because it is the only one backed by something real.
/// `setIncludeArchived` has existed on the controller since archiving was implemented and
/// had no way to be reached; a chat list you can archive into but not out of is a hole.
class _OverflowMenu extends ConsumerWidget {
  const _OverflowMenu();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    // Watched so the label flips as soon as the reload lands.
    ref.watch(conversationsControllerProvider);
    final controller = ref.read(conversationsControllerProvider.notifier);
    final showing = controller.includeArchived;

    return PopupMenuButton<void>(
      icon: const Icon(Icons.more_vert),
      tooltip: l10n.conversationActionsTitle,
      position: PopupMenuPosition.under,
      itemBuilder: (context) => [
        PopupMenuItem<void>(
          onTap: () => controller.setIncludeArchived(!showing),
          child: Row(
            children: [
              Icon(showing ? Icons.visibility_off_outlined : Icons.archive_outlined),
              const SizedBox(width: Spacing.spacing4),
              Text(showing ? l10n.archivedHide : l10n.archivedShow),
            ],
          ),
        ),
      ],
    );
  }
}

/// Empty states, one per reason the list can be empty.
///
/// A single "No conversations yet" for all four filters is the version of this screen that
/// makes people think the app is broken: someone on the Unread chip with everything read
/// has not lost their chats.
class _EmptyState extends StatelessWidget {
  const _EmptyState({
    required this.filter,
    required this.query,
    required this.role,
    this.management = false,
  });

  final ChatFilter filter;
  final String query;
  final UserRole? role;

  /// The management list: one plain sentence for every view that holds nothing.
  final bool management;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);

    if (query.trim().isNotEmpty) {
      return JawwidEmptyView(
        icon: Icons.search_off,
        title: l10n.searchEmpty,
        // States plainly what search does cover, rather than leaving the user to
        // conclude the conversation is gone.
        body: l10n.searchEmptyBody,
      );
    }

    if (management)
      return JawwidEmptyView(
        icon: Icons.chat_bubble_outline,
        title: l10n.mgmtFilterEmpty,
      );

    return switch (filter) {
      ChatFilter.unread => JawwidEmptyView(
          icon: Icons.mark_email_read_outlined,
          title: l10n.filterEmptyUnread,
          body: l10n.filterEmptyUnreadBody,
        ),
      ChatFilter.held => JawwidEmptyView(
          icon: Icons.shield_outlined,
          title: l10n.filterEmptyHeld,
          body: l10n.filterEmptyHeldBody,
        ),
      ChatFilter.groups => JawwidEmptyView(
          icon: Icons.groups_outlined,
          title: l10n.filterEmptyGroups,
          body: switch (role) {
            UserRole.teacher => l10n.conversationsEmptyBodyTeacher,
            UserRole.sales => l10n.conversationsEmptyBodySales,
            _ => l10n.conversationsEmptyBodyParent,
          },
        ),
      ChatFilter.favorites => JawwidEmptyView(
          icon: Icons.star_outline,
          title: l10n.filterEmptyFavorites,
          body: l10n.filterEmptyFavoritesBody,
        ),
      // Not reached: Starred shows the starred list in place of the feed.
      ChatFilter.starred => JawwidEmptyView(
          icon: Icons.star_border,
          title: l10n.starredMessagesTitle,
          body: l10n.starredMessagesEmpty,
        ),
      ChatFilter.all => JawwidEmptyView(
          title: l10n.conversationsEmptyTitle,
          body: switch (role) {
            UserRole.teacher => l10n.conversationsEmptyBodyTeacher,
            UserRole.sales => l10n.conversationsEmptyBodySales,
            _ => l10n.conversationsEmptyBodyParent,
          },
        ),
    };
  }
}

class _ErrorState extends ConsumerWidget {
  const _ErrorState({required this.error});

  final Object error;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final message = ErrorPresenter.present(asAppError(error), l10n);

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      children: [
        SizedBox(height: MediaQuery.sizeOf(context).height * 0.15),
        JawwidErrorView(
          title: message.title,
          body: message.body,
          retryLabel: message.canRetry ? l10n.retryAction : null,
          onRetry: message.canRetry
              ? () => ref.read(conversationsControllerProvider.notifier).refresh()
              : null,
        ),
      ],
    );
  }
}

String _kindLabel(L10n l10n, MessageKind kind) => switch (kind) {
      MessageKind.image || MessageKind.video => l10n.searchFilterMedia,
      MessageKind.voice => l10n.searchFilterVoice,
      MessageKind.file => l10n.searchFilterFiles,
      _ => '',
    };
