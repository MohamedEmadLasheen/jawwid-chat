import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';
import 'package:flutter_test/flutter_test.dart' show addTearDown;
import 'package:go_router/go_router.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/storage/secure_token_store.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/auth/application/auth_controller.dart';
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/features/chat_info/data/chat_info_repository.dart';
import 'package:jawwid_chat/features/chat_info/domain/chat_info_models.dart';
import 'package:jawwid_chat/features/sales_payments/data/family_money_repository.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

class ScriptedAuth extends AuthController {
  factory ScriptedAuth(AuthState initial) => ScriptedAuth._(InMemoryTokenStore(), initial);

  ScriptedAuth._(TokenStore store, this._initial)
      : super(
          repository: FakeAuthRepository(backend: FakeBackend(role: UserRole.sales), tokens: store),
          tokens: store,
          clearLocalData: _noop,
        );

  static Future<void> _noop() async {}
  final AuthState _initial;

  @override
  AuthState build() => _initial;
}

/// A management account by the server facts that make it one (`GET /me` staffRole, `GET /lessons/access`).
AuthUser management({required String staffRole, StaffAccess access = StaffAccess.none}) =>
    AuthUser(id: 'me', displayName: 'Me', role: UserRole.sales, staffRole: staffRole, access: access);

const superAdminUser = AuthUser(id: 'me', displayName: 'Me', role: UserRole.sales, staffRole: 'super_admin', isSuperAdmin: true);
final operationsManagerUser = management(staffRole: 'manager', access: const StaffAccess(operations: true));
final supervisorUser = management(staffRole: 'admin', access: const StaffAccess(operations: true));
final salesMemberUser = management(staffRole: 'admin', access: const StaffAccess(sales: true));
const parentUser = AuthUser(id: 'p1', displayName: 'Parent', role: UserRole.parent);

class FakeInfoRepo implements ChatInfoRepository {
  FakeInfoRepo({
    this.convo = const InfoConversation(id: 'g1', type: 'student_group', familyId: 'f1'),
    this.panel = const LessonPanel(canAct: true, children: []),
    this.units = const [],
    this.candidates = const [],
    this.preview,
    this.options = const [],
    this.supervisorOptions = const [],
    this.lengthOpts,
    this.reasons = const [],
    this.refuseWith,
  });

  InfoConversation convo;
  LessonPanel panel;
  List<TimesUnit> units;
  List<TeacherCandidate> candidates;
  TeacherPreview? preview;
  List<ScheduleOption> options;
  List<SupervisorOption> supervisorOptions;
  LengthOptions? lengthOpts;
  List<CountingReason> reasons;

  /// Every write throws this (the server's refusal).
  AppError? refuseWith;

  final calls = <String>[];
  Object? lastBody;

  void _write(String call, [Object? body]) {
    calls.add(call);
    lastBody = body;
    if (refuseWith != null) throw refuseWith!;
  }

  @override
  Future<InfoConversation> conversation(String id) async => convo;

  @override
  Future<LessonPanel> lessonPanel(String conversationId) async => panel;

  @override
  Future<void> pause(String learnerId, {required String reason, String? note, required String startsOn, required String returnOn}) async =>
      _write('pause:$learnerId', {'reason': reason, 'note': note, 'startsOn': startsOn, 'returnOn': returnOn});

  @override
  Future<void> movePause(String pauseId, String returnOn) async => _write('movePause:$pauseId:$returnOn');

  @override
  Future<void> endPause(String pauseId) async => _write('endPause:$pauseId');

  @override
  Future<List<CountingReason>> countingReasons(String action) async => reasons;

  @override
  Future<void> decide(String lessonId, {required String action, required String reasonCode, String? note}) async =>
      _write('decide:$lessonId', {'action': action, 'reasonCode': reasonCode, 'note': note});

  @override
  Future<LengthOptions> lengthOptions(String lessonId) async => lengthOpts!;

  @override
  Future<void> changeLength(String lessonId, {required String mode, int? minutes, String? scope, String? reason}) async =>
      _write('length:$lessonId', {'mode': mode, 'minutes': minutes, 'scope': scope});

  @override
  Future<void> undoLength(String lessonId) async => _write('undoLength:$lessonId');

  @override
  Future<List<TimesUnit>> timesUnits(String conversationId) async => units;

  @override
  Future<int> saveTimes(List<TimesChange> items) async {
    _write('times', [
      for (final i in items)
        {
          'learnerId': i.learnerId,
          'subjectId': i.subjectId,
          'times': [for (final t in i.times) '${t.weekday} ${t.time}'],
          'duration': i.durationMinutes,
          'from': i.effectiveFrom,
        },
    ]);
    return items.length;
  }

  @override
  Future<List<TeacherCandidate>> teacherCandidates() async => candidates;

  @override
  Future<TeacherPreview> teacherPreview(String conversationId, {required String toTeacherId, String? fromTeacherId}) async => preview!;

  @override
  Future<List<ScheduleOption>> scheduleOptions(String learnerId, String teacherId) async => options;

  @override
  Future<void> changeTeacher(String conversationId,
          {required String toTeacherId, required String reason, String? fromTeacherId, String? handoverNote, Map<String, List<WeeklyTime>> slots = const {}}) async =>
      _write('teacher:$conversationId', {
        'to': toTeacherId,
        'reason': reason,
        'from': fromTeacherId,
        'slots': {for (final e in slots.entries) e.key: [for (final t in e.value) '${t.weekday} ${t.time}']},
      });

  @override
  Future<List<SupervisorOption>> supervisors() async => supervisorOptions;

  @override
  Future<({bool changed, List<String> names})> changeSupervisor(String conversationId, {required String supervisorId, required String reason}) async {
    _write('supervisor:$conversationId', {'to': supervisorId, 'reason': reason});
    return (changed: true, names: ['Layla']);
  }
}

class FakeMoneyRepo implements FamilyMoneyRepository {
  FakeMoneyRepo(this.money_, {this.refuse, this.link = 'https://pay.example/r/abc'});

  FamilyMoney? money_;

  /// The server refuses the family's money (a viewer it is not offered to).
  AppError? refuse;
  final String? link;
  final recorded = <NewFamilyPaymentInput>[];
  final requested = <NewPaymentRequestInput>[];
  AppError? refuseWrite;

  @override
  Future<FamilyMoney> money(String familyId) async {
    if (refuse != null) throw refuse!;
    return money_!;
  }

  @override
  Future<FamilyMoney> recordPayment(String familyId, NewFamilyPaymentInput input) async {
    recorded.add(input);
    if (refuseWrite != null) throw refuseWrite!;
    return money_!;
  }

  @override
  Future<({String? link, FamilyMoney money})> requestPayment(String familyId, NewPaymentRequestInput input) async {
    requested.add(input);
    if (refuseWrite != null) throw refuseWrite!;
    return (link: link, money: money_!);
  }
}

class FakeLessons implements LessonRepository {
  FakeLessons(this.children);
  final List<GroupChild> children;

  @override
  Future<List<GroupChild>> groupChildren(String conversationId) async => children;

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError('${invocation.memberName}');
}

/// Pumps [child] as a management (or other) account with the given server answers.
Widget infoHarness({
  required AuthUser user,
  required Widget child,
  FakeInfoRepo? info,
  FakeMoneyRepo? money,
  List<GroupChild> children = const [],
  List<Override> extra = const [],
  Locale locale = const Locale('ar'),
  FakeBackend? backend,
}) {
  final back = backend ?? FakeBackend(role: user.role);
  if (backend == null) addTearDown(back.dispose);
  return ProviderScope(
    overrides: [
      authControllerProvider.overrideWith(() => ScriptedAuth(AuthAuthenticated(user))),
      currentRoleProvider.overrideWithValue(user.role),
      viewerActorIdProvider.overrideWithValue(() => user.id),
      conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(back)),
      messageRepositoryProvider.overrideWithValue(FakeMessageRepository(back)),
      groupRepositoryProvider.overrideWithValue(FakeGroupRepository(back)),
      callRepositoryProvider.overrideWithValue(FakeCallRepository(back)),
      lessonRepositoryProvider.overrideWithValue(FakeLessons(children)),
      if (info != null) chatInfoRepositoryProvider.overrideWithValue(info),
      if (money != null) familyMoneyRepositoryProvider.overrideWithValue(money),
      ...extra,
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
      home: child,
    ),
  );
}

/// The same, inside a router, for screens that push routes (the gallery).
Widget routedHarness({required AuthUser user, required Widget child, FakeInfoRepo? info, FakeMoneyRepo? money, List<GroupChild> children = const []}) {
  final back = FakeBackend(role: user.role);
  addTearDown(back.dispose);
  final router = GoRouter(routes: [
    GoRoute(path: '/', builder: (_, _) => child),
    GoRoute(path: '/chats/:id/media', builder: (_, state) => Scaffold(body: Text('media:${state.pathParameters['id']}'))),
  ]);
  return ProviderScope(
    overrides: [
      authControllerProvider.overrideWith(() => ScriptedAuth(AuthAuthenticated(user))),
      currentRoleProvider.overrideWithValue(user.role),
      viewerActorIdProvider.overrideWithValue(() => user.id),
      conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(back)),
      lessonRepositoryProvider.overrideWithValue(FakeLessons(children)),
      if (info != null) chatInfoRepositoryProvider.overrideWithValue(info),
      if (money != null) familyMoneyRepositoryProvider.overrideWithValue(money),
    ],
    child: MaterialApp.router(
      locale: const Locale('ar'),
      theme: JawwidTheme.light(isArabic: true),
      supportedLocales: JawwidApp.supportedLocales,
      localizationsDelegates: const [
        L10n.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      routerConfig: router,
    ),
  );
}
