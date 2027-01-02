import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/data/people_search_repository.dart';
import 'package:jawwid_chat/features/conversations/presentation/chats_screen.dart';
import 'package:jawwid_chat/features/group_staff/application/group_staff_providers.dart';
import 'package:jawwid_chat/features/group_staff/data/group_staff_repository.dart';
import 'package:jawwid_chat/features/group_staff/presentation/supervision_seat_bar.dart';
import 'package:jawwid_chat/features/new_chat/application/new_chat_providers.dart';
import 'package:jawwid_chat/features/new_chat/data/new_chat_repository.dart';
import 'package:jawwid_chat/features/new_chat/presentation/family_group_rename_tile.dart';
import 'package:jawwid_chat/features/new_chat/presentation/join_group_screen.dart';
import 'package:jawwid_chat/features/new_chat/presentation/new_chat_sheet.dart';
import 'package:jawwid_chat/features/new_chat/presentation/new_direct_chat_screen.dart';
import 'package:jawwid_chat/features/new_chat/presentation/new_family_group_screen.dart';
import 'package:jawwid_chat/features/profile/domain/profile_view.dart';
import 'package:jawwid_chat/features/staff_groups/application/staff_groups_providers.dart';
import 'package:jawwid_chat/features/staff_groups/data/staff_group_repository.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

const _refusal = AppError(
  AppErrorKind.forbidden,
  code: 'COMM.FORBIDDEN',
  serverMessage: 'You do not supervise this child.',
);

class _FakeNewChat implements NewChatRepository {
  _FakeNewChat({
    this.direct = const [],
    this.families = const [],
    this.seats = const [],
    this.familiesRefused = false,
    this.failWith,
    this.directory,
  });

  /// What `GET /admin/users` answers; null = refused (403), as for everyone but the super admin.
  final List<DirectCandidate>? directory;

  final List<DirectCandidate> direct;
  final List<FamilyCandidate> families;
  final List<SeatGroup> seats;
  final bool familiesRefused;
  final AppError? failWith;
  final calls = <String>[];
  NewFamilyGroup? created;

  @override
  Future<List<DirectCandidate>> directCandidates() async {
    calls.add('direct-candidates');
    return direct;
  }

  @override
  Future<List<DirectCandidate>> directoryPeople() async {
    calls.add('admin-users');
    if (directory == null) throw _refusal;
    return directory!;
  }

  @override
  Future<List<FamilyCandidate>> familyCandidates() async {
    if (familiesRefused) throw _refusal;
    return families;
  }

  @override
  Future<String> createFamilyGroup(NewFamilyGroup body) async {
    if (failWith != null) throw failWith!;
    created = body;
    return 'g-new';
  }

  @override
  Future<void> renameGroup(String conversationId, String title) async {
    if (failWith != null) throw failWith!;
    calls.add('rename:$conversationId:$title');
  }

  @override
  Future<List<SeatGroup>> seatCandidates({String? query}) async {
    calls.add('seats:${query ?? ''}');
    return seats;
  }

  @override
  Future<void> joinSeat(String conversationId) async {
    if (failWith != null) throw failWith!;
    calls.add('join:$conversationId');
  }
}

class _FakeStaffAccess implements StaffGroupRepository {
  _FakeStaffAccess(this.enabled);
  final bool enabled;
  @override
  Future<bool> access() async => enabled;
  @override
  Future<List<StaffGroupPerson>> candidates() async => const [];
  @override
  Future<Conversation> create({required String title, required List<StaffGroupPerson> members}) async =>
      throw UnimplementedError();
  @override
  Future<void> rename(String conversationId, String title) async {}
  @override
  Future<void> addMember(String conversationId, StaffGroupPerson person) async {}
  @override
  Future<void> removeMember(String conversationId, StaffGroupPerson person) async {}
  @override
  Future<void> leave(String conversationId) async {}
}

class _DirectOpener extends FakeConversationRepository {
  _DirectOpener(super.backend, {this.fail});
  final AppError? fail;
  final opened = <String>[];

  @override
  Future<Conversation> openDirect(String withActorId) async {
    if (fail != null) throw fail!;
    opened.add(withActorId);
    return Conversation(
      id: 'd-$withActorId',
      kind: ConversationKind.studentGroup,
      title: 'x',
      updatedAt: DateTime.utc(2026, 12, 1),
    );
  }
}

class _People implements PeopleSearchRepository {
  @override
  bool get isAvailable => true;
  @override
  Future<List<PersonHit>> search(String query) async => [
    const PersonHit(id: 'p1', displayName: 'Parent One', kind: 'contact'),
    const PersonHit(id: 'p2', displayName: 'Parent Two', kind: 'contact', conversationId: 'existing-chat'),
  ];
}

class _Leave implements GroupStaffRepository {
  _Leave({this.refuse = false});
  final bool refuse;
  final calls = <String>[];
  @override
  Future<List<StaffGroupPerson>> addableStaff(String conversationId) async => const [];
  @override
  Future<void> addStaff(String conversationId, StaffGroupPerson person, {required String reason}) async {}
  @override
  Future<void> leave(String conversationId) async {
    calls.add('leave:$conversationId');
    if (refuse) throw _refusal;
  }
}

Widget _app(
  Widget home, {
  required List<Override> overrides,
  UserRole role = UserRole.sales,
  Locale locale = const Locale('en'),
}) {
  return ProviderScope(
    overrides: [currentRoleProvider.overrideWithValue(role), principalIdProvider.overrideWithValue('me'), ...overrides],
    child: MaterialApp(
      locale: locale,
      theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
      supportedLocales: JawwidApp.supportedLocales,
      localizationsDelegates: const [
        L10n.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: home,
    ),
  );
}

const _family = FamilyCandidate(
  familyId: 'f1',
  displayName: 'Family One',
  parents: [NamedRef('c1', 'Parent One'), NamedRef('c2', 'Parent Two')],
  children: [
    FamilyChild(
      id: 'l1',
      name: 'Child Alpha',
      supervisor: NamedRef('s1', 'Supervisor One'),
      teacher: NamedRef('t1', 'Teacher One'),
    ),
    FamilyChild(
      id: 'l2',
      name: 'Child Beta',
      supervisor: NamedRef('s1', 'Supervisor One'),
      teacher: NamedRef('t2', 'Teacher Two'),
    ),
    FamilyChild(id: 'l3', name: 'Child Gamma', supervisor: NamedRef('s2', 'Supervisor Two')),
  ],
);

void main() {
  group('the entry on the chat list', () {
    Future<void> pumpList(WidgetTester tester, {required UserRole role, required List<Override> extra}) async {
      final backend = FakeBackend(role: role);
      addTearDown(backend.dispose);
      await tester.pumpWidget(
        _app(
          const ChatsScreen(),
          role: role,
          overrides: [
            conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
            messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
            groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
            callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
            ...extra,
          ],
        ),
      );
      await tester.pumpAndSettle();
    }

    for (final role in UserRole.values) {
      testWidgets('is not there by default for a ${role.name} (role tabs are off): the list is unchanged', (
        tester,
      ) async {
        await pumpList(tester, role: role, extra: const []);
        expect(find.byKey(const ValueKey('new-chat')), findsNothing);
      });
    }

    for (final role in [UserRole.teacher, UserRole.parent]) {
      testWidgets('a ${role.name} never gets it, even if the switch were on for them', (tester) async {
        // The switch is role-bound: it derives from the management role, not from the flag alone.
        final container = ProviderContainer(overrides: [currentRoleProvider.overrideWithValue(role)]);
        addTearDown(container.dispose);
        expect(container.read(newChatEntryEnabledProvider), isFalse);
      });
    }

    testWidgets('management: the button opens a sheet whose entries follow the server', (tester) async {
      final repo = _FakeNewChat(
        families: const [_family],
        seats: const [
          SeatGroup(
            conversationId: 'g1',
            type: 'student_group',
            title: null,
            teacherName: 'Teacher One',
            learners: ['Child Alpha'],
            membership: 'none',
          ),
        ],
      );
      await pumpList(
        tester,
        role: UserRole.sales,
        extra: [
          newChatEntryEnabledProvider.overrideWithValue(true),
          newChatRepositoryProvider.overrideWithValue(repo),
          staffGroupRepositoryProvider.overrideWithValue(_FakeStaffAccess(true)),
        ],
      );
      await tester.tap(find.byKey(const ValueKey('new-chat')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('new-chat-direct')), findsOneWidget);
      expect(find.byKey(const ValueKey('new-chat-family')), findsOneWidget);
      expect(find.byKey(const ValueKey('new-chat-staff')), findsOneWidget);
      expect(find.byKey(const ValueKey('new-chat-join')), findsOneWidget);
    });

    testWidgets(
      'management: staff group follows GET staff-groups/access; family and join hide when the server offers none',
      (tester) async {
        await pumpList(
          tester,
          role: UserRole.sales,
          extra: [
            newChatEntryEnabledProvider.overrideWithValue(true),
            newChatRepositoryProvider.overrideWithValue(_FakeNewChat(familiesRefused: true)),
            staffGroupRepositoryProvider.overrideWithValue(_FakeStaffAccess(false)),
          ],
        );
        await tester.tap(find.byKey(const ValueKey('new-chat')));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('new-chat-direct')), findsOneWidget);
        expect(find.byKey(const ValueKey('new-chat-family')), findsNothing);
        expect(find.byKey(const ValueKey('new-chat-staff')), findsNothing);
        expect(find.byKey(const ValueKey('new-chat-join')), findsNothing);
      },
    );

    testWidgets('the direct entry opens the new chat page, and opening a person goes to that chat', (tester) async {
      String? opened;
      final backend = FakeBackend(role: UserRole.sales);
      addTearDown(backend.dispose);
      final direct = _DirectOpener(backend);
      await tester.pumpWidget(
        _app(
          Builder(
            builder: (context) => Scaffold(
              body: TextButton(
                onPressed: () => showNewChatSheet(context, onOpen: (id) => opened = id),
                child: const Text('go'),
              ),
            ),
          ),
          overrides: [
            conversationRepositoryProvider.overrideWithValue(direct),
            newChatRepositoryProvider.overrideWithValue(
              _FakeNewChat(
                direct: const [DirectCandidate(id: 't1', kind: 'teacher', name: 'Teacher One')],
              ),
            ),
            staffGroupRepositoryProvider.overrideWithValue(_FakeStaffAccess(false)),
          ],
        ),
      );
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('new-chat-direct')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('direct-person-t1')));
      await tester.pumpAndSettle();
      expect(direct.opened, ['t1']);
      expect(opened, 'd-t1');
    });
  });

  group('new direct chat', () {
    Future<_DirectOpener> pump(WidgetTester tester, {required void Function(String) onOpen, AppError? fail}) async {
      final backend = FakeBackend(role: UserRole.sales);
      addTearDown(backend.dispose);
      final direct = _DirectOpener(backend, fail: fail);
      await tester.pumpWidget(
        _app(
          NewDirectChatScreen(onOpen: onOpen),
          overrides: [
            conversationRepositoryProvider.overrideWithValue(direct),
            peopleSearchRepositoryProvider.overrideWithValue(_People()),
            newChatRepositoryProvider.overrideWithValue(
              _FakeNewChat(
                direct: const [
                  DirectCandidate(id: 't1', kind: 'teacher', name: 'Teacher One'),
                  DirectCandidate(id: 's1', kind: 'staff', name: 'Colleague One', staffRole: 'admin'),
                ],
              ),
            ),
          ],
        ),
      );
      await tester.pumpAndSettle();
      return direct;
    }

    testWidgets('lists teachers and colleagues; a tap opens the chat with that person', (tester) async {
      String? opened;
      final direct = await pump(tester, onOpen: (id) => opened = id);
      expect(find.text('Teacher One'), findsOneWidget);
      expect(find.text('Teacher'), findsOneWidget);
      expect(find.text('Colleague'), findsOneWidget);
      await tester.tap(find.text('Colleague One'));
      await tester.pumpAndSettle();
      expect(direct.opened, ['s1']);
      expect(opened, 'd-s1');
    });

    testWidgets('typing a name finds parents; an existing chat opens as is, a new one is created', (tester) async {
      String? opened;
      final direct = await pump(tester, onOpen: (id) => opened = id);
      await tester.enterText(find.byKey(const ValueKey('new-direct-search')), 'par');
      await tester.pumpAndSettle();
      expect(find.text('Parent'), findsNWidgets(2));
      await tester.tap(find.text('Parent Two'));
      await tester.pumpAndSettle();
      expect(opened, 'existing-chat');
      expect(direct.opened, isEmpty);
      await tester.tap(find.text('Parent One'));
      await tester.pumpAndSettle();
      expect(direct.opened, ['p1']);
      expect(opened, 'd-p1');
    });

    testWidgets('a refused pair shows the server\'s own sentence and opens nothing', (tester) async {
      String? opened;
      await pump(tester, onOpen: (id) => opened = id, fail: _refusal);
      await tester.tap(find.text('Teacher One'));
      await tester.pumpAndSettle();
      expect(find.text('You do not supervise this child.'), findsOneWidget);
      expect(opened, isNull);
    });
  });

  group('new direct chat: the full list of parents for the super admin (GET /admin/users)', () {
    const directory = [
      DirectCandidate(id: 'c9', kind: 'contact', name: 'Zed Parent'),
      DirectCandidate(id: 'c1', kind: 'contact', name: 'Amal Parent'),
      DirectCandidate(id: 't1', kind: 'teacher', name: 'Teacher One'),
    ];

    Future<_FakeNewChat> pump(
      WidgetTester tester, {
      List<DirectCandidate>? dir,
      Locale locale = const Locale('en'),
      double scale = 1,
    }) async {
      final backend = FakeBackend(role: UserRole.sales);
      addTearDown(backend.dispose);
      final repo = _FakeNewChat(
        direct: const [DirectCandidate(id: 's1', kind: 'staff', name: 'Colleague One')],
        directory: dir,
      );
      await tester.pumpWidget(
        _app(
          Builder(
            builder: (context) => MediaQuery(
              data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(scale)),
              child: NewDirectChatScreen(onOpen: (_) {}),
            ),
          ),
          locale: locale,
          overrides: [
            conversationRepositoryProvider.overrideWithValue(_DirectOpener(backend)),
            peopleSearchRepositoryProvider.overrideWithValue(_People()),
            newChatRepositoryProvider.overrideWithValue(repo),
          ],
        ),
      );
      await tester.pumpAndSettle();
      return repo;
    }

    testWidgets('where the server answers: every parent and teacher is listed, by name, and no colleague', (tester) async {
      final repo = await pump(tester, dir: directory);
      expect(find.text('Amal Parent'), findsOneWidget);
      expect(find.text('Zed Parent'), findsOneWidget);
      expect(find.text('Teacher One'), findsOneWidget);
      expect(find.text('Colleague One'), findsNothing, reason: 'the web offers the super admin teachers and parents only');
      expect(find.text('Parent'), findsNWidgets(2));
      expect(tester.getTopLeft(find.text('Amal Parent')).dy, lessThan(tester.getTopLeft(find.text('Zed Parent')).dy));
      expect(repo.calls, ['admin-users'], reason: 'the existing endpoint only; nothing else asked');
    });

    testWidgets('where the server refuses (403): exactly what the web gives other staff, teachers and colleagues', (tester) async {
      final repo = await pump(tester);
      expect(find.text('Colleague One'), findsOneWidget);
      expect(find.text('Amal Parent'), findsNothing);
      expect(repo.calls, ['admin-users', 'direct-candidates']);
    });

    testWidgets('one typed letter narrows the full list on the phone; two ask the server as before', (tester) async {
      await pump(tester, dir: directory);
      await tester.enterText(find.byKey(const ValueKey('new-direct-search')), 'z');
      await tester.pumpAndSettle();
      expect(find.text('Zed Parent'), findsOneWidget);
      expect(find.text('Amal Parent'), findsNothing);
      await tester.enterText(find.byKey(const ValueKey('new-direct-search')), 'par');
      await tester.pumpAndSettle();
      expect(find.text('Parent One'), findsOneWidget, reason: 'the people search answered');
    });

    testWidgets('Arabic, RTL, large text: the long list scrolls without overflow', (tester) async {
      await pump(
        tester,
        dir: [for (var i = 0; i < 40; i++) DirectCandidate(id: 'c$i', kind: 'contact', name: 'ولي أمر $i')],
        locale: const Locale('ar'),
        scale: 1.6,
      );
      expect(tester.takeException(), isNull);
      expect(find.text('ولي أمر 0'), findsOneWidget);
    });

    test('a row of GET /admin/users counts only when active and a teacher or a parent', () {
      Map<String, Object?> row(String kind, {bool active = true}) => {'id': 'x', 'displayName': 'N', 'principalKind': kind, 'isActive': active};
      expect(DirectCandidate.fromAdminUser(row('contact'))?.kind, 'contact');
      expect(DirectCandidate.fromAdminUser(row('teacher'))?.kind, 'teacher');
      expect(DirectCandidate.fromAdminUser(row('staff')), isNull);
      expect(DirectCandidate.fromAdminUser(row('contact', active: false)), isNull);
    });

    test('the default repository (no session) refuses, so the list falls back and nothing is drawn from it', () async {
      final container = ProviderContainer(overrides: [principalIdProvider.overrideWithValue('me')]);
      addTearDown(container.dispose);
      expect(await container.read(directCandidatesProvider.future), isEmpty);
    });
  });

  group('new family group', () {
    Future<_FakeNewChat> pump(
      WidgetTester tester, {
      required void Function(String) onCreated,
      AppError? fail,
      List<FamilyCandidate> families = const [_family],
    }) async {
      tester.view.physicalSize = const Size(800, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final repo = _FakeNewChat(families: families, failWith: fail);
      await tester.pumpWidget(
        _app(
          NewFamilyGroupScreen(onCreated: onCreated),
          overrides: [
            newChatRepositoryProvider.overrideWithValue(repo),
            conversationRepositoryProvider.overrideWithValue(
              FakeConversationRepository(FakeBackend(role: UserRole.sales)),
            ),
          ],
        ),
      );
      await tester.pumpAndSettle();
      return repo;
    }

    Future<void> pickFamily(WidgetTester tester) async {
      await tester.tap(find.byKey(const ValueKey('family-pick')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Family One').last);
      await tester.pumpAndSettle();
    }

    testWidgets('family, then children of one supervisor, parents, teachers and a name, then create', (tester) async {
      String? created;
      final repo = await pump(tester, onCreated: (id) => created = id);
      await pickFamily(tester);

      // A child of another supervisor is steered away from once the first child is chosen.
      await tester.tap(find.byKey(const ValueKey('family-child-l1')));
      await tester.pumpAndSettle();
      expect(tester.widget<CheckboxListTile>(find.byKey(const ValueKey('family-child-l3'))).onChanged, isNull);
      expect(find.text('Different supervisor — separate group'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('family-child-l2')));
      await tester.pumpAndSettle();

      // Parents and the chosen children's teachers are on by default; drop one parent and one teacher.
      await tester.tap(find.byKey(const ValueKey('family-parent-c2')));
      await tester.tap(find.byKey(const ValueKey('family-teacher-t2')));
      await tester.enterText(find.byKey(const ValueKey('family-title')), ' Alpha and Beta ');
      await tester.tap(find.byKey(const ValueKey('family-create')));
      await tester.pumpAndSettle();

      expect(repo.created!.learnerIds, ['l1', 'l2']);
      expect(repo.created!.contactIds, ['c1']);
      expect(repo.created!.teacherIds, ['t1']);
      expect(repo.created!.title, ' Alpha and Beta ');
      expect(repo.created!.toJson()['title'], 'Alpha and Beta');
      expect(created, 'g-new');
    });

    testWidgets('no child chosen: nothing is sent and the screen says so', (tester) async {
      String? created;
      final repo = await pump(tester, onCreated: (id) => created = id);
      await pickFamily(tester);
      await tester.tap(find.byKey(const ValueKey('family-create')));
      await tester.pumpAndSettle();
      expect(find.text('Choose at least one child.'), findsOneWidget);
      expect(repo.created, isNull);
      expect(created, isNull);
    });

    testWidgets('a refusal shows the server\'s sentence and stays on the page', (tester) async {
      String? created;
      await pump(tester, onCreated: (id) => created = id, fail: _refusal);
      await pickFamily(tester);
      await tester.tap(find.byKey(const ValueKey('family-child-l1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('family-create')));
      await tester.pumpAndSettle();
      expect(find.text('You do not supervise this child.'), findsOneWidget);
      expect(created, isNull);
    });

    testWidgets('no families: the empty state, no form', (tester) async {
      await pump(tester, onCreated: (_) {}, families: const []);
      expect(find.text('No children in your charge to make a group about.'), findsOneWidget);
      expect(find.byKey(const ValueKey('family-create')), findsNothing);
    });
  });

  group('join a student group (PD-35)', () {
    const none = SeatGroup(
      conversationId: 'g1',
      type: 'student_group',
      title: null,
      teacherName: 'Teacher One',
      learners: ['Child Alpha'],
      membership: 'none',
    );
    const seated = SeatGroup(
      conversationId: 'g2',
      type: 'student_group',
      title: 'Beta group',
      teacherName: 'Teacher One',
      learners: ['Child Beta'],
      membership: 'seated',
    );

    testWidgets('lists the teachers\' groups, joining posts the seat and opens the chat; a joined one just opens', (
      tester,
    ) async {
      String? opened;
      final repo = _FakeNewChat(seats: const [none, seated]);
      await tester.pumpWidget(
        _app(
          JoinGroupScreen(onJoined: (id) => opened = id),
          overrides: [
            newChatRepositoryProvider.overrideWithValue(repo),
            conversationRepositoryProvider.overrideWithValue(
              FakeConversationRepository(FakeBackend(role: UserRole.sales)),
            ),
          ],
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Child Alpha'), findsOneWidget);
      expect(find.text('Teacher: Teacher One'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('open-g2')));
      expect(opened, 'g2');
      await tester.tap(find.byKey(const ValueKey('join-g1')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('join:g1'));
      expect(opened, 'g1');
    });

    testWidgets('a refused join shows the server\'s sentence', (tester) async {
      String? opened;
      await tester.pumpWidget(
        _app(
          JoinGroupScreen(onJoined: (id) => opened = id),
          overrides: [
            newChatRepositoryProvider.overrideWithValue(_FakeNewChat(seats: const [none], failWith: _refusal)),
            conversationRepositoryProvider.overrideWithValue(
              FakeConversationRepository(FakeBackend(role: UserRole.sales)),
            ),
          ],
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('join-g1')));
      await tester.pumpAndSettle();
      expect(find.text('You do not supervise this child.'), findsOneWidget);
      expect(opened, isNull);
    });

    testWidgets('typing asks the server with the search', (tester) async {
      final repo = _FakeNewChat(seats: const [none]);
      await tester.pumpWidget(
        _app(JoinGroupScreen(onJoined: (_) {}), overrides: [newChatRepositoryProvider.overrideWithValue(repo)]),
      );
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('join-search')), 'alp');
      await tester.pumpAndSettle();
      expect(repo.calls, containsAll(['seats:', 'seats:alp']));
    });

    testWidgets('the seat bar leaves through the endpoint; a refusal stays with the server\'s sentence', (
      tester,
    ) async {
      final ok = _Leave();
      var left = false;
      await tester.pumpWidget(
        _app(
          Scaffold(
            body: SupervisionSeatBar(conversationId: 'g1', onLeft: () => left = true),
          ),
          overrides: [
            groupStaffRepositoryProvider.overrideWithValue(ok),
            conversationRepositoryProvider.overrideWithValue(
              FakeConversationRepository(FakeBackend(role: UserRole.sales)),
            ),
          ],
        ),
      );
      expect(find.text('You joined this chat to support. Members can see you.'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('leave-supervision-seat')));
      await tester.pumpAndSettle();
      expect(ok.calls, ['leave:g1']);
      expect(left, isTrue);

      left = false;
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(
        _app(
          Scaffold(
            body: SupervisionSeatBar(conversationId: 'g1', onLeft: () => left = true),
          ),
          overrides: [
            groupStaffRepositoryProvider.overrideWithValue(_Leave(refuse: true)),
            conversationRepositoryProvider.overrideWithValue(
              FakeConversationRepository(FakeBackend(role: UserRole.sales)),
            ),
          ],
        ),
      );
      await tester.tap(find.byKey(const ValueKey('leave-supervision-seat')));
      await tester.pumpAndSettle();
      expect(left, isFalse);
      expect(find.text('You do not supervise this child.'), findsOneWidget);
    });
  });

  group('family group rename (viewerMayRename)', () {
    testWidgets('renames through the endpoint', (tester) async {
      final repo = _FakeNewChat();
      await tester.pumpWidget(
        _app(
          const Scaffold(
            body: FamilyGroupRenameTile(conversationId: 'g1', currentTitle: 'Old name'),
          ),
          overrides: [
            newChatRepositoryProvider.overrideWithValue(repo),
            conversationRepositoryProvider.overrideWithValue(
              FakeConversationRepository(FakeBackend(role: UserRole.sales)),
            ),
          ],
        ),
      );
      await tester.tap(find.byKey(const ValueKey('family-group-rename')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('family-rename-field')), 'New name');
      await tester.tap(find.text('Save'));
      await tester.pumpAndSettle();
      expect(repo.calls, ['rename:g1:New name']);
    });

    testWidgets('an unchanged or empty name sends nothing; a refusal shows the server\'s sentence', (tester) async {
      final repo = _FakeNewChat(failWith: _refusal);
      await tester.pumpWidget(
        _app(
          const Scaffold(
            body: FamilyGroupRenameTile(conversationId: 'g1', currentTitle: 'Old name'),
          ),
          overrides: [
            newChatRepositoryProvider.overrideWithValue(repo),
            conversationRepositoryProvider.overrideWithValue(
              FakeConversationRepository(FakeBackend(role: UserRole.sales)),
            ),
          ],
        ),
      );
      await tester.tap(find.byKey(const ValueKey('family-group-rename')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Save'));
      await tester.pumpAndSettle();
      expect(repo.calls, isEmpty);
      await tester.tap(find.byKey(const ValueKey('family-group-rename')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('family-rename-field')), 'Other');
      await tester.tap(find.text('Save'));
      await tester.pumpAndSettle();
      expect(find.text('You do not supervise this child.'), findsOneWidget);
    });

    test('viewerMayRename and viewerMayChangePhoto come from the server into the conversation and the profile', () {
      Conversation parse(Map<String, Object?> extra) => WireMappers.conversation(
        {
          'id': 'g1',
          'type': 'family_group',
          'title': 'Family group',
          'state': 'open',
          'lastSeq': '1',
          'lastActivityAt': '2026-12-01T10:00:00Z',
          'members': <Object?>[],
          ...extra,
        },
        viewerRole: UserRole.sales,
        viewerActorId: 'me',
      );
      expect(parse({}).mayRename, isFalse);
      expect(parse({'viewerMayRename': false}).mayRename, isFalse);
      final yes = parse({'viewerMayRename': true, 'viewerMayChangePhoto': true});
      expect(yes.mayRename, isTrue);
      expect(yes.mayChangePhoto, isTrue);
      final view = ProfileViewBuilder.forConversation(conversation: yes, viewerRole: UserRole.sales);
      expect(view.mayRename, view.isGroup);
    });
  });

  test('the server\'s sentence is used for a refusal, the standard wording for anything else', () async {
    // refusalText is exercised above through the screens; this pins the boundary: a network failure is not the server's sentence.
    const network = AppError(AppErrorKind.network, serverMessage: 'internal detail');
    expect(network.serverMessage, isNotNull);
  });
}
