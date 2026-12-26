import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/features/group_staff/application/group_staff_providers.dart';
import 'package:jawwid_chat/features/group_staff/data/group_staff_repository.dart';
import 'package:jawwid_chat/features/group_staff/presentation/add_staff_to_group_tile.dart';
import 'package:jawwid_chat/features/group_staff/presentation/added_staff_seat_bar.dart';
import 'package:jawwid_chat/features/messages/presentation/system_message_text.dart';
import 'package:jawwid_chat/features/staff_groups/data/staff_group_repository.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

const _omar = StaffGroupPerson(
  actorId: 's9',
  actorKind: 'staff',
  name: 'عمر إشراف',
  department: 'إشراف المعلمين',
);
const _nada = StaffGroupPerson(
  actorId: 's8',
  actorKind: 'staff',
  name: 'ندى',
  department: 'المبيعات',
);

class _FakeGroupStaff implements GroupStaffRepository {
  _FakeGroupStaff({
    this.people = const [_omar, _nada],
    this.refuse = false,
    this.addFails = false,
  });

  final List<StaffGroupPerson> people;
  final bool refuse;
  final bool addFails;
  final calls = <String>[];

  @override
  Future<List<StaffGroupPerson>> addableStaff(String conversationId) async {
    calls.add('candidates:$conversationId');
    if (refuse) {
      throw const AppError(
        AppErrorKind.forbidden,
        code: 'COMM.CANNOT_MANAGE_MEMBERSHIP',
      );
    }
    return people;
  }

  @override
  Future<void> addStaff(
    String conversationId,
    StaffGroupPerson person, {
    required String reason,
  }) async {
    calls.add('add:$conversationId:${person.actorId}:$reason');
    if (addFails) {
      throw const AppError(
        AppErrorKind.forbidden,
        code: 'COMM.CANNOT_MANAGE_MEMBERSHIP',
      );
    }
  }

  @override
  Future<void> leave(String conversationId) async {
    calls.add('leave:$conversationId');
    if (refuse) {
      throw const AppError(AppErrorKind.forbidden, code: 'x');
    }
  }
}

Widget _harness({
  required UserRole role,
  required GroupStaffRepository repo,
  required Widget child,
  Locale locale = const Locale('ar'),
}) {
  return ProviderScope(
    overrides: [
      currentRoleProvider.overrideWithValue(role),
      principalIdProvider.overrideWithValue('me'),
      groupStaffRepositoryProvider.overrideWithValue(repo),
    ],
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
      home: Scaffold(body: child),
    ),
  );
}

void main() {
  const tile = ValueKey('add-staff-to-group');

  group('the "add a team member" option', () {
    testWidgets(
      'a staff viewer the server allows sees it, searches every department and adds with a reason',
      (tester) async {
        final repo = _FakeGroupStaff();
        await tester.pumpWidget(
          _harness(
            role: UserRole.sales,
            repo: repo,
            child: const AddStaffToGroupTile(conversationId: 'g1'),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(tile), findsOneWidget);
        expect(find.text('إضافة عضو من الفريق'), findsOneWidget);

        await tester.tap(find.byKey(tile));
        await tester.pumpAndSettle();
        // Both departments are listed, and the search field finds by name.
        expect(find.text('عمر إشراف'), findsOneWidget);
        expect(find.text('ندى'), findsOneWidget);
        await tester.enterText(find.byType(TextField).first, 'عمر');
        await tester.pumpAndSettle();
        expect(find.text('ندى'), findsNothing);

        await tester.tap(find.text('عمر إشراف'));
        await tester.pumpAndSettle();
        // The reason defaults to something sensible and can be edited; the server requires one.
        expect(find.text('لمعالجة موضوع'), findsOneWidget);
        await tester.tap(find.text('إضافة'));
        await tester.pumpAndSettle();

        expect(repo.calls, contains('add:g1:s9:لمعالجة موضوع'));
      },
    );

    for (final role in [UserRole.teacher, UserRole.parent]) {
      testWidgets(
        'a ${role.name} never sees it and the server is not even asked',
        (tester) async {
          final repo = _FakeGroupStaff();
          await tester.pumpWidget(
            _harness(
              role: role,
              repo: repo,
              child: const AddStaffToGroupTile(conversationId: 'g1'),
            ),
          );
          await tester.pumpAndSettle();
          expect(find.byKey(tile), findsNothing);
          expect(repo.calls, isEmpty);
        },
      );
    }

    testWidgets(
      'staff the server refuses (403) see nothing and nothing crashes',
      (tester) async {
        await tester.pumpWidget(
          _harness(
            role: UserRole.sales,
            repo: _FakeGroupStaff(refuse: true),
            child: const AddStaffToGroupTile(conversationId: 'g1'),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(tile), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets('nobody left to add: no option', (tester) async {
      await tester.pumpWidget(
        _harness(
          role: UserRole.sales,
          repo: _FakeGroupStaff(people: const []),
          child: const AddStaffToGroupTile(conversationId: 'g1'),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(tile), findsNothing);
    });

    testWidgets('a refused add says so and does not crash', (tester) async {
      final repo = _FakeGroupStaff(addFails: true);
      await tester.pumpWidget(
        _harness(
          role: UserRole.sales,
          repo: repo,
          child: const AddStaffToGroupTile(conversationId: 'g1'),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(tile));
      await tester.pumpAndSettle();
      await tester.tap(find.text('ندى'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('إضافة'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.byType(SnackBar), findsOneWidget);
    });
  });

  group('the added person\'s bar and leaving', () {
    testWidgets('shows the bar, confirms, leaves through the endpoint', (
      tester,
    ) async {
      final repo = _FakeGroupStaff();
      var left = false;
      await tester.pumpWidget(
        _harness(
          role: UserRole.sales,
          repo: repo,
          child: AddedStaffSeatBar(
            conversationId: 'g1',
            onLeft: () => left = true,
          ),
        ),
      );
      expect(
        find.textContaining('تمت إضافتك إلى هذه المجموعة'),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const ValueKey('leave-added-group')));
      await tester.pumpAndSettle();
      expect(
        find.text('هل تريد مغادرة هذه المجموعة؟ ستختفي من محادثاتك.'),
        findsOneWidget,
      );
      // Declining leaves nothing behind.
      await tester.tap(find.text('إلغاء'));
      await tester.pumpAndSettle();
      expect(repo.calls, isEmpty);

      await tester.tap(find.byKey(const ValueKey('leave-added-group')));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'مغادرة المجموعة'));
      await tester.pumpAndSettle();
      expect(repo.calls, ['leave:g1']);
      expect(left, isTrue);
    });

    testWidgets('a refused leave stays on the chat with a message', (
      tester,
    ) async {
      var left = false;
      await tester.pumpWidget(
        _harness(
          role: UserRole.sales,
          repo: _FakeGroupStaff(refuse: true),
          child: AddedStaffSeatBar(
            conversationId: 'g1',
            onLeft: () => left = true,
          ),
        ),
      );
      await tester.tap(find.byKey(const ValueKey('leave-added-group')));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'مغادرة المجموعة'));
      await tester.pumpAndSettle();
      expect(left, isFalse);
      expect(find.byType(SnackBar), findsOneWidget);
    });
  });

  group('wire and wording', () {
    test('the viewer\'s seat reason comes from viewerState.seat', () {
      Conversation parse(Map<String, Object?> extra) =>
          WireMappers.conversation({
            'id': 'g',
            'type': 'family_group',
            'title': 'T',
            'lastActivityAt': '2026-12-26T10:00:00.000Z',
            ...extra,
          }, viewerRole: UserRole.sales);
      final added = parse({
        'viewerState': {
          'seat': {
            'reason': 'added',
            'joinedAt': '2026-12-26T10:00:00.000Z',
            'effective': true,
          },
        },
      });
      expect(added.viewerSeatReason, 'added');
      expect(added.isAddedStaffSeat, isTrue);
      expect(added.copyWith(isPinned: true).isAddedStaffSeat, isTrue);
      final other = parse({
        'viewerState': {
          'seat': {
            'reason': 'supervision',
            'joinedAt': '2026-12-26T10:00:00.000Z',
            'effective': true,
          },
        },
      });
      expect(other.isAddedStaffSeat, isFalse);
      expect(parse({}).viewerSeatReason, isNull);
      expect(
        parse({
          'viewerState': {'seat': 'garbage'},
        }).isAddedStaffSeat,
        isFalse,
      );
    });

    final en = lookupL10n(const Locale('en'));
    final ar = lookupL10n(const Locale('ar'));
    const added =
        '{"kind":"seat.added","name":"Omar","department":"Teachers supervision","by":"Sara"}';
    const addedAr =
        '{"kind":"seat.added","name":"عمر","department":"إشراف المعلمين","by":"سارة"}';

    test('seat.added reads "<name> was added from the <department> team", in both languages', () {
      expect(
        systemMessageText(added, en),
        'Omar was added from the Teachers supervision team',
      );
      expect(
        systemMessageText(addedAr, ar),
        'تم إضافة عمر من فريق إشراف المعلمين',
      );
    });

    test('seat.added with no department or no name still reads as words', () {
      expect(
        systemMessageText(
          '{"kind":"seat.added","name":"Omar","department":null}',
          en,
        ),
        'Omar was added',
      );
      expect(
        systemMessageText('{"kind":"seat.added","name":"عمر"}', ar),
        'تم إضافة عمر',
      );
      expect(
        systemMessageText('{"kind":"seat.added"}', en),
        'A team member was added',
      );
      expect(
        systemMessageText('{"kind":"seat.added"}', ar),
        'تم إضافة أحد أعضاء الفريق',
      );
    });

    test('seat.left with reason added reads "<name> left the group"; other seats keep their wording', () {
      expect(
        systemMessageText(
          '{"kind":"seat.left","name":"Omar","ended":"left","reason":"added"}',
          en,
        ),
        'Omar left the group',
      );
      expect(
        systemMessageText(
          '{"kind":"seat.left","name":"عمر","ended":"left","reason":"added"}',
          ar,
        ),
        'غادر عمر المجموعة',
      );
      expect(
        systemMessageText(
          '{"kind":"seat.left","name":"Omar","ended":"left","reason":"supervision"}',
          en,
        ),
        'Omar left',
      );
      expect(
        systemMessageText(
          '{"kind":"seat.left","name":"Omar","ended":"idle","reason":"supervision"}',
          en,
        ),
        'Omar left (no activity)',
      );
    });

    test('the list row words the new line too', () {
      final c = Conversation(
        id: 'g',
        kind: ConversationKind.studentGroup,
        title: 'T',
        updatedAt: DateTime.utc(2026, 12, 26),
        lastMessageKind: 'system:seat.added',
      );
      expect(previewText(c, ar), 'تم إضافة أحد أعضاء الفريق');
    });
  });
}
