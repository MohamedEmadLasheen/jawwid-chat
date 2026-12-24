import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/media/background_remover.dart';
import 'package:jawwid_chat/core/media/media_picker.dart' show MediaPickException, MediaPickFailure;
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/stickers/application/sticker_providers.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_art.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_exporter.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_images.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_source_picker.dart';
import 'package:jawwid_chat/features/stickers/domain/sticker.dart';
import 'package:jawwid_chat/features/stickers/domain/sticker_export_policy.dart';
import 'package:jawwid_chat/features/stickers/presentation/sticker_create_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

import '../messages/fake_voice_devices.dart';

/// A [side] x [side] picture: opaque red, or with the outer ring transparent (a cut-out).
Future<Uint8List> makePng({int side = 64, bool cutOut = false, bool allClear = false}) async {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  if (!allClear) {
    if (cutOut) {
      canvas.drawCircle(Offset(side / 2, side / 2), side / 4, Paint()..color = const Color(0xFFCC2222));
    } else {
      canvas.drawRect(Rect.fromLTWH(0, 0, side.toDouble(), side.toDouble()), Paint()..color = const Color(0xFFCC2222));
    }
  }
  final image = await recorder.endRecording().toImage(side, side);
  return encodePng(image);
}

class FakeRemover implements BackgroundRemover {
  FakeRemover(this.answer, {this.throws = false});
  Uint8List? answer;
  bool throws;
  int calls = 0;

  @override
  Future<Uint8List?> removeBackground(Uint8List png) async {
    calls++;
    if (throws) throw StateError('no model on this phone');
    return answer;
  }
}

class FakePicker implements StickerSourcePicker {
  Uint8List? photo;
  Uint8List? camera;
  Uint8List? file;
  Object? fileError;
  int fileCalls = 0;

  @override
  Future<Uint8List?> pickPhoto() async => photo;

  @override
  Future<Uint8List?> takePhoto() async => camera;

  @override
  Future<Uint8List?> pickStickerFile() async {
    fileCalls++;
    if (fileError != null) throw fileError!;
    return file;
  }
}

Future<int> alphaAt(ui.Image image, int x, int y) async {
  final data = (await image.toByteData(format: ui.ImageByteFormat.rawStraightRgba))!;
  return data.getUint8((y * image.width + x) * 4 + 3);
}

void main() {
  group('preparing a photo (background removal is on the phone, and never blocks)', () {
    testWidgets('the phone cuts the subject out', (tester) async {
      await tester.runAsync(() async {
        final cut = await makePng(cutOut: true);
        final remover = FakeRemover(cut);
        final out = await preparePhoto(await makePng(), remover);
        expect(remover.calls, 1);
        expect(out.cutOut, isTrue);
        expect(out.roundedFallback, isFalse);
        expect(await alphaAt(out.image, 1, 1), 0);
      });
    });

    testWidgets('no model / older iPhone (null) -> rounded-corner fallback, no error', (tester) async {
      await tester.runAsync(() async {
        final out = await preparePhoto(await makePng(), FakeRemover(null));
        expect(out.roundedFallback, isTrue);
        expect(out.image.width, 64);
      });
    });

    testWidgets('the remover throws -> rounded-corner fallback, never an exception', (tester) async {
      await tester.runAsync(() async {
        final out = await preparePhoto(await makePng(), FakeRemover(null, throws: true));
        expect(out.roundedFallback, isTrue);
      });
    });

    testWidgets('"nothing found" (the answer is still fully opaque) -> rounded-corner fallback', (tester) async {
      await tester.runAsync(() async {
        final out = await preparePhoto(await makePng(), FakeRemover(await makePng()));
        expect(out.roundedFallback, isTrue);
      });
    });

    testWidgets('a picture that already has transparency (a ready sticker) keeps it and skips removal', (tester) async {
      await tester.runAsync(() async {
        final remover = FakeRemover(await makePng(cutOut: true));
        final out = await preparePhoto(await makePng(cutOut: true), remover);
        expect(remover.calls, 0);
        expect(out.alreadyTransparent, isTrue);
        expect(out.roundedFallback, isFalse);
        expect(await alphaAt(out.image, 1, 1), 0, reason: 'transparency kept');
        expect(await alphaAt(out.image, 32, 32), 255);
      });
    });

    testWidgets('a big photo is worked at no more than 1024 on its long side', (tester) async {
      await tester.runAsync(() async {
        final out = await preparePhoto(await makePng(side: 2000), FakeRemover(null));
        expect(out.image.width, lessThanOrEqualTo(kWorkingEdge));
      });
    });

    testWidgets('not a picture at all -> an error the editor shows (not a crash)', (tester) async {
      await tester.runAsync(() async {
        await expectLater(preparePhoto(Uint8List.fromList([1, 2, 3, 4]), FakeRemover(null)), throwsA(anything));
      });
    });
  });

  group('the sticker picture (the same painter draws the preview and the export)', () {
    Future<ui.Image> render(StickerSpec spec) => renderStickerImage(spec);

    testWidgets('words only: 512 x 512, transparent outside the shape, opaque in it, for short and long phrases', (tester) async {
      await tester.runAsync(() async {
        for (final text in ['جَوِّد', 'بسم الله الرحمن الرحيم ' * 5]) {
          for (final shape in kPlaceholderShapes) {
            final img = await render(StickerSpec(words: WordsArt(shape: shape), text: text));
            expect((img.width, img.height), (512, 512));
            expect(await alphaAt(img, 0, 0), 0, reason: 'transparent corner');
            expect(await alphaAt(img, 256, 256), 255, reason: 'the shape is opaque in the middle (${shape.id})');
          }
        }
      });
    });

    testWidgets('every one of the six fonts renders the test word without error', (tester) async {
      await tester.runAsync(() async {
        for (final font in kStickerFonts) {
          final img = await render(StickerSpec(
            words: const WordsArt(shape: StickerShapeInfoPlaceholder.rounded),
            text: 'جَوِّد',
            fontFamily: font.family,
          ));
          expect(img.width, 512);
        }
      });
    });

    testWidgets('a photo with rounded corners: corners transparent, centre opaque', (tester) async {
      await tester.runAsync(() async {
        final prepared = await preparePhoto(await makePng(), FakeRemover(null));
        final img = await render(StickerSpec(photo: PhotoArt(image: prepared.image, roundedCorners: true)));
        expect(await alphaAt(img, 0, 0), 0);
        expect(await alphaAt(img, 256, 256), 255);
      });
    });

    testWidgets('a smaller artwork scale leaves more of the canvas transparent', (tester) async {
      await tester.runAsync(() async {
        final prepared = await preparePhoto(await makePng(), FakeRemover(null));
        final spec = StickerSpec(photo: PhotoArt(image: prepared.image));
        final full = await render(spec);
        final small = await render(spec.withScale(0.6));
        expect(await alphaAt(full, 40, 256), 255);
        expect(await alphaAt(small, 40, 256), 0);
      });
    });

    testWidgets('the optional words on a photo are drawn on it (still 512 x 512)', (tester) async {
      await tester.runAsync(() async {
        final prepared = await preparePhoto(await makePng(cutOut: true), FakeRemover(null));
        final art = PhotoArt(image: prepared.image);
        final without = await render(StickerSpec(photo: art));
        final withText = await render(StickerSpec(photo: art, text: 'مبروك'));
        final a = (await without.toByteData())!.buffer.asUint8List();
        final b = (await withText.toByteData())!.buffer.asUint8List();
        expect(a, isNot(equals(b)));
      });
    });
  });

  group('exporting', () {
    testWidgets('hands the encoder a 512 x 512 PNG and keeps the first result within 100 KB', (tester) async {
      await tester.runAsync(() async {
        final seen = <(int, int, int)>[];
        final exporter = StickerExporter(encoder: (png, quality) async {
          final codec = await ui.instantiateImageCodec(png);
          final f = (await codec.getNextFrame()).image;
          seen.add((f.width, f.height, quality));
          return Uint8List(quality > 60 ? 150 * 1024 : 40 * 1024);
        });
        final bytes = await exporter.bytesFor(const StickerSpec(
          words: WordsArt(shape: StickerShapeInfoPlaceholder.rounded),
          text: 'جَوِّد',
        ));
        expect(bytes!.length, lessThanOrEqualTo(kStickerMaxBytes));
        expect(seen.every((s) => s.$1 == 512 && s.$2 == 512), isTrue);
        expect(seen.map((s) => s.$3), [90, 80, 70, 60]);
      });
    });

    testWidgets('nothing small enough -> null (the person is told, nothing oversize is sent)', (tester) async {
      await tester.runAsync(() async {
        final exporter = StickerExporter(encoder: (png, q) async => Uint8List(kStickerMaxBytes + 1));
        final out = await exporter.export(const StickerSpec(
          words: WordsArt(shape: StickerShapeInfoPlaceholder.rounded),
          text: 'x',
        ));
        expect(out, isNull);
      });
    });

    testWidgets('export() writes a webp file and describes it like a photo upload', (tester) async {
      await tester.runAsync(() async {
        final dir = Directory.systemTemp.createTempSync('stk_export');
        addTearDown(() => dir.deleteSync(recursive: true));
        final exporter = StickerExporter(encoder: (png, q) async => Uint8List.fromList([1, 2, 3, 4, 5]), tempDir: () async => dir);
        final out = (await exporter.export(const StickerSpec(
          words: WordsArt(shape: StickerShapeInfoPlaceholder.rounded),
          text: 'x',
        )))!;
        expect(out.mimeType, 'image/webp');
        expect(out.byteSize, 5);
        expect(File(out.filePath).readAsBytesSync(), [1, 2, 3, 4, 5]);
      });
    });
  });

  group('the screens', () {
    late FakePicker picker;
    late FakeRemover remover;
    late Directory dir;
    CreatedSticker? created;

    setUp(() {
      picker = FakePicker();
      remover = FakeRemover(null);
      dir = Directory.systemTemp.createTempSync('stk_screens');
    });

    tearDown(() {
      if (dir.existsSync()) dir.deleteSync(recursive: true);
    });

    Future<void> open(WidgetTester tester, {List<StickerShapeInfo> shapes = const []}) async {
      created = null;
      // Tall, so the whole short form is on screen.
      tester.view.physicalSize = const Size(800, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(ProviderScope(
        overrides: [
          stickerSourcePickerProvider.overrideWithValue(picker),
          // The optional sound row is on both screens: no suite touches the real microphone plugin.
          voiceRecorderProvider.overrideWithValue(FakeVoiceRecorder()),
          backgroundRemoverProvider.overrideWithValue(remover),
          stickerExporterProvider.overrideWithValue(
            StickerExporter(encoder: (png, q) async => Uint8List.fromList(List.filled(900, 7)), tempDir: () async => dir),
          ),
        ],
        child: MaterialApp(
          locale: const Locale('ar'),
          theme: JawwidTheme.light(isArabic: true),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [
            L10n.delegate,
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          home: Builder(
            builder: (context) => Scaffold(
              body: Center(
                child: ElevatedButton(
                  key: const ValueKey('open'),
                  onPressed: () async => created = await showStickerCreate(context),
                  child: const Text('open'),
                ),
              ),
            ),
          ),
        ),
      ));
      await tester.tap(find.byKey(const ValueKey('open')));
      await tester.pumpAndSettle();
    }

    /// Real time for the decoding, cutting and encoding (they run outside the fake clock), then frames,
    /// until no spinner is left.
    Future<void> settleReal(WidgetTester tester) async {
      for (var i = 0; i < 40; i++) {
        await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
        await tester.pump(const Duration(milliseconds: 50));
        final ready = find.byKey(const ValueKey('sticker-send'), skipOffstage: false).evaluate().isNotEmpty ||
            find.text('تعذّر فتح الصورة. جرّب صورة أخرى.').evaluate().isNotEmpty;
        if (ready && find.byType(CircularProgressIndicator).evaluate().isEmpty) break;
      }
      await tester.pumpAndSettle();
    }

    testWidgets('two big choices, clear Arabic labels, a link for a ready sticker file, no settings', (tester) async {
      await open(tester);
      expect(find.text('من صورة'), findsOneWidget);
      expect(find.text('كلام بس'), findsOneWidget);
      expect(find.text('من ملف (ستيكر جاهز)'), findsOneWidget);
      final h = tester.getSize(find.byKey(const ValueKey('sticker-create-photo'))).height;
      expect(h, greaterThanOrEqualTo(120));
      expect(find.byType(Switch), findsNothing);
      expect(find.byType(DropdownButton), findsNothing);
    });

    testWidgets('words only: shape and font are preselected, send waits for words, then makes a sticker with its words', (tester) async {
      await open(tester);
      await tester.tap(find.byKey(const ValueKey('sticker-create-words')));
      await tester.pumpAndSettle();

      expect(tester.widget<ChoiceChip>(find.byKey(const ValueKey('sticker-font-0'), skipOffstage: false)).selected, isTrue);
      expect(find.byKey(const ValueKey('sticker-shape-0'), skipOffstage: false), findsOneWidget);
      expect(find.byKey(const ValueKey('sticker-preview'), skipOffstage: false), findsOneWidget);
      // Two plain placeholder shapes until the server lists its own.
      expect(find.byKey(const ValueKey('sticker-shape-1'), skipOffstage: false), findsOneWidget);
      expect(find.byKey(const ValueKey('sticker-shape-2'), skipOffstage: false), findsNothing);

      FilledButton send() => tester.widget<FilledButton>(find.byKey(const ValueKey('sticker-send'), skipOffstage: false));
      expect(send().onPressed, isNull, reason: 'nothing typed yet');

      await tester.enterText(find.byKey(const ValueKey('sticker-words-text'), skipOffstage: false), '  جَوِّد  ');
      await tester.pump();
      await tester.ensureVisible(find.byKey(const ValueKey('sticker-font-3'), skipOffstage: false));
      await tester.tap(find.byKey(const ValueKey('sticker-font-3'), skipOffstage: false));
      await tester.pump();
      expect(send().onPressed, isNotNull);

      await tester.ensureVisible(find.byKey(const ValueKey('sticker-send'), skipOffstage: false));
      await tester.tap(find.byKey(const ValueKey('sticker-send'), skipOffstage: false));
      await settleReal(tester);

      expect(created, isNotNull);
      expect(created!.words, 'جَوِّد');
      expect(created!.webp.mimeType, 'image/webp');
      expect(created!.webp.byteSize, 900);
    });

    testWidgets('words are limited to 120 characters', (tester) async {
      await open(tester);
      await tester.tap(find.byKey(const ValueKey('sticker-create-words')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('sticker-words-text'), skipOffstage: false), 'ا' * 200);
      await tester.pump();
      final field = tester.widget<TextField>(find.byKey(const ValueKey('sticker-words-text'), skipOffstage: false));
      expect(field.controller!.text.length, 120);
    });

    testWidgets('photo: gallery -> background removed on the phone -> optional text -> send', (tester) async {
      picker.photo = await tester.runAsync(() => makePng());
      remover.answer = await tester.runAsync(() => makePng(cutOut: true));
      await open(tester);

      await tester.tap(find.byKey(const ValueKey('sticker-create-photo')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('sticker-source-gallery')));
      await settleReal(tester);

      expect(remover.calls, 1);
      expect(find.byKey(const ValueKey('sticker-fallback-note'), skipOffstage: false), findsNothing);
      // No forced steps: send is available straight away, the text is optional.
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('sticker-send'), skipOffstage: false)).onPressed, isNotNull);

      await tester.ensureVisible(find.byKey(const ValueKey('sticker-send'), skipOffstage: false));
      await tester.tap(find.byKey(const ValueKey('sticker-send'), skipOffstage: false));
      await settleReal(tester);
      expect(created, isNotNull);
      expect(created!.words, '');
    });

    testWidgets('photo: when the background cannot be removed it says so plainly and still lets the person send', (tester) async {
      picker.photo = await tester.runAsync(() => makePng());
      remover.throws = true;
      await open(tester);
      await tester.tap(find.byKey(const ValueKey('sticker-create-photo')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('sticker-source-gallery')));
      await settleReal(tester);

      expect(find.byKey(const ValueKey('sticker-fallback-note'), skipOffstage: false), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('sticker-photo-text'), skipOffstage: false), 'مبروك');
      await tester.ensureVisible(find.byKey(const ValueKey('sticker-send'), skipOffstage: false));
      await tester.tap(find.byKey(const ValueKey('sticker-send'), skipOffstage: false));
      await settleReal(tester);
      expect(created!.words, 'مبروك');
    });

    testWidgets('a ready .webp / .png from the file picker keeps its transparency and skips removal', (tester) async {
      picker.file = await tester.runAsync(() => makePng(cutOut: true));
      remover.answer = await tester.runAsync(() => makePng(cutOut: true));
      await open(tester);
      await tester.tap(find.byKey(const ValueKey('sticker-create-file')));
      await settleReal(tester);
      expect(picker.fileCalls, 1);
      expect(remover.calls, 0);
      expect(find.byKey(const ValueKey('sticker-fallback-note'), skipOffstage: false), findsNothing);
      expect(find.byKey(const ValueKey('sticker-send'), skipOffstage: false), findsOneWidget);
    });

    testWidgets('a file that is not a .webp / .png is refused in Arabic, nothing else happens', (tester) async {
      picker.fileError = const MediaPickException(MediaPickFailure.typeNotAllowed);
      await open(tester);
      await tester.tap(find.byKey(const ValueKey('sticker-create-file')));
      await tester.pumpAndSettle();
      expect(find.text('اختر ملفًا بصيغة WebP أو PNG.'), findsOneWidget);
      expect(find.byKey(const ValueKey('sticker-send'), skipOffstage: false), findsNothing);
    });

    testWidgets('backing out of the picker is not an error', (tester) async {
      await open(tester);
      await tester.tap(find.byKey(const ValueKey('sticker-create-photo')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('sticker-source-gallery')));
      await tester.pumpAndSettle();
      expect(find.byType(SnackBar), findsNothing);
      expect(find.byKey(const ValueKey('sticker-create-photo')), findsOneWidget);
    });
  });
}

/// A plain shape for tests that do not go through the screens.
abstract final class StickerShapeInfoPlaceholder {
  static const rounded = StickerShapeInfo(
    id: 'p',
    nameAr: 'مستطيل',
    placeholder: PlaceholderShape.roundedRectangle,
    textArea: TextArea(x: 0.1, y: 0.25, w: 0.8, h: 0.5),
    textColor: 0xFF1B1B1B,
  );
}
