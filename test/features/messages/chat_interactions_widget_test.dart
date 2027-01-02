import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/http/attachment_uploader.dart' show UploadCancel;
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/media/attachment_opener.dart';
import 'package:jawwid_chat/core/media/media_picker.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_video_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../stories/fake_story_video_player.dart';
import 'fake_voice_devices.dart';

/// A picker that hands back whatever the test says, without a platform channel.
class _FakeMediaPicker implements MediaPicker {
  PendingAttachment? video;
  PendingAttachment? recording;
  int videoCalls = 0;
  int recordCalls = 0;

  @override
  Future<PendingAttachment?> pickVideo() async {
    videoCalls++;
    if (failure != null) throw failure!;
    return video;
  }

  @override
  Future<PendingAttachment?> recordVideo() async {
    recordCalls++;
    if (failure != null) throw failure!;
    return recording;
  }

  PendingAttachment? image;
  PendingAttachment? capture;
  PendingAttachment? file;
  MediaPickException? failure;

  int imageCalls = 0;
  int captureCalls = 0;
  int fileCalls = 0;

  @override
  Future<PendingAttachment?> pickImage() async {
    imageCalls++;
    if (failure != null) throw failure!;
    return image;
  }

  @override
  Future<PendingAttachment?> captureImage() async {
    captureCalls++;
    if (failure != null) throw failure!;
    return capture;
  }

  @override
  Future<PendingAttachment?> pickFile() async {
    fileCalls++;
    if (failure != null) throw failure!;
    return file;
  }
}

/// Records what the app asked the phone to open, without launching anything.
class _FakeAttachmentOpener implements AttachmentOpener {
  final opened = <String>[];
  bool succeeds = true;

  @override
  Future<bool> open(String url) async {
    opened.add(url);
    return succeeds;
  }
}

/// The long-press menu, reply, copy, reactions and the attach flow, driven
/// through the real chat screen.
void main() {
  late FakeBackend backend;
  final videoPlayer = FakeStoryVideoPlayer();
  late FakeVoiceRecorder recorder;
  late FakeVoicePlayer player;
  late _FakeMediaPicker picker;
  late _FakeAttachmentOpener opener;

  /// Everything the app wrote to the system clipboard during a test.
  late List<String> clipboard;

  late Directory scratch;

  setUp(() {
    backend = FakeBackend(role: UserRole.parent);
    recorder = FakeVoiceRecorder();
    player = FakeVoicePlayer();
    picker = _FakeMediaPicker();
    opener = _FakeAttachmentOpener();
    clipboard = [];
    scratch = Directory.systemTemp.createTempSync('jawwid_chat_widget_test');

    // The clipboard is a platform channel; intercepting it is what lets Copy be
    // asserted rather than assumed.
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(SystemChannels.platform, (call) async {
      if (call.method == 'Clipboard.setData') {
        clipboard.add((call.arguments as Map)['text'] as String);
      }
      return null;
    });
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(SystemChannels.platform, null);
    recorder.dispose();
    player.dispose();
    backend.dispose();
    if (scratch.existsSync()) scratch.deleteSync(recursive: true);
  });

  Widget harness({Locale locale = const Locale('en'), MessageRepository? messages}) {
    return ProviderScope(
      overrides: [
        currentRoleProvider.overrideWithValue(UserRole.parent),
        voiceRecorderProvider.overrideWithValue(recorder),
        voicePlayerProvider.overrideWithValue(player),
        mediaPickerProvider.overrideWithValue(picker),
        attachmentOpenerProvider.overrideWithValue(opener),
        storyVideoPlayerFactoryProvider.overrideWithValue(() => videoPlayer),
        conversationRepositoryProvider
            .overrideWithValue(FakeConversationRepository(backend)),
        messageRepositoryProvider
            .overrideWithValue(messages ?? FakeMessageRepository(backend)),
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
        home: ChatScreen(
          conversationId: backend.listConversations().first.id,
          title: 'Jawwid',
        ),
      ),
    );
  }

  Future<void> openActions(WidgetTester tester) async {
    await tester.longPress(find.byType(MessageBubble).first);
    await tester.pumpAndSettle();
  }

  group('long press opens the actions people expect', () {
    testWidgets('reply, copy and delete are all reachable', (tester) async {
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await openActions(tester);

      expect(find.text('Reply'), findsOneWidget);
      expect(find.text('Copy'), findsOneWidget);
      expect(find.text('Delete for me'), findsOneWidget);
    });

    testWidgets('the six reactions are on the sheet, one tap away',
        (tester) async {
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await openActions(tester);

      for (final emoji in ['❤️', '👍', '😂', '😢', '😮', '👏']) {
        expect(find.text(emoji), findsOneWidget, reason: emoji);
      }
    });

    testWidgets('no Forward entry is offered, because there is no endpoint '
        'behind it', (tester) async {
      // An action that would always fail must be absent, not present and
      // broken. When the API gains a forward route this expectation is the
      // thing that has to be deleted deliberately.
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await openActions(tester);
      expect(find.text('Forward'), findsNothing);
    });

    testWidgets('delete for everyone is absent on a message from Jawwid',
        (tester) async {
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await openActions(tester);
      expect(find.text('Delete for everyone'), findsNothing);
    });
  });

  group('reply', () {
    testWidgets('choosing Reply puts the quote in the composer', (tester) async {
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await openActions(tester);
      await tester.tap(find.text('Reply'));
      await tester.pumpAndSettle();

      expect(find.textContaining('Replying to'), findsOneWidget);
    });

    testWidgets('the quote can be dismissed without sending', (tester) async {
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await openActions(tester);
      await tester.tap(find.text('Reply'));
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.close));
      await tester.pumpAndSettle();

      expect(find.textContaining('Replying to'), findsNothing);
    });

    testWidgets('a sent reply renders its quote above the new message',
        (tester) async {
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await openActions(tester);
      await tester.tap(find.text('Reply'));
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), 'Thank you');
      // The send button replaces the microphone only once the field has text.
      await tester.pump();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle();

      expect(find.text('Thank you'), findsOneWidget);
      // The original's text now appears twice: once as itself, once quoted.
      expect(find.text('أهلًا بك، كيف يمكننا مساعدتك؟'), findsNWidgets(2));
    });
  });

  group('copy', () {
    testWidgets('puts the message on the clipboard and says so without a dialog',
        (tester) async {
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await openActions(tester);
      await tester.tap(find.text('Copy'));
      await tester.pumpAndSettle();

      expect(clipboard, ['أهلًا بك، كيف يمكننا مساعدتك؟']);
      expect(find.text('Copied'), findsOneWidget);
      expect(
        find.byType(Dialog),
        findsNothing,
        reason: '§11 — a confirmation, never a modal',
      );
    });
  });

  group('reactions', () {
    testWidgets('tapping one leaves it on the bubble', (tester) async {
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await openActions(tester);
      await tester.tap(find.text('👍'));
      await tester.pumpAndSettle();

      // Back on the conversation, on the bubble itself.
      expect(find.byType(BottomSheet), findsNothing);
      expect(find.text('👍'), findsOneWidget);
    });
  });

  group('the attach menu', () {
    testWidgets('offers exactly Camera, Photo, Video, Record video and File, in that order',
        (tester) async {
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();

      expect(find.text('Camera'), findsOneWidget);
      expect(find.text('Photo'), findsOneWidget);
      expect(find.text('Video'), findsOneWidget);
      expect(find.text('Record video'), findsOneWidget);
      expect(find.text('File'), findsOneWidget);
      // The menu is a shortcut, and one that grows past a glance has stopped
      // being one. PARENT-017 added the two video entries, and nothing else.
      expect(find.text('Location'), findsNothing);
      expect(find.byType(ListTile), findsNWidgets(5));

      // Camera first: the commonest reason to attach anything is something in
      // front of you now. The two videos sit beside the photos.
      double y(String label) => tester.getCenter(find.text(label)).dy;
      expect(y('Camera'), lessThan(y('Photo')));
      expect(y('Photo'), lessThan(y('Video')));
      expect(y('Video'), lessThan(y('Record video')));
      expect(y('Record video'), lessThan(y('File')));
    });

    testWidgets('PARENT-017: a library video is previewed, uploaded and shown as a video with its length',
        (tester) async {
      final file = File('${scratch.path}/clip.mov')..writeAsBytesSync(List<int>.filled(4096, 7));
      picker.video = PendingAttachment(
        filePath: file.path,
        kind: MessageKind.video,
        mimeType: 'video/quicktime',
        byteSize: 4096,
        fileName: 'clip.mov',
        duration: const Duration(seconds: 42),
      );

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Video'));
      await tester.pumpAndSettle();

      expect(picker.videoCalls, 1);
      expect(picker.recordCalls, 0);
      expect(find.text('Send this?'), findsOneWidget, reason: 'a video is confirmed before it is sent');
      await tester.tap(find.byIcon(Icons.send).last);
      await tester.pumpAndSettle();

      final sent = backend.since(backend.listConversations().first.id, afterSequence: -1).where((m) => m.kind == MessageKind.video);
      expect(sent, hasLength(1));
      expect(sent.single.attachments.single.durationMs, 42000);
      expect(find.byKey(const ValueKey('video-attachment')), findsOneWidget);
      expect(find.text('Video · 0:42'), findsOneWidget);
    });

    testWidgets('PARENT-017: Record video opens the camera recorder, not the library',
        (tester) async {
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Record video'));
      await tester.pumpAndSettle();
      expect(picker.recordCalls, 1);
      expect(picker.videoCalls, 0);
    });

    testWidgets('PARENT-017: a refused camera or microphone for a recording names both',
        (tester) async {
      picker.failure = const MediaPickException(MediaPickFailure.permissionDenied);
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Record video'));
      await tester.pumpAndSettle();
      expect(find.textContaining('the camera and the microphone'), findsOneWidget);
    });

    testWidgets('PARENT-017: an over-size video is refused before anything is sent',
        (tester) async {
      picker.failure = const MediaPickException(MediaPickFailure.tooLarge);
      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();
      final before = backend.since(backend.listConversations().first.id, afterSequence: -1).length;
      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Video'));
      await tester.pumpAndSettle();
      expect(find.text('Send this?'), findsNothing);
      expect(find.byType(SnackBar), findsOneWidget);
      expect(backend.since(backend.listConversations().first.id, afterSequence: -1).length, before);
    });

    testWidgets('PARENT-017: a sending video shows its progress and can be cancelled',
        (tester) async {
      final slow = _SlowUploads(backend);
      picker.video = PendingAttachment(
        filePath: '${scratch.path}/big.mp4',
        kind: MessageKind.video,
        mimeType: 'video/mp4',
        byteSize: 1000,
        fileName: 'big.mp4',
      );
      await tester.pumpWidget(harness(messages: slow));
      await tester.pumpAndSettle();
      final before = backend.since(backend.listConversations().first.id, afterSequence: -1).length;
      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Video'));
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.send).last);
      await tester.pump();
      await tester.pump();

      final spinner = tester.widget<CircularProgressIndicator>(find.byKey(const ValueKey('video-upload-progress')));
      expect(spinner.value, 0.4);
      expect(find.byWidgetPredicate((w) => w is Semantics && w.properties.label == 'Sending… 40%'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('video-upload-cancel')));
      await tester.pumpAndSettle();
      expect(slow.cancelled, isTrue);
      expect(find.byKey(const ValueKey('video-attachment')), findsNothing, reason: 'the message is taken back');
      expect(find.byType(SnackBar), findsNothing, reason: 'a cancel is not a failure');
      expect(backend.since(backend.listConversations().first.id, afterSequence: -1).length, before);
    });

    testWidgets('a captured photo goes through the same preview and pipeline',
        (tester) async {
      // The whole point: a capture is not a second attachment mechanism. It
      // reaches the same confirmation step and the same send path as a photo
      // picked from the library.
      picker.capture = const PendingAttachment(
        filePath: '/tmp/does-not-exist.jpg',
        kind: MessageKind.image,
        mimeType: 'image/jpeg',
        byteSize: 2048,
        fileName: 'capture.jpg',
      );

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Camera'));
      await tester.pumpAndSettle();

      expect(picker.captureCalls, 1);
      expect(picker.imageCalls, 0, reason: 'Camera must not open the library');
      expect(
        find.text('Send this?'),
        findsOneWidget,
        reason: '§16 — a captured photo is never sent on the spot either',
      );
    });

    testWidgets('backing out of the camera says nothing at all', (tester) async {
      picker.capture = null;

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Camera'));
      await tester.pumpAndSettle();

      expect(find.byType(SnackBar), findsNothing);
      expect(find.text('Send this?'), findsNothing);
    });

    testWidgets('a refused CAMERA sends the parent to the right permission',
        (tester) async {
      // "Jawwid needs permission to open your photos" after a camera denial
      // would send a parent to the wrong row in Settings.
      picker.failure = const MediaPickException(MediaPickFailure.permissionDenied);

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Camera'));
      await tester.pumpAndSettle();

      expect(find.textContaining('camera'), findsOneWidget);
      expect(find.textContaining('your photos'), findsNothing);
      // Refused, not stuck: the sheet is gone and the composer is usable.
      expect(find.text('Send this?'), findsNothing);
      expect(find.byIcon(Icons.add), findsOneWidget);
    });

    testWidgets('a refused PHOTO LIBRARY still says photos', (tester) async {
      picker.failure = const MediaPickException(MediaPickFailure.permissionDenied);

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Photo'));
      await tester.pumpAndSettle();

      expect(find.textContaining('your photos'), findsOneWidget);
    });

    testWidgets('a device with no camera is told that, not that it cannot pick files',
        (tester) async {
      picker.failure = const MediaPickException(MediaPickFailure.unsupported);

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Camera'));
      await tester.pumpAndSettle();

      expect(find.textContaining('no camera'), findsOneWidget);
    });

    testWidgets('a chosen photo is previewed before anything is sent',
        (tester) async {
      picker.image = const PendingAttachment(
        filePath: '/tmp/does-not-exist.jpg',
        kind: MessageKind.image,
        mimeType: 'image/jpeg',
        byteSize: 2048,
        fileName: 'photo.jpg',
      );

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Photo'));
      await tester.pumpAndSettle();

      expect(picker.imageCalls, 1);
      expect(
        find.text('Send this?'),
        findsOneWidget,
        reason: '§16 — a picked photo is never sent on the spot',
      );
    });

    testWidgets('backing out of the picker says nothing at all', (tester) async {
      // Null means the user changed their mind. Nothing went wrong, so nothing
      // is announced.
      picker.image = null;

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Photo'));
      await tester.pumpAndSettle();

      expect(find.byType(SnackBar), findsNothing);
      expect(find.text('Send this?'), findsNothing);
    });

    testWidgets('an over-size file is explained in the parent\'s terms',
        (tester) async {
      picker.failure = const MediaPickException(MediaPickFailure.tooLarge);

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('File'));
      await tester.pumpAndSettle();

      expect(find.text('That file is too large to send.'), findsOneWidget);
    });

    testWidgets('a refused permission points at Settings, never at a code',
        (tester) async {
      picker.failure =
          const MediaPickException(MediaPickFailure.permissionDenied);

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Photo'));
      await tester.pumpAndSettle();

      expect(find.textContaining('permission'), findsOneWidget);
      expect(find.textContaining('PlatformException'), findsNothing);
      expect(find.textContaining('photo_access_denied'), findsNothing);
    });
  });

  group('files', () {
    testWidgets('a sent file is rendered by name and size, and opening it hands '
        'the phone the signed URL', (tester) async {
      final onDisk = File('${scratch.path}${Platform.pathSeparator}Homework.pdf')
        ..writeAsBytesSync(List<int>.filled(2048, 1));

      picker.file = PendingAttachment(
        filePath: onDisk.path,
        kind: MessageKind.file,
        mimeType: 'application/pdf',
        byteSize: 2048,
        fileName: 'Homework.pdf',
      );

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('File'));
      await tester.pumpAndSettle();

      // Reviewed before it is sent, like a photo.
      expect(find.text('Send this?'), findsOneWidget);
      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle();

      // The bubble names it and sizes it, and names nothing else — no object
      // key, no bucket, no MIME type (§17, §25).
      expect(find.text('Homework.pdf'), findsOneWidget);
      expect(find.text('2 KB'), findsOneWidget);
      expect(find.textContaining('conversations/'), findsNothing);
      expect(find.textContaining('application/pdf'), findsNothing);

      await tester.tap(find.text('Homework.pdf'));
      await tester.pumpAndSettle();

      expect(
        opener.opened,
        hasLength(1),
        reason: 'Open must actually open something, not be a dead tap',
      );
    });
  });

  group('a video (CHATSCHED-010)', () {
    testWidgets('is a video tile, and plays in the app: no external launch', (tester) async {
      final onDisk = File('${scratch.path}${Platform.pathSeparator}Recitation.mp4')
        ..writeAsBytesSync(List<int>.filled(4096, 1));
      picker.file = PendingAttachment(
        filePath: onDisk.path,
        kind: MessageKind.video,
        mimeType: 'video/mp4',
        byteSize: 4096,
        fileName: 'Recitation.mp4',
      );

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('File'));
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('video-attachment')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('video-attachment')));
      await tester.pumpAndSettle();

      expect(find.byType(ChatVideoScreen), findsOneWidget);
      expect(videoPlayer.loaded, hasLength(1));
      expect(opener.opened, isEmpty, reason: 'Safari could not play it and showed the signed URL');
    });
  });

  group('opening a file', () {
    testWidgets('hands over the backend signed URL, never a storage key',
        (tester) async {
      final onDisk = File('${scratch.path}${Platform.pathSeparator}Report.pdf')
        ..writeAsBytesSync(List<int>.filled(2048, 1));

      picker.file = PendingAttachment(
        filePath: onDisk.path,
        kind: MessageKind.file,
        mimeType: 'application/pdf',
        byteSize: 2048,
        fileName: 'Report.pdf',
      );

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('File'));
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Report.pdf'));
      await tester.pumpAndSettle();

      expect(opener.opened, hasLength(1));
      expect(
        opener.opened.single,
        isNot(startsWith('conversations/')),
        reason: 'an object key is not an address, and is not the parent\'s '
            'business either (§25)',
      );
    });

    testWidgets('a file that will not open says so, without a technical code',
        (tester) async {
      final onDisk = File('${scratch.path}${Platform.pathSeparator}Odd.pdf')
        ..writeAsBytesSync(List<int>.filled(512, 1));

      picker.file = PendingAttachment(
        filePath: onDisk.path,
        kind: MessageKind.file,
        mimeType: 'application/pdf',
        byteSize: 512,
        fileName: 'Odd.pdf',
      );
      opener.succeeds = false;

      await tester.pumpWidget(harness());
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('File'));
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Odd.pdf'));
      await tester.pumpAndSettle();

      expect(find.byType(SnackBar), findsOneWidget);
      final shown = tester
          .widgetList<Text>(find.descendant(
            of: find.byType(SnackBar),
            matching: find.byType(Text),
          ))
          .map((t) => t.data ?? '')
          .join(' ');
      expect(shown, isNot(contains('http')));
      expect(shown, isNot(contains('403')));
      expect(shown, isNot(contains('Exception')));
    });
  });

  group('Arabic', () {
    /// Send a document, so the Arabic checks below have a real file bubble,
    /// a real preview and a real reply quote to look at.
    Future<void> sendDocument(WidgetTester tester) async {
      final onDisk = File('${scratch.path}${Platform.pathSeparator}واجب.pdf')
        ..writeAsBytesSync(List<int>.filled(3 * 1024 * 1024, 1));

      picker.file = PendingAttachment(
        filePath: onDisk.path,
        kind: MessageKind.file,
        mimeType: 'application/pdf',
        byteSize: 3 * 1024 * 1024,
        fileName: 'واجب.pdf',
      );

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('ملف'));
      await tester.pumpAndSettle();
    }

    testWidgets('the attachment preview and file bubble read right-to-left',
        (tester) async {
      await tester.pumpWidget(harness(locale: const Locale('ar')));
      await tester.pumpAndSettle();

      await sendDocument(tester);

      // The preview, still open.
      expect(find.text('إرسال هذه؟'), findsOneWidget);
      expect(
        Directionality.of(tester.element(find.text('واجب.pdf').first)),
        TextDirection.rtl,
      );

      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle();

      // The bubble, with a localised size unit rather than an English one
      // stuck onto the end of a right-to-left line. The digits are Latin
      // because the app's locale is `ar` and not `ar_EG` — see ByteSizeFormat.
      expect(find.text('واجب.pdf'), findsOneWidget);
      expect(find.text('3.0 م.ب'), findsOneWidget);
    });

    testWidgets('a reply quote and its reactions read right-to-left',
        (tester) async {
      await tester.pumpWidget(harness(locale: const Locale('ar')));
      await tester.pumpAndSettle();

      await openActions(tester);
      await tester.tap(find.text('رد'));
      await tester.pumpAndSettle();

      expect(find.textContaining('رد على'), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'شكرًا لكم');
      await tester.pump();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle();

      expect(find.text('شكرًا لكم'), findsOneWidget);
      expect(
        Directionality.of(tester.element(find.text('شكرًا لكم'))),
        TextDirection.rtl,
      );

      // And a reaction on top of it.
      await openActions(tester);
      await tester.tap(find.text('❤️'));
      await tester.pumpAndSettle();
      expect(find.text('❤️'), findsOneWidget);
    });

    testWidgets('nothing in the conversation scrolls sideways', (tester) async {
      await tester.pumpWidget(harness(locale: const Locale('ar')));
      await tester.pumpAndSettle();

      await sendDocument(tester);
      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle();

      for (final scrollable in tester.widgetList<Scrollable>(
        find.byType(Scrollable),
      )) {
        expect(
          scrollable.axisDirection,
          isNot(anyOf(AxisDirection.left, AxisDirection.right)),
          reason: 'a horizontally scrolling conversation is an overflow that '
              'was papered over',
        );
      }
    });

    testWidgets('the actions sheet reads right-to-left', (tester) async {
      await tester.pumpWidget(harness(locale: const Locale('ar')));
      await tester.pumpAndSettle();

      await openActions(tester);

      expect(find.text('رد'), findsOneWidget);
      expect(find.text('نسخ'), findsOneWidget);
      expect(
        Directionality.of(tester.element(find.text('رد'))),
        TextDirection.rtl,
      );
    });

    testWidgets('the attach menu is Arabic too', (tester) async {
      await tester.pumpWidget(harness(locale: const Locale('ar')));
      await tester.pumpAndSettle();

      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();

      expect(find.text('الكاميرا'), findsOneWidget);
      expect(find.text('صورة'), findsOneWidget);
      expect(find.text('ملف'), findsOneWidget);
    });
  });
}

/// PARENT-017: an upload that reports 40% and then waits until it is cancelled.
class _SlowUploads extends FakeMessageRepository {
  _SlowUploads(super.backend);

  bool cancelled = false;

  @override
  Future<UploadedAttachment> uploadAttachment({
    required String conversationId,
    required PendingAttachment attachment,
    void Function(int sent, int total)? onProgress,
    UploadCancel? cancel,
    bool internal = false,
  }) async {
    onProgress?.call(400, 1000);
    await cancel!.whenCancelled;
    cancelled = true;
    throw const AppError(AppErrorKind.unknown, code: AppError.uploadCancelled);
  }
}
