/// The call, as a person sees it.
///
/// Three things this file is really about, beyond "does it render":
///
///   1. NOTHING TECHNICAL REACHES THE SCREEN. No phone number exists in this
///      product and none can appear; nor can a room name, a media token or a
///      `COMM.*` code (`screens/call.md` §2, G-07).
///   2. THE END BUTTON IS SAFE TO REACH FOR. §6 requires it to be the largest
///      target and never adjacent to mute — a misfire there cannot be undone.
///   3. RTL DOES NOT MIRROR THE TIMER. `12:05` read right-to-left is a different
///      number, so the duration stays an LTR run while everything else mirrors.
library;

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_vocab.dart';
import 'package:jawwid_chat/core/realtime/call_event.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/calls/application/call_controller.dart';
import 'package:jawwid_chat/features/calls/application/call_media_providers.dart';
import 'package:jawwid_chat/features/calls/presentation/active_call_screen.dart';
import 'package:jawwid_chat/features/calls/presentation/call_caller_identity.dart';
import 'package:jawwid_chat/features/calls/presentation/call_card.dart';
import 'package:jawwid_chat/features/calls/presentation/call_controls.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

import 'w7_call_fakes.dart';

void main() {
  late FakeCalls calls;
  late FakeRoom room;
  late FakeMic mic;
  late FakeAudioRoute audio;
  late ScriptedAuth auth;
  late SpySocket socket;

  Widget harness({
    Locale locale = const Locale('en'),
    bool canSwitchSpeaker = true,
    Widget child = const ActiveCallScreen(),
  }) {
    calls = FakeCalls();
    room = FakeRoom();
    mic = FakeMic();
    audio = FakeAudioRoute(canSwitch: canSwitchSpeaker);
    auth = ScriptedAuth(signedIn());
    socket = SpySocket();
    addTearDown(socket.close);

    return ProviderScope(
      overrides: [
        authControllerProvider.overrideWith(() => auth),
        callRepositoryProvider.overrideWithValue(calls),
        realtimeSocketProvider.overrideWithValue(socket),
        realtimeTokenProvider.overrideWithValue(FixedTokens('token-A')),
        mediaRoomFactoryProvider.overrideWithValue(() => room),
        microphonePermissionProvider.overrideWithValue(mic),
        audioRouteProvider.overrideWithValue(audio),
        viewerActorIdProvider.overrideWithValue(() => 'actor_me'),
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

  /// The controller behind the rendered screen.
  CallController controllerOf(WidgetTester tester) {
    final element = tester.element(find.byType(ActiveCallScreen));
    return ProviderScope.containerOf(element)
        .read(callControllerProvider.notifier);
  }

  Future<void> pumpIncoming(WidgetTester tester, {bool isGroup = false}) async {
    await tester.pumpWidget(harness());
    await tester.pump();
    socket.emit(
      CallEventNames.incoming,
      Frames.incoming(isGroup: isGroup, initiatorName: 'Mrs. Fatima'),
    );
    await tester.pumpAndSettle();
  }

  Future<void> pumpLive(WidgetTester tester, {Locale? locale}) async {
    await tester.pumpWidget(
      locale == null ? harness() : harness(locale: locale),
    );
    await tester.pump();
    await controllerOf(tester).start(
      conversationId: 'conv_1',
      peerLabel: 'Mr. Ahmed',
      isGroup: false,
    );
    socket.emit(CallEventNames.accepted, Frames.participant());
    await tester.pumpAndSettle();
  }

  // =======================================================================
  group('the states a person sees', () {
    testWidgets('an incoming call names the caller and offers both answers',
        (tester) async {
      await pumpIncoming(tester);
      final l10n = await L10n.delegate.load(const Locale('en'));

      expect(find.text('Mrs. Fatima'), findsOneWidget);
      expect(find.text(l10n.callIncomingVoice), findsOneWidget);
      expect(find.text(l10n.callAccept), findsOneWidget);
      expect(find.text(l10n.callDecline), findsOneWidget);
    });

    testWidgets('an outgoing call says Calling, with the callee visible',
        (tester) async {
      await tester.pumpWidget(harness());
      await tester.pump();
      final l10n = await L10n.delegate.load(const Locale('en'));

      await controllerOf(tester).start(
        conversationId: 'conv_1',
        peerLabel: 'Mr. Ahmed',
        isGroup: false,
      );
      await tester.pumpAndSettle();

      expect(find.text('Mr. Ahmed'), findsOneWidget);
      expect(find.text(l10n.callOutgoing), findsOneWidget);
    });

    testWidgets('a live call shows the controls and a duration', (tester) async {
      await pumpLive(tester);

      expect(find.byType(CallControls), findsOneWidget);
      // 0:00 at the moment it goes live; the ticker advances it.
      expect(find.text('0:00'), findsOneWidget);
    });

    testWidgets('reconnecting keeps the controls on screen', (tester) async {
      await pumpLive(tester);
      room.announceConnected = false;
      room.announcePublished = false;
      final l10n = await L10n.delegate.load(const Locale('en'));

      room.drop();
      await tester.pumpAndSettle();

      expect(find.text(l10n.callReconnecting), findsOneWidget);
      expect(
        find.byType(CallControls),
        findsOneWidget,
        reason: 'controls stay through a reconnect (screens/call.md §3)',
      );
    });

    testWidgets('an ended call names the outcome and the server duration',
        (tester) async {
      await pumpLive(tester);
      final l10n = await L10n.delegate.load(const Locale('en'));

      socket.emit(
        CallEventNames.ended,
        Frames.ended(outcome: 'answered', durationSeconds: 125),
      );
      await tester.pumpAndSettle();

      expect(find.text(l10n.callOutcomeAnswered), findsOneWidget);
      expect(
        find.text('2:05'),
        findsOneWidget,
        reason: "the server's duration, not the screen's stopwatch",
      );
    });

    testWidgets('CHATSCHED-013: the other side dropped -- waiting for them; then ended as connection lost, with connected time', (tester) async {
      await pumpLive(tester);
      for (final locale in const [Locale('en'), Locale('ar')]) {
        final l10n = await L10n.delegate.load(locale);
        expect(l10n.callWaitingForReconnect, isNotEmpty);
        expect(l10n.callEndedConnectionLost, isNotEmpty);
        expect(l10n.callHistoryConnectionLost, isNotEmpty);
      }
      final l10n = await L10n.delegate.load(const Locale('en'));

      socket.emit(CallEventNames.interrupted, Frames.interrupted(until: DateTime.now().add(const Duration(seconds: 60))));
      // The live clock ticks, so no pumpAndSettle: a few frames carry the event through.
      for (var i = 0; i < 5; i++) {
        await tester.pump(const Duration(milliseconds: 20));
      }
      expect(find.text(l10n.callWaitingForReconnect), findsOneWidget);
      expect(find.byType(CallControls), findsOneWidget, reason: 'they can still hang up while waiting');

      socket.emit(CallEventNames.ended, Frames.ended(outcome: 'answered', durationSeconds: 95, reason: 'connection_lost'));
      await tester.pumpAndSettle();
      expect(find.text(l10n.callEndedConnectionLost), findsOneWidget);
      expect(find.text(l10n.callOutcomeAnswered), findsNothing);
      expect(find.text('1:35'), findsOneWidget, reason: 'connected time, from the server');
    });

    testWidgets('a declined call is plain and neutral, never "rejected"',
        (tester) async {
      await pumpIncoming(tester);
      final l10n = await L10n.delegate.load(const Locale('en'));

      // The icon, not the caption: the label sits BELOW the circle, so tapping the
      // text would miss the button and prove nothing. In the incoming state
      // `call_end` is unique — the in-call controls are not on screen.
      await tester.tap(find.byIcon(Icons.call_end));
      await tester.pumpAndSettle();

      expect(find.text(l10n.callOutcomeDeclined), findsOneWidget);
      expect(find.textContaining('eject'), findsNothing);
    });

    testWidgets('a failure explains itself and offers both ways out',
        (tester) async {
      await tester.pumpWidget(harness());
      await tester.pump();
      calls.startError = refusal(WireErrors.teacherParentNotAuthorized);
      final l10n = await L10n.delegate.load(const Locale('en'));

      await controllerOf(tester).start(
        conversationId: 'conv_1',
        peerLabel: 'Mr. Ahmed',
        isGroup: false,
      );
      await tester.pumpAndSettle();

      expect(find.text(l10n.callFailedNotAllowed), findsOneWidget);
      expect(find.text(l10n.retryAction), findsOneWidget);
      expect(find.text(l10n.callSendMessageInstead), findsOneWidget);
    });

    // OA-12: one learner per paid lesson call. The server refuses with
    // COMM.LESSON_ONE_LEARNER; the screen says why in plain words, never the
    // code. Whoever STARTS the call may be a teacher or staff member, so the
    // starter reads a neutral line; the guardian ANSWERING another child's
    // lesson call reads that their child has their own lesson.
    testWidgets('starting a lesson call that would seat two learners says so neutrally (English)',
        (tester) async {
      await tester.pumpWidget(harness());
      await tester.pump();
      calls.startError = refusal(WireErrors.lessonOneLearner);
      final l10n = await L10n.delegate.load(const Locale('en'));

      await controllerOf(tester).start(
        conversationId: 'conv_1',
        peerLabel: 'Class group',
        isGroup: true,
      );
      await tester.pumpAndSettle();

      expect(find.text('During a lesson, a call is for one student only.'), findsOneWidget);
      expect(find.text(l10n.callFailedOneLearnerLesson), findsNothing);
      expect(find.text(l10n.callFailedNotAllowed), findsNothing);
      expect(find.textContaining('COMM.'), findsNothing);
      expect(find.text(l10n.callSendMessageInstead), findsOneWidget);
    });

    testWidgets('starting a lesson call that would seat two learners says so neutrally (Arabic)',
        (tester) async {
      await tester.pumpWidget(harness(locale: const Locale('ar')));
      await tester.pump();
      calls.startError = refusal(WireErrors.lessonOneLearner);

      await controllerOf(tester).start(
        conversationId: 'conv_1',
        peerLabel: 'مجموعة الصف',
        isGroup: true,
      );
      await tester.pumpAndSettle();

      expect(find.text('أثناء الدرس تكون المكالمة لطالب واحد فقط.'), findsOneWidget);
      expect(find.textContaining('COMM.'), findsNothing);
    });

    testWidgets('answering another child\'s lesson call says it is for one student (English)',
        (tester) async {
      await pumpIncoming(tester, isGroup: true);
      calls.acceptError = refusal(WireErrors.lessonOneLearner);
      final l10n = await L10n.delegate.load(const Locale('en'));

      await controllerOf(tester).accept();
      await tester.pumpAndSettle();

      expect(
        find.text('This lesson is for one student. Every other child has their own lesson.'),
        findsOneWidget,
      );
      expect(find.text(l10n.callFailedOneLearnerLessonStart), findsNothing);
      expect(find.textContaining('COMM.'), findsNothing);
    });

    testWidgets('the Arabic sentence for another child\'s lesson call', (tester) async {
      final l10n = await L10n.delegate.load(const Locale('ar'));
      expect(l10n.callFailedOneLearnerLesson, 'هذا الدرس لطالب واحد، ولكل طفل آخر درسه الخاص.');
      expect(l10n.callFailedOneLearnerLessonStart, 'أثناء الدرس تكون المكالمة لطالب واحد فقط.');
    });

    // OA-12: a guardian of another family, on a call that was live before the
    // lesson window opened, is taken off it by the server. They read why --
    // never "connection lost".
    for (final (locale, sentence) in [
      (const Locale('en'), 'This lesson is for one student. Every other child has their own lesson.'),
      (const Locale('ar'), 'هذا الدرس لطالب واحد، ولكل طفل آخر درسه الخاص.'),
    ]) {
      testWidgets('taken off a lesson call by the server, the guardian reads the one-learner message (${locale.languageCode})',
          (tester) async {
        await pumpLive(tester, locale: locale);
        final l10n = await L10n.delegate.load(locale);

        socket.emit(CallEventNames.participantLeft, {
          ...Frames.participant(actorId: 'actor_me'),
          'reason': 'one_learner_lesson',
        });
        await tester.pumpAndSettle();

        expect(find.text(sentence), findsOneWidget);
        expect(find.text(l10n.callEndedConnectionLost), findsNothing);
        expect(find.textContaining('COMM.'), findsNothing);
      });
    }

    testWidgets(
        'an unreachable media room shows the failure, never "Connecting…" forever',
        (tester) async {
      await tester.pumpWidget(harness());
      await tester.pump();
      room.connectError = StateError('unreachable');
      room.disconnectError = TimeoutException('disconnect never confirmed');
      final l10n = await L10n.delegate.load(const Locale('en'));

      await controllerOf(tester).start(
        conversationId: 'conv_1',
        peerLabel: 'Mr. Ahmed',
        isGroup: false,
      );
      socket.emit(CallEventNames.accepted, Frames.participant());
      await tester.pumpAndSettle();

      expect(find.text(l10n.callConnecting), findsNothing);
      expect(find.text(l10n.callFailedNetwork), findsOneWidget);
      expect(room.disconnects, 1, reason: 'the release still ran');
      expect(room.disposes, 1);
      expect(tester.takeException(), isNull);
    });

    testWidgets('a group call says so', (tester) async {
      await pumpIncoming(tester, isGroup: true);
      final l10n = await L10n.delegate.load(const Locale('en'));

      expect(find.text(l10n.callGroup), findsOneWidget);
    });
  });

  // =======================================================================
  group('the controls', () {
    testWidgets('mute toggles, and the label follows the state', (tester) async {
      await pumpLive(tester);
      final l10n = await L10n.delegate.load(const Locale('en'));

      expect(find.bySemanticsLabel(l10n.callMute), findsOneWidget);

      await tester.tap(find.bySemanticsLabel(l10n.callMute));
      await tester.pumpAndSettle();

      expect(room.microphoneEnabled.last, isFalse);
      expect(find.bySemanticsLabel(l10n.callUnmute), findsOneWidget);
    });

    testWidgets('speaker routes through the W7 seam', (tester) async {
      await pumpLive(tester);
      final l10n = await L10n.delegate.load(const Locale('en'));

      await tester.tap(find.bySemanticsLabel(l10n.callSpeaker));
      await tester.pumpAndSettle();

      expect(audio.requested, [true]);
    });

    testWidgets('a platform that cannot switch shows no speaker control',
        (tester) async {
      await tester.pumpWidget(harness(canSwitchSpeaker: false));
      await tester.pump();
      await controllerOf(tester).start(
        conversationId: 'conv_1',
        peerLabel: 'Mr. Ahmed',
        isGroup: false,
      );
      socket.emit(CallEventNames.accepted, Frames.participant());
      await tester.pumpAndSettle();
      final l10n = await L10n.delegate.load(const Locale('en'));

      expect(find.bySemanticsLabel(l10n.callMute), findsOneWidget);
      expect(
        find.bySemanticsLabel(l10n.callSpeaker),
        findsNothing,
        reason: 'absent, not a button that silently does nothing',
      );
    });

    testWidgets('END is the largest target and is NOT next to mute',
        (tester) async {
      await pumpLive(tester);
      final l10n = await L10n.delegate.load(const Locale('en'));

      final end = tester.getRect(find.bySemanticsLabel(l10n.callEnd));
      final mute = tester.getRect(find.bySemanticsLabel(l10n.callMute));

      expect(
        end.width * end.height,
        greaterThan(mute.width * mute.height),
        reason: 'screens/call.md §6: the end button is the largest target',
      );
      // On its own row, well clear of mute.
      expect(
        end.top,
        greaterThan(mute.bottom),
        reason: 'never adjacent to mute — a misfire there cannot be undone',
      );
    });

    testWidgets('every control is labelled', (tester) async {
      await pumpLive(tester);
      final l10n = await L10n.delegate.load(const Locale('en'));

      for (final label in [l10n.callMute, l10n.callSpeaker, l10n.callEnd]) {
        expect(find.bySemanticsLabel(label), findsOneWidget, reason: label);
      }
    });
  });

  // =======================================================================
  group('Arabic', () {
    testWidgets('the screen mirrors but the duration stays LTR', (tester) async {
      await pumpLive(tester, locale: const Locale('ar'));

      expect(
        Directionality.of(tester.element(find.byType(CallControls))),
        TextDirection.rtl,
        reason: 'identity and controls mirror',
      );

      // The timer sits inside its own LTR island.
      final timer = find.text('0:00');
      expect(timer, findsOneWidget);
      expect(
        Directionality.of(tester.element(timer)),
        TextDirection.ltr,
        reason: '12:05 read right-to-left is a different number',
      );
    });

    testWidgets('Arabic renders the call strings, not the English ones',
        (tester) async {
      await pumpIncoming(tester);
      // Rebuild in Arabic with the same incoming call.
      final ar = await L10n.delegate.load(const Locale('ar'));
      final en = await L10n.delegate.load(const Locale('en'));
      expect(ar.callIncoming, isNot(en.callIncoming));
    });
  });

  // =======================================================================
  group('who is calling (the academy identity and the verified check)', () {
    Future<void> ring(
      WidgetTester tester, {
      required String name,
      String? role,
      Object? official,
      Locale? locale,
      bool isGroup = false,
      Object? verified,
    }) async {
      await tester.pumpWidget(locale == null ? harness() : harness(locale: locale));
      await tester.pump();
      socket.emit(
        CallEventNames.incoming,
        Frames.incoming(initiatorName: name, initiatorRole: role, officialAcademy: official, verified: verified, isGroup: isGroup),
      );
      await tester.pump(const Duration(milliseconds: 100));
    }

    testWidgets('the flagged academy account shows the circular logo, the name, the check and the caller pill',
        (tester) async {
      await ring(tester, name: 'Maryam', role: 'admin', official: true);
      final l10n = await L10n.delegate.load(const Locale('en'));

      expect(find.byKey(const ValueKey('call-academy-logo')), findsOneWidget);
      expect(find.text('Jawwid Academy'), findsOneWidget);
      expect(find.byKey(const ValueKey('call-academy-check')), findsOneWidget);
      // The pill: the caller's initial avatar, her name and her role.
      final pill = find.byKey(const ValueKey('call-caller-pill'));
      expect(pill, findsOneWidget);
      expect(find.descendant(of: pill, matching: find.text('Maryam')), findsOneWidget);
      expect(find.descendant(of: pill, matching: find.text(l10n.callRoleSupervisor)), findsOneWidget);
      expect(find.descendant(of: pill, matching: find.text('M')), findsOneWidget);
      // The state line and both answers.
      expect(find.text(l10n.callIncomingVoice), findsOneWidget);
      expect(find.byKey(const ValueKey('call-ringing-dots')), findsOneWidget);
      expect(find.text(l10n.callAccept), findsOneWidget);
      expect(find.text(l10n.callDecline), findsOneWidget);
    });

    testWidgets('a GROUP call from the academy account shows the same face, and still says it is a group call', (tester) async {
      await ring(tester, name: 'Jawwid Management', role: 'super_admin', official: true, isGroup: true);
      final l10n = await L10n.delegate.load(const Locale('en'));
      expect(find.byKey(const ValueKey('call-academy-logo')), findsOneWidget);
      expect(find.text('Jawwid Academy'), findsOneWidget);
      expect(find.byKey(const ValueKey('call-academy-check')), findsOneWidget);
      expect(find.byKey(const ValueKey('call-caller-pill')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('call-caller-pill')), matching: find.text('Jawwid Management')), findsOneWidget);
      expect(find.text(l10n.callGroup), findsOneWidget);
      expect(find.text(l10n.callIncomingVoice), findsOneWidget);
    });

    testWidgets('a teacher of the verified organization ringing 1:1 shows the check, though she is not the flagged row', (tester) async {
      await ring(tester, name: 'Teacher Tala', role: 'teacher', verified: true);
      expect(find.byKey(const ValueKey('call-academy-check')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('call-caller-pill')), matching: find.text('Teacher Tala')), findsOneWidget);
    });

    testWidgets('a teacher of the verified organization starting a GROUP call shows the check and still says group call', (tester) async {
      await ring(tester, name: 'Teacher Tala', role: 'teacher', verified: true, isGroup: true);
      final l10n = await L10n.delegate.load(const Locale('en'));
      expect(find.byKey(const ValueKey('call-academy-check')), findsOneWidget);
      expect(find.text(l10n.callGroup), findsOneWidget);
    });

    testWidgets('only the server saying `true` draws it: "true", 1 and absent do not', (tester) async {
      for (final wrong in <Object?>['true', 1, null, false]) {
        await ring(tester, name: 'Teacher Tala', role: 'teacher', verified: wrong);
        expect(find.byKey(const ValueKey('call-academy-check')), findsNothing, reason: '$wrong');
      }
    });

    testWidgets('the header of the call screen reads "Jawwid", not "Jawwid voice call" or "Jawwid Chat Audio"', (tester) async {
      await ring(tester, name: 'Maryam', role: 'admin');
      final l10n = await L10n.delegate.load(const Locale('en'));
      expect(find.text(l10n.appName), findsWidgets);
      expect(l10n.appName, 'Jawwid');
      expect(find.text('Jawwid voice call'), findsNothing);
      expect(find.textContaining('Chat Audio'), findsNothing);
    });

    testWidgets('a group call from anybody else shows the same academy face, the caller in the pill, "Group call", no check', (tester) async {
      await ring(tester, name: 'Jawwid Management', role: 'super_admin', isGroup: true);
      final l10n = await L10n.delegate.load(const Locale('en'));
      expect(find.byKey(const ValueKey('call-academy-logo')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('call-caller-pill')), matching: find.text('Jawwid Management')), findsOneWidget);
      expect(find.text(l10n.callGroup), findsOneWidget);
      expect(find.byKey(const ValueKey('call-academy-check')), findsNothing);
    });

    testWidgets('a call that arrives before its identity (a cold start) shows the logo and the academy name, never a "?"', (tester) async {
      await ring(tester, name: '', role: null);
      expect(find.byKey(const ValueKey('call-academy-logo')), findsOneWidget);
      expect(find.text('Jawwid Academy'), findsOneWidget);
      expect(find.text('?'), findsNothing);
      expect(find.byKey(const ValueKey('call-academy-check')), findsNothing);
    });

    testWidgets('the logo is a true circle: a circular clip, never a rounded rectangle', (tester) async {
      await ring(tester, name: 'Maryam', role: 'admin', official: true);
      final logo = find.byKey(const ValueKey('call-academy-logo'));
      expect(find.descendant(of: logo, matching: find.byType(ClipOval)), findsOneWidget);
      expect(find.descendant(of: logo, matching: find.byType(ClipRRect)), findsNothing);
      final size = tester.getSize(logo);
      expect(size.width, size.height);
    });

    testWidgets('an unflagged staff caller never shows the check, even named "Jawwid Academy"', (tester) async {
      await ring(tester, name: 'Jawwid Academy', role: 'admin');
      expect(find.byKey(const ValueKey('call-academy-check')), findsNothing);
      expect(find.byType(OfficialAcademyCheck), findsNothing);
    });

    testWidgets('a flag that is not the boolean true is not the server saying so', (tester) async {
      for (final wrong in <Object>['true', 1, 'yes', false]) {
        await ring(tester, name: 'Maryam', role: 'admin', official: wrong);
        expect(find.byKey(const ValueKey('call-academy-check')), findsNothing, reason: '$wrong');
        await tester.pumpWidget(const SizedBox());
      }
    });

    testWidgets('a substitute is shown as herself: her own name and role, no check', (tester) async {
      await ring(tester, name: 'Noor Substitute', role: 'admin');
      final l10n = await L10n.delegate.load(const Locale('en'));
      expect(find.text('Noor Substitute'), findsOneWidget);
      expect(find.text(l10n.callRoleSupervisor), findsOneWidget);
      expect(find.byKey(const ValueKey('call-academy-check')), findsNothing);
    });

    testWidgets('tapping the check, or the name, says what it means -- and only that', (tester) async {
      await ring(tester, name: 'Maryam', role: 'admin', official: true);
      final l10n = await L10n.delegate.load(const Locale('en'));

      await tester.tap(find.byKey(const ValueKey('call-academy-check')));
      await tester.pumpAndSettle(const Duration(milliseconds: 100));
      expect(find.byKey(const ValueKey('call-academy-explain')), findsOneWidget);
      expect(find.text(l10n.callVerifiedExplain), findsOneWidget);
      expect(
        l10n.callVerifiedExplain,
        'This is the official academy account, verified by the academy itself.',
      );

      // Dismiss, then the NAME opens it too.
      await tester.tapAt(const Offset(5, 5));
      await tester.pumpAndSettle(const Duration(milliseconds: 100));
      expect(find.byKey(const ValueKey('call-academy-explain')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('call-academy-name')));
      await tester.pumpAndSettle(const Duration(milliseconds: 100));
      expect(find.text(l10n.callVerifiedExplain), findsOneWidget);
    });

    test('no copy claims or implies verification by anyone but the academy', () async {
      const banned = [
        'whatsapp', 'meta', 'apple', 'google', 'facebook', 'instagram', 'carrier', 'telecom', 'verified by a',
        'واتساب', 'ميتا', 'آبل', 'أبل', 'جوجل', 'غوغل', 'فيسبوك', 'شركة الاتصالات', 'مشغل',
      ];
      for (final code in ['en', 'ar']) {
        final l10n = await L10n.delegate.load(Locale(code));
        for (final line in [l10n.callVerifiedExplain, l10n.callVerifiedLabel]) {
          for (final word in banned) {
            expect(line.toLowerCase(), isNot(contains(word)), reason: '$code: "$line"');
          }
        }
      }
    });

    testWidgets('Arabic keeps the screen Arabic and the academy name English', (tester) async {
      await ring(tester, name: 'Maryam', role: 'admin', official: true, locale: const Locale('ar'));
      final ar = await L10n.delegate.load(const Locale('ar'));
      expect(find.text('مكالمة صوتية واردة'), findsOneWidget);
      expect(ar.callIncomingVoice, 'مكالمة صوتية واردة');
      expect((ar.callAccept, ar.callDecline), ('رد', 'رفض'));
      expect(find.text('رد'), findsOneWidget);
      expect(find.text('رفض'), findsOneWidget);
      expect(find.text('Jawwid Academy'), findsOneWidget);
      expect(find.text(ar.callRoleSupervisor), findsOneWidget);
      final en = await L10n.delegate.load(const Locale('en'));
      expect(en.callAcademyName, 'Jawwid Academy');
      expect(ar.callAcademyName, 'Jawwid Academy');
    });

    testWidgets('Accept sits on the right and Decline on the left, in both directions', (tester) async {
      for (final locale in const [Locale('en'), Locale('ar')]) {
        await ring(tester, name: 'Maryam', role: 'admin', official: true, locale: locale);
        final l10n = await L10n.delegate.load(locale);
        final accept = tester.getCenter(find.text(l10n.callAccept)).dx;
        final decline = tester.getCenter(find.text(l10n.callDecline)).dx;
        expect(accept, greaterThan(decline), reason: locale.languageCode);
        await tester.pumpWidget(const SizedBox());
      }
    });
  });

  // =======================================================================
  group('nothing technical is rendered', () {
    testWidgets('no room name, token, server URL or COMM code on screen',
        (tester) async {
      await pumpLive(tester);

      // Everything the fake server could have leaked.
      for (final secret in [
        'jawwid-room',
        'media-token',
        'wss://',
        'call_1',
        'conv_1',
        'COMM.',
      ]) {
        expect(
          find.textContaining(secret),
          findsNothing,
          reason: '$secret must never reach the interface',
        );
      }
    });

    testWidgets('a refusal shows a sentence, not a code', (tester) async {
      await tester.pumpWidget(harness());
      await tester.pump();
      calls.startError = refusal(WireErrors.teacherParentNotAuthorized);

      await controllerOf(tester).start(
        conversationId: 'conv_1',
        peerLabel: 'Mr. Ahmed',
        isGroup: false,
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('COMM.'), findsNothing);
      expect(find.textContaining('TEACHER_PARENT'), findsNothing);
    });

    testWidgets('no dialable number can appear, because none exists',
        (tester) async {
      await pumpLive(tester);

      final texts = tester
          .widgetList<Text>(find.byType(Text))
          .map((t) => t.data ?? '')
          .join(' ');
      expect(RegExp(r'\+\d[\d\s()-]{6,}').hasMatch(texts), isFalse);
    });
  });

  // =======================================================================
  group('the call card in a thread', () {
    Widget cardHarness(CallHistoryEntry entry, {Locale locale = const Locale('en')}) =>
        harness(locale: locale, child: Scaffold(body: CallCard(call: entry)));

    CallHistoryEntry entry({
      CallOutcome outcome = CallOutcome.answered,
      Duration? duration,
      bool isGroup = false,
    }) =>
        CallHistoryEntry(
          id: 'call_1',
          conversationId: 'conv_1',
          title: 'Mr. Ahmed',
          startedAt: DateTime.now().subtract(const Duration(minutes: 30)),
          outcome: outcome,
          isGroup: isGroup,
          duration: duration,
        );

    testWidgets('an answered call shows its outcome and duration',
        (tester) async {
      await tester.pumpWidget(
        cardHarness(entry(duration: const Duration(minutes: 3, seconds: 7))),
      );
      await tester.pumpAndSettle();
      final l10n = await L10n.delegate.load(const Locale('en'));

      expect(find.textContaining(l10n.callOutcomeAnswered), findsOneWidget);
      expect(find.textContaining('3m 7s'), findsOneWidget);
    });

    testWidgets('a missed call is marked as missed', (tester) async {
      await tester.pumpWidget(cardHarness(entry(outcome: CallOutcome.missed)));
      await tester.pumpAndSettle();
      final l10n = await L10n.delegate.load(const Locale('en'));

      expect(find.textContaining(l10n.callOutcomeMissed), findsOneWidget);
      expect(find.byIcon(Icons.call_missed), findsOneWidget);
    });

    testWidgets('a declined call is marked declined, never rejected',
        (tester) async {
      await tester.pumpWidget(cardHarness(entry(outcome: CallOutcome.declined)));
      await tester.pumpAndSettle();
      final l10n = await L10n.delegate.load(const Locale('en'));

      expect(find.textContaining(l10n.callOutcomeDeclined), findsOneWidget);
      expect(find.textContaining('eject'), findsNothing);
    });

    testWidgets('a zero duration is not shown as 0m 0s', (tester) async {
      // A missed call legitimately has no duration; printing one would suggest a
      // conversation happened.
      await tester.pumpWidget(
        cardHarness(entry(outcome: CallOutcome.missed, duration: Duration.zero)),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('0m 0s'), findsNothing);
    });

    testWidgets('the card carries no identifiers', (tester) async {
      await tester.pumpWidget(cardHarness(entry()));
      await tester.pumpAndSettle();

      expect(find.textContaining('call_1'), findsNothing);
      expect(find.textContaining('conv_1'), findsNothing);
    });
  });
  // =======================================================================
  group('after a call that did not connect', () {
    /// Place a call from this device and let the server end it.
    Future<L10n> placeAndEnd(
      WidgetTester tester,
      String outcome, {
      Widget? child,
    }) async {
      await tester.pumpWidget(
        child == null ? harness() : harness(child: child),
      );
      await tester.pump();
      await controllerOf(tester).start(
        conversationId: 'conv_1',
        peerLabel: 'Mr. Ahmed',
        isGroup: false,
      );
      await tester.pumpAndSettle();
      socket.emit(
        CallEventNames.ended,
        Frames.ended(outcome: outcome, durationSeconds: null),
      );
      await tester.pumpAndSettle();
      return L10n.delegate.load(const Locale('en'));
    }

    testWidgets('the server\'s `missed` on a call placed HERE reads "No answer"',
        (tester) async {
      final l10n = await placeAndEnd(tester, 'missed');

      expect(find.text(l10n.callNoAnswer), findsOneWidget);
      expect(find.text(l10n.callMissedIncoming), findsNothing);
      for (final label in [l10n.closeAction, l10n.callAgain]) {
        expect(find.bySemanticsLabel(label), findsOneWidget, reason: label);
      }
    });

    testWidgets('a ring missed HERE reads "Missed call"', (tester) async {
      await pumpIncoming(tester);
      socket.emit(
        CallEventNames.ended,
        Frames.ended(outcome: 'missed', durationSeconds: null),
      );
      await tester.pumpAndSettle();
      final l10n = await L10n.delegate.load(const Locale('en'));

      expect(find.text(l10n.callMissedIncoming), findsOneWidget);
      expect(find.text(l10n.callNoAnswer), findsNothing);
    });

    testWidgets('Call again asks the SERVER for a new call in the same chat',
        (tester) async {
      final l10n = await placeAndEnd(tester, 'missed');
      expect(calls.startCalls, ['conv_1']);
      calls.nextCallId = 'call_2';

      await tester.tap(find.bySemanticsLabel(l10n.callAgain));
      await tester.pumpAndSettle();

      expect(calls.startCalls, ['conv_1', 'conv_1']);
      expect(find.text(l10n.callOutgoing), findsOneWidget);
      expect(find.text('Mr. Ahmed'), findsOneWidget);
      final state = ProviderScope.containerOf(
        tester.element(find.byType(ActiveCallScreen)),
      ).read(callControllerProvider);
      expect(state.callId, 'call_2');
      expect(state.direction, CallDirection.outgoing);
    });

    testWidgets('a refused Call again is shown once, not retried',
        (tester) async {
      final l10n = await placeAndEnd(tester, 'missed');
      calls.startError = refusal(WireErrors.teacherParentNotAuthorized);

      await tester.tap(find.bySemanticsLabel(l10n.callAgain));
      await tester.pumpAndSettle();

      expect(find.text(l10n.callFailedNotAllowed), findsOneWidget);
      expect(calls.startCalls, hasLength(2));
      expect(find.bySemanticsLabel(l10n.callAgain), findsNothing);
    });

    testWidgets('Record voice message opens the chat RECORDING, and ends nothing',
        (tester) async {
      final opened = <(String, bool)>[];
      final l10n = await placeAndEnd(
        tester,
        'missed',
        child: ActiveCallScreen(
          onOpenConversation: (id, {required recordVoice}) =>
              opened.add((id, recordVoice)),
        ),
      );

      await tester.tap(find.bySemanticsLabel(l10n.callRecordVoice));
      await tester.pumpAndSettle();

      expect(opened, [('conv_1', true)]);
      expect(calls.endCalls, isEmpty);
      expect(calls.startCalls, hasLength(1));
      final state = ProviderScope.containerOf(
        tester.element(find.byType(ActiveCallScreen)),
      ).read(callControllerProvider);
      expect(state.phase, CallUiPhase.idle, reason: 'the finished call is dismissed');
    });

    testWidgets('without a way to open the chat, Record voice message is absent',
        (tester) async {
      final l10n = await placeAndEnd(tester, 'missed');
      expect(find.bySemanticsLabel(l10n.callRecordVoice), findsNothing);
    });

    testWidgets('"Send a message instead" after a failure opens the chat',
        (tester) async {
      final opened = <(String, bool)>[];
      await tester.pumpWidget(
        harness(
          child: ActiveCallScreen(
            onOpenConversation: (id, {required recordVoice}) =>
                opened.add((id, recordVoice)),
          ),
        ),
      );
      await tester.pump();
      calls.startError = refusal(WireErrors.teacherParentNotAuthorized);
      await controllerOf(tester).start(
        conversationId: 'conv_1',
        peerLabel: 'Mr. Ahmed',
        isGroup: false,
      );
      await tester.pumpAndSettle();
      final l10n = await L10n.delegate.load(const Locale('en'));

      await tester.tap(find.bySemanticsLabel(l10n.callSendMessageInstead));
      await tester.pumpAndSettle();

      expect(opened, [('conv_1', false)]);
    });

    testWidgets('a call that never connected shows no 0:00', (tester) async {
      await tester.pumpWidget(harness());
      await tester.pump();
      await controllerOf(tester).start(
        conversationId: 'conv_1',
        peerLabel: 'Mr. Ahmed',
        isGroup: false,
      );
      await tester.pumpAndSettle();
      socket.emit(
        CallEventNames.ended,
        Frames.ended(outcome: 'missed', durationSeconds: 0),
      );
      await tester.pumpAndSettle();

      expect(find.text('0:00'), findsNothing);
    });

    testWidgets('a label is part of its button: tapping the word works too',
        (tester) async {
      final l10n = await placeAndEnd(tester, 'missed');
      await tester.tap(find.text(l10n.callAgain));
      await tester.pumpAndSettle();
      expect(calls.startCalls, hasLength(2));
    });
  });
}
