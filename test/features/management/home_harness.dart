import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';
import 'package:go_router/go_router.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/application/conversations_controller.dart';
import 'package:jawwid_chat/features/conversations/domain/conversation_list.dart';
import 'package:jawwid_chat/features/management/application/management_home_providers.dart';
import 'package:jawwid_chat/features/management/data/management_home_repository.dart';
import 'package:jawwid_chat/features/management/domain/managed_task.dart';
import 'package:jawwid_chat/features/management/domain/management_home.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';

/// A scripted management server for the home and tasks screens: fake people only.
class FakeHome implements ManagementHomeRepository {
  FakeHome({
    this.sections = const {},
    this.payroll,
    this.hiring,
    this.tasksByView = const {},
    this.details = const {},
    this.people = const [],
    this.failing = const {},
  });

  /// Dashboard tiles by section; a section missing here is refused (403).
  final Map<String, Map<String, DashTile>> sections;

  /// Null: refused.
  final int? payroll;
  final int? hiring;

  /// Keyed `view` (plus `:unmanaged` / `:overdue`).
  final Map<String, List<ManagedTask>> tasksByView;
  final Map<String, TaskDetail> details;
  final List<AssigneeOption> people;

  /// Sections that fail with a server error instead of answering.
  final Set<String> failing;

  final calls = <String>[];
  final reassigned = <(String, AssigneeOption)>[];
  final returned = <(String, String)>[];
  final removed = <(String, String)>[];

  static const _refused = AppError(AppErrorKind.forbidden);

  @override
  Future<Map<String, DashTile>> dashboard(String section) async {
    calls.add('dashboard:$section');
    if (failing.contains(section)) throw const AppError(AppErrorKind.server);
    return sections[section] ?? (throw _refused);
  }

  @override
  Future<int> payrollAwaitingApproval() async => payroll ?? (throw _refused);

  @override
  Future<int> hiringAwaitingFinalDecision() async => hiring ?? (throw _refused);

  @override
  Future<ManagedTaskPage> tasks(TaskQuery query, {String? cursor}) async {
    final key =
        '${query.view}${query.unmanaged ? ':unmanaged' : ''}${query.overdue ? ':overdue' : ''}';
    final rows = tasksByView[key];
    if (rows == null) throw _refused;
    return ManagedTaskPage(rows);
  }

  @override
  Future<TaskDetail> task(String id) async =>
      details[id] ?? (throw const AppError(AppErrorKind.notFound));

  @override
  Future<List<AssigneeOption>> assignees(String taskId) async => people;

  @override
  Future<void> returnTask(String id, String instructions) async =>
      returned.add((id, instructions));

  @override
  Future<void> removeTask(String id, String reason) async =>
      removed.add((id, reason));

  @override
  Future<void> reassign(
    String id,
    AssigneeOption to, {
    String? instructions,
  }) async => reassigned.add((id, to));
}

class FixedChats extends ConversationsController {
  FixedChats(this.rows);
  final List<Conversation> rows;
  @override
  Future<List<ConversationSection>> build() async => [
    ConversationSection(key: 'all', conversations: rows),
  ];
}

Conversation waitingChat(
  String id, {
  required int minutesAgo,
  String? supervisor,
  String? supervisorName,
}) {
  final at = DateTime.now().subtract(Duration(minutes: minutesAgo));
  return Conversation(
    id: id,
    kind: ConversationKind.adminDirect,
    title: 'Fake chat $id',
    updatedAt: at,
    lastMessageAt: at,
    waitingOnUs: true,
    needsReply: true,
    supervisor: supervisor == null
        ? null
        : ConversationSupervisor(
            id: supervisor,
            name: supervisorName ?? 'Fake Supervisor $supervisor',
          ),
  );
}

/// Pumps [home] inside a router whose every other location answers `at <location>`, so a tap's target can be read.
Future<void> pumpHome(
  WidgetTester tester,
  Widget home, {
  required FakeHome repo,
  List<Conversation> chats = const [],
  String locale = 'ar',
  Brightness brightness = Brightness.light,
  double textScale = 1,
  List<Override> extra = const [],
}) async {
  final router = GoRouter(
    routes: [GoRoute(path: '/', builder: (_, _) => home)],
    errorBuilder: (_, state) =>
        Scaffold(body: Center(child: Text('at ${state.uri}'))),
  );
  addTearDown(router.dispose);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        managementHomeRepositoryProvider.overrideWithValue(repo),
        conversationsControllerProvider.overrideWith(() => FixedChats(chats)),
        principalIdProvider.overrideWithValue('me'),
        ...extra,
      ],
      child: MaterialApp.router(
        routerConfig: router,
        locale: Locale(locale),
        theme: brightness == Brightness.light
            ? JawwidTheme.light(isArabic: locale == 'ar')
            : JawwidTheme.dark(isArabic: locale == 'ar'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context)
              .copyWith(textScaler: TextScaler.linear(textScale)),
          child: child!,
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

ManagedTask fakeTask(
  String id, {
  String title = 'Prepare the revision sheet',
  String state = 'open',
  String? source,
  Map<String, Object?>? params,
  String assignee = 'Fake Person',
  bool unmanaged = false,
  bool gone = false,
  String? dueAt = '2027-01-05T10:00:00Z',
}) => ManagedTask.fromJson({
  'id': id,
  'kind': source == null ? 'manual' : 'system',
  'state': state,
  'title': source == null ? title : '',
  'effectivePriority': 'medium',
  'priorityReason': 'manual',
  'dueAt': dueAt,
  'source': source == null ? null : {'type': source, 'id': 'src-$id'},
  'titleParams': params,
  'assigneeName': assignee,
  'unmanaged': unmanaged,
  'needsReassignment': gone,
})!;
