import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/app/retry_policy.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/applicants/data/applicant_repository.dart';
import 'package:jawwid_chat/features/applicants/domain/applicant_models.dart';
import 'package:jawwid_chat/features/applicants/presentation/applicant_detail_screen.dart';
import 'package:jawwid_chat/features/applicants/presentation/applicants_list_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

/// New teachers and new staff on the client. Fake data only (made-up applicants). The server's answers are stubbed by a
/// recording repository: the client is held to drawing exactly the moves and flags it is told (never a role name),
/// sending exactly what was entered, and showing the server's refusal in its own words. Nothing here reads or prints an
/// applicant detail outside the widget tree.
void main() {
  Map<String, Object?> move(String to, String label, {bool interview = false, bool reject = false, bool tasks = false, bool disable = false, bool owner = false}) => {
    'to': to,
    'label': label,
    'needsInterview': interview,
    'isRejection': reject,
    'needsDisableChoice': disable,
    'sendsTasks': tasks,
    if (owner) 'ownerOnly': true,
  };

  Map<String, Object?> teacherJson({
    String id = 't1',
    String stage = 'received',
    List<Map<String, Object?>>? moves,
    Map<String, Object?>? can,
    Object? interview,
    List<Object?>? answers,
    List<Object?> notes = const [],
    bool mail = false,
    Object? evaluation,
    Object? meeting,
  }) => {
    'id': id,
    'name': 'متقدمة تجريبية',
    'email': 'fake.applicant@example.test',
    'whatsapp': '+200000000000',
    'subject': 'quran',
    'subjectName': {'ar': 'القرآن', 'en': 'Quran'},
    'stage': stage,
    'stageLabel': 'في انتظار المراجعة',
    'createdAt': '2027-01-01T10:00:00Z',
    'interview': interview,
    'hasAccount': false,
    'answers': answers ??
        [
          {'key': 'why', 'label': 'لماذا تريدين التدريس؟', 'kind': 'textarea', 'step': 1, 'value': 'أحب التدريس'},
          {'key': 'intro', 'label': 'فيديو تعريفي', 'kind': 'video', 'step': 2, 'value': null, 'files': [
            {'fileId': 'f1', 'kind': 'video', 'name': 'intro.mp4', 'mimeType': 'video/mp4', 'byteSize': 1000},
          ]},
        ],
    'history': [
      {'id': 'h1', 'kind': 'stage', 'fromStage': null, 'toStage': 'received', 'by': null, 'body': null, 'at': '2027-01-01T10:00:00Z'},
    ],
    'notes': notes,
    'moves': moves ?? [move('first_interview', 'تحديد الانترفيو الأول', interview: true)],
    'can': can ?? {'move': true, 'manage': false, 'note': true, 'editMessage': true, 'evaluate': false},
    if (evaluation != null) 'evaluation': evaluation,
    if (meeting != null) 'meeting': meeting,
    'mailAvailable': mail,
  };

  Map<String, Object?> hiringJson({
    String stage = 'training',
    List<Map<String, Object?>>? moves,
    Map<String, Object?>? can,
    Object? evaluation,
    Object? meeting,
    List<Object?> tasks = const [],
    List<Object?> templates = const [],
  }) => {
    'id': 'h9',
    'name': 'متقدم تجريبي',
    'email': 'fake.staff@example.test',
    'whatsapp': '+200000000001',
    'job': {'slug': 'sales-rep', 'title': 'مندوب مبيعات', 'level': 'employee', 'departmentKey': 'sales', 'departmentLabel': 'المبيعات'},
    'stage': stage,
    'stageLabel': 'تحت التدريب',
    'createdAt': '2027-01-01T10:00:00Z',
    'answers': [
      {'key': 'cv', 'label': 'السيرة', 'kind': 'textarea', 'step': 1, 'value': 'خبرة سنتين'},
    ],
    'history': <Object?>[],
    'notes': <Object?>[],
    'moves': moves ?? const <Map<String, Object?>>[],
    'can': can ?? {'move': true, 'manage': false, 'note': true, 'evaluate': true, 'addTask': false},
    'evaluation': evaluation ?? {'opinion': null, 'trainingRating': null, 'trainingNote': null},
    'meeting': meeting ?? {'held': false, 'canAssign': false, 'canNote': false},
    'tasks': tasks,
    'taskTemplates': templates,
    'mailAvailable': false,
  };

  Widget app(Widget home, _Fake repo, {Locale locale = const Locale('en'), ThemeData? theme, double textScale = 1}) => ProviderScope(
    retry: JawwidRetryPolicy.policy,
    overrides: [applicantRepositoryProvider.overrideWithValue(repo), principalIdProvider.overrideWithValue('u1')],
    child: MaterialApp(
      locale: locale,
      theme: theme ?? JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
      supportedLocales: JawwidApp.supportedLocales,
      localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
      builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)), child: child!),
      home: home,
    ),
  );

  void tall(WidgetTester tester) {
    tester.view.physicalSize = const Size(1000, 6000);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
  }

  ApplicantList listOf(ApplicantCircle c, List<Map<String, Object?>> rows, {Map<String, Object?> counts = const {}}) =>
      ApplicantList.fromJson({'items': rows, 'counts': counts, 'total': rows.length}, c);

  group('models', () {
    test('a teacher row shows the subject; a staff row the job and department', () {
      final t = ApplicantRow.fromJson({'id': 'a', 'name': 'x', 'stage': 'received', 'stageLabel': 's', 'subject': 'quran', 'subjectName': {'ar': 'القرآن'}}, ApplicantCircle.teachers);
      expect(t.subtitle, 'القرآن');
      final h = ApplicantRow.fromJson({'id': 'b', 'name': 'y', 'stage': 'received', 'stageLabel': 's', 'jobTitle': 'مندوب', 'departmentLabel': 'المبيعات'}, ApplicantCircle.hiring);
      expect(h.subtitle, 'مندوب · المبيعات');
    });

    test('a detail reads only the flags and moves the server sent', () {
      final d = ApplicantDetail.fromJson(teacherJson(moves: [move('rejected', 'رفض', reject: true, owner: true)], can: {'move': false}), ApplicantCircle.teachers);
      expect(d.can.move, isFalse);
      expect(d.can.evaluate, isFalse);
      expect(d.moves.single.isRejection, isTrue);
      expect(d.moves.single.restricted, isTrue);
      expect(d.showsEvaluation, isFalse);
    });

    test('a move request carries only what was asked for, times in UTC', () {
      final json = ApplicantMoveRequest(to: 'first_interview', interviewAt: DateTime.utc(2027, 1, 3, 15), timeZone: 'Africa/Cairo', sendEmail: false).toJson();
      expect(json, {'to': 'first_interview', 'interviewAt': '2027-01-03T15:00:00.000Z', 'timeZone': 'Africa/Cairo', 'sendEmail': false});
      expect(const ApplicantMoveRequest(to: 'rejected').toJson(), {'to': 'rejected'});
      expect(const ApplicantMoveRequest(to: 'practical_task', taskIds: ['a']).toJson()['tasks'], [{'taskId': 'a'}]);
    });
  });

  group('the list', () {
    testWidgets('draws the rows and the server counts; a stage chip asks the server for that stage', (tester) async {
      tall(tester);
      final repo = _Fake(
        lists: (c, stage, search) => listOf(
          c,
          [
            {'id': 'a1', 'name': 'متقدمة أولى', 'stage': 'received', 'stageLabel': 'x', 'subject': 'quran', 'subjectName': {'ar': 'القرآن'}},
            {'id': 'a2', 'name': 'متقدمة ثانية', 'stage': 'training', 'stageLabel': 'y', 'subject': 'arabic', 'subjectName': {'ar': 'العربية'}},
          ],
          counts: {'received': 1, 'training': 1},
        ),
      );
      await tester.pumpWidget(app(const ApplicantsListScreen(circle: ApplicantCircle.teachers), repo));
      await tester.pumpAndSettle();
      expect(find.text('New teachers'), findsOneWidget);
      expect(find.text('متقدمة أولى'), findsOneWidget);
      expect(find.text('Waiting for review · 1'), findsOneWidget);
      await tester.ensureVisible(find.byKey(const ValueKey('ap-chip-training')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-chip-training')));
      await tester.pumpAndSettle();
      expect(repo.listCalls.last.stage, 'training');
      await tester.enterText(find.byKey(const ValueKey('ap-search')), 'أولى');
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pumpAndSettle();
      expect(repo.listCalls.last.search, 'أولى');
    });

    testWidgets('a link to new staff at the last step opens that stage', (tester) async {
      tall(tester);
      final repo = _Fake(lists: (c, stage, search) => listOf(c, const [], counts: {'management_meeting': 2}));
      await tester.pumpWidget(app(const ApplicantsListScreen(circle: ApplicantCircle.hiring, initialStage: 'management_meeting'), repo));
      await tester.pumpAndSettle();
      expect(repo.listCalls.first.stage, 'management_meeting');
      expect(find.text('New staff'), findsOneWidget);
      expect(find.byKey(const ValueKey('ap-empty')), findsOneWidget);
    });

    testWidgets('an unknown stage in a link is ignored', (tester) async {
      tall(tester);
      final repo = _Fake(lists: (c, stage, search) => listOf(c, const []));
      await tester.pumpWidget(app(const ApplicantsListScreen(circle: ApplicantCircle.hiring, initialStage: '../x'), repo));
      await tester.pumpAndSettle();
      expect(repo.listCalls.first.stage, isNull);
    });

    testWidgets('an account the server does not show applicants to sees nothing, never the list', (tester) async {
      tall(tester);
      final repo = _Fake(canView: false, lists: (c, stage, search) => listOf(c, const []));
      await tester.pumpWidget(app(const ApplicantsListScreen(circle: ApplicantCircle.teachers), repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ap-unavailable')), findsOneWidget);
      expect(repo.listCalls, isEmpty);
    });

    testWidgets('a refused list shows the server words', (tester) async {
      tall(tester);
      final repo = _Fake(lists: (c, stage, search) => throw const AppError(AppErrorKind.forbidden, serverMessage: 'هذا القسم ليس لك'));
      await tester.pumpWidget(app(const ApplicantsListScreen(circle: ApplicantCircle.hiring), repo));
      await tester.pumpAndSettle();
      expect(find.text('هذا القسم ليس لك'), findsOneWidget);
    });

    test('an applicant opens its own place', () {
      expect(applicantLocation(ApplicantCircle.teachers, 'a 1'), '/manage/applicant/teachers/a%201');
      expect(applicantLocation(ApplicantCircle.hiring, 'z'), '/manage/applicant/hiring/z');
    });

    testWidgets('a tap on a row pushes its page', (tester) async {
      tall(tester);
      final repo = _Fake(lists: (c, stage, search) => listOf(c, [{'id': 'a1', 'name': 'متقدمة أولى', 'stage': 'received', 'stageLabel': 'x'}]));
      final pushed = <String>[];
      final router = GoRouter(
        routes: [
          GoRoute(path: '/', builder: (_, _) => const ApplicantsListScreen(circle: ApplicantCircle.teachers)),
          GoRoute(path: '/manage/applicant/:circle/:id', builder: (_, s) { pushed.add(s.uri.toString()); return const SizedBox(); }),
        ],
      );
      await tester.pumpWidget(ProviderScope(
        overrides: [applicantRepositoryProvider.overrideWithValue(repo), principalIdProvider.overrideWithValue('u1')],
        child: MaterialApp.router(
          routerConfig: router,
          locale: const Locale('en'),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate],
        ),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-row-a1')));
      await tester.pumpAndSettle();
      expect(pushed, ['/manage/applicant/teachers/a1']);
    });
  });

  group('a teacher applicant, for the teachers supervisor', () {
    testWidgets('reads the form and the video, and is offered the interview only (no accept, no reject)', (tester) async {
      tall(tester);
      final repo = _Fake(details: {'t1': teacherJson()});
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.teachers, id: 't1'), repo));
      await tester.pumpAndSettle();
      expect(find.text('Video and recordings'), findsOneWidget);
      expect(find.byKey(const ValueKey('ap-file-f1')), findsOneWidget);
      expect(find.text('أحب التدريس'), findsOneWidget);
      expect(find.byKey(const ValueKey('ap-move-first_interview')), findsOneWidget);
      expect(find.byKey(const ValueKey('ap-move-rejected')), findsNothing);
      expect(find.byKey(const ValueKey('ap-move-probation')), findsNothing);
    });

    testWidgets('when the server says the viewer cannot move, no action is drawn even if moves are listed', (tester) async {
      tall(tester);
      final repo = _Fake(details: {'t1': teacherJson(can: {'move': false, 'note': true})});
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.teachers, id: 't1'), repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ap-no-actions')), findsOneWidget);
      expect(find.byKey(const ValueKey('ap-move-first_interview')), findsNothing);
    });

    testWidgets('an interview move needs a day and time first, then sends them in Cairo time', (tester) async {
      tall(tester);
      final repo = _Fake(details: {'t1': teacherJson()});
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.teachers, id: 't1'), repo));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-move-first_interview')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-move-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('Choose the interview day and time first.'), findsOneWidget);
      expect(repo.moves, isEmpty);

      await tester.tap(find.byKey(const ValueKey('ap-move-day')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Choose the time'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('ap-move-link')), 'https://meet.example.test/x');
      await tester.tap(find.byKey(const ValueKey('ap-move-confirm')));
      await tester.pumpAndSettle();
      expect(repo.moves, hasLength(1));
      final sent = repo.moves.single.request;
      expect(sent.to, 'first_interview');
      expect(sent.interviewAt, isNotNull);
      expect(sent.timeZone, 'Africa/Cairo');
      expect(sent.meetingLink, 'https://meet.example.test/x');
      expect(find.byKey(const ValueKey('ap-done')), findsOneWidget);
    });

    testWidgets('a note is sent as typed; a refused note shows the server words', (tester) async {
      tall(tester);
      final repo = _Fake(details: {'t1': teacherJson()}, noteError: const AppError(AppErrorKind.forbidden, serverMessage: 'الملاحظات مغلقة'));
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.teachers, id: 't1'), repo));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('ap-note-field')), '  اتصلت بها  ');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('ap-note-add')));
      await tester.pumpAndSettle();
      expect(repo.notes, ['اتصلت بها']);
      expect(find.text('الملاحظات مغلقة'), findsOneWidget);
    });

    testWidgets('no note form when the server does not allow notes', (tester) async {
      tall(tester);
      final repo = _Fake(details: {'t1': teacherJson(can: {'move': false, 'note': false})});
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.teachers, id: 't1'), repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ap-note-field')), findsNothing);
    });
  });

  group('a teacher applicant, for the manager', () {
    testWidgets('a rejection sends both reasons and the account choice the server asked for', (tester) async {
      tall(tester);
      final repo = _Fake(details: {
        't1': teacherJson(stage: 'probation', moves: [move('contract', 'تثبيت العقد'), move('rejected', 'رفض', reject: true, disable: true)], can: {'move': true, 'manage': true, 'note': true, 'evaluate': true}),
      });
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.teachers, id: 't1'), repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ap-move-contract')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('ap-move-rejected')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('ap-move-visible')), 'لم يتم القبول');
      await tester.enterText(find.byKey(const ValueKey('ap-move-internal')), 'ملاحظة داخلية');
      await tester.tap(find.byKey(const ValueKey('ap-move-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('Choose whether to disable the account.'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('ap-disable-yes')));
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('ap-move-confirm')));
      await tester.pumpAndSettle();
      final sent = repo.moves.single.request;
      expect(sent.to, 'rejected');
      expect(sent.visibleReason, 'لم يتم القبول');
      expect(sent.internalReason, 'ملاحظة داخلية');
      expect(sent.disableAccount, isTrue);
    });

    testWidgets('a move the server refuses stays open and shows its words', (tester) async {
      tall(tester);
      final repo = _Fake(
        details: {'t1': teacherJson(stage: 'probation', moves: [move('contract', 'تثبيت العقد')])},
        moveError: const AppError(AppErrorKind.validation, serverMessage: 'لا يمكن نقل الطلب الآن'),
      );
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.teachers, id: 't1'), repo));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-move-contract')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-move-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('لا يمكن نقل الطلب الآن'), findsOneWidget);
      expect(find.byKey(const ValueKey('ap-move-confirm')), findsOneWidget);
    });

    testWidgets('a 409 asking about the existing account turns the choice on', (tester) async {
      tall(tester);
      final repo = _Fake(
        details: {'t1': teacherJson(stage: 'probation', moves: [move('rejected', 'رفض', reject: true)])},
        moveError: const AppError(AppErrorKind.validation, serverMessage: 'هل تريد تعطيل الحساب؟', detail: {'needsDisableConfirmation': true}),
      );
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.teachers, id: 't1'), repo));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-move-rejected')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ap-disable-yes')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('ap-move-confirm')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ap-disable-yes')), findsOneWidget);
      expect(find.text('هل تريد تعطيل الحساب؟'), findsOneWidget);
    });
  });

  group('a new teacher account made by a move', () {
    Future<_Fake> accept(WidgetTester tester, ApplicantFirstLogin login) async {
      tall(tester);
      final repo = _Fake(
        details: {'t1': teacherJson(stage: 'first_interview', moves: [move('training', 'قبول وبدء التدريب')], can: {'move': true, 'manage': true, 'note': true})},
        firstLogin: login,
      );
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.teachers, id: 't1'), repo));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-move-training')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-move-confirm')));
      // the sheet's spinner keeps animating behind the dialog, so settle by hand
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));
      return repo;
    }

    testWidgets('the first-login code the server sent is shown once, then the page moves on', (tester) async {
      await accept(tester, const ApplicantFirstLogin(signIn: 'fake.teacher', code: 'ABCD-1234', emailed: true));
      expect(find.byKey(const ValueKey('ap-first-login-code')), findsOneWidget);
      expect(find.text('ABCD-1234'), findsOneWidget);
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ap-first-login')), findsNothing);
      expect(find.byKey(const ValueKey('ap-first-login-code')), findsNothing);
      expect(find.byKey(const ValueKey('ap-done')), findsOneWidget);
    });

    testWidgets('no code from the server: the dialog says to ask the manager and shows none', (tester) async {
      await accept(tester, const ApplicantFirstLogin(signIn: 'fake.teacher'));
      expect(find.byKey(const ValueKey('ap-first-login-code')), findsNothing);
      expect(find.textContaining('Ask the Teachers manager'), findsOneWidget);
    });
  });

  group('a staff applicant', () {
    testWidgets('the manager fills the opinion and training rating; it is saved as typed', (tester) async {
      tall(tester);
      final repo = _Fake(details: {'h9': hiringJson()});
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.hiring, id: 'h9'), repo));
      await tester.pumpAndSettle();
      expect(find.text('مندوب مبيعات · المبيعات'), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('ap-opinion')), 'مناسب');
      await tester.tap(find.byKey(const ValueKey('ap-rate-4')));
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('ap-eval-save')));
      await tester.pumpAndSettle();
      expect(repo.evaluations.single, (opinion: 'مناسب', rating: 4, note: ''));
    });

    testWidgets('without the evaluate flag the opinion is read-only text, never a form', (tester) async {
      tall(tester);
      final repo = _Fake(details: {
        'h9': hiringJson(can: {'move': false, 'note': true, 'evaluate': false}, evaluation: {'opinion': 'رأي المدير', 'trainingRating': 5, 'trainingNote': null}),
      });
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.hiring, id: 'h9'), repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ap-opinion')), findsNothing);
      expect(find.text('Manager\'s opinion: رأي المدير'), findsOneWidget);
      expect(find.text('Training rating: 5 of 5'), findsOneWidget);
    });

    testWidgets('no evaluation section at all when the server sends none and the viewer may not evaluate', (tester) async {
      tall(tester);
      final repo = _Fake(details: {'h9': hiringJson(can: {'move': false, 'note': true, 'evaluate': false})});
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.hiring, id: 'h9'), repo));
      await tester.pumpAndSettle();
      expect(find.text('Opinion and training evaluation'), findsNothing);
    });

    testWidgets('the final step: only the flags draw the meeting note and the hand-over', (tester) async {
      tall(tester);
      final repo = _Fake(details: {
        'h9': hiringJson(
          stage: 'management_meeting',
          moves: [move('probation', 'قبول نهائي والبدء تحت الاختبار', owner: true), move('rejected', 'رفض', reject: true, owner: true)],
          meeting: {'held': true, 'canAssign': true, 'canNote': true, 'assigneeName': null},
        ),
      });
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.hiring, id: 'h9'), repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ap-move-probation')), findsOneWidget);
      expect(find.byKey(const ValueKey('ap-meeting-assign')), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('ap-meeting-note')), 'ممتاز');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('ap-meeting-save')));
      await tester.pumpAndSettle();
      expect(repo.meetingNotes, ['ممتاز']);
    });

    testWidgets('a department manager at the last step sees no decision buttons and no meeting controls', (tester) async {
      tall(tester);
      final repo = _Fake(details: {
        'h9': hiringJson(stage: 'management_meeting', moves: const [], can: {'move': false, 'manage': false, 'note': true, 'evaluate': false}, meeting: {'held': true, 'canAssign': false, 'canNote': false}),
      });
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.hiring, id: 'h9'), repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ap-no-actions')), findsOneWidget);
      expect(find.byKey(const ValueKey('ap-meeting-assign')), findsNothing);
      expect(find.byKey(const ValueKey('ap-meeting-note')), findsNothing);
    });

    testWidgets('a practical-task move needs the deadline and sends the saved tasks', (tester) async {
      tall(tester);
      final repo = _Fake(details: {
        'h9': hiringJson(
          stage: 'received',
          moves: [move('first_interview', 'الانترفيو الأول', interview: true, tasks: true)],
          templates: [
            {'id': 'tpl1', 'body': 'اكتب رسالة'},
          ],
        ),
      });
      await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.hiring, id: 'h9'), repo));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-move-first_interview')));
      await tester.pumpAndSettle();
      expect(find.text('1 saved task will be sent.'), findsOneWidget);
      // interview day and time, then the task deadline
      await tester.tap(find.byKey(const ValueKey('ap-move-day')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Choose the time').first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-move-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('Choose the deadline for the practical task.'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('ap-move-task-day')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Choose the time'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ap-move-confirm')));
      await tester.pumpAndSettle();
      final sent = repo.moves.single.request;
      expect(sent.taskIds, ['tpl1']);
      expect(sent.taskDueAt, isNotNull);
    });
  });

  group('looks', () {
    for (final (name, theme) in [('light', JawwidTheme.light(isArabic: true)), ('dark', JawwidTheme.dark(isArabic: true))]) {
      testWidgets('Arabic, RTL, $name, largest text: list and page draw without overflow', (tester) async {
        tall(tester);
        final repo = _Fake(
          details: {'t1': teacherJson(interview: {'at': '2027-01-03T15:00:00Z', 'timeZone': 'Africa/Cairo', 'meetingLink': 'https://meet.example.test/x', 'display': 'الأحد 3 يناير 5:00 م'}, stage: 'first_interview', notes: [
            {'id': 'n1', 'by': 'مشرفة تجريبية', 'body': 'ملاحظة طويلة جدًا ' * 6, 'at': '2027-01-01T12:00:00Z'},
          ], evaluation: {'opinion': 'جيدة جدًا ' * 8, 'trainingRating': 3}),},
          lists: (c, stage, search) => listOf(c, [
            {'id': 't1', 'name': 'متقدمة باسم طويل جدًا جدًا جدًا جدًا', 'stage': 'first_interview', 'stageLabel': 'x', 'subject': 'quran', 'subjectName': {'ar': 'القرآن الكريم والتجويد'}, 'interviewAt': '2027-01-03T15:00:00Z', 'interviewTimeZone': 'Africa/Cairo'},
          ], counts: {'first_interview': 1, 'received': 4}),
        );
        await tester.pumpWidget(app(const ApplicantsListScreen(circle: ApplicantCircle.teachers), repo, locale: const Locale('ar'), theme: theme, textScale: 2));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(Directionality.of(tester.element(find.byType(Scaffold))), TextDirection.rtl);
        await tester.pumpWidget(app(const ApplicantDetailScreen(circle: ApplicantCircle.teachers, id: 't1'), repo, locale: const Locale('ar'), theme: theme, textScale: 2));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(find.text('الفيديو والتسجيلات'), findsOneWidget);
      });
    }
  });
}

typedef _ListCall = ({String? stage, String? search});

class _Fake implements ApplicantRepository {
  _Fake({
    this.canView = true,
    this.lists,
    this.details = const {},
    this.moveError,
    this.noteError,
    this.firstLogin,
  });

  final bool canView;
  final ApplicantList Function(ApplicantCircle c, String? stage, String? search)? lists;
  final Map<String, Map<String, Object?>> details;
  final Object? moveError;
  final Object? noteError;
  final ApplicantFirstLogin? firstLogin;

  final listCalls = <_ListCall>[];
  final moves = <({String id, ApplicantMoveRequest request})>[];
  final notes = <String>[];
  final meetingNotes = <String>[];
  final evaluations = <({String? opinion, int? rating, String? note})>[];

  @override
  Future<ApplicantAccess> access(ApplicantCircle circle) async => ApplicantAccess(canView: canView, canManage: false);

  @override
  Future<ApplicantList> list(ApplicantCircle circle, {String? stage, String? search}) async {
    listCalls.add((stage: stage, search: search == null || search.isEmpty ? null : search));
    return lists!(circle, stage, search);
  }

  ApplicantDetail _d(ApplicantCircle c, String id) => ApplicantDetail.fromJson(details[id]!, c);

  @override
  Future<ApplicantDetail> detail(ApplicantCircle circle, String id) async => _d(circle, id);

  @override
  Future<ApplicantDetail> addNote(ApplicantCircle circle, String id, String body) async {
    notes.add(body);
    if (noteError != null) throw noteError!;
    return _d(circle, id);
  }

  @override
  Future<ApplicantMoveResult> move(ApplicantCircle circle, String id, ApplicantMoveRequest request) async {
    if (moveError != null) throw moveError!;
    moves.add((id: id, request: request));
    return ApplicantMoveResult(detail: _d(circle, id), emailed: null, firstLogin: firstLogin);
  }

  @override
  Future<ApplicantDetail> setInterview(ApplicantCircle circle, String id, {required DateTime at, required String timeZone, String? meetingLink}) async => _d(circle, id);

  @override
  Future<ApplicantDetail> saveEvaluation(ApplicantCircle circle, String id, {String? opinion, int? trainingRating, String? trainingNote}) async {
    evaluations.add((opinion: opinion, rating: trainingRating, note: trainingNote));
    return _d(circle, id);
  }

  @override
  Future<ApplicantDetail> saveMeetingNote(ApplicantCircle circle, String id, String note) async {
    meetingNotes.add(note);
    return _d(circle, id);
  }

  @override
  Future<ApplicantDetail> assignMeeting(ApplicantCircle circle, String id, String? staffId) async => _d(circle, id);

  @override
  Future<List<ApplicantAssignee>> assignees(ApplicantCircle circle) async => const [];

  @override
  Future<String> fileUrl(ApplicantCircle circle, String id, String fileId) async => 'https://files.example.test/x';
}
