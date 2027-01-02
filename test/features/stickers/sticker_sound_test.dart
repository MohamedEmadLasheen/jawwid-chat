import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/audio/voice_player.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/http/attachment_uploader.dart' show UploadCancel;
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/media/background_remover.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/application/messages_controller.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/features/messages/presentation/voice_message_player.dart';
import 'package:jawwid_chat/features/stickers/application/sticker_providers.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_exporter.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_image_loader.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_repository.dart';
import 'package:jawwid_chat/features/stickers/domain/sticker.dart';
import 'package:jawwid_chat/features/stickers/presentation/sticker_create_screen.dart';
import 'package:jawwid_chat/features/stickers/presentation/sticker_picker_sheet.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../messages/fake_voice_devices.dart';

class _CountingPlayer extends FakeVoicePlayer {
  int stopCount = 0;
  @override
  Future<void> stop() {
    stopCount++;
    return super.stop();
  }
}

/// Never reaches a model: a photo keeps its background (the rounded fallback).
class _NoRemover implements BackgroundRemover {
  @override
  Future<Uint8List?> removeBackground(Uint8List png) async => null;
}

Widget app(Widget home, {List<Override> overrides = const [], Brightness brightness = Brightness.light}) =>
    ProviderScope(
      overrides: overrides,
      child: MaterialApp(
        locale: const Locale('ar'),
        theme: brightness == Brightness.dark ? JawwidTheme.dark(isArabic: true) : JawwidTheme.light(isArabic: true),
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

Message stickerMessage({bool withSound = true, bool isSticker = true}) => Message(
      id: 'm1',
      clientMessageId: 'c-m1',
      conversationId: 'conv',
      sequence: 1,
      kind: MessageKind.image,
      body: 'جَوِّد',
      attachments: [
        const Attachment(id: 'img', kind: MessageKind.image, mimeType: 'image/webp'),
        if (withSound)
          const Attachment(
            id: 'snd',
            kind: MessageKind.voice,
            url: 'https://signed.invalid/sound',
            mimeType: 'audio/mp4',
            durationMs: 3000,
          ),
      ],
      createdAt: DateTime.utc(2026, 12, 24, 9),
      deliveryState: DeliveryState.sent,
      isMine: false,
      authorId: 'someone',
      isSticker: isSticker,
    );

void main() {
  group('Sticker.parse: sound', () {
    test('`sound: {durationMs}` is read; null / missing / malformed is no sound', () {
      Sticker? parse(Object? sound) => Sticker.tryParse({
            'id': 's1',
            'kind': 'user',
            'url': 'https://x.invalid/s1',
            'sound': sound,
          });
      expect(parse({'durationMs': 3200})!.soundMs, 3200);
      expect(parse({'durationMs': 3200})!.hasSound, isTrue);
      expect(parse(null)!.hasSound, isFalse);
      expect(parse('x')!.hasSound, isFalse);
      expect(parse({'durationMs': 0})!.hasSound, isFalse);
      expect(Sticker.tryParse({'id': 's2', 'url': 'https://x.invalid/s2'})!.hasSound, isFalse);
    });

    test('favouriting keeps the sound', () {
      final s = Sticker.tryParse({'id': 's1', 'url': 'u', 'sound': {'durationMs': 1500}})!;
      expect(s.copyWith(favourite: true).soundMs, 1500);
    });
  });

  group('the request: one attachment without a sound, two with', () {
    late FakeBackend backend;
    late String conversationId;
    late _SpyRepository repo;
    late ProviderContainer container;
    late Directory dir;

    setUp(() {
      backend = FakeBackend(role: UserRole.parent);
      conversationId = backend.listConversations().first.id;
      repo = _SpyRepository(backend);
      container = ProviderContainer(overrides: [messageRepositoryProvider.overrideWithValue(repo)]);
      dir = Directory.systemTemp.createTempSync('stk_sound_req');
    });

    tearDown(() {
      container.dispose();
      backend.dispose();
      if (dir.existsSync()) dir.deleteSync(recursive: true);
    });

    PendingAttachment webp() {
      final f = File('${dir.path}/s.webp')..writeAsBytesSync(List.filled(900, 7));
      return PendingAttachment(filePath: f.path, kind: MessageKind.image, mimeType: 'image/webp', byteSize: 900);
    }

    PendingVoiceNote note() {
      final f = File('${dir.path}/n.m4a')..writeAsBytesSync(List.filled(2048, 7));
      return PendingVoiceNote(
        filePath: f.path,
        mimeType: 'audio/mp4',
        byteSize: 2048,
        duration: const Duration(seconds: 3),
      );
    }

    test('without a sound: one upload (the picture), one attachment, no voice', () async {
      final c = container.read(messagesControllerProvider(conversationId).notifier);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      c.sendCreatedSticker(webp(), words: 'جَوِّد');
      await Future<void>.delayed(const Duration(milliseconds: 50));

      expect(repo.order, ['image']);
      final sent = repo.sent.single;
      expect(sent.stickerCreate, isTrue);
      expect(sent.attachments.map((a) => a.kind), [MessageKind.image]);
      expect(sent.stickerSound, isNull);
    });

    test('with a sound: the picture first, then the sound, both attachments in one message', () async {
      final c = container.read(messagesControllerProvider(conversationId).notifier);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      final id = c.sendCreatedSticker(webp(), words: 'جَوِّد', sound: note());
      // The echo carries both, so the sender can tap the mark at once.
      final echo = container.read(messagesControllerProvider(conversationId)).log.byClientId(id)!;
      expect(echo.attachments.map((a) => a.kind), [MessageKind.image, MessageKind.voice]);
      expect(echo.isSticker, isTrue);

      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(repo.order, ['image', 'voice']);
      final sent = repo.sent.single;
      expect(sent.stickerCreate, isTrue);
      expect(sent.attachments.map((a) => a.kind), [MessageKind.image, MessageKind.voice]);
      expect(sent.attachments[1].mimeType, 'audio/mp4');
      expect(sent.attachments[1].durationMs, 3000);
      expect(sent.stickerSound, isNull, reason: 'nothing is left to upload');
    });

    test('a failed sound upload retries ONLY the sound (the picture is not pushed twice)', () async {
      final c = container.read(messagesControllerProvider(conversationId).notifier);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      repo.failVoiceOnce = true;
      final id = c.sendCreatedSticker(webp(), sound: note());
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(repo.sent, isEmpty);

      await c.retry(id);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(repo.order, ['image', 'voice', 'voice']);
      expect(repo.sent.single.attachments.map((a) => a.kind), [MessageKind.image, MessageKind.voice]);
    });

    test('a ready sticker sent by id (even one with a sound) uploads nothing: the server copies the sound', () async {
      final c = container.read(messagesControllerProvider(conversationId).notifier);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      c.sendSticker(Sticker.tryParse({'id': 'u1', 'kind': 'user', 'url': 'https://x.invalid/u1', 'sound': {'durationMs': 2000}})!);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(repo.order, isEmpty);
      expect(repo.sent.single.stickerId, 'u1');
      expect(repo.sent.single.attachments, isEmpty);
    });
  });

  group('a sticker with a sound in the chat: silent until tapped', () {
    late _CountingPlayer player;

    List<Override> overrides() => [voicePlayerProvider.overrideWithValue(player)];

    setUp(() => player = _CountingPlayer());

    testWidgets('built and shown: the mark is there, NOTHING plays, no voice-note player', (tester) async {
      await tester.pumpWidget(app(
        MessageBubble(message: stickerMessage(), showAuthor: false),
        overrides: overrides(),
      ));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('sticker-sound-mark')), findsOneWidget);
      expect(find.byIcon(Icons.volume_up), findsOneWidget);
      expect(find.byType(VoiceMessagePlayer), findsNothing, reason: 'the sound is the mark, not a voice-note bar');
      expect(find.byKey(const ValueKey('sticker-picture')), findsOneWidget);
      expect(player.loaded, isEmpty);
      expect(player.playCount, 0, reason: 'no autoplay, ever');

      // Time passing (and a rebuild) changes nothing.
      await tester.pump(const Duration(seconds: 5));
      await tester.pumpWidget(app(
        MessageBubble(message: stickerMessage(), showAuthor: false),
        overrides: overrides(),
      ));
      await tester.pumpAndSettle();
      expect(player.playCount, 0);
    });

    testWidgets('a tap plays it (loads the sound url once); a second tap stops it', (tester) async {
      await tester.pumpWidget(app(
        MessageBubble(message: stickerMessage(), showAuthor: false),
        overrides: overrides(),
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const ValueKey('sticker-sound-tap')));
      await tester.pumpAndSettle();
      expect(player.loaded, ['https://signed.invalid/sound']);
      expect(player.playCount, 1);
      expect(player.current.state, VoicePlaybackState.playing);
      // The mark now says "stop".
      expect(find.byIcon(Icons.stop), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('sticker-sound-tap')));
      await tester.pumpAndSettle();
      expect(player.stopCount, 1);
      expect(player.current.state, VoicePlaybackState.idle);
      expect(player.playCount, 1, reason: 'the second tap did not start it again');
      expect(find.byIcon(Icons.volume_up), findsOneWidget);

      // And a third tap plays it from the beginning again.
      await tester.tap(find.byKey(const ValueKey('sticker-sound-tap')));
      await tester.pumpAndSettle();
      expect(player.playCount, 2);
    });

    testWidgets('leaving the chat stops the sound', (tester) async {
      await tester.pumpWidget(app(
        MessageBubble(message: stickerMessage(), showAuthor: false),
        overrides: overrides(),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('sticker-sound-tap')));
      await tester.pumpAndSettle();
      expect(player.current.state, VoicePlaybackState.playing);

      await tester.pumpWidget(const SizedBox());
      await tester.pumpAndSettle();
      expect(player.stopCount, greaterThanOrEqualTo(1));
    });

    testWidgets('a sticker without a sound has no mark and no tap target', (tester) async {
      await tester.pumpWidget(app(
        MessageBubble(message: stickerMessage(withSound: false), showAuthor: false),
        overrides: overrides(),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sticker-sound-mark')), findsNothing);
      expect(find.byKey(const ValueKey('sticker-sound-tap')), findsNothing);
      expect(find.byKey(const ValueKey('sticker-picture')), findsOneWidget);
    });

    testWidgets('dark theme: the mark is still drawn', (tester) async {
      await tester.pumpWidget(app(
        MessageBubble(message: stickerMessage(), showAuthor: false),
        overrides: overrides(),
        brightness: Brightness.dark,
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sticker-sound-mark')), findsOneWidget);
    });

    testWidgets('OLDER APP behaviour is unchanged: a picture message WITHOUT the sticker flag keeps its voice-note bar and has no mark', (tester) async {
      await tester.pumpWidget(app(
        MessageBubble(message: stickerMessage(isSticker: false), showAuthor: false),
        overrides: overrides(),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sticker-sound-mark')), findsNothing);
      expect(find.byType(VoiceMessagePlayer), findsOneWidget);
      expect(player.playCount, 0);
    });
  });

  group('the panel shows the mark on a sticker with a sound', () {
    testWidgets('My stickers: the tile of a sticker with a sound has the mark; the others do not', (tester) async {
      final repo = FakeStickerRepository(
        sections: const [StickerSectionInfo(id: 'secA', nameAr: 'أذكار', count: 1)],
        mine: [
          Sticker.tryParse({'id': 'u1', 'kind': 'user', 'url': 'https://x.invalid/u1', 'sound': {'durationMs': 2500}})!,
          Sticker.tryParse({'id': 'u2', 'kind': 'user', 'url': 'https://x.invalid/u2'})!,
        ],
      );
      await tester.pumpWidget(app(
        Builder(
          builder: (context) => Center(
            child: ElevatedButton(
              key: const ValueKey('open'),
              onPressed: () => showStickerPicker(context),
              child: const Text('open'),
            ),
          ),
        ),
        overrides: [
          stickerRepositoryProvider.overrideWithValue(repo),
          stickerImageLoaderProvider.overrideWithValue(StickerImageLoader(fetch: (url) async => Uint8List.fromList(const [0]), folder: () async => null)),
        ],
      ));
      await tester.tap(find.byKey(const ValueKey('open')));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('sticker-tile-sound')), findsOneWidget);
      final mark = tester.getCenter(find.byKey(const ValueKey('sticker-tile-sound')));
      final withSound = tester.getRect(find.byKey(const ValueKey('sticker-tile-u1')));
      expect(withSound.contains(mark), isTrue, reason: 'the mark sits on the sticker with the sound (u1), not on u2');
    });
  });

  group('create-your-own: record, listen, redo, remove', () {
    late FakeVoiceRecorder recorder;
    late _CountingPlayer previewPlayer;
    late Directory dir;
    CreatedSticker? created;

    setUp(() {
      recorder = FakeVoiceRecorder()..mimeType = 'audio/mp4';
      previewPlayer = _CountingPlayer();
      dir = Directory.systemTemp.createTempSync('stk_sound_screens');
    });

    tearDown(() {
      if (dir.existsSync()) dir.deleteSync(recursive: true);
    });

    Future<void> openWords(WidgetTester tester) async {
      created = null;
      tester.view.physicalSize = const Size(800, 2800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(app(
        Builder(
          builder: (context) => Center(
            child: ElevatedButton(
              key: const ValueKey('open'),
              onPressed: () async => created = await showStickerCreate(context),
              child: const Text('open'),
            ),
          ),
        ),
        overrides: [
          voiceRecorderProvider.overrideWithValue(recorder),
          storyVoicePlayerFactoryProvider.overrideWithValue(() => previewPlayer),
          backgroundRemoverProvider.overrideWithValue(_NoRemover()),
          stickerExporterProvider.overrideWithValue(
            StickerExporter(encoder: (png, q) async => Uint8List.fromList(List.filled(900, 7)), tempDir: () async => dir),
          ),
        ],
      ));
      await tester.tap(find.byKey(const ValueKey('open')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('sticker-create-words')));
      await tester.pumpAndSettle();
    }

    Finder k(String key) => find.byKey(ValueKey(key), skipOffstage: false);

    Future<void> tapKey(WidgetTester tester, String key) async {
      await tester.ensureVisible(k(key));
      await tester.tap(k(key));
      await tester.pumpAndSettle();
    }

    Future<void> settleReal(WidgetTester tester) async {
      for (var i = 0; i < 40; i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
        await tester.pump(const Duration(milliseconds: 50));
        if (created != null) break;
      }
      await tester.pumpAndSettle();
    }

    Future<void> sendNow(WidgetTester tester) async {
      await tester.ensureVisible(k('sticker-send'));
      await tester.tap(k('sticker-send'));
      await settleReal(tester);
    }

    testWidgets('the sound is optional and never forced: the row is small, Arabic, with one big record button', (tester) async {
      await openWords(tester);
      expect(find.text('إضافة صوت', skipOffstage: false), findsOneWidget);
      expect(find.text('اضغط للتسجيل', skipOffstage: false), findsOneWidget);
      expect(tester.getSize(k('sticker-sound-record')).height, greaterThanOrEqualTo(56));
      // Nothing about the sound blocks sending: words alone enable the send button.
      await tester.enterText(k('sticker-words-text'), 'جَوِّد');
      await tester.pump();
      expect(tester.widget<FilledButton>(k('sticker-send')).onPressed, isNotNull);
      expect(recorder.startCount, 0, reason: 'nothing records until asked');
    });

    testWidgets('record -> stop -> listen / redo / remove appear', (tester) async {
      await openWords(tester);
      await tapKey(tester, 'sticker-sound-record');
      expect(recorder.startCount, 1);
      expect(k('sticker-sound-stop'), findsOneWidget);
      expect(find.text('اضغط للتسجيل', skipOffstage: false), findsNothing);

      await tapKey(tester, 'sticker-sound-stop');
      expect(find.text('تمت إضافة صوت (0:03)', skipOffstage: false), findsOneWidget);
      expect(k('sticker-sound-play'), findsOneWidget);
      expect(k('sticker-sound-redo'), findsOneWidget);
      expect(k('sticker-sound-remove'), findsOneWidget);
      expect(find.text('استمع', skipOffstage: false), findsOneWidget);
      expect(find.text('إعادة', skipOffstage: false), findsOneWidget);
      expect(find.text('إزالة', skipOffstage: false), findsOneWidget);
    });

    testWidgets('listen plays the recording on a separate player; tapping again stops it', (tester) async {
      await openWords(tester);
      await tapKey(tester, 'sticker-sound-record');
      await tapKey(tester, 'sticker-sound-stop');

      await tapKey(tester, 'sticker-sound-play');
      expect(previewPlayer.loaded.single, endsWith('note.ogg'));
      expect(previewPlayer.playCount, 1);
      expect(find.text('إيقاف', skipOffstage: false), findsOneWidget);

      final before = previewPlayer.current.state;
      expect(before, VoicePlaybackState.playing);
      await tapKey(tester, 'sticker-sound-play');
      expect(previewPlayer.current.state, VoicePlaybackState.idle);
      expect(find.text('استمع', skipOffstage: false), findsOneWidget);
    });

    testWidgets('redo: the old recording is deleted and a new one starts at once', (tester) async {
      await openWords(tester);
      await tapKey(tester, 'sticker-sound-record');
      await tapKey(tester, 'sticker-sound-stop');
      final first = recorder.createdFiles.single;
      expect(first.existsSync(), isTrue);

      await tapKey(tester, 'sticker-sound-redo');
      expect(recorder.startCount, 2);
      expect(first.existsSync(), isFalse);
      expect(k('sticker-sound-stop'), findsOneWidget, reason: 'recording again');
      await tapKey(tester, 'sticker-sound-stop');
      expect(find.text('تمت إضافة صوت (0:03)', skipOffstage: false), findsOneWidget);
    });

    testWidgets('remove: the recording is deleted and the row goes back to "اضغط للتسجيل"', (tester) async {
      await openWords(tester);
      await tapKey(tester, 'sticker-sound-record');
      await tapKey(tester, 'sticker-sound-stop');
      final file = recorder.createdFiles.single;

      await tapKey(tester, 'sticker-sound-remove');
      expect(file.existsSync(), isFalse);
      expect(k('sticker-sound-record'), findsOneWidget);
      expect(k('sticker-sound-play'), findsNothing);
    });

    testWidgets('a mis-tap (shorter than a second) says so and keeps nothing', (tester) async {
      recorder.recordedDuration = const Duration(milliseconds: 300);
      await openWords(tester);
      await tapKey(tester, 'sticker-sound-record');
      await tapKey(tester, 'sticker-sound-stop');
      expect(find.text('سجّل ثانية على الأقل.', skipOffstage: false), findsOneWidget);
      expect(k('sticker-sound-record'), findsOneWidget);
      expect(k('sticker-sound-play'), findsNothing);
    });

    testWidgets('microphone refused: a clear Arabic line, and the sticker can still be sent without a sound', (tester) async {
      recorder.permitted = false;
      await openWords(tester);
      await tapKey(tester, 'sticker-sound-record');
      expect(find.text('اسمح بالوصول إلى الميكروفون من إعدادات الجهاز لتسجيل صوت.', skipOffstage: false), findsOneWidget);

      await tester.enterText(k('sticker-words-text'), 'جَوِّد');
      await tester.pump();
      await sendNow(tester);
      expect(created, isNotNull);
      expect(created!.sound, isNull);
    });

    testWidgets('while recording, send waits (a half-made sound is never sent)', (tester) async {
      await openWords(tester);
      await tester.enterText(k('sticker-words-text'), 'جَوِّد');
      await tapKey(tester, 'sticker-sound-record');
      expect(tester.widget<FilledButton>(k('sticker-send')).onPressed, isNull);
      await tapKey(tester, 'sticker-sound-stop');
      expect(tester.widget<FilledButton>(k('sticker-send')).onPressed, isNotNull);
    });

    testWidgets('send WITHOUT a sound: no recording on the result', (tester) async {
      await openWords(tester);
      await tester.enterText(k('sticker-words-text'), 'جَوِّد');
      await tester.pump();
      await sendNow(tester);
      expect(created!.sound, isNull);
      expect(created!.words, 'جَوِّد');
    });

    testWidgets('send WITH a sound: the recording leaves with the sticker and is NOT deleted', (tester) async {
      await openWords(tester);
      await tester.enterText(k('sticker-words-text'), 'جَوِّد');
      await tapKey(tester, 'sticker-sound-record');
      await tapKey(tester, 'sticker-sound-stop');
      await sendNow(tester);

      expect(created, isNotNull);
      final sound = created!.sound!;
      expect(sound.mimeType, 'audio/mp4');
      expect(sound.duration, const Duration(seconds: 3));
      expect(sound.byteSize, 2048);
      await tester.pump(); // the deferred clean-up of the closing screen
      expect(File(sound.filePath).existsSync(), isTrue, reason: 'the outbox still has to upload it');
    });

    testWidgets('closing the screen without sending throws the recording away', (tester) async {
      await openWords(tester);
      await tapKey(tester, 'sticker-sound-record');
      await tapKey(tester, 'sticker-sound-stop');
      final file = recorder.createdFiles.single;
      expect(file.existsSync(), isTrue);

      // Back out of the screen (the app's providers live on, as they do in the app).
      Navigator.of(tester.element(k('sticker-sound-row'))).pop();
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sticker-create-words')), findsOneWidget);
      expect(file.existsSync(), isFalse);
    });
  });
}

/// Records every upload and send, in order, and lets a test make the sound upload fail once.
class _SpyRepository extends FakeMessageRepository {
  _SpyRepository(super.backend);

  final order = <String>[];
  final sent = <OutgoingMessage>[];
  bool failVoiceOnce = false;

  @override
  Future<UploadedAttachment> uploadAttachment({
    required String conversationId,
    required PendingAttachment attachment,
    void Function(int sent, int total)? onProgress,
    UploadCancel? cancel,
    bool internal = false,
  }) {
    order.add(attachment.kind.name);
    return super.uploadAttachment(
      conversationId: conversationId,
      attachment: attachment,
      onProgress: onProgress,
      cancel: cancel,
    );
  }

  @override
  Future<UploadedAttachment> uploadVoiceNote({
    required String conversationId,
    required PendingVoiceNote note,
    bool internal = false,
  }) {
    order.add('voice');
    if (failVoiceOnce) {
      failVoiceOnce = false;
      throw const AppError(AppErrorKind.network);
    }
    return super.uploadVoiceNote(conversationId: conversationId, note: note);
  }

  @override
  Future<Message> send(OutgoingMessage message) {
    sent.add(message);
    return super.send(message);
  }
}
