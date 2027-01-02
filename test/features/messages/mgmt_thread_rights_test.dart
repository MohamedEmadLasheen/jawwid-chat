import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/features/messages/presentation/forward_sheet.dart';
import 'package:jawwid_chat/features/messages/presentation/message_actions.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_staff_parts.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/lesson.dart' show MessageCard;
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// Management app, inside a chat (checklist 3.4): who may edit and delete for everyone, copied from the server
/// (`MessageService.deleteForEveryone` / `edit`, `AuthorizationService.moderatableAuthorKinds`) and Admin Web
/// (`ChatThread.tsx`). Asserted as data, like `message_actions_test.dart`. A parent's or a teacher's menu (no rights)
/// is the same as before.
void main() {
  final now = DateTime.utc(2026, 12, 20, 12);

  Message message({
    bool isMine = false,
    ParticipantRole author = ParticipantRole.parent,
    DateTime? createdAt,
    ApprovalState approval = ApprovalState.notRequired,
    MessageKind kind = MessageKind.text,
    MessageCard? card,
    String body = 'hello',
  }) => Message(
    id: 'm1',
    clientMessageId: 'c1',
    conversationId: 'conv',
    kind: kind,
    body: body,
    createdAt: createdAt ?? now.subtract(const Duration(hours: 5)),
    deliveryState: DeliveryState.delivered,
    approvalState: approval,
    isMine: isMine,
    authorRole: author,
    card: card,
  );

  const supervisor = MessageRights(
    isStaff: true,
    moderates: {'teacher', 'contact'},
  );
  const departmentManager = MessageRights(
    isStaff: true,
    isManager: true,
    moderates: {'teacher', 'contact', 'staff'},
  );
  const superAdmin = MessageRights(
    isStaff: true,
    moderates: {'teacher', 'contact', 'staff'},
  );
  const seated = MessageRights(isStaff: true); // a seat or a handover moderates nothing (server: moderatableAuthorKinds = [])

  test('server author kinds: a parent is contact, a teacher is teacher, staff is staff, a system one nothing', () {
    expect(
      MessageRights.authorKindOf(message(author: ParticipantRole.parent)),
      'contact',
    );
    expect(
      MessageRights.authorKindOf(message(author: ParticipantRole.teacher)),
      'teacher',
    );
    expect(
      MessageRights.authorKindOf(message(author: ParticipantRole.admin)),
      'staff',
    );
    expect(
      MessageRights.authorKindOf(message(author: ParticipantRole.system)),
      isNull,
    );
  });

  group('delete for everyone', () {
    test(
      'no rights (a parent or teacher): only their own message, as before',
      () {
        expect(mayDeleteForEveryone(message(isMine: true)), isTrue);
        expect(
          mayDeleteForEveryone(message(author: ParticipantRole.teacher)),
          isFalse,
        );
        expect(
          actionsFor(message(), withMarks: true),
          isNot(contains(MessageAction.deleteForEveryone)),
        );
      },
    );

    test(
      'a supervisor: parents\' and teachers\' messages, never a colleague\'s',
      () {
        expect(
          mayDeleteForEveryone(
            message(author: ParticipantRole.parent),
            rights: supervisor,
          ),
          isTrue,
        );
        expect(
          mayDeleteForEveryone(
            message(author: ParticipantRole.teacher),
            rights: supervisor,
          ),
          isTrue,
        );
        expect(
          mayDeleteForEveryone(
            message(author: ParticipantRole.admin),
            rights: supervisor,
          ),
          isFalse,
        );
      },
    );

    test('a department manager and the super admin: colleagues\' too', () {
      expect(
        mayDeleteForEveryone(
          message(author: ParticipantRole.admin),
          rights: departmentManager,
        ),
        isTrue,
      );
      expect(
        mayDeleteForEveryone(
          message(author: ParticipantRole.admin),
          rights: superAdmin,
        ),
        isTrue,
      );
    });

    test('a manager may delete any message he can read (the server lets a manager at any time)', () {
      const bareManager = MessageRights(isStaff: true, isManager: true);
      expect(
        mayDeleteForEveryone(
          message(author: ParticipantRole.admin),
          rights: bareManager,
        ),
        isTrue,
      );
    });

    test('a seat or a handover moderates nothing', () {
      expect(
        mayDeleteForEveryone(
          message(author: ParticipantRole.parent),
          rights: seated,
        ),
        isFalse,
      );
      expect(
        mayDeleteForEveryone(message(isMine: true), rights: seated),
        isTrue,
        reason: 'own message: the server applies its window',
      );
    });

    test('a lesson report card is deleted from the lesson record, never here (even by a manager)', () {
      final report = message(
        isMine: true,
        kind: MessageKind.card,
        card: const MessageCard(kind: 'lesson_report', payload: {}),
      );
      expect(mayDeleteForEveryone(report, rights: departmentManager), isFalse);
      expect(
        mayDeleteForEveryone(
          message(
            author: ParticipantRole.teacher,
            kind: MessageKind.card,
            card: const MessageCard(kind: 'lesson_report', payload: {}),
          ),
          rights: superAdmin,
        ),
        isFalse,
      );
    });

    test(
      'a message still awaiting approval reached nobody: nothing to retract',
      () {
        expect(
          mayDeleteForEveryone(
            message(
              author: ParticipantRole.parent,
              approval: ApprovalState.pending,
            ),
            rights: superAdmin,
          ),
          isFalse,
        );
      },
    );

    test(
      'the sheet lists it for the moderator and not for the seated viewer',
      () {
        final theirs = message(author: ParticipantRole.teacher);
        expect(
          actionsFor(theirs, withMarks: true, rights: supervisor),
          contains(MessageAction.deleteForEveryone),
        );
        expect(
          actionsFor(theirs, withMarks: true, rights: seated),
          isNot(contains(MessageAction.deleteForEveryone)),
        );
      },
    );
  });

  group('edit', () {
    test('own: within 15 minutes only', () {
      expect(
        mayEditMessage(
          message(
            isMine: true,
            createdAt: now.subtract(const Duration(minutes: 14)),
          ),
          now: now,
        ),
        isTrue,
      );
      expect(
        mayEditMessage(
          message(
            isMine: true,
            createdAt: now.subtract(const Duration(minutes: 16)),
          ),
          now: now,
        ),
        isFalse,
      );
    });

    test('someone else\'s the viewer moderates: at any time, never a kind they do not', () {
      final old = now.subtract(const Duration(days: 3));
      expect(
        mayEditMessage(
          message(author: ParticipantRole.parent, createdAt: old),
          now: now,
          rights: supervisor,
        ),
        isTrue,
      );
      expect(
        mayEditMessage(
          message(author: ParticipantRole.admin, createdAt: old),
          now: now,
          rights: supervisor,
        ),
        isFalse,
      );
      expect(
        mayEditMessage(
          message(author: ParticipantRole.admin, createdAt: old),
          now: now,
          rights: superAdmin,
        ),
        isTrue,
      );
      expect(
        mayEditMessage(
          message(author: ParticipantRole.parent, createdAt: old),
          now: now,
        ),
        isFalse,
      );
    });

    test('only a published plain text message, even for a moderator', () {
      expect(
        mayEditMessage(
          message(author: ParticipantRole.parent, kind: MessageKind.image),
          now: now,
          rights: superAdmin,
        ),
        isFalse,
      );
      expect(
        mayEditMessage(
          message(
            author: ParticipantRole.parent,
            approval: ApprovalState.pending,
          ),
          now: now,
          rights: superAdmin,
        ),
        isFalse,
      );
    });
  });

  test('forward: the server\'s caps are 10 chats and 30 messages (MessageService.MAX_FORWARD_*)', () {
    expect(kForwardMaxTargets, 10);
    expect(forwardOverMessageLimit(30), isFalse);
    expect(forwardOverMessageLimit(31), isTrue);
  });

  group('who read it', () {
    test('a management account opens Message info on any published message; a parent only on their own', () {
      final theirs = message(author: ParticipantRole.parent);
      expect(
        actionsFor(theirs, withMarks: true, withInfo: true, rights: supervisor),
        contains(MessageAction.info),
      );
      expect(
        actionsFor(theirs, withMarks: true, withInfo: true),
        isNot(contains(MessageAction.info)),
      );
      expect(
        actionsFor(message(isMine: true), withMarks: true, withInfo: true),
        contains(MessageAction.info),
      );
    });
  });

  group('GET /conversations/:id, read as staff', () {
    Map<String, Object?> detail() => {
      'id': 'c1',
      'type': 'family_group',
      'familyId': 'fam1',
      'viewerModerates': ['teacher', 'contact'],
      'memberCount': 3,
      'members': [
        {'actorId': 'a1', 'actorKind': 'staff', 'displayName': 'Noor'},
        {'actorId': 'a2', 'actorKind': 'contact', 'displayName': 'Um Adam'},
        {'displayName': 'no id'},
      ],
      'subject': {'id': 's1', 'name': 'Tajweed'},
      'supervisor': {'id': 'a1', 'name': 'Noor'},
      'packageExtras': {
        'children': [
          {'id': 'k1', 'name': 'Adam', 'lessonsLeft': 2},
          {'name': 'no id', 'lessonsLeft': 1},
        ],
      },
      'viewerState': {
        'mention': {
          'mentionId': 'men1',
          'kind': 'summons',
          'state': 'pending',
          'mentionedById': 'a2',
          'at': '2026-12-20T10:00:00.000Z',
          'seen': false,
        },
      },
    };

    test('everything a staff header and thread need is read', () {
      final c = WireMappers.conversation(
        detail(),
        viewerRole: UserRole.sales,
        viewerActorId: 'me',
      );
      expect(c.viewerModerates, {'teacher', 'contact'});
      expect(c.familyId, 'fam1');
      expect(c.members.map((m) => m.displayName), ['Noor', 'Um Adam']);
      expect(c.subjectName, 'Tajweed');
      expect(c.supervisorName, 'Noor');
      expect(c.packageExtras.single.lessonsLeft, 2);
      expect(c.viewerMention!.isSummons, isTrue);
      expect(c.viewerMention!.isPending, isTrue);
      expect(c.viewerMention!.mentionedById, 'a2');
    });

    test('a parent reads no moderation rights, no supervisor and no extras, whatever a server sent', () {
      final c = WireMappers.conversation(
        detail(),
        viewerRole: UserRole.parent,
        viewerActorId: 'me',
      );
      expect(c.viewerModerates, isEmpty);
      expect(c.supervisorName, isNull);
      expect(c.packageExtras, isEmpty);
    });

    test('a teacher reads the extras (the server sends them) and no moderation rights', () {
      final c = WireMappers.conversation(
        detail(),
        viewerRole: UserRole.teacher,
        viewerActorId: 'me',
      );
      expect(c.packageExtras, hasLength(1));
      expect(c.viewerModerates, isEmpty);
    });

    test('absent fields read as nothing', () {
      final c = WireMappers.conversation(
        {'id': 'c1', 'type': 'student_group'},
        viewerRole: UserRole.sales,
        viewerActorId: 'me',
      );
      expect(c.viewerModerates, isEmpty);
      expect(c.members, isEmpty);
      expect(c.viewerMention, isNull);
      expect(c.packageExtras, isEmpty);
      expect(c.familyId, isNull);
    });

    test('the copies the chat makes keep them', () {
      final c = WireMappers.conversation(
        detail(),
        viewerRole: UserRole.sales,
        viewerActorId: 'me',
      ).copyWith(isPinned: true);
      expect(c.viewerModerates, isNotEmpty);
      expect(c.members, isNotEmpty);
      expect(c.viewerMention, isNotNull);
      expect(c.packageExtras, isNotEmpty);
    });

    test('the banner shows only to someone asked in who is not a member', () {
      final c = WireMappers.conversation(
        detail(),
        viewerRole: UserRole.sales,
        viewerActorId: 'me',
      );
      expect(mentionSummonsFor(c, 'me'), isTrue);
      expect(
        mentionSummonsFor(c, 'a1'),
        isFalse,
        reason: 'a member was not asked in',
      );
      expect(mentionSummonsFor(c, null), isFalse);
      final member = Map<String, Object?>.from(detail())
        ..['viewerState'] = {
          'mention': {
            'mentionId': 'men2',
            'kind': 'member',
            'state': 'notified',
            'mentionedById': 'a2',
            'seen': false,
          },
        };
      expect(
        mentionSummonsFor(
          WireMappers.conversation(member, viewerRole: UserRole.sales),
          'me',
        ),
        isFalse,
      );
    });
  });

  group('messages', () {
    Map<String, Object?> json(Map<String, Object?> extra) => {
      'id': 'srv_1',
      'conversationId': 'c1',
      'seq': '5',
      'authorId': 'sup-noor',
      'authorKind': 'staff',
      'authorDisplayName': 'Noor',
      'type': 'text',
      'body': 'hi',
      'moderation': 'published',
      'createdAt': '2026-12-09T12:00:00.000Z',
      'attachments': const [],
      ...extra,
    };

    test(
      'who reacted: names are kept per emoji; an older server sends none',
      () {
        final m = WireMappers.message(
          json({
            'reactions': [
              {'actorId': 'a', 'emoji': '👍', 'actorName': 'Um Adam'},
              {'actorId': 'b', 'emoji': '👍', 'actorName': 'Noor'},
              {'actorId': 'c', 'emoji': '❤️'},
            ],
          }),
          viewerActorId: 'b',
        );
        final thumbs = m.reactions.firstWhere((r) => r.emoji == '👍');
        expect(thumbs.count, 2);
        expect(thumbs.mine, isTrue);
        expect(thumbs.names, ['Um Adam', 'Noor']);
        expect(m.reactions.firstWhere((r) => r.emoji == '❤️').names, isEmpty);
      },
    );

    test('attribution (DEC-26) is read and survives the copies', () {
      final m = WireMappers.message(
        json({
          'attribution': {
            'sender': {'id': 'x', 'name': 'Maryam'},
            'shownAs': {'id': 'y', 'name': 'Noor'},
            'viaCover': true,
            'mine': false,
            'underMyName': true,
          },
        }),
        viewerActorId: 'me',
      );
      expect(m.attribution!.senderName, 'Maryam');
      expect(m.attribution!.shownAsName, 'Noor');
      expect(m.attribution!.viaCover, isTrue);
      expect(m.attribution!.underMyName, isTrue);
      expect(m.copyWith(isStarred: true).attribution, isNotNull);
      expect(m.withClientMessageId('z').attribution, isNotNull);
      expect(
        WireMappers.message(json({}), viewerActorId: 'me').attribution,
        isNull,
      );
    });
  });
}
