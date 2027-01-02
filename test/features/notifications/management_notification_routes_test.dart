// Management app (2027-01-02): a notification opens its own place.
//
// A task opens the task (it opened nothing for staff); a missed call opens the chat it was in, where the call button is;
// a trial reminder opens the trial; payroll, receipts and applicants open the page that holds them. Management accounts are
// `UserRole.sales` in code. A parent's and a teacher's routes are unchanged: every new kind is refused to them, and the
// two that already existed (task, calls) open exactly what they opened before.
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/router.dart';
import 'package:jawwid_chat/core/push/push_opens.dart';
import 'package:jawwid_chat/features/notifications/application/push_open_coordinator.dart';
import 'package:jawwid_chat/features/notifications/domain/inbox.dart';
import 'package:jawwid_chat/features/notifications/presentation/notification_center_screen.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

void main() {
  const staff = UserRole.sales;

  group('the Notification Center button, for a management account', () {
    test('a task opens the task on the My tasks page', () {
      final route = routeFor(
        const InboxAction(InboxActionKind.openTask, taskId: 't-1'),
        staff,
      );
      expect(route, '/manage/tasks?task=t-1');
      expect(
        isShellTab(route!),
        isTrue,
        reason: 'My tasks is a tab: gone to, never pushed over the shell',
      );
      // No id: still the page.
      expect(
        routeFor(const InboxAction(InboxActionKind.openTask), staff),
        Routes.manage('tasks'),
      );
    });

    test('a missed call opens the chat it was in (its call button), else the Calls screen as before', () {
      expect(
        routeFor(
          const InboxAction(InboxActionKind.openCalls, conversationId: 'c-9'),
          staff,
        ),
        Routes.conversation('c-9'),
      );
      expect(
        routeFor(const InboxAction(InboxActionKind.openCalls), staff),
        Routes.calls,
      );
    });

    test('a trial reminder, payroll, receipts, applicants and hiring each open their page', () {
      expect(
        routeFor(const InboxAction(InboxActionKind.openTrial), staff),
        Routes.manage('sales'),
      );
      expect(
        routeFor(const InboxAction(InboxActionKind.openPayroll), staff),
        Routes.manage('payroll'),
      );
      expect(
        routeFor(const InboxAction(InboxActionKind.openReceipts), staff),
        Routes.manage('payments'),
      );
      expect(
        routeFor(const InboxAction(InboxActionKind.openApplicant), staff),
        Routes.manage('applicants'),
      );
      expect(
        routeFor(const InboxAction(InboxActionKind.openHiring), staff),
        Routes.manage('hiring'),
      );
    });

    test('every page they open is a tab of the shell (gone to, never pushed: the PARENT-021 crash)', () {
      for (final area in [
        'tasks',
        'sales',
        'payroll',
        'payments',
        'applicants',
        'hiring',
      ]) {
        expect(isShellTab(Routes.manage(area)), isTrue, reason: area);
      }
    });
  });

  group('a parent and a teacher are unchanged', () {
    test('none of the management kinds opens anything for them', () {
      const kinds = [
        InboxActionKind.openTrial,
        InboxActionKind.openPayroll,
        InboxActionKind.openReceipts,
        InboxActionKind.openApplicant,
        InboxActionKind.openHiring,
      ];
      for (final role in [UserRole.parent, UserRole.teacher]) {
        for (final kind in kinds) {
          expect(
            routeFor(InboxAction(kind, conversationId: 'c'), role),
            isNull,
            reason: '$kind for $role',
          );
        }
      }
    });

    test('a task and a missed call open exactly what they did before', () {
      expect(
        routeFor(
          const InboxAction(InboxActionKind.openTask, taskId: 't'),
          UserRole.teacher,
        ),
        Routes.schedule,
      );
      expect(
        routeFor(
          const InboxAction(InboxActionKind.openTask, taskId: 't'),
          UserRole.parent,
        ),
        isNull,
      );
      for (final role in [UserRole.parent, UserRole.teacher]) {
        // Even with a conversation on the entry: the Calls tab, as it always was.
        expect(
          routeFor(
            const InboxAction(InboxActionKind.openCalls, conversationId: 'c'),
            role,
          ),
          Routes.calls,
        );
        expect(
          routeFor(const InboxAction(InboxActionKind.openCalls), role),
          Routes.calls,
        );
      }
    });
  });

  group('a tapped push (lock screen or tray)', () {
    PushOpen? tap(Map<String, Object?> raw) => PushOpen.fromPlatform(raw);

    test('a task push opens the task', () {
      final open = tap({
        'eventType': 'task_assigned',
        'actionKind': 'open_task',
        'taskId': 'task-7',
      })!;
      expect(routeForPushOpen(open, staff), '/manage/tasks?task=task-7');
      // A teacher's is still the Schedule.
      expect(routeForPushOpen(open, UserRole.teacher), Routes.schedule);
    });

    test('a missed-call push opens the chat with its call button', () {
      final open = tap({
        'eventType': 'call_missed',
        'actionKind': 'open_calls',
        'conversationId': 'c-3',
      })!;
      expect(open.isCall, isFalse, reason: 'a missed call is an ordinary push');
      expect(routeForPushOpen(open, staff), Routes.conversation('c-3'));
      expect(routeForPushOpen(open, UserRole.parent), Routes.calls);
    });

    test('a trial reminder opens the trial; payroll, a receipt and an applicant open theirs', () {
      expect(
        routeForPushOpen(
          tap({'eventType': 'trial_scheduled', 'actionKind': 'open_trial'})!,
          staff,
        ),
        Routes.manage('sales'),
      );
      expect(
        routeForPushOpen(
          tap({
            'eventType': 'payroll_submitted',
            'actionKind': 'open_payroll',
          })!,
          staff,
        ),
        Routes.manage('payroll'),
      );
      expect(
        routeForPushOpen(
          tap({'eventType': 'receipt_arrived', 'actionKind': 'open_receipts'})!,
          staff,
        ),
        Routes.manage('payments'),
      );
      expect(
        routeForPushOpen(
          tap({
            'eventType': 'applicant_teacher',
            'actionKind': 'open_applicant',
          })!,
          staff,
        ),
        Routes.manage('applicants'),
      );
      expect(
        routeForPushOpen(
          tap({'eventType': 'applicant_final', 'actionKind': 'open_hiring'})!,
          staff,
        ),
        Routes.manage('hiring'),
      );
    });

    test('a family waiting opens that chat', () {
      final open = tap({
        'eventType': 'family_waiting_supervisor',
        'actionKind': 'open_conversation',
        'conversationId': 'c-5',
      })!;
      expect(routeForPushOpen(open, staff), Routes.conversation('c-5'));
    });

    test(
      'a kind this build does not know yet lands on the Center, never nowhere',
      () {
        expect(
          routeForPushOpen(
            tap({
              'eventType': 'payroll_submitted',
              'actionKind': 'open_something_new',
            })!,
            staff,
          ),
          Routes.notifications,
        );
      },
    );

    test('a parent tapping a management kind (not possible by the server, but) lands on the Center', () {
      expect(
        routeForPushOpen(
          tap({
            'eventType': 'payroll_submitted',
            'actionKind': 'open_payroll',
          })!,
          UserRole.parent,
        ),
        Routes.notifications,
      );
    });
  });
}
