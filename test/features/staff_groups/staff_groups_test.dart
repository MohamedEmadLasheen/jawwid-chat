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
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/presentation/chats_screen.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/features/staff_groups/application/staff_group_grouping.dart';
import 'package:jawwid_chat/features/staff_groups/application/staff_groups_providers.dart';
import 'package:jawwid_chat/features/staff_groups/data/staff_group_repository.dart';
import 'package:jawwid_chat/features/staff_groups/presentation/new_staff_group_screen.dart';
import 'package:jawwid_chat/features/staff_groups/presentation/staff_group_info_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

class _FakeStaffGroups implements StaffGroupRepository {
  _FakeStaffGroups({this.enabled = true, this.people = const [], this.refusal});

  /// When set, every change is refused with this (the server's own sentence reaches the screen).
  final AppError? refusal;

  final bool enabled;
  final List<StaffGroupPerson> people;
  final calls = <String>[];
  Map<String, Object?>? created;

  @override
  Future<bool> access() async => enabled;

  @override
  Future<List<StaffGroupPerson>> candidates() async => people;

  @override
  Future<Conversation> create({required String title, required List<StaffGroupPerson> members}) async {
    created = {'title': title, 'members': [for (final m in members) m.toMember()]};
    return Conversation(
      id: 'new1',
      kind: ConversationKind.studentGroup,
      title: title,
      updatedAt: DateTime.utc(2026, 12, 17),
      isStaffGroup: true,
    );
  }

  @override
  Future<void> rename(String conversationId, String title) async {
    if (refusal != null) throw refusal!;
    calls.add('rename:$conversationId:$title');
  }
  @override
  Future<void> addMember(String conversationId, StaffGroupPerson p) async =>
      calls.add('add:$conversationId:${p.actorId}:${p.actorKind}');
  @override
  Future<void> removeMember(String conversationId, StaffGroupPerson p) async =>
      calls.add('remove:$conversationId:${p.actorId}:${p.actorKind}');
  @override
  Future<void> leave(String conversationId) async => calls.add('leave:$conversationId');
}

class _ListWithStaffGroup extends FakeConversationRepository {
  _ListWithStaffGroup(super.backend);

  @override
  Future<List<Conversation>> list({bool includeArchived = false}) async => [
        ...await super.list(includeArchived: includeArchived),
        Conversation(
          id: 'sg1',
          kind: ConversationKind.studentGroup,
          title: 'Staff planning',
          updatedAt: DateTime.utc(2026, 12, 17),
          isStaffGroup: true,
        ),
      ];
}

class _Groups implements GroupRepository {
  _Groups(this.members);
  final List<GroupMember> members;
  final String title = 'Staff planning';

  @override
  Future<StudentGroup> group(String conversationId) async => StudentGroup(
        conversationId: conversationId,
        learner: LearnerRef(id: '', displayName: title),
        members: members,
      );
}

const _me = GroupMember(id: 'me', displayName: 'Me', role: ParticipantRole.admin, actorKind: 'staff');
const _admin = GroupMember(
    id: 'me', displayName: 'Me', role: ParticipantRole.admin, actorKind: 'staff', isGroupAdmin: true);
const _teacher = GroupMember(id: 't1', displayName: 'Mona', role: ParticipantRole.teacher, actorKind: 'teacher');
const _colleague = GroupMember(id: 's2', displayName: 'Omar', role: ParticipantRole.admin, actorKind: 'staff');

Widget _harness({
  required UserRole role,
  required Widget child,
  required StaffGroupRepository repo,
  GroupRepository? groups,
  bool superAdmin = false,
  bool withStaffGroupInList = false,
  List<Override> extra = const [],
}) {
  final backend = FakeBackend(role: role);
  addTearDown(backend.dispose);
  return ProviderScope(
    overrides: [
      currentRoleProvider.overrideWithValue(role),
      isSuperAdminProvider.overrideWithValue(superAdmin),
      viewerActorIdProvider.overrideWithValue(() => 'me'),
      conversationRepositoryProvider.overrideWithValue(
        withStaffGroupInList ? _ListWithStaffGroup(backend) : FakeConversationRepository(backend),
      ),
      messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
      groupRepositoryProvider.overrideWithValue(groups ?? FakeGroupRepository(backend)),
      callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
      staffGroupRepositoryProvider.overrideWithValue(repo),
      ...extra,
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
      home: child,
    ),
  );
}

void main() {
  const entry = ValueKey('new-staff-group');

  group('the "جروب جديد" entry on the chat list', () {
    for (final role in [UserRole.teacher, UserRole.parent]) {
      testWidgets('is hidden for a ${role.name}, even with the flag on', (tester) async {
        await tester.pumpWidget(_harness(role: role, repo: _FakeStaffGroups(), child: const ChatsScreen()));
        await tester.pumpAndSettle();
        expect(find.byKey(entry), findsNothing);
      });
    }

    testWidgets('is hidden for staff when the flag is off', (tester) async {
      await tester.pumpWidget(
          _harness(role: UserRole.sales, repo: _FakeStaffGroups(enabled: false), child: const ChatsScreen()));
      await tester.pumpAndSettle();
      expect(find.byKey(entry), findsNothing);
    });

    testWidgets('is shown for staff when the flag is on', (tester) async {
      await tester.pumpWidget(_harness(role: UserRole.sales, repo: _FakeStaffGroups(), child: const ChatsScreen()));
      await tester.pumpAndSettle();
      expect(find.byKey(entry), findsOneWidget);
      expect(find.byTooltip('جروب جديد'), findsOneWidget);
    });
  });

  group('staff_group conversations in the list', () {
    Future<List<String>> listed(WidgetTester tester, UserRole role, bool enabled) async {
      await tester.pumpWidget(_harness(
        role: role,
        repo: _FakeStaffGroups(enabled: enabled),
        withStaffGroupInList: true,
        child: const ChatsScreen(),
      ));
      await tester.pumpAndSettle();
      return [for (final t in tester.widgetList<ConversationTile>(find.byType(ConversationTile))) t.conversation.id];
    }

    testWidgets('flag off: not listed at all', (tester) async {
      expect(await listed(tester, UserRole.sales, false), isNot(contains('sg1')));
    });

    testWidgets('flag on: listed for staff', (tester) async {
      expect(await listed(tester, UserRole.sales, true), contains('sg1'));
    });

    testWidgets('flag on: a teacher member sees it too', (tester) async {
      expect(await listed(tester, UserRole.teacher, true), contains('sg1'));
    });
  });

  test('wire: staff_group is a group, flagged, with the admin bit on members', () {
    final c = WireMappers.conversation(
      {'id': 'g', 'type': 'staff_group', 'title': 'T', 'lastActivityAt': '2026-12-17T10:00:00.000Z'},
      viewerRole: UserRole.sales,
    );
    expect(c.kind, ConversationKind.studentGroup);
    expect(c.isStaffGroup, isTrue);
    expect(c.copyWith(isPinned: true).isStaffGroup, isTrue);
    expect(WireMappers.groupMember({'actorId': 'a', 'isGroupAdmin': true}).isGroupAdmin, isTrue);
    expect(WireMappers.groupMember({'actorId': 'a'}).isGroupAdmin, isFalse);
  });

  group('the picker', () {
    test('never offers a parent, groups by department with teachers last, and skips chosen people', () {
      final options = groupedPickerOptions(
        const [
          StaffGroupPerson(actorId: 't1', actorKind: 'teacher', name: 'Mona'),
          StaffGroupPerson(actorId: 's1', actorKind: 'staff', name: 'Ali', department: 'Sales'),
          StaffGroupPerson(actorId: 's2', actorKind: 'staff', name: 'Omar'),
          StaffGroupPerson(actorId: 'p1', actorKind: 'contact', name: 'A Parent'),
          StaffGroupPerson(actorId: 's3', actorKind: 'staff', name: 'Chosen', department: 'Sales'),
        ],
        excludeIds: {'s3'},
        teachersLabel: 'المعلمون',
        otherStaffLabel: 'موظفون آخرون',
      );
      expect(options.map((o) => o.value.actorId), ['s1', 's2', 't1']);
      expect(options.first.hint, 'Sales');
      expect(options.last.hint, 'المعلمون');
    });

    test('a parent row from the server is dropped on parse', () {
      expect(StaffGroupPerson.fromJson({'actorId': 'p', 'actorKind': 'contact', 'name': 'x'}), isNull);
      expect(StaffGroupPerson.fromJson({'actorId': 'p', 'actorKind': 'parent', 'name': 'x'}), isNull);
    });
  });

  group('creating a group', () {
    testWidgets('posts the name and the chosen people, grouped picker included', (tester) async {
      final repo = _FakeStaffGroups(people: const [
        StaffGroupPerson(actorId: 's1', actorKind: 'staff', name: 'Ali', department: 'Sales'),
        StaffGroupPerson(actorId: 't1', actorKind: 'teacher', name: 'Mona'),
      ]);
      String? createdId;
      await tester.pumpWidget(_harness(
        role: UserRole.sales,
        repo: repo,
        child: NewStaffGroupScreen(onCreated: (id) => createdId = id),
      ));
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), 'التخطيط');
      for (final name in ['Ali', 'Mona']) {
        await tester.tap(find.text('إضافة أشخاص'));
        await tester.pumpAndSettle();
        await tester.tap(find.text(name).last);
        await tester.pumpAndSettle();
      }
      expect(find.byType(InputChip), findsNWidgets(2));

      await tester.tap(find.text('إنشاء الجروب'));
      await tester.pumpAndSettle();

      expect(repo.created, {
        'title': 'التخطيط',
        'members': [
          {'actorId': 's1', 'actorKind': 'staff'},
          {'actorId': 't1', 'actorKind': 'teacher'},
        ],
      });
      expect(createdId, 'new1');
    });

    testWidgets('needs a name and at least one person', (tester) async {
      final repo = _FakeStaffGroups();
      await tester.pumpWidget(_harness(role: UserRole.sales, repo: repo, child: const NewStaffGroupScreen()));
      await tester.pumpAndSettle();
      await tester.tap(find.text('إنشاء الجروب'));
      await tester.pumpAndSettle();
      expect(find.text('اكتب اسم الجروب'), findsOneWidget);
      expect(repo.created, isNull);
    });

    for (final role in [UserRole.teacher, UserRole.parent]) {
      testWidgets('shows nothing for a ${role.name} who opens it anyway', (tester) async {
        await tester.pumpWidget(_harness(role: role, repo: _FakeStaffGroups(), child: const NewStaffGroupScreen()));
        await tester.pumpAndSettle();
        expect(find.byType(TextField), findsNothing);
        expect(find.text('إنشاء الجروب'), findsNothing);
      });
    }

    testWidgets('shows nothing for staff when the flag is off', (tester) async {
      await tester.pumpWidget(
          _harness(role: UserRole.sales, repo: _FakeStaffGroups(enabled: false), child: const NewStaffGroupScreen()));
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsNothing);
    });
  });

  group('group info', () {
    testWidgets('the group admin renames, adds, removes and leaves', (tester) async {
      final repo = _FakeStaffGroups(people: const [
        StaffGroupPerson(actorId: 's9', actorKind: 'staff', name: 'Nour', department: 'Sales'),
        StaffGroupPerson(actorId: 's2', actorKind: 'staff', name: 'Omar'),
      ]);
      var left = false;
      await tester.pumpWidget(_harness(
        role: UserRole.sales,
        repo: repo,
        groups: _Groups(const [_admin, _teacher, _colleague]),
        child: StaffGroupInfoScreen(conversationId: 'g1', onLeft: () => left = true),
      ));
      await tester.pumpAndSettle();

      // rename
      await tester.tap(find.byTooltip('تغيير اسم الجروب'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'اسم جديد');
      await tester.tap(find.text('حفظ'));
      await tester.pumpAndSettle();

      // add (Omar is already a member and is not offered)
      await tester.tap(find.text('إضافة أشخاص'));
      await tester.pumpAndSettle();
      expect(find.text('Omar'), findsNWidgets(1)); // the member row only
      await tester.tap(find.text('Nour'));
      await tester.pumpAndSettle();

      // remove the teacher
      await tester.tap(find.byTooltip('إزالة من الجروب').first);
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('إزالة من الجروب')));
      await tester.pumpAndSettle();

      // leave
      await tester.tap(find.text('مغادرة الجروب'));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('مغادرة الجروب')));
      await tester.pumpAndSettle();

      expect(repo.calls, [
        'rename:g1:اسم جديد',
        'add:g1:s9:staff',
        'remove:g1:t1:teacher',
        'leave:g1',
      ]);
      expect(left, isTrue);
    });

    testWidgets('a refused rename shows the server\'s own sentence, not a generic failure', (tester) async {
      final repo = _FakeStaffGroups(
        refusal: const AppError(AppErrorKind.forbidden, code: 'COMM.FORBIDDEN', serverMessage: 'Only the group admin may rename it.'),
      );
      await tester.pumpWidget(_harness(
        role: UserRole.sales,
        repo: repo,
        groups: _Groups(const [_admin, _teacher]),
        child: const StaffGroupInfoScreen(conversationId: 'g1'),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('تغيير اسم الجروب'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'اسم جديد');
      await tester.tap(find.text('حفظ'));
      await tester.pumpAndSettle();
      expect(find.text('Only the group admin may rename it.'), findsOneWidget);
    });

    testWidgets('a plain member can only leave', (tester) async {
      final repo = _FakeStaffGroups();
      await tester.pumpWidget(_harness(
        role: UserRole.teacher,
        repo: repo,
        groups: _Groups(const [_me, _colleague]),
        child: const StaffGroupInfoScreen(conversationId: 'g1'),
      ));
      await tester.pumpAndSettle();
      expect(find.byTooltip('تغيير اسم الجروب'), findsNothing);
      expect(find.text('إضافة أشخاص'), findsNothing);
      expect(find.byTooltip('إزالة من الجروب'), findsNothing);
      expect(find.text('مغادرة الجروب'), findsOneWidget);
    });

    testWidgets('the super admin manages without being group admin', (tester) async {
      await tester.pumpWidget(_harness(
        role: UserRole.sales,
        superAdmin: true,
        repo: _FakeStaffGroups(),
        groups: _Groups(const [_me, _colleague]),
        child: const StaffGroupInfoScreen(conversationId: 'g1'),
      ));
      await tester.pumpAndSettle();
      expect(find.byTooltip('تغيير اسم الجروب'), findsOneWidget);
      expect(find.text('إضافة أشخاص'), findsOneWidget);
    });

    testWidgets('flag off: shows nothing', (tester) async {
      await tester.pumpWidget(_harness(
        role: UserRole.sales,
        repo: _FakeStaffGroups(enabled: false),
        groups: _Groups(const [_admin, _colleague]),
        child: const StaffGroupInfoScreen(conversationId: 'g1'),
      ));
      await tester.pumpAndSettle();
      expect(find.text('مغادرة الجروب'), findsNothing);
      expect(find.byType(ListTile), findsNothing);
    });
  });
}
