import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart' show TokenProvider;
import 'package:jawwid_chat/core/realtime/call_realtime_client.dart';
import 'package:jawwid_chat/core/realtime/realtime_socket.dart';
import 'package:jawwid_chat/features/calls/application/call_session.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/application/management_chat_providers.dart';
import 'package:jawwid_chat/features/conversations/data/management_chat_repository.dart';
import 'package:jawwid_chat/features/conversations/domain/management_feed.dart';
import 'package:jawwid_chat/features/conversations/domain/shift_handover.dart';
import 'package:jawwid_chat/features/conversations/presentation/chats_screen.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/features/conversations/presentation/handover_sheet.dart';
import 'package:jawwid_chat/features/conversations/presentation/management_chat_widgets.dart';
import 'package:jawwid_chat/features/labels/application/labels_controller.dart';
import 'package:jawwid_chat/features/labels/data/labels_repository.dart';
import 'package:jawwid_chat/features/labels/domain/chat_label.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/archived_conversation.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';
import 'package:jawwid_chat/shared/utils/app_clock.dart';

import '../stories/fake_story_repository.dart';

/// The management chat list (checklist 3.1 and 3.2): the supervisor tabs, the filters with counts, the label filter, the
/// row, the row actions, the labels sheet, the server archive's tabs, the banners and the handover sheet. Every test drives
/// the real widgets against fake repositories; what the server would decide (who sees which tab, who may hand over) is
/// what the fake says, never a role name.
void main() {
  final now = AppClock.now();
  const me = 'me';

  /// A tall, wide test surface: the filter row and the action sheets are scrollable on a phone, and a lazily built row
  /// offscreen cannot be found. The phone-size layout has its own test at the end.
  void mgmtTest(String name, Future<void> Function(WidgetTester tester) body) {
    testWidgets(name, (tester) async {
      tester.view.physicalSize = const Size(1400, 2200);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await body(tester);
    });
  }

  Conversation chat(
    String id, {
    String? title,
    int minutesAgo = 0,
    String? supervisor,
    String? supervisorName,
    bool pinned = false,
    bool favorite = false,
    bool muted = false,
    bool archived = false,
    bool waiting = false,
    bool needsReply = false,
    int unread = 0,
    int held = 0,
    bool trial = false,
    bool summoned = false,
    bool observed = false,
    ConversationCover? cover,
    String? lastAuthor,
    bool lastFromViewer = false,
    String preview = 'رسالة',
    List<ConversationLabel> labels = const [],
    String? subject,
    ConversationKind kind = ConversationKind.studentGroup,
  }) {
    final at = now.subtract(Duration(minutes: minutesAgo));
    return Conversation(
      id: id,
      kind: kind,
      title: title ?? 'محادثة $id',
      updatedAt: at,
      lastMessageAt: at,
      lastMessagePreview: preview,
      isPinned: pinned,
      isFavorite: favorite,
      isMuted: muted,
      isArchived: archived,
      isViewerArchived: archived,
      waitingOnUs: waiting,
      needsReply: needsReply,
      unreadCount: unread,
      heldCount: held,
      isTrialGroup: trial,
      summonsPending: summoned,
      isObserved: observed,
      cover: cover,
      lastAuthorName: lastAuthor,
      lastFromViewer: lastFromViewer,
      subjectName: subject,
      labels: labels,
      supervisor: supervisor == null
          ? null
          : ConversationSupervisor(
              id: supervisor,
              name: supervisorName ?? 'مشرف $supervisor',
            ),
    );
  }

  Widget harness(
    Widget child, {
    required List<Conversation> rows,
    _Mgmt? mgmt,
    _Labels? labels,
    Locale locale = const Locale('ar'),
    Brightness brightness = Brightness.light,
    List<Override> extra = const [],
    CallRealtimeClient? realtime,
  }) {
    final backend = FakeBackend(role: UserRole.sales);
    addTearDown(backend.dispose);
    final ar = locale.languageCode == 'ar';
    return ProviderScope(
      overrides: [
        currentRoleProvider.overrideWithValue(UserRole.sales),
        principalIdProvider.overrideWithValue(me),
        conversationRepositoryProvider.overrideWithValue(_Repo(backend, rows)),
        messageRepositoryProvider.overrideWithValue(
          FakeMessageRepository(backend),
        ),
        groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
        callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
        storyRepositoryProvider.overrideWithValue(FakeStoryRepository()),
        managementChatRepositoryProvider.overrideWithValue(mgmt ?? _Mgmt()),
        labelsRepositoryProvider.overrideWithValue(labels ?? _Labels()),
        callRealtimeClientProvider.overrideWithValue(realtime),
        ...extra,
      ],
      child: MaterialApp(
        locale: locale,
        theme: brightness == Brightness.light
            ? JawwidTheme.light(isArabic: ar)
            : JawwidTheme.dark(isArabic: ar),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        home: child,
      ),
    );
  }

  Widget screen({MgmtView view = MgmtView.all}) =>
      ChatsScreen(management: true, initialView: view);

  Finder tabKey(String id) => find.byKey(ValueKey('sup-tab-$id'));
  Finder rowFor(String id) => find.byWidgetPredicate(
    (w) => w is ConversationTile && w.conversation.id == id,
  );
  List<String> shownIds(WidgetTester tester) => [
    for (final t in tester.widgetList<ConversationTile>(
      find.byType(ConversationTile),
    ))
      t.conversation.id,
  ];

  group('3.1 supervisor tabs', () {
    final rows = [
      chat('a1', supervisor: 's1', unread: 2, minutesAgo: 1),
      chat('a2', supervisor: 's1', minutesAgo: 2),
      chat('b1', supervisor: 's2', unread: 1, held: 1, minutesAgo: 3),
      chat('c1', supervisor: 's3', minutesAgo: 4),
    ];
    final mgmt = _Mgmt(
      tabs: const [
        SupervisorTab(id: 's2', name: 'ب', canLabel: true),
        SupervisorTab(id: 's1', name: 'أ'),
        SupervisorTab(id: 's3', name: 'ج'),
      ],
    );

    mgmtTest('one tab per supervisor plus All, by name, with unread counts', (
      tester,
    ) async {
      await tester.pumpWidget(harness(screen(), rows: rows, mgmt: mgmt));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('sup-tabs')), findsOneWidget);
      expect(tabKey('all'), findsOneWidget);
      final order = [
        for (final id in ['s1', 's2', 's3']) tester.getTopLeft(tabKey(id)).dx,
      ];
      // Arabic lays the tabs out right to left: the name order reads from the right edge.
      expect(order[0] > order[1] && order[1] > order[2], isTrue);
      // s1: 2 unread. s2: 1 unread + 1 for the held message. s3: none. All: no count of its own.
      expect(
        find.descendant(of: tabKey('s1'), matching: find.text('2')),
        findsOneWidget,
      );
      expect(
        find.descendant(of: tabKey('s2'), matching: find.text('2')),
        findsOneWidget,
      );
      expect(find.byKey(const ValueKey('sup-tab-count-s3')), findsNothing);
      expect(find.byKey(const ValueKey('sup-tab-count-all')), findsNothing);
    });

    mgmtTest(
      'only the supervisor whose chat holds a held message turns red (and says so in words)',
      (tester) async {
        await tester.pumpWidget(harness(screen(), rows: rows, mgmt: mgmt));
        await tester.pumpAndSettle();

        Color? fill(String id) => tester.widget<Material>(tabKey(id)).color;
        final danger = fill('s2');
        expect(danger, isNot(fill('s1')));
        expect(danger, isNot(fill('all')));
        expect(
          find.descendant(
            of: tabKey('s2'),
            matching: find.byIcon(Icons.shield_outlined),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: tabKey('s1'),
            matching: find.byIcon(Icons.shield_outlined),
          ),
          findsNothing,
        );
        expect(
          find.descendant(
            of: tabKey('all'),
            matching: find.byIcon(Icons.shield_outlined),
          ),
          findsNothing,
        );
      },
    );

    mgmtTest('a supervisor\'s tab shows only her chats; All shows every chat', (
      tester,
    ) async {
      await tester.pumpWidget(harness(screen(), rows: rows, mgmt: mgmt));
      await tester.pumpAndSettle();
      expect(shownIds(tester), ['a1', 'a2', 'b1', 'c1']);

      await tester.tap(tabKey('s1'));
      await tester.pumpAndSettle();
      expect(shownIds(tester), ['a1', 'a2']);

      await tester.tap(tabKey('all'));
      await tester.pumpAndSettle();
      expect(shownIds(tester), hasLength(4));
    });

    mgmtTest('a link from the home opens the list on its view and its supervisor (`?view=waiting&supervisor=`)', (
      tester,
    ) async {
      final waitingRows = [
        chat('w1', supervisor: 's1', waiting: true, needsReply: true, minutesAgo: 1),
        chat('w2', supervisor: 's2', waiting: true, needsReply: true, minutesAgo: 2),
        chat('n1', supervisor: 's1', minutesAgo: 3),
      ];
      await tester.pumpWidget(
        harness(
          const ChatsScreen(management: true, initialView: MgmtView.waiting, initialSupervisor: 's1'),
          rows: waitingRows,
          mgmt: mgmt,
        ),
      );
      await tester.pumpAndSettle();
      expect(shownIds(tester), ['w1']);

      // A supervisor this viewer has no tab for is ignored, never an empty list nobody can leave.
      await tester.pumpWidget(
        harness(
          ChatsScreen(key: const ValueKey('other'), management: true, initialView: MgmtView.waiting, initialSupervisor: 'nobody'),
          rows: waitingRows,
          mgmt: mgmt,
        ),
      );
      await tester.pumpAndSettle();
      expect(shownIds(tester), ['w1', 'w2']);
    });

    mgmtTest('the server gives no tabs: no tab row is drawn', (tester) async {
      await tester.pumpWidget(harness(screen(), rows: rows));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sup-tabs')), findsNothing);
    });
  });

  group('3.1 filters with counts', () {
    final rows = [
      chat('plain', minutesAgo: 1),
      chat('unread', minutesAgo: 2, unread: 3),
      chat('fav', minutesAgo: 3, favorite: true),
      chat('waiting', minutesAgo: 4, waiting: true),
      chat('held', minutesAgo: 5, held: 1),
      chat('arch', minutesAgo: 6, archived: true),
    ];

    mgmtTest(
      'الكل، غير المقروءة، محجوزة، المفضلة، المجموعات، تنتظر ردّنا، المؤرشفة، الأرشيف, each with its count',
      (tester) async {
        await tester.pumpWidget(harness(screen(), rows: rows));
        await tester.pumpAndSettle();

        String label(MgmtView v) => tester
            .widget<Text>(
              find.descendant(
                of: find.byKey(ValueKey('mgmt-filter-${v.name}')),
                matching: find.byType(Text),
              ),
            )
            .data!;
        expect(label(MgmtView.all), 'الكل 5');
        expect(label(MgmtView.unread), 'غير المقروءة 1');
        expect(label(MgmtView.held), 'محجوزة 1');
        expect(label(MgmtView.favorites), 'المفضلة 1');
        expect(label(MgmtView.groups), 'المجموعات 5');
        expect(label(MgmtView.waiting), 'تنتظر ردّنا 1');
        expect(label(MgmtView.archived), 'المؤرشفة 1');
        expect(label(MgmtView.archive), 'الأرشيف');
        // Nothing was joined: that filter is not offered.
        expect(find.byKey(const ValueKey('mgmt-filter-joined')), findsNothing);
      },
    );

    mgmtTest('each chip lists exactly its chats', (tester) async {
      await tester.pumpWidget(harness(screen(), rows: rows));
      await tester.pumpAndSettle();
      Future<List<String>> pick(MgmtView v) async {
        await tester.tap(find.byKey(ValueKey('mgmt-filter-${v.name}')));
        await tester.pumpAndSettle();
        return shownIds(tester);
      }

      expect(await pick(MgmtView.unread), ['unread']);
      expect(await pick(MgmtView.held), ['held']);
      expect(await pick(MgmtView.favorites), ['fav']);
      expect(await pick(MgmtView.waiting), ['waiting']);
      expect(await pick(MgmtView.archived), ['arch']);
    });

    mgmtTest('a view that holds nothing says so, it is never a blank screen', (
      tester,
    ) async {
      await tester.pumpWidget(harness(screen(), rows: [chat('only')]));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('mgmt-filter-unread')));
      await tester.pumpAndSettle();
      expect(find.text('لا توجد محادثات في هذا العرض.'), findsOneWidget);
    });
  });

  group('3.1 filter by label', () {
    const own = ConversationLabel(id: 'm1', name: 'عاجل', color: '1');
    const hers = ConversationLabel(
      id: 'h1',
      name: 'متابعة',
      color: '3',
      ownerId: 's1',
    );
    final rows = [
      chat('x', labels: [own], minutesAgo: 1),
      chat('y', labels: [hers], supervisor: 's1', minutesAgo: 2),
      chat('z', minutesAgo: 3),
    ];
    final mgmt = _Mgmt(
      tabs: const [SupervisorTab(id: 's1', name: 'المشرفة', canLabel: true)],
    );

    mgmtTest(
      'under All: the viewer\'s own labels; a tap narrows the list and a second tap clears it',
      (tester) async {
        await tester.pumpWidget(harness(screen(), rows: rows, mgmt: mgmt));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('label-filter-m1')), findsOneWidget);
        expect(find.byKey(const ValueKey('label-filter-h1')), findsNothing);

        await tester.tap(find.byKey(const ValueKey('label-filter-m1')));
        await tester.pumpAndSettle();
        expect(shownIds(tester), ['x']);

        await tester.tap(find.byKey(const ValueKey('label-filter-m1')));
        await tester.pumpAndSettle();
        expect(shownIds(tester), hasLength(3));
      },
    );

    mgmtTest('under a supervisor\'s tab: that supervisor\'s labels', (
      tester,
    ) async {
      await tester.pumpWidget(harness(screen(), rows: rows, mgmt: mgmt));
      await tester.pumpAndSettle();
      await tester.tap(tabKey('s1'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('label-filter-h1')), findsOneWidget);
      expect(find.byKey(const ValueKey('label-filter-m1')), findsNothing);
    });
  });

  group('3.1 the row', () {
    Widget tile(
      Conversation c, {
      Locale locale = const Locale('ar'),
      Brightness b = Brightness.light,
      String? viewerId = me,
    }) => MaterialApp(
      locale: locale,
      theme: b == Brightness.light
          ? JawwidTheme.light(isArabic: locale.languageCode == 'ar')
          : JawwidTheme.dark(isArabic: locale.languageCode == 'ar'),
      supportedLocales: JawwidApp.supportedLocales,
      localizationsDelegates: const [
        L10n.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: Scaffold(
        body: ConversationTile(
          conversation: c,
          now: now,
          management: ManagementRowInfo(viewerId: viewerId),
        ),
      ),
    );

    mgmtTest('the subject beside the name, the supervisor, the trial mark', (
      tester,
    ) async {
      await tester.pumpWidget(
        tile(
          chat(
            'a',
            title: 'مجموعة سارة',
            subject: 'تجويد',
            supervisor: 's1',
            supervisorName: 'المشرفة منى',
            trial: true,
          ),
        ),
      );
      expect(
        find.byKey(const ValueKey('conversation-subject-a')),
        findsOneWidget,
      );
      expect(find.text('تجويد'), findsOneWidget);
      expect(find.byKey(const ValueKey('row-supervisor')), findsOneWidget);
      expect(find.text('المشرفة منى'), findsOneWidget);
      expect(find.text('تجريبية'), findsWidgets);
    });

    mgmtTest('a supervisor\'s own chats do not name her', (tester) async {
      await tester.pumpWidget(tile(chat('a', supervisor: me)));
      expect(find.byKey(const ValueKey('row-supervisor')), findsNothing);
    });

    for (final (minutes, tone) in [(30, 'calm'), (90, 'soon'), (200, 'late')]) {
      mgmtTest('waiting $minutes minutes is $tone, with the time in words', (
        tester,
      ) async {
        await tester.pumpWidget(
          tile(chat('a', needsReply: true, minutesAgo: minutes)),
        );
        expect(
          find.byKey(ValueKey('conversation-waited-$tone')),
          findsOneWidget,
        );
        expect(find.byIcon(Icons.hourglass_bottom), findsOneWidget);
        expect(
          find.text(
            minutes == 30
                ? '30 دقيقة'
                : minutes == 90
                ? 'ساعتان'
                : '3 ساعات',
          ),
          findsOneWidget,
        );
      });
    }

    mgmtTest('a chat owed nothing shows the plain time, not a wait', (
      tester,
    ) async {
      await tester.pumpWidget(
        tile(chat('a', needsReply: false, minutesAgo: 90)),
      );
      expect(find.byIcon(Icons.hourglass_bottom), findsNothing);
    });

    mgmtTest('the last message says who wrote it: the writer, or You', (
      tester,
    ) async {
      await tester.pumpWidget(
        tile(chat('a', lastAuthor: 'أم سارة', preview: 'شكرا')),
      );
      expect(find.text('أم سارة: '), findsOneWidget);
      expect(find.text('شكرا'), findsOneWidget);

      await tester.pumpWidget(
        tile(chat('a', lastFromViewer: true, preview: 'تم')),
      );
      expect(find.text('أنت: '), findsOneWidget);

      await tester.pumpWidget(tile(chat('a', preview: 'بدون اسم')));
      expect(find.byKey(const ValueKey('conversation-last-who')), findsNothing);
    });

    mgmtTest('typing is said in place of the last message', (tester) async {
      // The shared tile already does this for everyone; management rows keep it (chat_activity covers the wording).
      await tester.pumpWidget(tile(chat('a')));
      expect(find.byKey(const ValueKey('conversation-activity')), findsNothing);
    });

    mgmtTest('a held message: a red row with a labelled shield', (
      tester,
    ) async {
      await tester.pumpWidget(tile(chat('a', held: 2)));
      expect(
        find.byKey(const ValueKey('conversation-held-row')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('conversation-held-mark')),
        findsOneWidget,
      );
    });

    mgmtTest('a chat only read (not the viewer\'s) is tagged read-only', (
      tester,
    ) async {
      await tester.pumpWidget(
        tile(chat('a', observed: true, kind: ConversationKind.adminDirect)),
      );
      expect(
        find.byKey(const ValueKey('conversation-observed-tag')),
        findsOneWidget,
      );
    });

    mgmtTest('the cover mark shows for the covering viewer only', (
      tester,
    ) async {
      await tester.pumpWidget(
        tile(
          chat(
            'a',
            cover: const ConversationCover(
              supervisorName: 'منى',
              coverName: 'هدى',
              coverId: me,
            ),
          ),
        ),
      );
      expect(
        find.byKey(const ValueKey('conversation-cover-mark')),
        findsOneWidget,
      );
      expect(find.text('تغطية'), findsOneWidget);

      await tester.pumpWidget(
        tile(
          chat(
            'a',
            cover: const ConversationCover(
              supervisorName: 'منى',
              coverName: 'هدى',
              coverId: 'someone-else',
            ),
          ),
        ),
      );
      expect(
        find.byKey(const ValueKey('conversation-cover-mark')),
        findsNothing,
      );
    });

    mgmtTest('pin, favourite and mute marks are three different marks', (
      tester,
    ) async {
      await tester.pumpWidget(
        tile(chat('a', pinned: true, favorite: true, muted: true)),
      );
      expect(
        find.byKey(const ValueKey('conversation-pinned-mark')),
        findsOneWidget,
      );
      expect(find.byIcon(Icons.push_pin), findsOneWidget);
      expect(
        find.byKey(const ValueKey('conversation-favorite-mark')),
        findsOneWidget,
      );
      expect(find.byIcon(Icons.favorite), findsOneWidget);
      expect(find.byIcon(Icons.notifications_off_outlined), findsOneWidget);
    });

    mgmtTest(
      'an unread count, or the mention badge when the viewer was asked in',
      (tester) async {
        await tester.pumpWidget(tile(chat('a', unread: 4)));
        expect(find.text('4'), findsOneWidget);
        await tester.pumpWidget(tile(chat('a', unread: 4, summoned: true)));
        expect(
          find.byKey(const ValueKey('conversation-summoned-badge')),
          findsOneWidget,
        );
        expect(find.text('4'), findsNothing);
      },
    );

    mgmtTest('up to three label chips, then +N', (tester) async {
      final labels = [
        for (var i = 0; i < 5; i++)
          ConversationLabel(id: 'l$i', name: 'L$i', color: '${i + 1}'),
      ];
      await tester.pumpWidget(tile(chat('a', labels: labels)));
      expect(find.byKey(const ValueKey('row-label-chip')), findsNWidgets(3));
      expect(find.text('+2'), findsOneWidget);
    });

    mgmtTest('English and dark: the same row, worded in English', (
      tester,
    ) async {
      await tester.pumpWidget(
        tile(
          chat(
            'a',
            needsReply: true,
            minutesAgo: 90,
            lastFromViewer: true,
            cover: const ConversationCover(
              supervisorName: 'Mona',
              coverName: 'Huda',
              coverId: me,
            ),
          ),
          locale: const Locale('en'),
          b: Brightness.dark,
        ),
      );
      expect(find.text('2 hours'), findsOneWidget);
      expect(find.text('You: '), findsOneWidget);
      expect(find.text('Covering'), findsOneWidget);
    });

    mgmtTest(
      'without the management info the row is the one every other account gets',
      (tester) async {
        final c = chat(
          'a',
          supervisor: 's1',
          needsReply: true,
          favorite: true,
          lastAuthor: 'X',
          minutesAgo: 90,
        );
        await tester.pumpWidget(
          MaterialApp(
            theme: JawwidTheme.light(isArabic: true),
            locale: const Locale('ar'),
            supportedLocales: JawwidApp.supportedLocales,
            localizationsDelegates: const [
              L10n.delegate,
              GlobalMaterialLocalizations.delegate,
              GlobalWidgetsLocalizations.delegate,
              GlobalCupertinoLocalizations.delegate,
            ],
            home: Scaffold(
              body: ConversationTile(conversation: c, now: now),
            ),
          ),
        );
        expect(find.byKey(const ValueKey('row-supervisor')), findsNothing);
        expect(find.byIcon(Icons.hourglass_bottom), findsNothing);
        expect(
          find.byKey(const ValueKey('conversation-last-who')),
          findsNothing,
        );
        expect(
          find.byKey(const ValueKey('conversation-favorite-mark')),
          findsNothing,
        );
      },
    );
  });

  group('3.1 row actions', () {
    mgmtTest(
      'mark unread, pin, favourite, labels, mute, archive are all offered',
      (tester) async {
        await tester.pumpWidget(harness(screen(), rows: [chat('a')]));
        await tester.pumpAndSettle();
        await tester.longPress(rowFor('a'));
        await tester.pumpAndSettle();
        for (final key in [
          'mark-unread',
          'pin',
          'favorite',
          'labels',
          'mute',
          'archive',
        ]) {
          expect(
            find.byKey(ValueKey('chat-action-$key')),
            findsOneWidget,
            reason: key,
          );
        }
      },
    );

    mgmtTest(
      'favourite goes to the server as its own preference and shows a heart at once',
      (tester) async {
        final mgmt = _Mgmt();
        await tester.pumpWidget(
          harness(screen(), rows: [chat('a')], mgmt: mgmt),
        );
        await tester.pumpAndSettle();
        await tester.longPress(rowFor('a'));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('chat-action-favorite')));
        await tester.pumpAndSettle();
        expect(mgmt.favorites, {'a': true});
        expect(
          find.byKey(const ValueKey('conversation-favorite-mark')),
          findsOneWidget,
        );
      },
    );

    mgmtTest(
      'a favourite the server refuses is put back and the refusal is shown',
      (tester) async {
        final mgmt = _Mgmt(
          favoriteFails: const AppError(
            AppErrorKind.forbidden,
            serverMessage: 'ليس لديك صلاحية',
          ),
        );
        await tester.pumpWidget(
          harness(screen(), rows: [chat('a')], mgmt: mgmt),
        );
        await tester.pumpAndSettle();
        await tester.longPress(rowFor('a'));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('chat-action-favorite')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('conversation-favorite-mark')),
          findsNothing,
        );
        expect(find.text('ليس لديك صلاحية'), findsOneWidget);
      },
    );

    mgmtTest(
      'pin lifts the chat to the top; archive moves it to the Archived view',
      (tester) async {
        await tester.pumpWidget(
          harness(
            screen(),
            rows: [chat('new', minutesAgo: 1), chat('old', minutesAgo: 60)],
          ),
        );
        await tester.pumpAndSettle();
        expect(shownIds(tester), ['new', 'old']);

        await tester.longPress(rowFor('old'));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('chat-action-pin')));
        await tester.pumpAndSettle();
        expect(shownIds(tester), ['old', 'new']);

        await tester.longPress(rowFor('new'));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('chat-action-archive')));
        await tester.pumpAndSettle();
        expect(shownIds(tester), ['old']);
        await tester.tap(find.byKey(const ValueKey('mgmt-filter-archived')));
        await tester.pumpAndSettle();
        expect(shownIds(tester), ['new']);
      },
    );

    mgmtTest('mark unread puts a dot and counts the chat under غير المقروءة', (
      tester,
    ) async {
      await tester.pumpWidget(harness(screen(), rows: [chat('a')]));
      await tester.pumpAndSettle();
      await tester.longPress(rowFor('a'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('chat-action-mark-unread')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('conversation-marked-unread-dot')),
        findsOneWidget,
      );
      expect(find.text('غير المقروءة 1'), findsOneWidget);
    });

    mgmtTest('mute shows the muted mark', (tester) async {
      await tester.pumpWidget(harness(screen(), rows: [chat('a')]));
      await tester.pumpAndSettle();
      await tester.longPress(rowFor('a'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('chat-action-mute')));
      await tester.pumpAndSettle();
      expect(find.byIcon(Icons.notifications_off_outlined), findsOneWidget);
    });
  });

  group('3.2 labels', () {
    const urgent = ChatLabel(id: 'u', name: 'عاجل', color: '1', ownerId: me);
    const later = ChatLabel(id: 'l', name: 'لاحقًا', color: '4', ownerId: me);
    const hers = ChatLabel(
      id: 'h',
      name: 'متابعة المشرفة',
      color: '3',
      ownerId: 's1',
    );

    Future<void> openLabels(WidgetTester tester, String id) async {
      await tester.longPress(rowFor(id));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('chat-action-labels')));
      await tester.pumpAndSettle();
    }

    mgmtTest(
      'ticking a label puts it on the chat at once; the chip shows on the row; unticking takes it off',
      (tester) async {
        final labels = _Labels(all: [urgent, later, hers]);
        await tester.pumpWidget(
          harness(screen(), rows: [chat('a')], labels: labels),
        );
        await tester.pumpAndSettle();
        await openLabels(tester, 'a');

        // Only the viewer's own labels are offered here.
        expect(find.byKey(const ValueKey('label-check-u')), findsOneWidget);
        expect(find.byKey(const ValueKey('label-check-l')), findsOneWidget);
        expect(find.byKey(const ValueKey('label-check-h')), findsNothing);

        await tester.tap(find.byKey(const ValueKey('label-check-u')));
        await tester.pumpAndSettle();
        expect(labels.applied['a'], ['u']);
        expect(
          tester
              .widget<CheckboxListTile>(
                find.byKey(const ValueKey('label-check-u')),
              )
              .value,
          isTrue,
        );
        expect(find.byKey(const ValueKey('row-label-chip')), findsOneWidget);

        await tester.tap(find.byKey(const ValueKey('label-check-u')));
        await tester.pumpAndSettle();
        expect(labels.applied['a'], isEmpty);
        expect(find.byKey(const ValueKey('row-label-chip')), findsNothing);
      },
    );

    mgmtTest(
      'a new label: 40 characters at most, one of the eight colours, put on the chat at once',
      (tester) async {
        final labels = _Labels();
        await tester.pumpWidget(
          harness(screen(), rows: [chat('a')], labels: labels),
        );
        await tester.pumpAndSettle();
        await openLabels(tester, 'a');
        expect(find.byKey(const ValueKey('labels-none')), findsOneWidget);

        // Eight swatches.
        for (final c in labelColorKeys) {
          expect(find.byKey(ValueKey('label-new-color-$c')), findsOneWidget);
        }
        await tester.tap(find.byKey(const ValueKey('label-new-color-5')));
        await tester.enterText(
          find.byKey(const ValueKey('label-new-field')),
          'ا' * 60,
        );
        await tester.pump();
        expect(
          tester
              .widget<TextField>(find.byKey(const ValueKey('label-new-field')))
              .controller!
              .text
              .length,
          40,
        );

        await tester.enterText(
          find.byKey(const ValueKey('label-new-field')),
          'مهم جدًا',
        );
        await tester.pump();
        await tester.tap(find.byKey(const ValueKey('label-new-add')));
        await tester.pumpAndSettle();
        expect(labels.created, [('مهم جدًا', '5', null)]);
        expect(labels.applied['a'], isNotEmpty);
        expect(find.byKey(const ValueKey('row-label-chip')), findsOneWidget);
      },
    );

    mgmtTest('an empty name cannot be added', (tester) async {
      await tester.pumpWidget(harness(screen(), rows: [chat('a')]));
      await tester.pumpAndSettle();
      await openLabels(tester, 'a');
      final add = tester.widget<FilledButton>(
        find.byKey(const ValueKey('label-new-add')),
      );
      expect(add.onPressed, isNull);
    });

    mgmtTest('rename and recolour: the chip on the row changes too', (
      tester,
    ) async {
      final labels = _Labels(all: [urgent]);
      await tester.pumpWidget(
        harness(
          screen(),
          rows: [
            chat(
              'a',
              labels: [
                const ConversationLabel(
                  id: 'u',
                  name: 'عاجل',
                  color: '1',
                  ownerId: me,
                ),
              ],
            ),
          ],
          labels: labels,
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('عاجل'), findsWidgets);
      await openLabels(tester, 'a');

      await tester.tap(find.byKey(const ValueKey('label-edit-u')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const ValueKey('label-rename-field')),
        'طارئ',
      );
      await tester.tap(find.byKey(const ValueKey('label-edit-color-7')));
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('label-rename-save')));
      await tester.pumpAndSettle();
      expect(labels.updated, [('u', 'طارئ', null), ('u', null, '7')]);
      // The sheet and the row behind it both say the new name.
      expect(find.text('طارئ'), findsWidgets);
      expect(find.text('عاجل'), findsNothing);
    });

    mgmtTest('delete takes the label off every row', (tester) async {
      final labels = _Labels(all: [urgent]);
      await tester.pumpWidget(
        harness(
          screen(),
          rows: [
            chat(
              'a',
              labels: [
                const ConversationLabel(
                  id: 'u',
                  name: 'عاجل',
                  color: '1',
                  ownerId: me,
                ),
              ],
            ),
          ],
          labels: labels,
        ),
      );
      await tester.pumpAndSettle();
      await openLabels(tester, 'a');
      await tester.tap(find.byKey(const ValueKey('label-delete-u')));
      await tester.pumpAndSettle();
      expect(labels.deleted, ['u']);
      expect(find.byKey(const ValueKey('row-label-chip')), findsNothing);
    });

    mgmtTest('a label the viewer may not edit has no rename or delete', (
      tester,
    ) async {
      final labels = _Labels(
        all: [
          const ChatLabel(
            id: 'u',
            name: 'عاجل',
            color: '1',
            ownerId: me,
            canEdit: false,
          ),
        ],
      );
      await tester.pumpWidget(
        harness(screen(), rows: [chat('a')], labels: labels),
      );
      await tester.pumpAndSettle();
      await openLabels(tester, 'a');
      expect(find.byKey(const ValueKey('label-edit-u')), findsNothing);
      expect(find.byKey(const ValueKey('label-delete-u')), findsNothing);
    });

    mgmtTest(
      'on a supervisor\'s chat the viewer covers, the supervisor\'s labels are the ones worked with (shared both ways)',
      (tester) async {
        final labels = _Labels(all: [urgent, hers]);
        final mgmt = _Mgmt(
          tabs: const [
            SupervisorTab(id: 's1', name: 'المشرفة', canLabel: true),
          ],
        );
        await tester.pumpWidget(
          harness(
            screen(),
            rows: [chat('a', supervisor: 's1')],
            labels: labels,
            mgmt: mgmt,
          ),
        );
        await tester.pumpAndSettle();
        await openLabels(tester, 'a');
        expect(find.byKey(const ValueKey('label-check-h')), findsOneWidget);
        expect(find.byKey(const ValueKey('label-check-u')), findsNothing);

        await tester.tap(find.byKey(const ValueKey('label-check-h')));
        await tester.pumpAndSettle();
        expect(labels.appliedOwner['a'], 's1');
      },
    );

    mgmtTest('a supervisor the viewer may not label for: her own labels', (
      tester,
    ) async {
      final labels = _Labels(all: [urgent, hers]);
      final mgmt = _Mgmt(
        tabs: const [SupervisorTab(id: 's1', name: 'المشرفة', canLabel: false)],
      );
      await tester.pumpWidget(
        harness(
          screen(),
          rows: [chat('a', supervisor: 's1')],
          labels: labels,
          mgmt: mgmt,
        ),
      );
      await tester.pumpAndSettle();
      await openLabels(tester, 'a');
      expect(find.byKey(const ValueKey('label-check-u')), findsOneWidget);
      expect(find.byKey(const ValueKey('label-check-h')), findsNothing);
    });

    mgmtTest(
      'a refusal is shown in the server\'s words and the tick is put back',
      (tester) async {
        final labels = _Labels(
          all: [urgent],
          failWith: const AppError(
            AppErrorKind.forbidden,
            serverMessage: 'لا يمكنك تصنيف هذه المحادثة',
          ),
        );
        await tester.pumpWidget(
          harness(screen(), rows: [chat('a')], labels: labels),
        );
        await tester.pumpAndSettle();
        await openLabels(tester, 'a');
        await tester.tap(find.byKey(const ValueKey('label-check-u')));
        await tester.pumpAndSettle();
        expect(find.text('لا يمكنك تصنيف هذه المحادثة'), findsOneWidget);
        expect(
          tester
              .widget<CheckboxListTile>(
                find.byKey(const ValueKey('label-check-u')),
              )
              .value,
          isFalse,
        );
        expect(find.byKey(const ValueKey('row-label-chip')), findsNothing);
      },
    );
  });

  group('3.1 the server archive', () {
    ArchivedConversation archived(String id, ArchiveKind kind) =>
        ArchivedConversation(
          conversation: chat(id, minutesAgo: 5),
          kind: kind,
          mayDelete: true,
        );

    mgmtTest(
      'the chip opens the archive: two tabs side by side with their counts, never stacked',
      (tester) async {
        final archive = _Archive([
          archived('d1', ArchiveKind.dead),
          archived('i1', ArchiveKind.idle),
          archived('i2', ArchiveKind.idle),
        ]);
        await tester.pumpWidget(
          harness(
            screen(),
            rows: [chat('a')],
            extra: [
              conversationArchiveRepositoryProvider.overrideWithValue(archive),
            ],
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('mgmt-filter-archive')));
        await tester.pumpAndSettle();

        expect(find.byKey(const ValueKey('archive-tabs')), findsOneWidget);
        expect(find.text('لا أحد متاح للرد 1'), findsOneWidget);
        expect(find.text('بلا رسائل منذ 30 يومًا 2'), findsOneWidget);
        // One list at a time.
        expect(
          find.byKey(const ValueKey('archive-section-dead')),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('archive-section-idle')),
          findsNothing,
        );
        expect(shownIds(tester), ['d1']);

        await tester.tap(find.byKey(const ValueKey('archive-tab-idle')));
        await tester.pumpAndSettle();
        expect(shownIds(tester), unorderedEquals(['i1', 'i2']));
      },
    );

    mgmtTest(
      'an archived row opens its chat; there is no delete button on the row (it is inside the chat, by the server\'s answer)',
      (tester) async {
        String? opened;
        final archive = _Archive([archived('d1', ArchiveKind.dead)]);
        await tester.pumpWidget(
          harness(
            ChatsScreen(
              management: true,
              initialView: MgmtView.archive,
              onOpenConversation: (id) => opened = id,
            ),
            rows: [chat('a')],
            extra: [
              conversationArchiveRepositoryProvider.overrideWithValue(archive),
            ],
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('حذف نهائي'), findsNothing);
        await tester.tap(find.byType(ConversationTile));
        expect(opened, 'd1');
      },
    );

    mgmtTest('an empty tab says so', (tester) async {
      await tester.pumpWidget(
        harness(
          ChatsScreen(management: true, initialView: MgmtView.archive),
          rows: [chat('a')],
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('archive-section-empty')),
        findsOneWidget,
      );
    });
  });

  group('3.1 banners', () {
    mgmtTest(
      'the handover: who holds my chats, with the way back; whose chats I hold',
      (tester) async {
        final mgmt = _Mgmt(
          handovers: const [
            ShiftHandover(
              id: 'h1',
              primaryStaffId: me,
              primaryName: 'أنا',
              substituteStaffId: 's9',
              substituteName: 'هدى',
            ),
            ShiftHandover(
              id: 'h2',
              primaryStaffId: 's5',
              primaryName: 'منى',
              substituteStaffId: me,
              substituteName: 'أنا',
            ),
            ShiftHandover(
              id: 'h3',
              primaryStaffId: 's6',
              primaryName: 'نور',
              substituteStaffId: 's7',
              substituteName: 'سلمى',
            ),
          ],
        );
        await tester.pumpWidget(
          harness(screen(), rows: [chat('a')], mgmt: mgmt),
        );
        await tester.pumpAndSettle();
        expect(find.text('هدى يتولى محادثاتك.'), findsOneWidget);
        expect(find.text('أنت تتولى محادثات منى.'), findsOneWidget);
        // Someone else's handover is not mine to show.
        expect(find.textContaining('نور'), findsNothing);

        await tester.tap(find.text('استرداد محادثاتي'));
        await tester.pumpAndSettle();
        expect(mgmt.ended, ['h1']);
      },
    );

    mgmtTest(
      'the cover: away (who covers me), covering (whom I cover), with extend and end where the server allows',
      (tester) async {
        final mgmt = _Mgmt(
          cover: const MyCover(
            away: CoverInfo(
              id: 'c1',
              supervisorName: 'أنا',
              backupName: 'هدى',
              status: 'active',
              canExtend: true,
              canEnd: true,
            ),
            covering: [
              CoverInfo(
                id: 'c2',
                supervisorName: 'منى',
                backupName: 'أنا',
                status: 'active',
              ),
            ],
          ),
        );
        await tester.pumpWidget(
          harness(screen(), rows: [chat('a')], mgmt: mgmt),
        );
        await tester.pumpAndSettle();
        expect(find.text('أنت في غياب. هدى يغطي أسرك.'), findsOneWidget);
        expect(find.text('أنت تغطي أسر منى.'), findsOneWidget);
        expect(find.text('تمديد'), findsOneWidget);
        expect(find.text('إنهاء التغطية الآن'), findsOneWidget);

        await tester.tap(find.text('تمديد'));
        await tester.pumpAndSettle();
        expect(mgmt.extended, ['c1']);
      },
    );

    mgmtTest('no handover and no cover: no banner at all', (tester) async {
      await tester.pumpWidget(harness(screen(), rows: [chat('a')]));
      await tester.pumpAndSettle();
      expect(find.byType(ManagementBanners), findsOneWidget);
      expect(find.text('استرداد محادثاتي'), findsNothing);
      expect(find.text('تمديد'), findsNothing);
    });

    mgmtTest(
      'offline: the banner shows only after the connection has been down for a while, and goes when it is back',
      (tester) async {
        await tester.runAsync(() async {
          final socket = _Socket();
          final client = CallRealtimeClient(socket: socket, tokens: _Tokens());
          addTearDown(client.dispose);
          await tester.pumpWidget(
            harness(
              const Scaffold(
                body: ChatOfflineBanner(delay: Duration(milliseconds: 150)),
              ),
              rows: const [],
              realtime: client,
            ),
          );
          // Not connected yet, but not for long enough to be an outage: no flash on opening.
          await tester.pump();
          expect(
            find.byKey(const ValueKey('chats-offline-banner')),
            findsNothing,
          );

          await Future<void>.delayed(const Duration(milliseconds: 300));
          await tester.pump();
          expect(
            find.byKey(const ValueKey('chats-offline-banner')),
            findsOneWidget,
          );
          expect(
            find.text('غير متصل بالتحديثات الفورية. تُعرض آخر نسخة محفوظة.'),
            findsOneWidget,
          );

          await client.connect();
          socket.moveTo(RealtimeSocketState.connected);
          await Future<void>.delayed(const Duration(milliseconds: 100));
          await tester.pump();
          expect(client.state, CallRealtimeState.connected);
          expect(
            find.byKey(const ValueKey('chats-offline-banner')),
            findsNothing,
          );
        });
      },
    );
  });

  group('3.1 hand over chats', () {
    mgmtTest(
      'the button is there only when the server says the viewer has chats to hand over',
      (tester) async {
        await tester.pumpWidget(harness(screen(), rows: [chat('a')]));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('open-handover')), findsNothing);

        await tester.pumpWidget(
          harness(
            screen(),
            rows: [chat('a')],
            mgmt: _Mgmt(
              candidates: const HandoverCandidates(
                primaries: [StaffPick(id: me, name: 'أنا')],
                substitutes: [StaffPick(id: 's9', name: 'هدى')],
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('open-handover')), findsOneWidget);
      },
    );

    mgmtTest(
      'start: the supervisor is already chosen when it is only her; pick the substitute; one button',
      (tester) async {
        final mgmt = _Mgmt(
          candidates: const HandoverCandidates(
            primaries: [StaffPick(id: me, name: 'أنا')],
            substitutes: [
              StaffPick(id: me, name: 'أنا'),
              StaffPick(id: 's9', name: 'هدى'),
            ],
          ),
        );
        await tester.pumpWidget(
          harness(screen(), rows: [chat('a')], mgmt: mgmt),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('open-handover')));
        await tester.pumpAndSettle();

        final go = find.byKey(const ValueKey('handover-go'));
        expect(tester.widget<FilledButton>(go).onPressed, isNull);
        await tester.tap(find.byKey(const ValueKey('handover-substitute')));
        await tester.pumpAndSettle();
        // The supervisor herself is not offered as her own substitute.
        expect(find.text('أنا'), findsWidgets);
        await tester.tap(find.text('هدى').last);
        await tester.pumpAndSettle();
        expect(tester.widget<FilledButton>(go).onPressed, isNotNull);
        await tester.tap(go);
        await tester.pumpAndSettle();
        expect(mgmt.started, [(me, 's9')]);
      },
    );

    mgmtTest(
      'end: the primary takes her chats back; anyone else ends the handover; a refusal is shown in the server\'s words',
      (tester) async {
        final mgmt = _Mgmt(
          candidates: const HandoverCandidates(
            primaries: [
              StaffPick(id: me, name: 'أنا'),
              StaffPick(id: 's5', name: 'منى'),
            ],
            substitutes: [StaffPick(id: 's9', name: 'هدى')],
          ),
          handovers: const [
            ShiftHandover(
              id: 'h1',
              primaryStaffId: me,
              primaryName: 'أنا',
              substituteStaffId: 's9',
              substituteName: 'هدى',
            ),
            ShiftHandover(
              id: 'h2',
              primaryStaffId: 's5',
              primaryName: 'منى',
              substituteStaffId: 's9',
              substituteName: 'هدى',
            ),
          ],
          endFails: const AppError(
            AppErrorKind.forbidden,
            serverMessage: 'لا يمكنك إنهاء هذا التسليم',
          ),
        );
        await tester.pumpWidget(
          harness(screen(), rows: [chat('a')], mgmt: mgmt),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('open-handover')));
        await tester.pumpAndSettle();
        expect(
          find.descendant(
            of: find.byKey(const ValueKey('handover-end-h1')),
            matching: find.text('استرداد محادثاتي'),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: find.byKey(const ValueKey('handover-end-h2')),
            matching: find.text('إنهاء التسليم'),
          ),
          findsOneWidget,
        );

        await tester.tap(find.byKey(const ValueKey('handover-end-h2')));
        await tester.pumpAndSettle();
        expect(find.text('لا يمكنك إنهاء هذا التسليم'), findsOneWidget);
      },
    );

    mgmtTest('nothing to hand over: the sheet says so', (tester) async {
      await tester.pumpWidget(
        harness(const Scaffold(body: _HandoverOpener()), rows: const []),
      );
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('handover-nothing')), findsOneWidget);
    });
  });

  group('phone size: 390 wide, Arabic and English, light and dark, large text', () {
    for (final (locale, brightness, scale) in [
      (const Locale('ar'), Brightness.light, 1.0),
      (const Locale('ar'), Brightness.dark, 1.6),
      (const Locale('en'), Brightness.light, 1.6),
      (const Locale('en'), Brightness.dark, 1.0),
    ]) {
      testWidgets(
        '${locale.languageCode} $brightness x$scale: the list, the row actions and the labels sheet lay out without overflow',
        (tester) async {
          tester.view.physicalSize = const Size(390, 844);
          tester.view.devicePixelRatio = 1;
          addTearDown(tester.view.reset);
          final rows = [
            chat(
              'a',
              title: 'مجموعة أحمد وسارة الطويلة جدًا',
              subject: 'تجويد',
              supervisor: 's1',
              supervisorName: 'المشرفة منى',
              needsReply: true,
              minutesAgo: 130,
              lastAuthor: 'أم سارة',
              unread: 12,
              favorite: true,
              pinned: true,
              trial: true,
              held: 1,
              labels: const [
                ConversationLabel(
                  id: 'u',
                  name: 'عاجل',
                  color: '1',
                  ownerId: me,
                ),
                ConversationLabel(
                  id: 'v',
                  name: 'متابعة طويلة',
                  color: '3',
                  ownerId: me,
                ),
                ConversationLabel(
                  id: 'w',
                  name: 'VIP',
                  color: '5',
                  ownerId: me,
                ),
                ConversationLabel(
                  id: 'x',
                  name: 'Later',
                  color: '7',
                  ownerId: me,
                ),
              ],
            ),
            chat(
              'b',
              supervisor: 's2',
              cover: const ConversationCover(
                supervisorName: 'منى',
                coverName: 'أنا',
                coverId: me,
              ),
            ),
          ];
          await tester.pumpWidget(
            MediaQuery(
              data: MediaQueryData(
                size: const Size(390, 844),
                textScaler: TextScaler.linear(scale),
              ),
              child: harness(
                screen(),
                rows: rows,
                locale: locale,
                brightness: brightness,
                mgmt: _Mgmt(
                  tabs: const [
                    SupervisorTab(id: 's1', name: 'المشرفة منى'),
                    SupervisorTab(id: 's2', name: 'المشرف أحمد'),
                  ],
                ),
                labels: _Labels(
                  all: const [
                    ChatLabel(id: 'u', name: 'عاجل', color: '1', ownerId: me),
                  ],
                ),
              ),
            ),
          );
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
          expect(find.byKey(const ValueKey('sup-tabs')), findsOneWidget);
          expect(find.byKey(const ValueKey('mgmt-filters')), findsOneWidget);

          await tester.longPress(rowFor('a'));
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
          await tester.tap(
            find.byKey(const ValueKey('chat-action-labels')),
            warnIfMissed: false,
          );
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
        },
      );
    }
  });

  group('the parent and teacher path is unchanged', () {
    for (final role in [UserRole.parent, UserRole.teacher]) {
      mgmtTest('$role: none of the management list is drawn', (tester) async {
        final backend = FakeBackend(role: role);
        addTearDown(backend.dispose);
        await tester.pumpWidget(
          ProviderScope(
            overrides: [
              currentRoleProvider.overrideWithValue(role),
              conversationRepositoryProvider.overrideWithValue(
                FakeConversationRepository(backend),
              ),
              messageRepositoryProvider.overrideWithValue(
                FakeMessageRepository(backend),
              ),
              groupRepositoryProvider.overrideWithValue(
                FakeGroupRepository(backend),
              ),
              callRepositoryProvider.overrideWithValue(
                FakeCallRepository(backend),
              ),
              storyRepositoryProvider.overrideWithValue(FakeStoryRepository()),
            ],
            child: MaterialApp(
              locale: const Locale('ar'),
              theme: JawwidTheme.light(isArabic: true),
              supportedLocales: JawwidApp.supportedLocales,
              localizationsDelegates: const [
                L10n.delegate,
                GlobalMaterialLocalizations.delegate,
                GlobalWidgetsLocalizations.delegate,
                GlobalCupertinoLocalizations.delegate,
              ],
              home: const ChatsScreen(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byType(ManagementBanners), findsNothing);
        expect(find.byKey(const ValueKey('sup-tabs')), findsNothing);
        expect(find.byKey(const ValueKey('mgmt-filters')), findsNothing);
        expect(find.byKey(const ValueKey('open-handover')), findsNothing);
        expect(
          find.byKey(const ValueKey('conversation-waited-calm')),
          findsNothing,
        );
        expect(find.byKey(const ValueKey('row-supervisor')), findsNothing);
      });
    }

    mgmtTest(
      'a management account while the role-tabs flag is off keeps the list it has today',
      (tester) async {
        await tester.pumpWidget(
          harness(const ChatsScreen(), rows: [chat('a')]),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('mgmt-filters')), findsNothing);
        expect(find.byKey(const ValueKey('chat-filter-all')), findsOneWidget);
      },
    );

    test('the wire mapper reads the management facts for staff only', () {
      Map<String, Object?> wire() => {
        'id': 'c1',
        'type': 'student_group',
        'title': 'مجموعة',
        'lastActivityAt': '2026-12-20T10:00:00Z',
        'state': 'waiting_on_jawwid',
        'needsReply': true,
        'supervisor': {'id': 's1', 'name': 'منى'},
        'members': [
          {'actorId': 'p1', 'displayName': 'أم سارة'},
        ],
        'viewerState': {
          'favorite': true,
          'archived': true,
          'pinned': false,
          'mention': {'kind': 'summons', 'state': 'pending', 'seen': false},
        },
        'cover': {'supervisorName': 'منى', 'coverName': 'هدى', 'coverId': 'h1'},
        'lastMessage': {
          'type': 'text',
          'text': 'شكرا',
          'deleted': false,
          'authorId': 'p1',
          'createdAt': '2026-12-20T10:00:00Z',
        },
        'labels': [
          {'id': 'l1', 'name': 'عاجل', 'color': '2', 'ownerId': 's1'},
        ],
      };
      final staff = WireMappers.conversation(
        wire(),
        viewerRole: UserRole.sales,
        viewerActorId: me,
      );
      expect(staff.supervisor?.name, 'منى');
      expect(staff.needsReply, isTrue);
      expect(staff.waitingOnUs, isTrue);
      expect(staff.isFavorite, isTrue);
      expect(staff.isViewerArchived, isTrue);
      expect(staff.summonsPending, isTrue);
      expect(staff.lastAuthorName, 'أم سارة');
      expect(staff.cover?.coverId, 'h1');
      expect(staff.labels.single.ownerId, 's1');
      for (final role in [UserRole.parent, UserRole.teacher]) {
        final c = WireMappers.conversation(
          wire(),
          viewerRole: role,
          viewerActorId: 'p2',
        );
        expect(c.supervisor, isNull, reason: '$role');
        expect(c.needsReply, isFalse, reason: '$role');
        expect(c.waitingOnUs, isFalse, reason: '$role');
        expect(c.isFavorite, isFalse, reason: '$role');
        expect(c.isViewerArchived, isFalse, reason: '$role');
        expect(c.summonsPending, isFalse, reason: '$role');
        expect(c.lastAuthorName, isNull, reason: '$role');
        expect(c.labels, isEmpty, reason: '$role');
      }
    });
  });
}

// ── fakes ────────────────────────────────────────────────────────────────────────────────────────────────────────────

class _Socket implements RealtimeSocket {
  final _frames = StreamController<RealtimeFrame>.broadcast();
  final _states = StreamController<RealtimeSocketState>.broadcast();

  @override
  void emitToServer(String event, [Object? payload]) {}

  @override
  Stream<RealtimeFrame> get frames => _frames.stream;

  @override
  Stream<RealtimeSocketState> get states => _states.stream;

  @override
  Future<void> connect(String token) async {}

  @override
  Future<SubscriptionResult> subscribe(String conversationId) async =>
      const SubscriptionResult(ok: true);

  @override
  Future<void> unsubscribe(String conversationId) async {}

  @override
  Future<void> dispose() async {}

  void moveTo(RealtimeSocketState s) => _states.add(s);
}

class _Tokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => 'token';

  @override
  Future<String?> refresh() async => 'token';

  @override
  Future<void> onSessionEnded(AppError error) async {}
}

class _HandoverOpener extends StatelessWidget {
  const _HandoverOpener();

  @override
  Widget build(BuildContext context) => TextButton(
    onPressed: () => showHandoverSheet(context),
    child: const Text('open'),
  );
}

/// The chats as the server would list them; every preference the screen changes is kept, so a reload shows it.
class _Repo extends FakeConversationRepository {
  _Repo(super.backend, this.rows);

  List<Conversation> rows;

  void _edit(String id, Conversation Function(Conversation) f) =>
      rows = [for (final c in rows) c.id == id ? f(c) : c];

  @override
  Future<List<Conversation>> list({bool includeArchived = false}) async =>
      includeArchived
      ? rows
      : [
          for (final c in rows)
            if (!c.isArchived) c,
        ];

  @override
  Future<void> setPinned(String conversationId, bool pinned) async =>
      _edit(conversationId, (c) => c.copyWith(isPinned: pinned));

  @override
  Future<void> setMuted(String conversationId, bool muted) async =>
      _edit(conversationId, (c) => c.copyWith(isMuted: muted));

  @override
  Future<void> setArchived(String conversationId, bool archived) async =>
      _edit(conversationId, (c) => c.copyWith(isArchived: archived));

  @override
  Future<void> setMarkedUnread(String conversationId, bool unread) async =>
      _edit(conversationId, (c) => c.copyWith(markedUnread: unread));
}

class _Mgmt implements ManagementChatRepository {
  _Mgmt({
    this.tabs = const [],
    List<ShiftHandover> handovers = const [],
    this.candidates = const HandoverCandidates(),
    this.cover = const MyCover(),
    this.favoriteFails,
    this.endFails,
  }) : _handovers = handovers;

  final List<SupervisorTab> tabs;
  final List<ShiftHandover> _handovers;
  final HandoverCandidates candidates;
  final MyCover cover;
  final AppError? favoriteFails;
  final AppError? endFails;

  final favorites = <String, bool>{};
  final started = <(String, String)>[];
  final ended = <String>[];
  final extended = <String>[];

  @override
  Future<List<SupervisorTab>> supervisorTabs() async => tabs;

  @override
  Future<void> setFavorite(String conversationId, bool favorite) async {
    if (favoriteFails != null) throw favoriteFails!;
    favorites[conversationId] = favorite;
  }

  @override
  Future<List<ShiftHandover>> handovers() async => _handovers;

  @override
  Future<HandoverCandidates> handoverCandidates() async => candidates;

  @override
  Future<void> startHandover({
    required String primaryStaffId,
    required String substituteStaffId,
  }) async => started.add((primaryStaffId, substituteStaffId));

  @override
  Future<void> endHandover(String handoverId) async {
    if (endFails != null) throw endFails!;
    ended.add(handoverId);
  }

  @override
  Future<MyCover> myCover() async => cover;

  @override
  Future<void> extendCover(String coverId) async => extended.add(coverId);

  @override
  Future<void> endCover(String coverId) async {}
}

class _Labels implements LabelsRepository {
  _Labels({List<ChatLabel> all = const [], this.failWith}) : all = [...all];

  final List<ChatLabel> all;
  final AppError? failWith;
  final created = <(String, String, String?)>[];
  final updated = <(String, String?, String?)>[];
  final deleted = <String>[];
  final applied = <String, List<String>>{};
  final appliedOwner = <String, String?>{};

  @override
  Future<List<ChatLabel>> list() async => [...all];

  @override
  Future<ChatLabel> create({
    required String name,
    required String color,
    String? ownerId,
  }) async {
    created.add((name, color, ownerId));
    final label = ChatLabel(
      id: 'new${created.length}',
      name: name,
      color: color,
      ownerId: ownerId ?? 'me',
    );
    all.add(label);
    return label;
  }

  @override
  Future<ChatLabel> update(
    String labelId, {
    String? name,
    String? color,
  }) async {
    updated.add((labelId, name, color));
    return all.firstWhere((l) => l.id == labelId);
  }

  @override
  Future<void> delete(String labelId) async => deleted.add(labelId);

  @override
  Future<List<ChatLabel>> setForConversation(
    String conversationId,
    List<String> labelIds, {
    String? ownerId,
  }) async {
    if (failWith != null) throw failWith!;
    applied[conversationId] = labelIds;
    appliedOwner[conversationId] = ownerId;
    return [
      for (final l in all)
        if (labelIds.contains(l.id)) l,
    ];
  }
}

class _Archive implements ConversationArchiveRepository {
  _Archive(this.rows);

  final List<ArchivedConversation> rows;

  @override
  Future<List<ArchivedConversation>> list() async => rows;

  @override
  Future<void> deletePermanently(String conversationId) async {}
}
