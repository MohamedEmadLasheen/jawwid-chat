import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/chat_info/data/chat_info_repository.dart';
import 'package:jawwid_chat/features/chat_info/domain/chat_info_models.dart';
import 'package:jawwid_chat/features/sales_payments/data/family_money_repository.dart';

import 'test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// Checklist 3.6 over a REAL HTTP socket: the exact paths and bodies of the Admin Web's `ConversationInfo`
/// (lesson panel, pause, length, times, teacher, supervisor) and of a family's money.
void main() {
  late TestServer server;

  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  ApiClient client() => buildApiClient(config: ApiConfig(baseUrl: server.baseUrl), tokens: _NoTokens());
  HttpChatInfoRepository info() => HttpChatInfoRepository(client: client());
  HttpFamilyMoneyRepository money() => HttpFamilyMoneyRepository(client: client());

  test('GET /conversations/:id reads the family, the members with their kinds, the supervisor and the server\'s flags', () async {
    server.on('GET', '/conversations/g1', [
      Reply.ok({
        'id': 'g1',
        'type': 'family_group',
        'familyId': 'f1',
        'title': 'Family',
        'viewerMayRename': true,
        'supervisor': {'id': 's1', 'name': 'Layla'},
        'members': [
          {'actorId': 'p1', 'actorKind': 'contact', 'displayName': 'Um Sara'},
          {'actorId': 't1', 'actorKind': 'teacher', 'displayName': 'Mona', 'isGroupAdmin': false},
          {'displayName': 'no id'},
        ],
      }),
    ]);
    final c = await info().conversation('g1');
    expect(c.isLessonGroup, isTrue);
    expect(c.familyId, 'f1');
    expect(c.viewerMayRename, isTrue);
    expect(c.viewerMayChangePhoto, isFalse, reason: 'a flag the server did not send is false');
    expect(c.supervisorName, 'Layla');
    expect(c.members.map((m) => m.actorKind), ['contact', 'teacher']);
  });

  test('the lesson panel is read as the server answers it: package, pause, apologies, per-lesson acts', () async {
    server.on('GET', '/conversations/g1/lesson-panel', [
      Reply.ok({
        'canAct': true,
        'children': [
          {
            'learner': {'id': 'c1', 'name': 'Sara'},
            'subject': {'id': 's2', 'name': 'Math'},
            'package': {'lessonsIncluded': 20, 'lessonsUsed': 5, 'lessonsLeft': 15, 'endsOn': '2027-03-01', 'endsOnWithPauses': '2027-03-10', 'state': 'open'},
            'pause': {'id': 'p1', 'startsOn': '2027-01-01', 'returnOn': '2027-01-10', 'state': 'active'},
            'apologies': {'used': 1, 'allowance': 2, 'month': '2027-01'},
            'lessons': [
              {
                'id': 'L1',
                'startsAt': '2027-01-05T13:00:00.000Z',
                'state': 'upcoming',
                'counts': true,
                'lengthMarker': {'labelAr': 'حصة مدموجة', 'labelEn': 'Merged lesson'},
                'acts': {'count': false, 'notCount': true, 'rewrite': false, 'changeLength': true, 'undoLength': false},
              },
            ],
          },
        ],
      }),
    ]);
    final panel = await info().lessonPanel('g1');
    expect(panel.canAct, isTrue);
    final child = panel.children.single;
    expect(child.subjectName, 'Math');
    expect(child.lessonsLeft, 15);
    expect(child.endsOn, '2027-03-10', reason: 'the end day with the pauses');
    expect(child.pause!.active, isTrue);
    expect(child.apologiesUsed, 1);
    final lesson = child.lessons.single;
    expect(lesson.mayChangeLength, isTrue);
    expect(lesson.mayNotCount, isTrue);
    expect(lesson.mayCount, isFalse);
    expect(lesson.marker!.en, 'Merged lesson');
  });

  test('pause, move the return, end the pause: the exact paths and bodies', () async {
    server.on('POST', '/learners/c1/suspensions', [Reply.ok({'id': 'p1'})]);
    server.on('POST', '/suspensions/p1/extend', [Reply.ok({})]);
    server.on('POST', '/suspensions/p1/end', [Reply.ok({})]);
    await info().pause('c1', reason: 'exams', note: ' n ', startsOn: '2027-01-02', returnOn: '2027-01-20');
    await info().movePause('p1', '2027-01-30');
    await info().endPause('p1');
    expect(server.lastRequestTo('POST', '/learners/c1/suspensions')!.json, {'kind': 'temporary', 'reason': 'exams', 'note': 'n', 'startsOn': '2027-01-02', 'returnOn': '2027-01-20'});
    expect(server.lastRequestTo('POST', '/suspensions/p1/extend')!.json, {'returnOn': '2027-01-30'});
    expect(server.countOf('POST', '/suspensions/p1/end'), 1);
  });

  test('length: options are read with the server\'s refusals; merge sends only the mode, extend sends minutes and scope', () async {
    server.on('GET', '/lessons/L1/length', [
      Reply.ok({
        'minutes': 30,
        'limits': {'minMinutes': 15, 'maxMinutes': 120},
        'merge': {'available': false, 'refusal': 'The next lesson is outside this package.'},
        'extend': {'available': true},
        'active': {'kind': 'extend'},
      }),
    ]);
    server.on('POST', '/lessons/L1/length', [Reply.ok({}), Reply.ok({})]);
    server.on('POST', '/lessons/L1/length/undo', [Reply.ok({})]);
    final o = await info().lengthOptions('L1');
    expect(o.mergeAvailable, isFalse);
    expect(o.mergeRefusal, 'The next lesson is outside this package.');
    expect(o.maxMinutes, 120);
    expect(o.active, 'extend');
    await info().changeLength('L1', mode: 'merge');
    expect(server.lastRequestTo('POST', '/lessons/L1/length')!.json, {'mode': 'merge'});
    await info().changeLength('L1', mode: 'extend', minutes: 60, scope: 'rest');
    expect(server.lastRequestTo('POST', '/lessons/L1/length')!.json, {'mode': 'extend', 'minutes': 60, 'scope': 'rest'});
    await info().undoLength('L1');
    expect(server.countOf('POST', '/lessons/L1/length/undo'), 1);
  });

  test('counting: reasons by action, then the ruling', () async {
    server.on('GET', '/lesson-reasons', [
      Reply.ok({
        'reasons': [
          {'code': 'teacher_fault', 'labelAr': 'خطأ المعلم', 'labelEn': 'Teacher fault', 'requiresText': true},
        ],
      }),
    ]);
    server.on('POST', '/lessons/L1/counting', [Reply.ok({})]);
    final r = await info().countingReasons('not_count');
    expect(server.lastRequestTo('GET', '/lesson-reasons')!.query, {'kind': 'counting', 'action': 'not_count'});
    expect(r.single.requiresText, isTrue);
    await info().decide('L1', action: 'not_count', reasonCode: 'teacher_fault', note: 'late');
    expect(server.lastRequestTo('POST', '/lessons/L1/counting')!.json, {'action': 'not_count', 'reasonCode': 'teacher_fault', 'note': 'late'});
  });

  test('times: one batch request with every ticked child and subject, and the chosen start day', () async {
    server.on('GET', '/conversations/g1/learners', [
      Reply.ok({
        'learners': [
          {'id': 'c1', 'name': 'Sara', 'course': {'name': 'Quran'}, 'schedule': [{'weekday': 1, 'start': '16:00', 'durationMinutes': 30}]},
          {'id': 'c2', 'name': 'Omar', 'course': {'name': 'Quran'}, 'schedule': [{'weekday': 3, 'start': '17:00', 'durationMinutes': 45}]},
        ],
      }),
    ]);
    server.on('GET', '/learners/c1/subjects', [
      Reply.ok([
        {'id': 's1', 'isPrimary': true, 'course': {'name': 'Quran'}, 'times': [{'weekday': 1, 'time': '16:00'}], 'durationMinutes': 30},
        {'id': 's2', 'isPrimary': false, 'course': {'name': 'Math'}, 'times': [{'weekday': 2, 'time': '15:00'}], 'durationMinutes': 30},
      ]),
    ]);
    server.on('GET', '/learners/c2/subjects', [Reply(403, {'error': {'message': 'no'}})]);
    server.on('POST', '/schedule-batch', [Reply.ok({'changed': 2})]);

    final units = await info().timesUnits('g1');
    expect(units.map((u) => u.key), ['c1:', 'c1:s2', 'c2:'], reason: 'the primary subject has no subject id; a child whose subjects cannot be read keeps the group\'s own times');
    expect(units.last.durationMinutes, 45);

    final changed = await info().saveTimes([
      const TimesChange(learnerId: 'c1', subjectId: 's2', times: [WeeklyTime(2, '15:30')], durationMinutes: 30, effectiveFrom: '2027-02-01'),
      const TimesChange(learnerId: 'c2', times: [WeeklyTime(3, '17:00'), WeeklyTime(5, '17:00')], durationMinutes: 45),
    ]);
    expect(changed, 2);
    expect(server.lastRequestTo('POST', '/schedule-batch')!.json, {
      'items': [
        {'learnerId': 'c1', 'subjectId': 's2', 'slots': [{'weekday': 2, 'start': '15:30', 'durationMinutes': 30}], 'effectiveFrom': '2027-02-01'},
        {'learnerId': 'c2', 'slots': [{'weekday': 3, 'start': '17:00', 'durationMinutes': 45}, {'weekday': 5, 'start': '17:00', 'durationMinutes': 45}]},
      ],
    });
  });

  test('a refusal reaches the screen with the server\'s words', () async {
    server.on('POST', '/schedule-batch', [Reply(403, {'error': {'code': 'COMM.FORBIDDEN', 'message': 'Not your learner.'}})]);
    await expectLater(
      info().saveTimes(const [TimesChange(learnerId: 'c1', times: [WeeklyTime(1, '16:00')], durationMinutes: 30)]),
      throwsA(isA<AppError>().having((e) => e.kind, 'kind', AppErrorKind.forbidden).having((e) => e.serverMessage, 'message', 'Not your learner.')),
    );
  });

  test('teacher: candidates, the preview with its from-teacher, the free options, then the change with the whole weekly set', () async {
    server.on('GET', '/teachers/candidates', [
      Reply.ok({
        'teachers': [
          {'id': 't2', 'name': 'Mona', 'isActive': true, 'away': null},
          {'id': 't3', 'name': 'Huda', 'isActive': true, 'away': {'kind': 'suspended', 'until': '2027-02-01'}},
          {'id': 't4', 'name': 'Rana', 'isActive': true, 'away': {'kind': 'leave', 'until': '2027-01-20'}},
        ],
      }),
    ]);
    server.on('GET', '/conversations/g1/teacher-preview', [
      Reply.ok({
        'toTeacher': {'id': 't2', 'name': 'Mona'},
        'locked': null,
        'groupTeachers': [{'id': 'tA', 'name': 'Nour'}, {'id': 'tB', 'name': 'Sama'}],
        'learners': [
          {
            'id': 'c1',
            'name': 'Sara',
            'fromTeacher': {'id': 'tA', 'name': 'Nour'},
            'futureLessons': 4,
            'allFree': false,
            'slots': [
              {'weekday': 1, 'start': '16:00', 'nextStartsAt': '2027-01-04T13:00:00Z', 'free': true, 'keptAs': {'weekday': 1, 'start': '16:00'}},
              {'weekday': 3, 'start': '17:00', 'nextStartsAt': '2027-01-06T14:00:00Z', 'free': false},
            ],
          },
        ],
      }),
    ]);
    server.on('GET', '/learners/c1/schedule-options', [
      Reply.ok({'options': [{'weekday': 4, 'start': '17:00', 'nextStartsAt': '2027-01-07T14:00:00Z', 'except': []}]}),
    ]);
    server.on('POST', '/conversations/g1/teacher', [Reply.ok({})]);

    final teachers = await info().teacherCandidates();
    expect(teachers.map((t) => t.pickable), [true, false, true], reason: 'a suspended teacher cannot be chosen; leave is only a note');
    expect(teachers.last.onLeaveUntil, '2027-01-20');

    final p = await info().teacherPreview('g1', toTeacherId: 't2', fromTeacherId: 'tA');
    expect(server.lastRequestTo('GET', '/conversations/g1/teacher-preview')!.query, {'toTeacherId': 't2', 'fromTeacherId': 'tA'});
    expect(p.groupTeachers, hasLength(2));
    expect(p.learners.single.hasBusy, isTrue);
    expect(p.learners.single.slots.first.keptAs!.time, '16:00');

    final options = await info().scheduleOptions('c1', 't2');
    expect(server.lastRequestTo('GET', '/learners/c1/schedule-options')!.query, {'teacherId': 't2'});
    expect(options.single.weekday, 4);

    await info().changeTeacher('g1', toTeacherId: 't2', reason: 'family_request', fromTeacherId: 'tA', handoverNote: ' hi ', slots: {
      'c1': const [WeeklyTime(1, '16:00'), WeeklyTime(4, '17:00')],
    });
    expect(server.lastRequestTo('POST', '/conversations/g1/teacher')!.json, {
      'toTeacherId': 't2',
      'reason': 'family_request',
      'handoverNote': 'hi',
      'fromTeacherId': 'tA',
      'slots': {
        'c1': [{'weekday': 1, 'start': '16:00'}, {'weekday': 4, 'start': '17:00'}],
      },
    });
  });

  test('supervisor: the Operations department\'s active supervisors, then the transfer with a reason', () async {
    server.on('GET', '/org/structure', [
      Reply.ok({
        'departments': [
          {
            'kind': 'operations',
            'members': [
              {'id': 's1', 'name': 'Layla', 'position': 'supervisor', 'isActive': true, 'learnerCount': 12},
              {'id': 's2', 'name': 'Backup', 'position': 'backup_supervisor', 'isActive': true},
              {'id': 's3', 'name': 'Gone', 'position': 'supervisor', 'isActive': false},
            ],
          },
          {'kind': 'sales', 'members': [{'id': 's9', 'name': 'Sales', 'position': 'supervisor', 'isActive': true}]},
        ],
      }),
    ]);
    server.on('POST', '/org/conversations/g1/supervisor', [
      Reply.ok({'changed': true, 'learners': [{'id': 'c1', 'name': 'Sara'}]}),
    ]);
    final s = await info().supervisors();
    expect(s.map((x) => x.id), ['s1']);
    expect(s.single.learnerCount, 12);
    final result = await info().changeSupervisor('g1', supervisorId: 's1', reason: ' Workload ');
    expect(result.changed, isTrue);
    expect(result.names, ['Sara']);
    expect(server.lastRequestTo('POST', '/org/conversations/g1/supervisor')!.json, {'supervisorId': 's1', 'reason': 'Workload'});
  });

  group('a family\'s money', () {
    test('GET /families/:id/billing is read for what the chat shows; the last payment skips voided ones', () async {
      server.on('GET', '/families/f1/billing', [
        Reply.ok({
          'familyId': 'f1',
          'today': '2027-01-02',
          'currency': 'AED',
          'planMonths': 6,
          'canRecord': true,
          'totals': [{'currency': 'AED', 'paidMinor': 1, 'outstandingMinor': 5000, 'overdueMinor': 2000}],
          'instalments': [
            {'id': 'i1', 'label': 'A', 'currency': 'AED', 'dueDate': '2026-12-20', 'status': 'overdue', 'days': 13, 'amountMinor': 2000, 'remainingMinor': 2000, 'child': {'id': 'c1'}},
            {'id': 'i2', 'label': 'B', 'currency': 'AED', 'dueDate': '2027-02-01', 'status': 'upcoming', 'days': 30, 'amountMinor': 3000},
            {'id': 'i3', 'label': 'C', 'currency': 'AED', 'dueDate': '2026-11-01', 'status': 'paid', 'amountMinor': 1},
          ],
          'payments': [
            {'paidOn': '2026-12-30', 'amountMinor': 9, 'currency': 'AED', 'recordedAt': 'x', 'voided': {'reason': 'dup'}},
            {'paidOn': '2026-12-10', 'amountMinor': 4000, 'currency': 'AED', 'recordedAt': 'x', 'method': 'bank_transfer'},
          ],
          'requests': [{'id': 'r1', 'status': 'open', 'label': 'Renewal', 'currency': 'AED', 'remainingMinor': 3000}],
          // Never read: the app must not hold a parent's contact details.
          'parents': [{'id': 'p1', 'name': 'x', 'phone': '000'}],
        }),
      ]);
      final m = await money().money('f1');
      expect(m.canRecord, isTrue);
      expect(m.planMonths, 6);
      expect(m.open.map((i) => i.id), ['i1', 'i2'], reason: 'paid instalments are not owed');
      expect(m.oldestOverdue('AED')!.days, 13);
      expect(m.nextDue('AED')!.id, 'i2');
      expect(m.last!.amountMinor, 4000);
      expect(m.openRequests.single.label, 'Renewal');
    });

    test('record a payment: the exact body, including the idempotency key; the answer is the family\'s money now', () async {
      server.on('POST', '/families/f1/payments', [Reply.ok({'familyId': 'f1', 'canRecord': true})]);
      final m = await money().recordPayment(
        'f1',
        const NewFamilyPaymentInput(amountMinor: 12550, currency: 'AED', paidOn: '2027-01-02', paymentId: 'key-1', requestId: 'r1', learnerId: 'c1', reference: ' ref '),
      );
      expect(m.canRecord, isTrue);
      expect(server.lastRequestTo('POST', '/families/f1/payments')!.json, {
        'method': 'bank_transfer',
        'amountMinor': 12550,
        'currency': 'AED',
        'paidOn': '2027-01-02',
        'paymentId': 'key-1',
        'requestId': 'r1',
        'learnerId': 'c1',
        'reference': 'ref',
      });
    });

    test('request a payment: a package purpose sends its period; another does not; the link is returned', () async {
      server.on('POST', '/families/f1/payment-requests', [
        Reply.ok({'request': {'id': 'r2', 'link': 'https://pay.example/r/2'}, 'billing': {'familyId': 'f1'}}),
        Reply.ok({'request': {'id': 'r3'}, 'billing': {'familyId': 'f1'}}),
      ]);
      final first = await money().requestPayment(
        'f1',
        const NewPaymentRequestInput(
          purpose: 'renewal', label: ' Jan ', amountMinor: 30000, currency: 'AED', expiresInDays: 14, learnerId: 'c1', planMonths: 3, lessonsIncluded: 12, periodStart: '2027-02-01', periodEnd: '2027-04-30'),
      );
      expect(first.link, 'https://pay.example/r/2');
      expect(server.lastRequestTo('POST', '/families/f1/payment-requests')!.json, {
        'purpose': 'renewal',
        'label': 'Jan',
        'amountMinor': 30000,
        'currency': 'AED',
        'expiresInDays': 14,
        'learnerId': 'c1',
        'planMonths': 3,
        'lessonsIncluded': 12,
        'periodStart': '2027-02-01',
        'periodEnd': '2027-04-30',
      });
      final second = await money().requestPayment(
        'f1',
        const NewPaymentRequestInput(purpose: 'other', label: 'Books', amountMinor: 500, currency: 'AED', expiresInDays: 7, planMonths: 3, periodEnd: '2027-04-30'),
      );
      expect(second.link, isNull);
      expect(server.lastRequestTo('POST', '/families/f1/payment-requests')!.json, {'purpose': 'other', 'label': 'Books', 'amountMinor': 500, 'currency': 'AED', 'expiresInDays': 7});
    });
  });
}
