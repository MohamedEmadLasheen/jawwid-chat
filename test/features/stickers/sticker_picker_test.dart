import 'dart:typed_data';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/stickers/application/sticker_providers.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_image_loader.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_repository.dart';
import 'package:jawwid_chat/features/stickers/domain/sticker.dart';
import 'package:jawwid_chat/features/stickers/presentation/sticker_picker_sheet.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

Sticker st(String id, {String? group, StickerVersion? version, bool library = true, bool fav = false}) => Sticker(
      id: id,
      isLibrary: library,
      thumbUrl: 'https://x.invalid/t/$id',
      url: 'https://x.invalid/f/$id',
      group: group,
      version: version,
      favourite: fav,
    );

const sectionA = StickerSectionInfo(id: 'secA', nameAr: 'أذكار', count: 2);
const sectionB = StickerSectionInfo(id: 'secB', nameAr: 'تهاني', count: 1);

void main() {
  late FakeStickerRepository repo;
  late List<String> fetched;
  StickerPickerResult? result;

  Future<void> open(WidgetTester tester, {Brightness brightness = Brightness.light}) async {
    result = null;
    fetched = [];
    await tester.pumpWidget(ProviderScope(
      overrides: [
        stickerRepositoryProvider.overrideWithValue(repo),
        stickerImageLoaderProvider.overrideWithValue(StickerImageLoader(
          fetch: (url) async {
            fetched.add(url);
            // A 1x1 transparent PNG.
            return Uint8List.fromList(const [
              0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1,
              8, 6, 0, 0, 0, 0x1F, 0x15, 0xC4, 0x89, 0, 0, 0, 0x0D, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0, 1, 0, 0, 5,
              0, 1, 0x0D, 0x0A, 0x2D, 0xB4, 0, 0, 0, 0, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
            ]);
          },
          folder: () async => null,
        )),
      ],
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
        home: Builder(
          builder: (context) => Scaffold(
            body: Center(
              child: ElevatedButton(
                key: const ValueKey('open'),
                onPressed: () async => result = await showStickerPicker(context),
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

  Finder chip(int i) => find.byKey(ValueKey('sticker-tab-chip-$i'));
  bool selected(WidgetTester tester, int i) => tester.widget<ChoiceChip>(chip(i)).selected;

  group('tab order and where the panel opens', () {
    testWidgets('Favourites, Most used, My stickers, then the library sections', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA, sectionB]);
      await open(tester);
      final labels = [
        for (var i = 0; i < 5; i++) tester.widget<Text>(find.descendant(of: chip(i), matching: find.byType(Text))).data,
      ];
      expect(labels, ['المفضلة', 'الأكثر استخدامًا', 'ستيكراتي', 'أذكار', 'تهاني']);
    });

    testWidgets('a NEW account opens on the first library section, and loads only that one', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA, sectionB], library: {
        'secA': [st('a1')],
        'secB': [st('b1')],
      });
      await open(tester);
      expect(selected(tester, 3), isTrue);
      expect(repo.sectionCalls, ['secA'], reason: 'sections load lazily, one tab at a time');
      expect(find.byKey(const ValueKey('sticker-tile-a1')), findsOneWidget);
    });

    testWidgets('a tile paints its picture: never an empty square (blank panel on phones, 2026-12-26)', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], library: {
        'secA': [st('a1'), st('a2')],
      });
      await open(tester);
      for (final id in ['a1', 'a2']) {
        expect(find.descendant(of: find.byKey(ValueKey('sticker-tile-$id')), matching: find.byType(Image)), findsOneWidget, reason: 'the picture of $id');
      }
      expect(fetched.length, 2);
    });

    testWidgets('an account with favourites opens on Favourites', (tester) async {
      repo = FakeStickerRepository(
        sections: const [sectionA],
        favourites: [st('f1', fav: true)],
        mine: [st('u1', library: false)],
        library: {'secA': [st('a1')]},
      );
      await open(tester);
      expect(selected(tester, 0), isTrue);
      expect(find.byKey(const ValueKey('sticker-tile-f1')), findsOneWidget);
      expect(repo.sectionCalls, isEmpty);
    });

    testWidgets('Most used: shown in the server order (most and latest used first)', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], mostUsed: [st('m1'), st('m2'), st('m3')]);
      await open(tester);
      expect(selected(tester, 1), isTrue);
      final xs = [for (final id in ['m1', 'm2', 'm3']) tester.getTopLeft(find.byKey(ValueKey('sticker-tile-$id'))).dx];
      // RTL: the first one is the right-most.
      expect(xs[0], greaterThan(xs[1]));
      expect(xs[1], greaterThan(xs[2]));
    });

    testWidgets('empty states are in Arabic', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], mine: [st('u1', library: false)]);
      await open(tester);
      await tester.ensureVisible(chip(0));
      await tester.tap(chip(0));
      await tester.pumpAndSettle();
      expect(find.text('اضغط مطولًا على أي ستيكر ثم اختر «أضف للمفضلة».'), findsOneWidget);
      await tester.ensureVisible(chip(1));
      await tester.tap(chip(1));
      await tester.pumpAndSettle();
      expect(find.text('الستيكرات التي ترسلها كثيرًا تظهر هنا.'), findsOneWidget);
    });

    testWidgets('dark theme opens the same panel', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], mine: [st('u1', library: false)]);
      await open(tester, brightness: Brightness.dark);
      expect(find.byKey(const ValueKey('sticker-tile-u1')), findsOneWidget);
    });
  });

  group('one tap sends', () {
    testWidgets('tapping a sticker closes the panel with that sticker', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], mine: [st('u1', library: false)]);
      await open(tester);
      await tester.tap(find.byKey(const ValueKey('sticker-tile-u1')));
      await tester.pumpAndSettle();
      expect(result, isA<StickerChosen>());
      expect((result! as StickerChosen).sticker.id, 'u1');
      expect(find.byType(StickerPickerPanel), findsNothing);
    });

    testWidgets('"اصنع ستيكر" asks to create', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA]);
      await open(tester);
      await tester.tap(find.byKey(const ValueKey('sticker-create-button')));
      await tester.pumpAndSettle();
      expect(result, isA<StickerCreateRequested>());
    });
  });

  group('favourites and My stickers', () {
    testWidgets('long press -> "أضف للمفضلة" favourites it; the same gesture then offers "إزالة من المفضلة"', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], library: {
        'secA': [st('a1')],
      });
      await open(tester);

      await tester.longPress(find.byKey(const ValueKey('sticker-tile-a1')));
      await tester.pumpAndSettle();
      expect(find.text('أضف للمفضلة'), findsOneWidget);
      expect(find.text('حذف من ستيكراتي'), findsNothing, reason: 'a library sticker is not in My stickers');
      await tester.tap(find.text('أضف للمفضلة'));
      await tester.pumpAndSettle();
      expect(repo.favouriteCalls, [('a1', true)]);

      // It is now in Favourites.
      await tester.ensureVisible(chip(0));
      await tester.tap(chip(0));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sticker-tile-a1')), findsOneWidget);

      await tester.longPress(find.byKey(const ValueKey('sticker-tile-a1')));
      await tester.pumpAndSettle();
      expect(find.text('إزالة من المفضلة'), findsOneWidget);
      await tester.tap(find.text('إزالة من المفضلة'));
      await tester.pumpAndSettle();
      expect(repo.favouriteCalls.last, ('a1', false));
      expect(find.byKey(const ValueKey('sticker-tile-a1')), findsNothing);
    });

    testWidgets('right click (the web) opens the same menu', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], library: {
        'secA': [st('a1')],
      });
      await open(tester);
      final at = tester.getCenter(find.byKey(const ValueKey('sticker-tile-a1')));
      final gesture = await tester.startGesture(at, kind: PointerDeviceKind.mouse, buttons: kSecondaryMouseButton);
      await gesture.up();
      await tester.pumpAndSettle();
      expect(find.text('أضف للمفضلة'), findsOneWidget);
    });

    testWidgets('My stickers: long press also offers "حذف من ستيكراتي", which removes it from the list', (tester) async {
      repo = FakeStickerRepository(
        sections: const [sectionA],
        mine: [st('u1', library: false), st('u2', library: false)],
      );
      await open(tester);
      expect(selected(tester, 2), isTrue);
      await tester.longPress(find.byKey(const ValueKey('sticker-tile-u1')));
      await tester.pumpAndSettle();
      expect(find.text('حذف من ستيكراتي'), findsOneWidget);
      await tester.tap(find.text('حذف من ستيكراتي'));
      await tester.pumpAndSettle();
      expect(repo.removed, ['u1']);
      expect(find.byKey(const ValueKey('sticker-tile-u1')), findsNothing);
      expect(find.byKey(const ValueKey('sticker-tile-u2')), findsOneWidget);
    });

    testWidgets('a refused favourite puts the list back and says so', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], library: {
        'secA': [st('a1')],
      });
      await open(tester);
      repo.failNext = StateError('no');
      await tester.longPress(find.byKey(const ValueKey('sticker-tile-a1')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('أضف للمفضلة'));
      await tester.pumpAndSettle();
      expect(find.text('تعذّر تنفيذ ذلك. حاول مرة أخرى.'), findsOneWidget);
      await tester.ensureVisible(chip(0));
      await tester.tap(chip(0));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sticker-tile-a1')), findsNothing);
    });
  });

  group('the library', () {
    testWidgets('boy and girl versions of one design sit side by side on one row', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], library: {
        'secA': [
          st('18-f', group: '18', version: StickerVersion.girl),
          st('18', group: '18', version: StickerVersion.boy),
          st('19', group: '19', version: StickerVersion.both),
        ],
      });
      await open(tester);
      final boy = tester.getTopLeft(find.byKey(const ValueKey('sticker-tile-18')));
      final girl = tester.getTopLeft(find.byKey(const ValueKey('sticker-tile-18-f')));
      expect(boy.dy, girl.dy);
      expect((boy.dx - girl.dx).abs(), lessThan(200));
      // Arabic, right to left: the boy version (first) is the right-most.
      expect(boy.dx, greaterThan(girl.dx));
    });

    testWidgets('600+ stickers: only the ones on screen are fetched (lazy), each once', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], library: {
        'secA': [for (var i = 0; i < 640; i++) st('s$i', group: 'g$i', version: StickerVersion.both)],
      });
      await open(tester);
      expect(fetched.length, lessThan(80));
      expect(fetched.toSet().length, fetched.length, reason: 'never fetched twice');
    });

    testWidgets('a failed section shows a retry, not a blank panel', (tester) async {
      repo = FakeStickerRepository(sections: const [sectionA], library: {
        'secA': [st('a1')],
      });
      repo.failNext = null;
      // The home loads; the section fails once.
      await tester.pumpWidget(const SizedBox());
      var calls = 0;
      final failing = _FailingSection(repo, () => calls++ == 0);
      repo = failing;
      await open(tester);
      expect(find.text('تعذّر تحميل الستيكرات.'), findsOneWidget);
      await tester.tap(find.text('حاول مرة أخرى'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sticker-tile-a1')), findsOneWidget);
    });
  });
}

class _FailingSection extends FakeStickerRepository {
  _FailingSection(FakeStickerRepository inner, this.shouldFail)
      : super(sections: inner.sections, library: inner.library);

  final bool Function() shouldFail;

  @override
  Future<List<Sticker>> section(String sectionId) async {
    if (shouldFail()) throw StateError('offline');
    return super.section(sectionId);
  }
}
