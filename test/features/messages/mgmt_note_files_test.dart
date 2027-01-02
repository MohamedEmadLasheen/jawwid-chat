import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/media/media_picker.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/application/drafts_controller.dart';
import 'package:jawwid_chat/features/messages/application/staff_writing_tools.dart';
import 'package:jawwid_chat/features/messages/data/draft_store.dart';
import 'package:jawwid_chat/features/messages/data/fake_message_draft_repository.dart';
import 'package:jawwid_chat/features/messages/data/message_draft_repository.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'fake_voice_devices.dart';

/// An internal note takes a file, a sticker and a voice note, as on the web (ChatComposer.tsx), and all of it goes
/// out internal, so it never reaches the family. Synthetic people only.
class _Picker implements MediaPicker {
  PendingAttachment? file;
  int fileCalls = 0;
  @override
  Future<PendingAttachment?> pickFile() async {
    fileCalls++;
    return file;
  }

  @override
  Future<PendingAttachment?> pickImage() async => file;
  @override
  Future<PendingAttachment?> captureImage() async => file;
  @override
  Future<PendingAttachment?> pickVideo() async => null;
  @override
  Future<PendingAttachment?> recordVideo() async => null;
}

void main() {
  late FakeBackend backend;
  late String id;
  late _Picker picker;
  late Directory scratch;
  late FakeVoiceRecorder recorder;
  late FakeVoicePlayer player;
  late FakeMessageDraftRepository drafts;
  late PendingAttachment pdf;

  setUp(() {
    backend = FakeBackend(role: UserRole.sales);
    id = backend.listConversations().first.id;
    picker = _Picker();
    recorder = FakeVoiceRecorder();
    player = FakeVoicePlayer();
    drafts = FakeMessageDraftRepository(viewerId: 'me');
    scratch = Directory.systemTemp.createTempSync('note_files');
    final onDisk = File('${scratch.path}${Platform.pathSeparator}Plan.pdf')..writeAsBytesSync(List<int>.filled(2048, 1));
    pdf = PendingAttachment(
      filePath: onDisk.path,
      kind: MessageKind.file,
      mimeType: 'application/pdf',
      byteSize: 2048,
      fileName: 'Plan.pdf',
    );
    picker.file = pdf;
  });
  tearDown(() {
    backend.dispose();
    recorder.dispose();
    player.dispose();
    if (scratch.existsSync()) scratch.deleteSync(recursive: true);
  });

  Widget chat({UserRole role = UserRole.sales, bool offer = true, Locale locale = const Locale('en'), double scale = 1, bool dark = false}) =>
      ProviderScope(
        overrides: [
          currentRoleProvider.overrideWithValue(role),
          principalIdProvider.overrideWithValue('me'),
          staffWritingToolsProvider.overrideWithValue(offer),
          mediaPickerProvider.overrideWithValue(picker),
          voiceRecorderProvider.overrideWithValue(recorder),
          voicePlayerProvider.overrideWithValue(player),
          conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
          messageDraftRepositoryProvider.overrideWithValue(drafts),
          draftStoreProvider.overrideWithValue(InMemoryDraftStore()),
        ],
        child: MaterialApp(
          locale: locale,
          theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
          darkTheme: JawwidTheme.dark(isArabic: locale.languageCode == 'ar'),
          themeMode: dark ? ThemeMode.dark : ThemeMode.light,
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [
            L10n.delegate,
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          builder: (context, child) =>
              MediaQuery(data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(scale)), child: child!),
          home: ChatScreen(conversationId: id, title: 'Jawwid'),
        ),
      );

  Future<void> sendPdf(WidgetTester tester) async {
    await tester.tap(find.byIcon(Icons.add));
    await tester.pumpAndSettle();
    await tester.tap(find.text('File'));
    await tester.pumpAndSettle();
    expect(find.text('Send this?'), findsOneWidget);
  }

  testWidgets('a file sent while writing a note is an internal note with its file', (tester) async {
    await tester.pumpWidget(chat());
    await tester.pumpAndSettle();
    await tester.tap(find.text('Internal note'));
    await tester.pump();
    expect(find.byKey(const ValueKey('composer-note-flag')), findsOneWidget, reason: 'still visibly a note');
    await sendPdf(tester);
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();

    final sent = (await FakeMessageRepository(backend).history(id)).items.where((m) => m.kind == MessageKind.file).toList();
    expect(sent, hasLength(1));
    expect(sent.single.isInternal, isTrue, reason: 'goes out internal: the family never sees it');
    expect(sent.single.attachments, hasLength(1));
  });

  testWidgets('the same file sent outside a note is an ordinary message (nothing changed for the family path)', (tester) async {
    await tester.pumpWidget(chat());
    await tester.pumpAndSettle();
    await sendPdf(tester);
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    final sent = (await FakeMessageRepository(backend).history(id)).items.where((m) => m.kind == MessageKind.file).toList();
    expect(sent.single.isInternal, isFalse);
  });

  testWidgets('switching back from a note: the next file is a message again (never sticky)', (tester) async {
    await tester.pumpWidget(chat());
    await tester.pumpAndSettle();
    await tester.tap(find.text('Internal note'));
    await tester.pump();
    await tester.tap(find.text('Message').first);
    await tester.pump();
    await sendPdf(tester);
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    final sent = (await FakeMessageRepository(backend).history(id)).items.where((m) => m.kind == MessageKind.file).toList();
    expect(sent.single.isInternal, isFalse);
  });

  testWidgets('a note\'s file is never offered as a server draft (a draft is a message to the family); a message\'s is', (tester) async {
    picker.file = PendingAttachment(filePath: pdf.filePath, kind: MessageKind.image, mimeType: 'image/jpeg', byteSize: 2048);
    await tester.pumpWidget(chat());
    await tester.pumpAndSettle();
    Future<void> openPreview() async {
      await tester.tap(find.byIcon(Icons.add));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Photo'));
      await tester.pumpAndSettle();
    }

    await openPreview();
    expect(find.byKey(const ValueKey('attachment-save-draft')), findsOneWidget, reason: 'outside a note it is offered');
    await tester.tapAt(const Offset(10, 10)); // the barrier closes the sheet
    await tester.pumpAndSettle();

    await tester.tap(find.text('Internal note'));
    await tester.pump();
    await openPreview();
    expect(find.byKey(const ValueKey('attachment-save-draft')), findsNothing);
    expect(drafts.calls.where((c) => c.startsWith('saveOwn')), isEmpty);
  });

  testWidgets('a voice note held and released in a note goes out internal, and is not kept as a draft', (tester) async {
    await tester.pumpWidget(chat());
    await tester.pumpAndSettle();
    await tester.tap(find.text('Internal note'));
    await tester.pump();
    final mic = find.byKey(const ValueKey('voice-hold-mic'));
    expect(mic, findsOneWidget, reason: 'the microphone is offered in a note');
    final g = await tester.startGesture(tester.getCenter(mic));
    await tester.pump(const Duration(milliseconds: 600));
    await g.up();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    await tester.pumpAndSettle();

    final sent = (await FakeMessageRepository(backend).history(id)).items.where((m) => m.kind == MessageKind.voice).toList();
    expect(sent, hasLength(1));
    expect(sent.single.isInternal, isTrue);
    final container = ProviderScope.containerOf(tester.element(find.byType(ChatScreen)));
    expect(container.read(draftsProvider).value?[id]?.media, isNull, reason: 'no server draft of a note recording');
  });

  testWidgets('Arabic, RTL, large text, dark: the note composer keeps its attach, sticker and microphone without overflow', (tester) async {
    await tester.binding.setSurfaceSize(const Size(360, 740));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    for (final (locale, label) in [(const Locale('ar'), 'ملاحظة داخلية'), (const Locale('en'), 'Internal note')]) {
      await tester.pumpWidget(chat(locale: locale, scale: 1.6, dark: true));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byKey(const ValueKey('composer-note-switch')), matching: find.text(label)));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull, reason: '$locale');
      expect(find.byKey(const ValueKey('composer-note-flag')), findsOneWidget, reason: '$locale');
      expect(find.byIcon(Icons.add), findsOneWidget, reason: '$locale');
      expect(find.byKey(const ValueKey('voice-hold-mic')), findsOneWidget, reason: '$locale');
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('a parent and a teacher: no note, and the composer is as it was (attach and microphone, nothing more)', (tester) async {
    for (final role in [UserRole.parent, UserRole.teacher]) {
      backend.dispose();
      backend = FakeBackend(role: role);
      id = backend.listConversations().first.id;
      await tester.pumpWidget(chat(role: role, offer: false));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('composer-note-switch')), findsNothing, reason: '$role');
      expect(find.byKey(const ValueKey('composer-note-flag')), findsNothing, reason: '$role');
      expect(find.byType(MessageComposer), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    }
  });
}
