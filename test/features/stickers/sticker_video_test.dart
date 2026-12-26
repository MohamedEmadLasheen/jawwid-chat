import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/application/messages_controller.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/features/stickers/application/sticker_playback.dart';
import 'package:jawwid_chat/features/stickers/application/sticker_providers.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_clip_player.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_exporter.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_frame_source.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_repository.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_video_picker.dart';
import 'package:jawwid_chat/features/stickers/domain/sticker.dart';
import 'package:jawwid_chat/features/stickers/domain/sticker_video.dart';
import 'package:jawwid_chat/features/stickers/presentation/sticker_create_screen.dart';
import 'package:jawwid_chat/features/stickers/presentation/sticker_picture.dart';
import 'package:jawwid_chat/features/stickers/presentation/sticker_video_editor.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../messages/fake_voice_devices.dart';
import 'sticker_create_test.dart' show makePng;

// ---------------------------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------------------------

/// A clip player that never touches a platform channel.
class FakeClip implements StickerClipPlayer {
  FakeClip({this.fail = false, this.duration = const Duration(seconds: 6)});

  final bool fail;
  final Duration duration;
  final notifier = ValueNotifier<StickerClipValue>(const StickerClipValue());
  String? source;
  bool? isFile;
  double volume = 0;
  int plays = 0;
  int pauses = 0;
  final seeks = <Duration>[];
  bool disposed = false;

  @override
  ValueListenable<StickerClipValue> get value => notifier;

  @override
  Future<void> open(String source, {bool isFile = false, bool loop = true}) async {
    this.source = source;
    this.isFile = isFile;
    notifier.value = fail
        ? const StickerClipValue(failed: true)
        : StickerClipValue(initialized: true, duration: duration, volume: 0);
  }

  @override
  Widget? get surface => fail ? null : const SizedBox(key: ValueKey('fake-surface'));

  @override
  Future<void> play() async {
    plays++;
    notifier.value = notifier.value.copyWith(playing: true);
  }

  @override
  Future<void> pause() async {
    pauses++;
    notifier.value = notifier.value.copyWith(playing: false);
  }

  @override
  Future<void> setVolume(double v) async => volume = v;

  @override
  Future<void> seekTo(Duration position) async => seeks.add(position);

  @override
  Future<void> dispose() async => disposed = true;
}

class Players {
  final made = <FakeClip>[];
  bool failAll = false;
  Duration duration = const Duration(seconds: 6);

  StickerClipPlayer create() {
    final p = FakeClip(fail: failAll, duration: duration);
    made.add(p);
    return p;
  }

  int get alive => made.where((p) => !p.disposed).length;
}

class FakeVideoPicker implements StickerVideoPicker {
  FakeVideoPicker({this.canRecord = true, this.video});
  @override
  final bool canRecord;
  PendingAttachment? video;
  int recordCalls = 0;
  int pickCalls = 0;

  @override
  Future<PendingAttachment?> record() async {
    recordCalls++;
    return video;
  }

  @override
  Future<PendingAttachment?> pick() async {
    pickCalls++;
    return video;
  }
}

class FakeFrames implements StickerFrameSource {
  FakeFrames(this.png);
  final Uint8List? png;
  final asked = <Duration>[];

  @override
  Future<Uint8List?> frameAt(String videoPath, Duration at, {int maxEdge = 1024}) async {
    asked.add(at);
    return png;
  }
}

const _clip = StickerVideo(url: 'https://x/clip.mp4', durationMs: 6000, hasAudio: true);
const _silentClip = StickerVideo(url: 'https://x/silent.mp4', durationMs: 4000, hasAudio: false);

Message videoSticker({
  String id = 'm1',
  StickerVideo? video = _clip,
  bool isSticker = true,
  bool mine = false,
}) =>
    Message(
      id: id,
      clientMessageId: 'c-$id',
      conversationId: 'conv',
      sequence: 1,
      kind: MessageKind.image,
      body: 'جَوِّد',
      attachments: const [Attachment(id: 'a1', kind: MessageKind.image, mimeType: 'image/webp')],
      createdAt: DateTime.utc(2026, 12, 24, 9),
      deliveryState: DeliveryState.sent,
      isMine: mine,
      authorId: mine ? 'me' : 'someone',
      isSticker: isSticker,
      stickerVideo: video,
    );

Widget scope(Widget child, Players players, {List<Override> overrides = const [], Locale locale = const Locale('ar'), bool reduceMotion = false}) =>
    ProviderScope(
      overrides: [
        stickerClipPlayerFactoryProvider.overrideWithValue(players.create),
        ...overrides,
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
        builder: (context, app) => MediaQuery(
          data: MediaQuery.of(context).copyWith(disableAnimations: reduceMotion),
          child: app!,
        ),
        home: Scaffold(body: child),
      ),
    );

Widget bubble(Message m) => MessageBubble(message: m, showAuthor: false);

void main() {
  // -------------------------------------------------------------------------------------------
  group('trim maths', () {
    test('a video of 6 s or less needs no trim and is used whole', () {
      expect(const StickerTrim(5000).needsTrim, isFalse);
      expect(const StickerTrim(6000).needsTrim, isFalse);
      expect(const StickerTrim(5000).maxStartMs, 0);
      expect(const StickerTrim(5000).lengthFrom(0), 5000);
      expect(const StickerTrim(5000).clampStart(3000), 0);
    });

    test('a longer one: the window starts anywhere up to total - 6 s and is always 6 s', () {
      const t = StickerTrim(20000);
      expect(t.needsTrim, isTrue);
      expect(t.maxStartMs, 14000);
      expect(t.clampStart(-5), 0);
      expect(t.clampStart(9000), 9000);
      expect(t.clampStart(19000), 14000);
      expect(t.lengthFrom(9000), 6000);
      expect(t.lengthFrom(99999), 6000);
    });

    test('6.1 s: a tiny range, still 6 s', () {
      const t = StickerTrim(6100);
      expect(t.needsTrim, isTrue);
      expect(t.maxStartMs, 100);
      expect(t.lengthFrom(100), 6000);
    });
  });

  // -------------------------------------------------------------------------------------------
  group('parsing', () {
    test('stickerVideo on a message; attachments stay the still poster', () {
      final m = WireMappers.message({
        'id': 'm1',
        'type': 'image',
        'sticker': true,
        'body': 'x',
        'createdAt': '2026-12-26T10:00:00Z',
        'attachments': [
          {'id': 'a1', 'kind': 'image', 'mimeType': 'image/webp', 'url': 'https://x/a1'},
        ],
        'stickerVideo': {'id': 'v1', 'kind': 'video', 'url': 'https://x/v1', 'durationMs': 5000, 'hasAudio': true, 'mimeType': 'video/mp4'},
      }, viewerActorId: 'me');
      expect(m.stickerVideo, isNotNull);
      expect(m.stickerVideo!.url, 'https://x/v1');
      expect(m.stickerVideo!.durationMs, 5000);
      expect(m.stickerVideo!.hasAudio, isTrue);
      expect(m.attachments, hasLength(1));
      expect(m.attachments.single.kind, MessageKind.image);
    });

    test('absent, malformed or without a link: no clip (the still sticker), never an error', () {
      Message parse(Object? video) => WireMappers.message({
            'id': 'm1',
            'type': 'image',
            'sticker': true,
            'createdAt': '2026-12-26T10:00:00Z',
            'attachments': const [],
            'stickerVideo': ?video,
          }, viewerActorId: 'me');
      expect(parse(null).stickerVideo, isNull);
      expect(parse('nope').stickerVideo, isNull);
      expect(parse({'durationMs': 5000}).stickerVideo, isNull);
      expect(parse({'url': ''}).stickerVideo, isNull);
      expect(StickerVideo.tryParse({'url': 'https://x', 'hasAudio': 'yes'})!.hasAudio, isFalse);
    });

    test('a clip on a message that is not a sticker is ignored', () {
      final m = WireMappers.message({
        'id': 'm1',
        'type': 'image',
        'createdAt': '2026-12-26T10:00:00Z',
        'stickerVideo': {'url': 'https://x/v1', 'durationMs': 5000, 'hasAudio': true},
      }, viewerActorId: 'me');
      expect(m.stickerVideo, isNull);
    });

    test('a sticker list item: video {url,durationMs,hasAudio,byteSize}, and without it', () {
      final withVideo = Sticker.tryParse({
        'id': 'u1',
        'kind': 'user',
        'url': 'https://x/u1',
        'thumbUrl': 'https://x/t1',
        'video': {'url': 'https://x/v', 'durationMs': 4200, 'hasAudio': false, 'byteSize': 900000},
      })!;
      expect(withVideo.isVideo, isTrue);
      expect(withVideo.video!.durationMs, 4200);
      expect(withVideo.video!.hasAudio, isFalse);
      expect(withVideo.video!.byteSize, 900000);
      // It survives marking as a favourite.
      expect(withVideo.copyWith(favourite: true).video, isNotNull);

      final still = Sticker.tryParse({'id': 'u2', 'kind': 'user', 'url': 'https://x/u2', 'thumbUrl': 'https://x/t2'})!;
      expect(still.isVideo, isFalse);
      expect(still.video, isNull);
    });

    test('the converted clip answer', () {
      final c = StickerVideoClip.tryParse({
        'objectKey': 'k1',
        'mimeType': 'video/mp4',
        'byteSize': 1234,
        'durationMs': 6000,
        'width': 480,
        'height': 480,
        'hasAudio': true,
      })!;
      expect(c.objectKey, 'k1');
      expect(c.hasAudio, isTrue);
      expect(StickerVideoClip.tryParse({'mimeType': 'video/mp4'}), isNull);
    });
  });

  // -------------------------------------------------------------------------------------------
  group('the fixture backend keeps the same shape as the server', () {
    test('a created video sticker: the clip rides as stickerVideo, attachments hold only the poster', () {
      final backend = FakeBackend(role: UserRole.teacher);
      addTearDown(backend.dispose);
      final id = backend.listConversations().first.id;
      final sent = backend.send(OutgoingMessage(
        clientMessageId: 'c1',
        conversationId: id,
        kind: MessageKind.image,
        stickerCreate: true,
        attachments: const [
          UploadedAttachment(kind: MessageKind.image, objectKey: 'p', mimeType: 'image/webp', byteSize: 10),
          UploadedAttachment(kind: MessageKind.video, objectKey: 'v', mimeType: 'video/mp4', byteSize: 10, durationMs: 5000),
        ],
      ));
      expect(sent.isSticker, isTrue);
      expect(sent.attachments, hasLength(1));
      expect(sent.attachments.single.kind, MessageKind.image);
      expect(sent.stickerVideo, isNotNull);
      expect(sent.stickerVideo!.durationMs, 5000);
    });
  });

  // -------------------------------------------------------------------------------------------
  group('in the chat', () {
    testWidgets('a video sticker plays by itself: muted, from its link, with the poster under it', (tester) async {
      final players = Players();
      await tester.pumpWidget(scope(bubble(videoSticker()), players));
      await tester.pumpAndSettle();

      expect(players.made, hasLength(1));
      expect(players.made.single.source, 'https://x/clip.mp4');
      expect(players.made.single.isFile, isFalse);
      expect(players.made.single.volume, 0, reason: 'starts silent');
      expect(players.made.single.plays, greaterThan(0));
      expect(find.byKey(const ValueKey('fake-surface')), findsOneWidget);
      expect(find.byType(StickerPicture), findsOneWidget);
    });

    testWidgets('the sound mark is there only when the clip has sound, at the TOP corner (never over the words)', (tester) async {
      final players = Players();
      await tester.pumpWidget(scope(bubble(videoSticker()), players));
      await tester.pumpAndSettle();
      final mark = find.byKey(const ValueKey('sticker-clip-sound'));
      expect(mark, findsOneWidget);
      final picture = tester.getRect(find.byKey(const ValueKey('sticker-picture')));
      final markRect = tester.getRect(mark);
      expect(markRect.top, closeTo(picture.top, 1), reason: 'top corner');
      expect(markRect.height, greaterThanOrEqualTo(40));
      expect(markRect.width, greaterThanOrEqualTo(40));
      expect(markRect.bottom, lessThan(picture.top + picture.height * 0.4), reason: 'the words are in the bottom 25%');

      await tester.pumpWidget(scope(bubble(videoSticker(video: _silentClip)), Players()));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sticker-clip-sound')), findsNothing, reason: 'no sound track: no icon');
    });

    testWidgets('the mark has an Arabic label that says what a tap does, and flips with the state (English too)', (tester) async {
      final players = Players();
      await tester.pumpWidget(scope(bubble(videoSticker()), players));
      await tester.pumpAndSettle();
      String labelOfMark() => tester
          .widget<Semantics>(find.ancestor(of: find.byKey(const ValueKey('sticker-clip-sound')), matching: find.byType(Semantics)).first)
          .properties
          .label!;
      expect(labelOfMark(), 'ستيكر فيديو، اضغط لتشغيل الصوت');
      await tester.tap(find.byKey(const ValueKey('sticker-clip-sound')));
      await tester.pumpAndSettle();
      expect(labelOfMark(), 'ستيكر فيديو، اضغط لكتم الصوت');

    });

    testWidgets('the same label in English', (tester) async {
      await tester.pumpWidget(scope(bubble(videoSticker()), Players(), locale: const Locale('en')));
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<Semantics>(find.ancestor(of: find.byKey(const ValueKey('sticker-clip-sound')), matching: find.byType(Semantics)).first)
            .properties
            .label,
        'Video sticker, tap to play the sound',
      );
    });

    testWidgets('tap: the sound plays (volume 1); tap again: muted (volume 0)', (tester) async {
      final players = Players();
      await tester.pumpWidget(scope(bubble(videoSticker()), players));
      await tester.pumpAndSettle();
      final player = players.made.single;
      final mark = find.byKey(const ValueKey('sticker-clip-sound'));

      await tester.tap(mark);
      await tester.pumpAndSettle();
      expect(player.volume, 1);
      expect(find.byKey(const ValueKey('sticker-clip-sound-on')), findsOneWidget);

      await tester.tap(mark);
      await tester.pumpAndSettle();
      expect(player.volume, 0);
      expect(find.byKey(const ValueKey('sticker-clip-sound-off')), findsOneWidget);
    });

    testWidgets('only ONE clip has the sound at a time: unmuting a second mutes the first', (tester) async {
      final players = Players();
      await tester.pumpWidget(scope(
        Column(children: [
          bubble(videoSticker(id: 'a')),
          bubble(videoSticker(id: 'b')),
        ]),
        players,
      ));
      await tester.pumpAndSettle();
      expect(players.made, hasLength(2));
      final marks = find.byKey(const ValueKey('sticker-clip-sound'));
      expect(marks, findsNWidgets(2));

      await tester.tap(marks.at(0));
      await tester.pumpAndSettle();
      expect([players.made[0].volume, players.made[1].volume], [1, 0]);

      await tester.tap(marks.at(1));
      await tester.pumpAndSettle();
      expect([players.made[0].volume, players.made[1].volume], [0, 1]);
    });

    testWidgets('a clip that cannot load falls back to the still poster: no player surface, no icon, no throw', (tester) async {
      final players = Players()..failAll = true;
      await tester.pumpWidget(scope(bubble(videoSticker()), players));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.byKey(const ValueKey('fake-surface')), findsNothing);
      expect(find.byKey(const ValueKey('sticker-clip-sound')), findsNothing);
      expect(find.byType(StickerPicture), findsOneWidget);
    });

    testWidgets('OLDER message (no stickerVideo): an ordinary still sticker, no player at all', (tester) async {
      final players = Players();
      await tester.pumpWidget(scope(bubble(videoSticker(video: null)), players));
      await tester.pumpAndSettle();
      expect(players.made, isEmpty);
      expect(find.byType(StickerPicture), findsOneWidget);
      expect(find.byKey(const ValueKey('sticker-clip-sound')), findsNothing);
    });

    testWidgets('"reduce motion": the still poster with a play mark; a tap starts it (muted)', (tester) async {
      final players = Players();
      await tester.pumpWidget(scope(bubble(videoSticker()), players, reduceMotion: true));
      await tester.pumpAndSettle();
      expect(players.made, isEmpty, reason: 'nothing moves by itself');
      expect(find.byKey(const ValueKey('sticker-clip-play')), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('sticker-picture')));
      await tester.pumpAndSettle();
      expect(players.made, hasLength(1));
      expect(players.made.single.volume, 0);
    });

    testWidgets('a long chat stays light: at most four clips play at once; the rest are stills', (tester) async {
      final players = Players();
      await tester.pumpWidget(scope(
        SingleChildScrollView(
          child: Column(children: [for (var i = 0; i < 6; i++) bubble(videoSticker(id: 'm$i'))]),
        ),
        players,
      ));
      await tester.pumpAndSettle();
      expect(players.alive, kMaxStickerClipPlayers);
    });

    testWidgets('leaving the screen disposes the player', (tester) async {
      final players = Players();
      await tester.pumpWidget(scope(bubble(videoSticker()), players));
      await tester.pumpAndSettle();
      expect(players.alive, 1);
      await tester.pumpWidget(scope(const SizedBox(), players));
      await tester.pumpAndSettle();
      expect(players.alive, 0);
    });

    testWidgets('the app going to the background pauses (the player is released); coming back plays again', (tester) async {
      final players = Players();
      await tester.pumpWidget(scope(bubble(videoSticker()), players));
      await tester.pumpAndSettle();
      expect(players.alive, 1);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pumpAndSettle();
      expect(players.alive, 0);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(players.alive, 1);
    });
  });

  // -------------------------------------------------------------------------------------------
  group('create a sticker', () {
    Future<void> open(WidgetTester tester, {String? conversationId = 'c1', Locale locale = const Locale('ar'), FakeVideoPicker? picker, Players? players}) async {
      tester.view.physicalSize = const Size(800, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(scope(
        Builder(
          builder: (context) => Center(
            child: ElevatedButton(
              key: const ValueKey('open'),
              onPressed: () => showStickerCreate(context, conversationId: conversationId),
              child: const Text('open'),
            ),
          ),
        ),
        players ?? Players(),
        locale: locale,
        overrides: [
          voiceRecorderProvider.overrideWithValue(FakeVoiceRecorder()),
          if (picker != null) stickerVideoPickerProvider.overrideWithValue(picker),
        ],
      ));
      await tester.tap(find.byKey(const ValueKey('open')));
      await tester.pumpAndSettle();
    }

    testWidgets('three big choices in Arabic: من صورة، كلام بس، فيديو', (tester) async {
      await open(tester);
      expect(find.text('من صورة'), findsOneWidget);
      expect(find.text('كلام بس'), findsOneWidget);
      expect(find.text('فيديو'), findsOneWidget);
      expect(find.byKey(const ValueKey('sticker-create-video')), findsOneWidget);
    });

    testWidgets('three big choices in English', (tester) async {
      await open(tester, locale: const Locale('en'));
      expect(find.byKey(const ValueKey('sticker-create-photo')), findsOneWidget);
      expect(find.byKey(const ValueKey('sticker-create-words')), findsOneWidget);
      expect(find.text('Video'), findsOneWidget);
    });

    testWidgets('video: record now or pick from the device; recording is not offered where the device cannot (the web portal)', (tester) async {
      await open(tester, picker: FakeVideoPicker());
      await tester.tap(find.byKey(const ValueKey('sticker-create-video')));
      await tester.pumpAndSettle();
      expect(find.text('سجّل الآن'), findsOneWidget);
      expect(find.text('اختر من الجهاز'), findsOneWidget);
      expect(find.text('الستيكر لا يزيد عن ٦ ثوانٍ.'), findsOneWidget);
    });

    testWidgets('on the web portal there is no "record now"', (tester) async {
      await open(tester, picker: FakeVideoPicker(canRecord: false));
      await tester.tap(find.byKey(const ValueKey('sticker-create-video')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sticker-video-record')), findsNothing);
      expect(find.byKey(const ValueKey('sticker-video-pick')), findsOneWidget);
    });

    testWidgets('the screen opened without a chat (no conversation) offers no video', (tester) async {
      await open(tester, conversationId: null);
      expect(find.byKey(const ValueKey('sticker-create-video')), findsNothing);
    });

    testWidgets('backing out of the camera leaves the person on the create screen', (tester) async {
      final picker = FakeVideoPicker();
      await open(tester, picker: picker);
      await tester.tap(find.byKey(const ValueKey('sticker-create-video')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('sticker-video-record')));
      await tester.pumpAndSettle();
      expect(picker.recordCalls, 1);
      expect(find.byKey(const ValueKey('sticker-create-video')), findsOneWidget);
    });
  });

  // -------------------------------------------------------------------------------------------
  group('the video editor', () {
    const video = PendingAttachment(filePath: '/tmp/v.mov', kind: MessageKind.video, mimeType: 'video/quicktime', byteSize: 5000000);

    late FakeBackend backend;
    late String conversationId;
    late FakeStickerRepository stickers;
    late Directory dir;
    CreatedSticker? created;

    setUp(() {
      backend = FakeBackend(role: UserRole.teacher);
      conversationId = backend.listConversations().first.id;
      stickers = FakeStickerRepository();
      dir = Directory.systemTemp.createTempSync('stk_video');
    });

    tearDown(() {
      backend.dispose();
      if (dir.existsSync()) dir.deleteSync(recursive: true);
    });

    Future<void> open(WidgetTester tester, Players players, {Uint8List? frame, Locale locale = const Locale('ar')}) async {
      created = null;
      tester.view.physicalSize = const Size(800, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(scope(
        Builder(
          builder: (context) => Center(
            child: ElevatedButton(
              key: const ValueKey('open'),
              onPressed: () async => created = await Navigator.of(context).push<CreatedSticker>(
                MaterialPageRoute(builder: (_) => StickerVideoEditor(conversationId: conversationId, video: video)),
              ),
              child: const Text('open'),
            ),
          ),
        ),
        players,
        locale: locale,
        overrides: [
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
          stickerRepositoryProvider.overrideWithValue(stickers),
          stickerFrameSourceProvider.overrideWithValue(FakeFrames(frame)),
          stickerExporterProvider.overrideWithValue(
            StickerExporter(encoder: (png, q) async => Uint8List.fromList(List.filled(900, 7)), tempDir: () async => dir),
          ),
        ],
      ));
      await tester.tap(find.byKey(const ValueKey('open')));
      await tester.pumpAndSettle();
    }

    testWidgets('a video of 6 s or less: no trim control, used whole; the preview is silent', (tester) async {
      final players = Players()..duration = const Duration(seconds: 5);
      await open(tester, players);
      expect(find.byKey(const ValueKey('sticker-video-trim')), findsNothing);
      expect(find.text('الفيديو قصير، سيُستخدم كله.'), findsOneWidget);
      expect(players.made.single.source, '/tmp/v.mov');
      expect(players.made.single.isFile, isTrue);
      expect(players.made.single.volume, 0);
    });

    testWidgets('a longer video: a slider chooses where the 6 s start; the preview stays inside that window', (tester) async {
      final players = Players()..duration = const Duration(seconds: 20);
      await open(tester, players);
      final slider = find.byKey(const ValueKey('sticker-video-trim'));
      expect(slider, findsOneWidget);
      expect(find.text('اختر الجزء الذي يعجبك (٦ ثوانٍ)'), findsOneWidget);
      expect(find.text('من 0:00 إلى 0:06'), findsOneWidget);

      final widget = tester.widget<Slider>(slider);
      expect(widget.max, 14000, reason: '20 s - 6 s');
      widget.onChanged!(8000);
      widget.onChangeEnd!(8000);
      await tester.pumpAndSettle();
      expect(find.text('من 0:08 إلى 0:14'), findsOneWidget);
      expect(players.made.single.seeks.last, const Duration(seconds: 8), reason: 'the preview jumps to the chosen start');

      // The window loops: past its end the preview goes back to the start.
      players.made.single.notifier.value = players.made.single.notifier.value.copyWith(position: const Duration(seconds: 14, milliseconds: 100));
      await tester.pump();
      expect(players.made.single.seeks.last, const Duration(seconds: 8));
    });

    testWidgets('words are drawn over the preview and limited to 120 characters', (tester) async {
      await open(tester, Players());
      final field = find.byKey(const ValueKey('sticker-video-text'));
      expect(tester.widget<TextField>(field).maxLength, 120);
      await tester.enterText(field, 'مبروك يا أبطال');
      await tester.pump();
      expect(find.byKey(const ValueKey('sticker-video-words')), findsOneWidget);
    });

    testWidgets('a video this device cannot open: a clear message and a way to choose another, no crash', (tester) async {
      final players = Players()..failAll = true;
      await open(tester, players);
      expect(find.byKey(const ValueKey('sticker-video-open-failed')), findsOneWidget);
      expect(find.text('تعذّر فتح هذا الفيديو. جرّب فيديو آخر.'), findsOneWidget);
      expect(find.byKey(const ValueKey('sticker-send')), findsNothing);
    });

    testWidgets('Send: poster made, original uploaded, server converts (start + overlay key), the screen returns poster + clip + words', (tester) async {
      final players = Players()..duration = const Duration(seconds: 20);
      await tester.runAsync(() async {});
      final frame = await tester.runAsync(() => makePng(side: 120));
      await open(tester, players, frame: frame);

      final slider = tester.widget<Slider>(find.byKey(const ValueKey('sticker-video-trim')));
      slider.onChanged!(3000);
      slider.onChangeEnd!(3000);
      await tester.pump();
      await tester.enterText(find.byKey(const ValueKey('sticker-video-text')), 'جَوِّد');
      await tester.pump();

      await tester.tap(find.byKey(const ValueKey('sticker-send')));
      for (var i = 0; i < 40 && created == null; i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
        await tester.pump(const Duration(milliseconds: 50));
      }
      await tester.pumpAndSettle();

      expect(created, isNotNull);
      expect(created!.words, 'جَوِّد');
      expect(created!.webp.mimeType, 'image/webp');
      expect(created!.clip!.kind, MessageKind.video);
      expect(created!.clip!.objectKey, stickers.videoAnswer.objectKey);
      expect(created!.clip!.mimeType, 'video/mp4');
      expect(created!.sound, isNull, reason: 'a clip and a recording are never combined');

      final call = stickers.videoCalls.single;
      expect(call.conversationId, conversationId);
      expect(call.startMs, 3000);
      expect(call.objectKey, contains('video_'), reason: 'the ORIGINAL video went up through the ordinary upload');
      expect(call.overlayObjectKey, contains('image_'), reason: 'words: the overlay PNG went up too');
    });

    testWidgets('no words: no overlay is uploaded or sent', (tester) async {
      final players = Players()..duration = const Duration(seconds: 4);
      final frame = await tester.runAsync(() => makePng(side: 120));
      await open(tester, players, frame: frame);
      await tester.tap(find.byKey(const ValueKey('sticker-send')));
      for (var i = 0; i < 40 && created == null; i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
        await tester.pump(const Duration(milliseconds: 50));
      }
      await tester.pumpAndSettle();
      expect(created, isNotNull);
      expect(stickers.videoCalls.single.overlayObjectKey, isNull);
      expect(stickers.videoCalls.single.startMs, 0);
    });

    testWidgets('the server refuses: an Arabic message, the screen stays, and Send works again (retry)', (tester) async {
      final players = Players()..duration = const Duration(seconds: 4);
      final frame = await tester.runAsync(() => makePng(side: 120));
      await open(tester, players, frame: frame);
      stickers.failNext = const AppError(AppErrorKind.server, code: 'COMM.STICKER_INVALID');

      Future<void> send() async {
        await tester.tap(find.byKey(const ValueKey('sticker-send')));
        for (var i = 0; i < 40; i++) {
          await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
          await tester.pump(const Duration(milliseconds: 50));
          if (created != null || find.byKey(const ValueKey('sticker-video-error')).evaluate().isNotEmpty) break;
        }
        await tester.pumpAndSettle();
      }

      await send();
      expect(created, isNull);
      expect(find.byKey(const ValueKey('sticker-video-error')), findsOneWidget);
      expect(find.text('تعذّر تجهيز الفيديو. اضغط إرسال للمحاولة مرة أخرى.'), findsOneWidget);
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('sticker-send'))).onPressed, isNotNull);

      await send();
      expect(created, isNotNull, reason: 'the retry went through');
      expect(stickers.videoCalls, hasLength(2));
    });

    testWidgets('no frame can be read: says so before anything is uploaded', (tester) async {
      final players = Players()..duration = const Duration(seconds: 4);
      await open(tester, players, frame: null);
      await tester.tap(find.byKey(const ValueKey('sticker-send')));
      for (var i = 0; i < 20; i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 25)));
        await tester.pump(const Duration(milliseconds: 25));
      }
      await tester.pumpAndSettle();
      expect(find.text('تعذّر فتح هذا الفيديو. جرّب فيديو آخر.'), findsOneWidget);
      expect(stickers.videoCalls, isEmpty);
    });
  });

  // -------------------------------------------------------------------------------------------
  group('sending a made video sticker', () {
    test('only the poster uploads (the clip is already stored); both go out in ONE sticker message with the words', () async {
      final backend = FakeBackend(role: UserRole.teacher);
      final conversationId = backend.listConversations().first.id;
      final container = ProviderContainer(overrides: [messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend))]);
      final dir = Directory.systemTemp.createTempSync('stk_video_send');
      addTearDown(() {
        container.dispose();
        backend.dispose();
        dir.deleteSync(recursive: true);
      });
      final file = File('${dir.path}/p.webp')..writeAsBytesSync(List.filled(900, 7));
      final c = container.read(messagesControllerProvider(conversationId).notifier);
      await Future<void>.delayed(const Duration(milliseconds: 10));

      final id = c.sendCreatedSticker(
        PendingAttachment(filePath: file.path, kind: MessageKind.image, mimeType: 'image/webp', byteSize: 900),
        words: 'مبروك',
        clip: const UploadedAttachment(kind: MessageKind.video, objectKey: 'clip-key', mimeType: 'video/mp4', byteSize: 400000, durationMs: 6000),
      );
      // The echo is the still poster until the server's copy arrives.
      final echo = container.read(messagesControllerProvider(conversationId)).log.byClientId(id)!;
      expect(echo.isSticker, isTrue);
      expect(echo.attachments.map((a) => a.kind), [MessageKind.image]);

      await Future<void>.delayed(const Duration(milliseconds: 80));
      final confirmed = container.read(messagesControllerProvider(conversationId)).log.byClientId(id)!;
      expect(confirmed.id, isNotNull);
      expect(confirmed.body, 'مبروك');
      expect(confirmed.attachments, hasLength(1), reason: 'attachments hold only the still poster');
      expect(confirmed.stickerVideo, isNotNull);
      expect(confirmed.stickerVideo!.durationMs, 6000);
    });
  });

  // -------------------------------------------------------------------------------------------
  group('the playback controller', () {
    test('four slots; the fifth is refused until one is released', () {
      final hub = StickerPlayback();
      addTearDown(hub.dispose);
      final tokens = List.generate(5, (_) => Object());
      expect(tokens.take(4).map(hub.acquire), everyElement(isTrue));
      expect(hub.acquire(tokens[4]), isFalse);
      hub.release(tokens[0]);
      expect(hub.acquire(tokens[4]), isTrue);
    });

    test('one sound owner; releasing the owner silences everything', () {
      final hub = StickerPlayback();
      addTearDown(hub.dispose);
      final a = Object();
      final b = Object();
      hub.acquire(a);
      hub.acquire(b);
      hub.setSound(a, on: true);
      hub.setSound(b, on: true);
      expect(hub.hasSound(a), isFalse);
      expect(hub.hasSound(b), isTrue);
      hub.release(b);
      expect(hub.soundOwner, isNull);
    });
  });
}
