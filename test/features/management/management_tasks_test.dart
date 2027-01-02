import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/management/domain/managed_task.dart';
import 'package:jawwid_chat/features/management/domain/management_home.dart';
import 'package:jawwid_chat/features/management/presentation/manage_home_entry.dart';
import 'package:jawwid_chat/features/management/presentation/managed_task_list_screen.dart';
import 'package:jawwid_chat/features/management/presentation/management_home_screen.dart';
import 'package:jawwid_chat/features/management/presentation/my_tasks_screen.dart';

import 'home_harness.dart';

/// مهامي, the task lists its rows open, and the manager's task sheet. Fake people only; the server's facts drive it.
void main() {
  DashTile n(int count) => DashTile(count: count);

  void tall(WidgetTester tester) {
    tester.view.physicalSize = const Size(1000, 2600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
  }

  FakeHome repo() => FakeHome(
    sections: {
      'tasks': {
        'tasks.awaiting_decision': n(3),
        'tasks.mine_overdue': n(1),
        'tasks.mine_open': n(2),
      },
      'lessons': {
        'lessons.today_upcoming': n(2),
        'lessons.needs_outcome': n(4),
      },
    },
    tasksByView: {
      'mine': [
        fakeTask('m1', title: 'Call the Fake Family'),
        fakeTask(
          'm2',
          source: 'lesson_ruling',
          params: {
            'learnerName': 'Fake Learner',
            'startsAt': '2027-01-04T15:00:00Z',
          },
        ),
      ],
    },
  );

  testWidgets(
    'مهامي: decisions, families, today and my tasks with due dates; every row opens its place',
    (tester) async {
      tall(tester);
      await pumpHome(
        tester,
        const MyTasksScreen(),
        repo: repo(),
        chats: [waitingChat('a', minutesAgo: 90, supervisor: 's1')],
        locale: 'en',
      );
      expect(find.text('My tasks'), findsOneWidget);
      expect(find.byKey(const ValueKey('home-decisions')), findsOneWidget);
      // Payroll and final acceptance are the home's, not the tasks screen's.
      expect(find.byKey(const ValueKey('home-decision-payroll')), findsNothing);
      expect(find.byKey(const ValueKey('home-decision-tasks')), findsOneWidget);
      expect(find.byKey(const ValueKey('home-family-s1')), findsOneWidget);
      expect(
        find.byKey(const ValueKey('home-tile-lessons.today')),
        findsOneWidget,
      );
      // My tasks: their own words, or ours for a system task, each with a due date, in the server's order.
      expect(find.text('Call the Fake Family'), findsOneWidget);
      expect(
        find.textContaining('Rule on a lesson: Fake Learner'),
        findsOneWidget,
      );
      expect(find.textContaining('Due '), findsWidgets);
      expect(
        tester.getTopLeft(find.text('Call the Fake Family')).dy,
        lessThan(tester.getTopLeft(find.textContaining('Rule on a lesson')).dy),
      );

      await tester.tap(find.byKey(const ValueKey('my-tasks-overdue')));
      await tester.pumpAndSettle();
      expect(
        find.text('at /manage/tasks/list?view=mine&overdue=true'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'مهامي: decisions row opens the decisions list; a refused list leaves the part out',
    (tester) async {
      tall(tester);
      await pumpHome(
        tester,
        const MyTasksScreen(),
        repo: FakeHome(
          sections: {
            'tasks': {'tasks.awaiting_decision': n(3)},
          },
        ),
        locale: 'en',
      );
      expect(find.byKey(const ValueKey('my-tasks-mine')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('home-decision-tasks')));
      await tester.pumpAndSettle();
      expect(find.text('at /manage/tasks/list?view=decisions'), findsOneWidget);
    },
  );

  testWidgets('query parameters of a list link become the same list', (
    tester,
  ) async {
    final q = TaskQuery.fromParameters({'view': 'all', 'unmanaged': 'true'});
    expect(q, const TaskQuery(view: 'all', unmanaged: true));
    expect(TaskQuery.fromParameters({'view': 'bogus'}).view, 'decisions');
    expect(
      TaskQuery.fromParameters({'view': 'mine', 'overdue': 'true'}),
      const TaskQuery(view: 'mine', overdue: true),
    );
  });

  group('the decisions list and the task sheet', () {
    FakeHome decisions({
      List<String> actions = const ['return', 'remove', 'reassign'],
    }) => FakeHome(
      tasksByView: {
        'decisions': [
          fakeTask(
            'd1',
            source: 'leave_decision',
            params: {
              'teacherName': 'Fake Teacher',
              'firstDay': '2027-01-10',
              'lastDay': '2027-01-12',
            },
            unmanaged: true,
          ),
          fakeTask(
            'd2',
            title: 'Review the Fake policy',
            gone: true,
            state: 'awaiting_decision',
          ),
        ],
      },
      details: {
        'd1': TaskDetail(
          task: fakeTask(
            'd1',
            source: 'leave_decision',
            params: {'teacherName': 'Fake Teacher'},
          ).task,
          actions: actions.toSet(),
        ),
        'd2': TaskDetail(
          task: fakeTask('d2', title: 'Review the Fake policy').task,
          actions: const {},
        ),
      },
      people: const [
        AssigneeOption(kind: 'staff', id: 'p1', name: 'Fake Staff One'),
        AssigneeOption(kind: 'department', id: 'sales', name: 'Fake Manager'),
      ],
    );

    testWidgets('rows say whose they are and the two manager flags, in words', (
      tester,
    ) async {
      tall(tester);
      await pumpHome(
        tester,
        const ManagedTaskListScreen(query: TaskQuery(view: 'decisions')),
        repo: decisions(),
        locale: 'en',
      );
      expect(find.text('Decisions'), findsOneWidget);
      expect(
        find.textContaining('Decide on leave: Fake Teacher'),
        findsOneWidget,
      );
      expect(find.text('Only you can move this'), findsOneWidget);
      expect(find.text('Its person has left'), findsOneWidget);
      expect(find.textContaining('Assigned to Fake Person'), findsWidgets);
    });

    testWidgets('an empty or refused list says so in words', (tester) async {
      await pumpHome(
        tester,
        const ManagedTaskListScreen(query: TaskQuery(view: 'team')),
        repo: FakeHome(),
        locale: 'en',
      );
      expect(find.text('No tasks here.'), findsOneWidget);
    });

    testWidgets(
      'the sheet offers exactly the actions the server listed, nothing from a role',
      (tester) async {
        tall(tester);
        await pumpHome(
          tester,
          const ManagedTaskListScreen(query: TaskQuery(view: 'decisions')),
          repo: decisions(actions: ['remove']),
          locale: 'en',
        );
        await tester.tap(find.byKey(const ValueKey('managed-task-d1')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('managed-task-remove')),
          findsOneWidget,
        );
        expect(find.byKey(const ValueKey('managed-task-return')), findsNothing);
        expect(
          find.byKey(const ValueKey('managed-task-reassign')),
          findsNothing,
        );
        expect(
          find.byKey(const ValueKey('managed-task-complete')),
          findsNothing,
        );
      },
    );

    testWidgets('a task with no action says so instead of an empty sheet', (
      tester,
    ) async {
      tall(tester);
      await pumpHome(
        tester,
        const ManagedTaskListScreen(query: TaskQuery(view: 'decisions')),
        repo: decisions(),
        locale: 'en',
      );
      await tester.tap(find.byKey(const ValueKey('managed-task-d2')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('managed-task-no-actions')),
        findsOneWidget,
      );
    });

    testWidgets(
      'return with instructions, remove with a reason: the words go to the server',
      (tester) async {
        tall(tester);
        final fake = decisions();
        await pumpHome(
          tester,
          const ManagedTaskListScreen(query: TaskQuery(view: 'decisions')),
          repo: fake,
          locale: 'en',
        );
        await tester.tap(find.byKey(const ValueKey('managed-task-d1')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('managed-task-return')));
        await tester.pumpAndSettle();
        // Empty words are not sent.
        await tester.tap(find.byKey(const ValueKey('managed-task-send')));
        await tester.pumpAndSettle();
        expect(fake.returned, isEmpty);
        await tester.enterText(
          find.byKey(const ValueKey('managed-task-words')),
          'Please redo it',
        );
        await tester.tap(find.byKey(const ValueKey('managed-task-send')));
        await tester.pumpAndSettle();
        expect(fake.returned, [('d1', 'Please redo it')]);
        expect(find.text('Returned.'), findsOneWidget);

        await tester.tap(find.byKey(const ValueKey('managed-task-d1')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('managed-task-remove')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const ValueKey('managed-task-words')),
          'Duplicate',
        );
        await tester.tap(find.byKey(const ValueKey('managed-task-send')));
        await tester.pumpAndSettle();
        expect(fake.removed, [('d1', 'Duplicate')]);
      },
    );

    testWidgets(
      'reassign uses the searchable picker over the people the server allows',
      (tester) async {
        tall(tester);
        final fake = decisions();
        await pumpHome(
          tester,
          const ManagedTaskListScreen(query: TaskQuery(view: 'decisions')),
          repo: fake,
          locale: 'en',
        );
        await tester.tap(find.byKey(const ValueKey('managed-task-d1')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('managed-task-reassign')));
        await tester.pumpAndSettle();
        expect(find.text('Fake Staff One'), findsOneWidget);
        expect(find.text('Department: Fake Manager'), findsOneWidget);
        expect(find.byType(DropdownButton), findsNothing);
        await tester.tap(find.text('Department: Fake Manager'));
        await tester.pumpAndSettle();
        expect(fake.reassigned.single.$1, 'd1');
        expect(fake.reassigned.single.$2.toTarget(), {'department': 'sales'});
        expect(find.text('Handed on.'), findsOneWidget);
      },
    );
  });

  testWidgets(
    'task titles: every system source the web knows reads in words, in both languages',
    (tester) async {
      for (final locale in ['en', 'ar']) {
        await pumpHome(
          tester,
          ManagedTaskListScreen(query: const TaskQuery(view: 'all')),
          repo: FakeHome(
            tasksByView: {
              'all': [
                fakeTask(
                  'i1',
                  source: 'instalment',
                  params: {
                    'familyName': 'Fake Family',
                    'label': 'Term 2',
                    'amountMinor': 125050,
                    'currency': 'AED',
                  },
                ),
                fakeTask('u1', source: 'a_source_from_the_future', params: {}),
                fakeTask('x1', source: 'contact_shield_hold', params: {}),
              ],
            },
          ),
          locale: locale,
        );
        expect(
          find.textContaining('Fake Family'),
          findsOneWidget,
          reason: locale,
        );
        expect(find.textContaining('AED'), findsOneWidget, reason: locale);
        expect(
          find.textContaining('{'),
          findsNothing,
          reason: 'no unfilled placeholder in $locale',
        );
        expect(
          find.text(
            locale == 'en' ? 'A task from the academy' : 'مهمة من الأكاديمية',
          ),
          findsOneWidget,
          reason: locale,
        );
      }
    },
  );

  testWidgets(
    'the /manage/home tab is the native home only with the role tabs on',
    (tester) async {
      tall(tester);
      await pumpHome(
        tester,
        const ManageHomeEntry(roleTabs: true),
        repo: FakeHome(payroll: 1),
        locale: 'en',
      );
      expect(find.byType(ManagementHomeScreen), findsOneWidget);
      await pumpHome(
        tester,
        const ManageHomeEntry(roleTabs: false),
        repo: FakeHome(payroll: 1),
        locale: 'en',
      );
      expect(find.byType(ManagementHomeScreen), findsNothing);
    },
  );
}
