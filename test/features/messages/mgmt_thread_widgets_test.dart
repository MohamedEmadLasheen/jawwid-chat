import 'dart:typed_data';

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
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/storage/secure_token_store.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/auth/application/auth_controller.dart';
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/features/messages/data/chat_record_repository.dart';
import 'package:jawwid_chat/features/messages/data/mention_repository.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_record_sheets.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_staff_parts.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/features/messages/presentation/reactions_who_sheet.dart';
import 'package:jawwid_chat/features/sales_payments/application/sales_payments_providers.dart';
import 'package:jawwid_chat/features/sales_payments/domain/sales_billing.dart';
import 'package:jawwid_chat/features/whiteboards/application/board_export.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/lesson.dart' show MessageCard;
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/parent_billing.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'fake_voice_devices.dart';

/// Management app, inside a chat (checklist 3.4): what a staff account sees that a parent never does, and that a parent
/// still sees exactly what they saw.
class _Auth extends AuthController {
  _Auth(this._user)
    : super(
        repository: FakeAuthRepository(
          backend: FakeBackend(role: UserRole.sales),
          tokens: InMemoryTokenStore(),
        ),
        tokens: InMemoryTokenStore(),
        clearLocalData: () async {},
      );

  final AuthUser _user;

  @override
  AuthState build() => AuthAuthenticated(_user);
}

class _Mentions extends NoMentionRepository {
  _Mentions();
  final calls = <String>[];
  @override
  Future<void> joinOnMention(String conversationId, String mentionId) async =>
      calls.add('join $conversationId $mentionId');
  @override
  Future<void> dismiss(String mentionId) async =>
      calls.add('dismiss $mentionId');
}

class _Records implements ChatRecordRepository {
  _Records({this.refuse = false});
  final bool refuse;
  final exported = <String>[];
  @override
  bool get isAvailable => true;
  @override
  Future<ChatExport> export(String conversationId) async {
    if (refuse)
      throw const AppError(AppErrorKind.forbidden, code: 'COMM.FORBIDDEN');
    exported.add(conversationId);
    return ChatExport(
      bytes: Uint8List.fromList([1, 2, 3]),
      fileName: 'chat.zip',
    );
  }

  @override
  Future<List<RecordedMessage>> fullRecord(String conversationId) async => [
    RecordedMessage(
      id: '1',
      authorKind: 'contact',
      authorName: 'Um Adam',
      type: 'text',
      visibility: 'customer',
      moderation: 'published',
      body: 'hello',
      deleted: false,
      attachments: 0,
      createdAt: DateTime.utc(2026, 12, 1, 9),
    ),
    RecordedMessage(
      id: '2',
      authorKind: 'staff',
      authorName: 'Noor',
      type: 'text',
      visibility: 'internal',
      moderation: 'published',
      body: 'call them back',
      deleted: false,
      attachments: 0,
      createdAt: DateTime.utc(2026, 12, 1, 10),
    ),
    RecordedMessage(
      id: '3',
      authorKind: 'teacher',
      authorName: 'Ahmad',
      type: 'text',
      visibility: 'customer',
      moderation: 'rejected',
      body: 'blocked words',
      deleted: false,
      attachments: 0,
      createdAt: DateTime.utc(2026, 12, 1, 11),
    ),
    RecordedMessage(
      id: '4',
      authorKind: 'contact',
      authorName: 'Um Adam',
      type: 'text',
      visibility: 'customer',
      moderation: 'published',
      body: 'secret',
      deleted: true,
      attachments: 0,
      createdAt: DateTime.utc(2026, 12, 1, 12),
    ),
  ];
}

Widget _app(
  Widget home, {
  List<Override> overrides = const [],
  Locale locale = const Locale('en'),
}) => ProviderScope(
  overrides: overrides,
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
    home: Scaffold(body: home),
  ),
);

Message _msg({
  List<Reaction> reactions = const [],
  MessageAttribution? attribution,
  String? sentBy,
  String author = 'Noor',
}) => Message(
  id: 'm1',
  clientMessageId: 'c1',
  conversationId: 'conv',
  kind: MessageKind.text,
  body: 'hello there',
  createdAt: DateTime.utc(2026, 12, 20, 12),
  deliveryState: DeliveryState.delivered,
  authorName: author,
  reactions: reactions,
  attribution: attribution,
  sentByName: sentBy,
);

void main() {
  late FakeBackend backend;
  late FakeVoiceRecorder recorder;
  late FakeVoicePlayer player;

  setUp(() {
    backend = FakeBackend(role: UserRole.sales);
    recorder = FakeVoiceRecorder();
    player = FakeVoicePlayer();
  });
  tearDown(() {
    recorder.dispose();
    player.dispose();
    backend.dispose();
  });

  group('who reacted', () {
    testWidgets(
      'one row per person with their emoji; the viewer is "You"; an unnamed one is "Someone"',
      (tester) async {
        await tester.pumpWidget(
          _app(
            ReactionsWhoSheet(
              reactions: const [
                Reaction(emoji: '👍', count: 3, mine: true, names: ['Um Adam']),
                Reaction(emoji: '❤️', count: 1, mine: false),
              ],
            ),
          ),
        );
        expect(find.text('Who reacted'), findsOneWidget);
        expect(find.text('You'), findsOneWidget);
        expect(find.text('Um Adam'), findsOneWidget);
        expect(
          find.text('Someone'),
          findsNWidgets(2),
          reason: 'one thumbs-up and the heart had no name on the wire',
        );
        expect(find.text('👍'), findsNWidgets(3));
        expect(find.text('❤️'), findsOneWidget);
      },
    );

    testWidgets('Arabic', (tester) async {
      await tester.pumpWidget(
        _app(
          const ReactionsWhoSheet(
            reactions: [Reaction(emoji: '👍', count: 1, mine: true)],
          ),
          locale: const Locale('ar'),
        ),
      );
      expect(find.text('من تفاعل'), findsOneWidget);
      expect(find.text('أنت'), findsOneWidget);
    });

    testWidgets(
      'the bubble offers it only when asked to (a management account), and only with reactions',
      (tester) async {
        const r = [
          Reaction(emoji: '👍', count: 1, mine: false, names: ['Um Adam']),
        ];
        var tapped = 0;
        await tester.pumpWidget(
          _app(
            MessageBubble(
              message: _msg(reactions: r),
              showAuthor: false,
              onShowReactors: () => tapped++,
            ),
          ),
        );
        await tester.tap(find.byKey(const ValueKey('reactions-who')));
        expect(tapped, 1);
        await tester.pumpWidget(
          _app(MessageBubble(message: _msg(reactions: r), showAuthor: false)),
        );
        expect(
          find.byKey(const ValueKey('reactions-who')),
          findsNothing,
          reason: 'parent and teacher bubbles are unchanged',
        );
        await tester.pumpWidget(
          _app(
            MessageBubble(
              message: _msg(),
              showAuthor: false,
              onShowReactors: () {},
            ),
          ),
        );
        expect(find.byKey(const ValueKey('reactions-who')), findsNothing);
      },
    );
  });

  group('"sent by X on behalf of Y" (DEC-26)', () {
    String label(WidgetTester tester) => (tester.widget<Text>(
      find.descendant(
        of: find.byKey(const ValueKey('message-sent-by-covering')),
        matching: find.byType(Text),
      ),
    )).data!;

    testWidgets(
      'covering for the supervisor; you covering; someone sending under your name; no supervisor named',
      (tester) async {
        Future<void> show(MessageAttribution a) => tester.pumpWidget(
          _app(MessageBubble(message: _msg(attribution: a), showAuthor: false)),
        );
        await show(
          const MessageAttribution(
            senderName: 'Maryam',
            shownAsName: 'Noor',
            viaCover: true,
          ),
        );
        expect(label(tester), 'Maryam, covering for Noor');
        await show(
          const MessageAttribution(
            senderName: 'Maryam',
            shownAsName: 'Noor',
            viaCover: true,
            mine: true,
          ),
        );
        expect(label(tester), 'You, covering for Noor');
        await show(
          const MessageAttribution(
            senderName: 'Maryam',
            shownAsName: 'Noor',
            viaCover: true,
            underMyName: true,
          ),
        );
        expect(label(tester), 'Sent by Maryam for you');
        await show(
          const MessageAttribution(senderName: 'Maryam', viaCover: true),
        );
        expect(label(tester), 'Maryam, covering');
      },
    );

    testWidgets('not via cover: no label; the older sentBy name still works', (
      tester,
    ) async {
      await tester.pumpWidget(
        _app(
          MessageBubble(
            message: _msg(
              attribution: const MessageAttribution(senderName: 'Noor'),
            ),
            showAuthor: false,
          ),
        ),
      );
      expect(
        find.byKey(const ValueKey('message-sent-by-covering')),
        findsNothing,
      );
      await tester.pumpWidget(
        _app(MessageBubble(message: _msg(sentBy: 'Maryam'), showAuthor: false)),
      );
      expect(label(tester), 'Maryam, covering for Noor');
    });
  });

  group('package extras banner', () {
    testWidgets(
      'names each child and what is left (en, ar); nothing when there are none',
      (tester) async {
        const extras = [
          ExtraLessonsLeft(id: 'k', name: 'Adam', lessonsLeft: 2),
        ];
        await tester.pumpWidget(
          _app(const PackageExtrasBanner(extras: extras)),
        );
        expect(
          find.text('2 exceptional lessons left for Adam'),
          findsOneWidget,
        );
        await tester.pumpWidget(
          _app(
            const PackageExtrasBanner(extras: extras),
            locale: const Locale('ar'),
          ),
        );
        expect(find.text('متبقي حصتان استثنائيتان لـ Adam'), findsOneWidget);
        await tester.pumpWidget(_app(const PackageExtrasBanner(extras: [])));
        expect(
          find.byKey(const ValueKey('package-extras-banner')),
          findsNothing,
        );
      },
    );
  });

  group('header', () {
    Conversation conv({
      String? familyId,
      List<ConversationLabel> labels = const [],
      String? subject,
      int? members = 4,
      ConversationKind kind = ConversationKind.studentGroup,
    }) => Conversation(
      id: 'c1',
      kind: kind,
      title: 'Adam',
      updatedAt: DateTime(2026, 12, 1),
      familyId: familyId,
      labels: labels,
      subjectName: subject,
      memberCount: members,
    );

    FamilyBilling billing(List<BillingTotal> totals) =>
        FamilyBilling(familyId: 'f1', totals: totals);

    testWidgets('subject, member count and the viewer\'s label chips', (
      tester,
    ) async {
      await tester.pumpWidget(
        _app(
          ChatHeaderStaffInfo(
            conversation: conv(
              subject: 'Tajweed',
              labels: const [
                ConversationLabel(id: 'l1', name: 'VIP', color: '1'),
              ],
            ),
          ),
        ),
      );
      expect(find.text('Tajweed · 4 members'), findsOneWidget);
      expect(find.text('VIP'), findsOneWidget);
    });

    testWidgets(
      'a 1:1 says no member count; nothing at all when there is nothing to say',
      (tester) async {
        await tester.pumpWidget(
          _app(
            ChatHeaderStaffInfo(
              conversation: conv(kind: ConversationKind.adminDirect),
            ),
          ),
        );
        expect(find.byKey(const ValueKey('chat-header-facts')), findsNothing);
        expect(
          find.byKey(const ValueKey('chat-header-staff-info')),
          findsNothing,
        );
      },
    );

    testWidgets(
      'the family\'s money: late in red first, else what is due, else nothing; never for an unreadable family',
      (tester) async {
        Future<void> show(Object result) async {
          await tester.pumpWidget(
            const SizedBox(),
          ); // a fresh scope: the provider is read again
          await tester.pumpWidget(
            _app(
              ChatHeaderStaffInfo(conversation: conv(familyId: 'f1')),
              overrides: [
                familyBillingProvider('f1').overrideWith((ref) async {
                  if (result is FamilyBilling) return result;
                  throw result;
                }),
              ],
            ),
          );
        }

        await show(
          billing(const [
            BillingTotal(
              currency: 'USD',
              paidMinor: 0,
              outstandingMinor: 5000,
              overdueMinor: 2000,
            ),
          ]),
        );
        await tester.pumpAndSettle();
        expect(find.text('USD\u00a020.00 late'), findsOneWidget);
        await show(
          billing(const [
            BillingTotal(
              currency: 'USD',
              paidMinor: 0,
              outstandingMinor: 5000,
              overdueMinor: 0,
            ),
          ]),
        );
        await tester.pumpAndSettle();
        expect(find.text('USD\u00a050.00 due'), findsOneWidget);
        await show(
          billing(const [
            BillingTotal(
              currency: 'USD',
              paidMinor: 9000,
              outstandingMinor: 0,
              overdueMinor: 0,
            ),
          ]),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('chat-header-family-fact')),
          findsNothing,
        );
        await show(const AppError(AppErrorKind.forbidden, code: 'X'));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('chat-header-family-fact')),
          findsNothing,
        );
      },
    );
  });

  group('mention banner (PD-36)', () {
    Conversation asked({bool direct = false}) => Conversation(
      id: 'c1',
      kind: direct
          ? ConversationKind.adminDirect
          : ConversationKind.studentGroup,
      title: 'Adam',
      updatedAt: DateTime(2026, 12, 1),
      members: const [
        ConversationMemberRef(actorId: 'a2', displayName: 'Um Adam'),
      ],
      viewerMention: ViewerMention(
        mentionId: 'men1',
        isSummons: true,
        isPending: true,
        mentionedById: 'a2',
        at: DateTime.utc(2026, 12, 20, 10),
      ),
    );

    Future<_Mentions> show(
      WidgetTester tester,
      Conversation c, {
      Locale locale = const Locale('en'),
    }) async {
      final repo = _Mentions();
      await tester.pumpWidget(
        _app(
          MentionBanner(
            conversation: c,
            mention: c.viewerMention!,
            guard: (a) => a(),
          ),
          overrides: [mentionRepositoryProvider.overrideWithValue(repo)],
          locale: locale,
        ),
      );
      return repo;
    }

    testWidgets(
      'a group: who asked, "Join", and the family-sees-it hint; Join answers the mention',
      (tester) async {
        final repo = await show(tester, asked());
        expect(find.textContaining('Mentioned by Um Adam'), findsOneWidget);
        expect(
          find.text('Join to reply here; the family sees you join.'),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const ValueKey('mention-join')));
        await tester.pump();
        expect(repo.calls, ['join c1 men1']);
      },
    );

    testWidgets('a 1:1: "Step in"; "Not for me" dismisses it', (tester) async {
      final repo = await show(tester, asked(direct: true));
      expect(find.text('Step in'), findsOneWidget);
      expect(find.text('Join'), findsNothing);
      await tester.tap(find.byKey(const ValueKey('mention-dismiss')));
      await tester.pump();
      expect(repo.calls, ['dismiss men1']);
    });

    testWidgets('Arabic', (tester) async {
      await show(tester, asked(), locale: const Locale('ar'));
      expect(find.text('انضمام'), findsOneWidget);
      expect(find.text('ليست لي'), findsOneWidget);
    });

    testWidgets(
      'a refusal goes through the screen\'s guard and the banner is usable again',
      (tester) async {
        final repo = _Mentions();
        var guarded = 0;
        final c = asked();
        await tester.pumpWidget(
          _app(
            MentionBanner(
              conversation: c,
              mention: c.viewerMention!,
              guard: (a) async {
                guarded++;
              },
            ),
            overrides: [mentionRepositoryProvider.overrideWithValue(repo)],
          ),
        );
        await tester.tap(find.byKey(const ValueKey('mention-join')));
        await tester.pump();
        expect(guarded, 1);
        expect(
          tester
              .widget<FilledButton>(find.byKey(const ValueKey('mention-join')))
              .onPressed,
          isNotNull,
        );
      },
    );
  });

  group('escalated case card', () {
    testWidgets('who opened it and who owns it, never a title', (tester) async {
      late Widget? card;
      await tester.pumpWidget(
        _app(
          Builder(
            builder: (context) {
              card = caseEscalatedCardView(
                context,
                const MessageCard(
                  kind: 'case_escalated',
                  payload: {
                    'caseId': 'k1',
                    'openedBy': 'u1',
                    'openedByName': 'Noor',
                    'ownerName': 'Sara',
                    'title': 'SECRET TITLE',
                  },
                ),
                Colors.black,
              );
              return card!;
            },
          ),
        ),
      );
      expect(
        find.text('Noor escalated a case to this department.'),
        findsOneWidget,
      );
      expect(find.text('Owner: Sara.'), findsOneWidget);
      expect(find.textContaining('SECRET'), findsNothing);
    });

    testWidgets(
      'another kind, or a card without its ids, is not this card (the body is shown instead)',
      (tester) async {
        await tester.pumpWidget(
          _app(
            Builder(
              builder: (context) {
                expect(
                  caseEscalatedCardView(
                    context,
                    const MessageCard(kind: 'lesson_report', payload: {}),
                    Colors.black,
                  ),
                  isNull,
                );
                expect(
                  caseEscalatedCardView(
                    context,
                    const MessageCard(kind: 'case_escalated', payload: {}),
                    Colors.black,
                  ),
                  isNull,
                );
                return const SizedBox();
              },
            ),
          ),
        );
      },
    );
  });

  group('export and the full record (super admin)', () {
    testWidgets(
      'the dialog says what it holds and that it is logged; saving the .zip closes it and records one export',
      (tester) async {
        final records = _Records();
        final saved = <String>[];
        await tester.pumpWidget(
          _app(
            Builder(
              builder: (context) => TextButton(
                onPressed: () =>
                    showExportChatDialog(context, conversationId: 'c1'),
                child: const Text('open'),
              ),
            ),
            overrides: [
              chatRecordRepositoryProvider.overrideWithValue(records),
              exportSaverProvider.overrideWithValue((bytes, name, mime) async {
                saved.add('$name $mime ${bytes.length}');
                return ExportOutcome.saved;
              }),
            ],
          ),
        );
        await tester.tap(find.text('open'));
        await tester.pumpAndSettle();
        expect(
          find.text(
            'Every export is recorded in the audit log under your name.',
          ),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const ValueKey('export-chat-confirm')));
        await tester.pumpAndSettle();
        expect(records.exported, ['c1']);
        expect(saved, ['chat.zip application/zip 3']);
        expect(find.byKey(const ValueKey('export-chat-dialog')), findsNothing);
      },
    );

    testWidgets(
      'a refusal stays on screen in the server\'s words path, and the dialog stays open',
      (tester) async {
        await tester.pumpWidget(
          _app(
            Builder(
              builder: (context) => TextButton(
                onPressed: () =>
                    showExportChatDialog(context, conversationId: 'c1'),
                child: const Text('open'),
              ),
            ),
            overrides: [
              chatRecordRepositoryProvider.overrideWithValue(
                _Records(refuse: true),
              ),
            ],
          ),
        );
        await tester.tap(find.text('open'));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('export-chat-confirm')));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('export-chat-error')), findsOneWidget);
        expect(
          find.byKey(const ValueKey('export-chat-dialog')),
          findsOneWidget,
        );
      },
    );

    testWidgets(
      'the full record tags internal notes, rejected and deleted messages',
      (tester) async {
        await tester.pumpWidget(
          _app(
            const FullRecordSheet(conversationId: 'c1'),
            overrides: [
              chatRecordRepositoryProvider.overrideWithValue(_Records()),
            ],
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('Full record of the conversation'), findsOneWidget);
        expect(find.text('call them back'), findsOneWidget);
        expect(find.textContaining('Internal note'), findsOneWidget);
        expect(find.textContaining('Rejected'), findsOneWidget);
        expect(find.text('This message was deleted.'), findsOneWidget);
        expect(
          find.text('secret'),
          findsNothing,
          reason: 'a deleted message shows no words',
        );
        expect(find.textContaining('Um Adam · Family'), findsNWidgets(2));
      },
    );
  });

  group('the chat screen', () {
    String id() => backend.listConversations().first.id;

    Widget harness({
      required UserRole role,
      required Conversation conversation,
      AuthUser? user,
      ChatRecordRepository? records,
      MentionRepository? mentions,
    }) {
      return ProviderScope(
        overrides: [
          currentRoleProvider.overrideWithValue(role),
          if (user != null)
            authControllerProvider.overrideWith(() => _Auth(user)),
          voiceRecorderProvider.overrideWithValue(recorder),
          voicePlayerProvider.overrideWithValue(player),
          conversationRepositoryProvider.overrideWithValue(
            FakeConversationRepository(backend),
          ),
          messageRepositoryProvider.overrideWithValue(
            FakeMessageRepository(backend),
          ),
          if (records != null)
            chatRecordRepositoryProvider.overrideWithValue(records),
          if (mentions != null)
            mentionRepositoryProvider.overrideWithValue(mentions),
        ],
        child: MaterialApp(
          theme: JawwidTheme.light(isArabic: false),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [
            L10n.delegate,
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          home: ChatScreen(
            conversationId: id(),
            title: 'Adam',
            kind: ConversationKind.studentGroup,
            conversation: conversation,
          ),
        ),
      );
    }

    Conversation base({
      ViewerMention? mention,
      List<ConversationMemberRef> members = const [],
    }) => Conversation(
      id: id(),
      kind: ConversationKind.studentGroup,
      title: 'Adam',
      updatedAt: DateTime(2026, 12, 1),
      subjectName: 'Tajweed',
      memberCount: 3,
      members: members,
      viewerMention: mention,
      packageExtras: const [
        ExtraLessonsLeft(id: 'k', name: 'Adam', lessonsLeft: 1),
      ],
    );

    testWidgets(
      'a parent sees none of it: no staff header, no extras banner, no export in the menu',
      (tester) async {
        await tester.pumpWidget(
          harness(
            role: UserRole.parent,
            conversation: base(),
            records: _Records(),
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('chat-header-staff-info')),
          findsNothing,
        );
        expect(find.byKey(const ValueKey('chat-header-facts')), findsNothing);
        await tester.tap(find.byIcon(Icons.more_vert));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('chat-menu-export')), findsNothing);
        expect(
          find.byKey(const ValueKey('chat-menu-full-record')),
          findsNothing,
        );
      },
    );

    testWidgets(
      'a management account reads the subject and member count, and the extras banner',
      (tester) async {
        await tester.pumpWidget(
          harness(
            role: UserRole.sales,
            conversation: base(),
            user: const AuthUser(
              id: 'me',
              displayName: 'Me',
              role: UserRole.sales,
              staffRole: 'admin',
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('Tajweed · 3 members'), findsOneWidget);
        expect(
          find.byKey(const ValueKey('package-extras-banner')),
          findsOneWidget,
        );
      },
    );

    testWidgets(
      'export and the full record are in the menu for the super admin only',
      (tester) async {
        await tester.pumpWidget(
          harness(
            role: UserRole.sales,
            conversation: base(),
            user: const AuthUser(
              id: 'me',
              displayName: 'Me',
              role: UserRole.sales,
              isSuperAdmin: true,
              staffRole: 'super_admin',
            ),
            records: _Records(),
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byIcon(Icons.more_vert));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('chat-menu-export')), findsOneWidget);
        expect(
          find.byKey(const ValueKey('chat-menu-full-record')),
          findsOneWidget,
        );
      },
    );

    testWidgets('a department manager (not the super admin) gets neither', (
      tester,
    ) async {
      await tester.pumpWidget(
        harness(
          role: UserRole.sales,
          conversation: base(),
          user: const AuthUser(
            id: 'me',
            displayName: 'Me',
            role: UserRole.sales,
            staffRole: 'manager',
          ),
          records: _Records(),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.more_vert));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('chat-menu-export')), findsNothing);
    });

    testWidgets(
      'asked in while not a member: the banner shows and the composer waits; a member has the composer',
      (tester) async {
        final mention = ViewerMention(
          mentionId: 'men1',
          isSummons: true,
          isPending: true,
          mentionedById: 'a2',
          at: DateTime.utc(2026, 12, 20),
        );
        const user = AuthUser(
          id: 'me',
          displayName: 'Me',
          role: UserRole.sales,
          staffRole: 'admin',
        );
        await tester.pumpWidget(
          harness(
            role: UserRole.sales,
            conversation: base(
              mention: mention,
              members: const [
                ConversationMemberRef(actorId: 'a2', displayName: 'Um Adam'),
              ],
            ),
            user: user,
            mentions: _Mentions(),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('mention-banner')), findsOneWidget);
        expect(
          find.byType(TextField),
          findsNothing,
          reason: 'the composer waits until they join',
        );

        await tester.pumpWidget(
          harness(
            role: UserRole.sales,
            conversation: base(
              mention: mention,
              members: const [
                ConversationMemberRef(actorId: 'me', displayName: 'Me'),
              ],
            ),
            user: user,
            mentions: _Mentions(),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('mention-banner')), findsNothing);
        expect(find.byType(TextField), findsWidgets);
      },
    );
  });
}
