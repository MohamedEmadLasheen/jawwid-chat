import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/repositories.dart' show PendingVoiceNote;
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/application/voice_composer_controller.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

import 'fake_voice_devices.dart';

/// WhatsApp-style recording: hold, release to send, slide to cancel, slide up
/// to lock, preview before sending a locked recording.
void main() {
  const conversationId = 'conv_1';
  late FakeVoiceRecorder recorder;
  late FakeVoicePlayer player;
  late List<PendingVoiceNote> sent;
  late List<bool> activity;

  setUp(() {
    recorder = FakeVoiceRecorder();
    player = FakeVoicePlayer();
    sent = [];
    activity = [];
  });
  tearDown(() {
    recorder.dispose();
    player.dispose();
  });

  Widget harness(Locale locale) => ProviderScope(
        overrides: [
          voiceRecorderProvider.overrideWithValue(recorder),
          voicePlayerProvider.overrideWithValue(player),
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
          home: Scaffold(
            body: Consumer(builder: (context, ref, _) {
              final voice = ref.watch(voiceComposerProvider(conversationId));
              final c = ref.read(voiceComposerProvider(conversationId).notifier);
              return Align(
                alignment: Alignment.bottomCenter,
                child: MessageComposer(
                  conversationId: conversationId,
                  onSend: (_) {},
                  voice: voice,
                  onStartRecording: c.start,
                  onStopRecording: c.stop,
                  onCancelRecording: c.cancel,
                  onLockRecording: c.lock,
                  onDismissVoiceFailure: c.acknowledgeFailure,
                  onRecordingActivity: activity.add,
                  onReleaseRecording: () async {
                    final d = await c.releaseToSend();
                    if (d != null) sent.add(d);
                  },
                  onSendRecording: () async {
                    final d = await c.stopAndTake();
                    if (d != null) sent.add(d);
                  },
                ),
              );
            }),
          ),
        ),
      );

  final mic = find.byKey(const ValueKey('voice-hold-mic'));

  Future<TestGesture> press(WidgetTester tester) async {
    final g = await tester.startGesture(tester.getCenter(mic));
    await tester.pump(const Duration(milliseconds: 600));
    return g;
  }

  testWidgets('hold then release sends the note', (tester) async {
    await tester.pumpWidget(harness(const Locale('en')));
    final g = await press(tester);
    expect(find.byKey(const ValueKey('voice-slide-cancel-hint')), findsOneWidget);
    expect(find.byKey(const ValueKey('voice-lock-hint')), findsOneWidget);
    await g.up();
    await tester.pump();
    await tester.pump();
    expect(sent, hasLength(1));
    expect(find.byKey(const ValueKey('voice-slide-cancel-hint')), findsNothing);
    expect(activity, [true, false]);
  });

  testWidgets('sliding toward the start side cancels and discards', (tester) async {
    await tester.pumpWidget(harness(const Locale('en')));
    final g = await press(tester);
    await g.moveBy(const Offset(-120, 0));
    await tester.pump();
    await g.up();
    await tester.pump();
    expect(sent, isEmpty);
    expect(recorder.cancelCount, greaterThan(0));
    expect(find.byKey(const ValueKey('voice-slide-cancel-hint')), findsNothing);
  });

  testWidgets('in Arabic the cancel direction is to the right', (tester) async {
    await tester.pumpWidget(harness(const Locale('ar')));
    final g = await press(tester);
    // Left is the wrong way in RTL: nothing cancelled.
    await g.moveBy(const Offset(-120, 0));
    await tester.pump();
    expect(find.byKey(const ValueKey('voice-slide-cancel-hint')), findsOneWidget);
    await g.moveBy(const Offset(240, 0));
    await tester.pump();
    await g.up();
    await tester.pump();
    expect(sent, isEmpty);
    expect(recorder.cancelCount, greaterThan(0));
  });

  testWidgets('sliding up locks: finger can leave, timer + delete + send show, send sends at once', (tester) async {
    await tester.pumpWidget(harness(const Locale('en')));
    final g = await press(tester);
    await g.moveBy(const Offset(0, -100));
    await tester.pump();
    await g.up();
    await tester.pump();
    // Still recording after the finger is gone, nothing sent.
    expect(sent, isEmpty);
    expect(recorder.cancelCount, 0);
    expect(find.byIcon(Icons.delete_outline), findsOneWidget);
    expect(find.byKey(const ValueKey('voice-locked-send')), findsOneWidget);
    // Stop-to-listen stays beside send.
    expect(find.byKey(const ValueKey('voice-stop')), findsOneWidget);
    // The timer is on screen (a clock, always left to right).
    expect(find.byKey(const ValueKey('voice-recording-timer')), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('voice-locked-send')));
    await tester.pump();
    await tester.pump();
    expect(sent, hasLength(1));
    // Back to the normal composer, no review step left behind.
    expect(find.byKey(const ValueKey('voice-locked-send')), findsNothing);
    expect(find.text('Review your voice message'), findsNothing);
  });

  testWidgets('a locked recording can still be stopped to review before sending', (tester) async {
    await tester.pumpWidget(harness(const Locale('en')));
    final g = await press(tester);
    await g.moveBy(const Offset(0, -100));
    await tester.pump();
    await g.up();
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('voice-stop')));
    await tester.pump();
    await tester.pump();
    expect(sent, isEmpty);
    expect(find.text('Review your voice message'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.send));
    await tester.pump();
    expect(sent, hasLength(1));
  });

  testWidgets('a locked recording can be deleted: nothing is sent', (tester) async {
    await tester.pumpWidget(harness(const Locale('en')));
    final g = await press(tester);
    await g.moveBy(const Offset(0, -100));
    await tester.pump();
    await g.up();
    await tester.pump();
    await tester.tap(find.byIcon(Icons.delete_outline));
    await tester.pump();
    await tester.pump();
    expect(sent, isEmpty);
    expect(recorder.cancelCount, greaterThan(0));
    expect(find.byKey(const ValueKey('voice-locked-send')), findsNothing);
  });

  testWidgets('a double tap on the locked send enqueues one note', (tester) async {
    await tester.pumpWidget(harness(const Locale('en')));
    final g = await press(tester);
    await g.moveBy(const Offset(0, -100));
    await tester.pump();
    await g.up();
    await tester.pump();
    final send = find.byKey(const ValueKey('voice-locked-send'));
    final button = tester.widget<IconButton>(send);
    button.onPressed!();
    button.onPressed!();
    await tester.pump();
    await tester.pump();
    expect(sent, hasLength(1));
  });

  testWidgets('a locked recording under one second is discarded on send', (tester) async {
    recorder.recordedDuration = const Duration(milliseconds: 400);
    await tester.pumpWidget(harness(const Locale('en')));
    final g = await press(tester);
    await g.moveBy(const Offset(0, -100));
    await tester.pump();
    await g.up();
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('voice-locked-send')));
    await tester.pump();
    await tester.pump();
    expect(sent, isEmpty);
    expect(find.text(L10nEnForTest.tooShort), findsOneWidget);
  });

  testWidgets('a short tap shows the hold hint and sends nothing', (tester) async {
    await tester.pumpWidget(harness(const Locale('en')));
    await tester.tap(mic);
    await tester.pump();
    await tester.pump();
    expect(find.byKey(const ValueKey('voice-hold-hint')), findsOneWidget);
    expect(sent, isEmpty);
    await tester.pump(const Duration(seconds: 3));
    expect(find.byKey(const ValueKey('voice-hold-hint')), findsNothing);
    expect(find.byKey(const ValueKey('voice-slide-cancel-hint')), findsNothing);
  });

  testWidgets('a recording under one second is discarded, not sent', (tester) async {
    recorder.recordedDuration = const Duration(milliseconds: 400);
    await tester.pumpWidget(harness(const Locale('en')));
    final g = await press(tester);
    await g.up();
    await tester.pump();
    await tester.pump();
    expect(sent, isEmpty);
    expect(find.text(L10nEnForTest.tooShort), findsOneWidget);
  });

  testWidgets('permission denied shows the notice and starts nothing', (tester) async {
    recorder.permitted = false;
    await tester.pumpWidget(harness(const Locale('en')));
    final g = await press(tester);
    await g.up();
    await tester.pump();
    await tester.pump();
    expect(sent, isEmpty);
    expect(find.textContaining('microphone access'), findsOneWidget);
    expect(recorder.startCount, 0);
  });
}

class L10nEnForTest {
  static const tooShort = 'Hold longer to record a voice message.';
}
