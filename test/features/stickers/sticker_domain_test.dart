import 'dart:typed_data';
import 'dart:ui' show Size;

import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_source_picker.dart' show looksLikePngOrWebp;
import 'package:jawwid_chat/features/stickers/domain/sticker.dart';
import 'package:jawwid_chat/features/stickers/domain/sticker_export_policy.dart';
import 'package:jawwid_chat/features/stickers/domain/sticker_fit.dart';
import 'package:jawwid_chat/features/stickers/domain/sticker_layout.dart';

Sticker s(String id, {String? group, StickerVersion? version, bool library = true}) => Sticker(
      id: id,
      isLibrary: library,
      thumbUrl: 'https://x.invalid/t/$id',
      url: 'https://x.invalid/f/$id',
      group: group,
      version: version,
    );

/// A stand-in text engine: every character is [fontSize] * 0.5 wide, lines are fontSize * 1.3 high,
/// words wrap at spaces, and a word wider than the box overflows the width (as a real engine's
/// widest-word measure does).
Size fakeMeasure(String text, double fontSize, double maxWidth) {
  final charW = fontSize * 0.5;
  final words = text.split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
  var lines = 1;
  var lineW = 0.0;
  var widest = 0.0;
  for (final w in words) {
    final ww = w.runes.length * charW;
    if (ww > widest) widest = ww;
    final add = lineW == 0 ? ww : lineW + charW + ww;
    if (add <= maxWidth || lineW == 0) {
      lineW = add;
    } else {
      lines++;
      lineW = ww;
    }
  }
  return Size(widest, lines * fontSize * 1.3);
}

void main() {
  group('fitText', () {
    const area = Size(400, 200);

    test('a short phrase gets a big size, a long one a smaller one, both fit', () {
      final short = fitText(text: 'جَوِّد', area: area, measure: fakeMeasure);
      final long = fitText(
        text: 'بسم الله الرحمن الرحيم ' * 4,
        area: area,
        measure: fakeMeasure,
      );
      expect(short.fits, isTrue);
      expect(long.fits, isTrue);
      expect(short.fontSize, greaterThan(long.fontSize));
      for (final f in [short, long]) {
        final m = fakeMeasure('x', f.fontSize, area.width);
        expect(m.height, lessThanOrEqualTo(area.height));
      }
    });

    test('the chosen size is the largest that fits (one more point would overflow)', () {
      const text = 'السلام عليكم ورحمة الله وبركاته';
      final f = fitText(text: text, area: area, measure: fakeMeasure);
      final at = fakeMeasure(text, f.fontSize, area.width);
      expect(at.height <= area.height && at.width <= area.width, isTrue);
      if (f.fontSize < 96) {
        final bigger = fakeMeasure(text, f.fontSize + 1, area.width);
        expect(bigger.height > area.height || bigger.width > area.width, isTrue);
      }
    });

    test('a single long word narrower than the box is never broken mid-word', () {
      // 40 characters in one word: the engine would break it; fitText must pick a size where it fits whole.
      final f = fitText(text: 'ا' * 40, area: area, measure: fakeMeasure);
      expect(f.fits, isTrue);
      expect(fakeMeasure('ا' * 40, f.fontSize, area.width).width, lessThanOrEqualTo(area.width));
    });

    test('never cut: when even the smallest size overflows, the block is scaled down instead', () {
      const tiny = Size(60, 20);
      final f = fitText(text: 'كلمة طويلة جدا ' * 30, area: tiny, measure: fakeMeasure);
      expect(f.fits, isFalse);
      expect(f.fontSize, 12);
      expect(f.scale, lessThan(1));
      final m = fakeMeasure('كلمة طويلة جدا ' * 30, f.fontSize, tiny.width);
      expect(m.height * f.scale, lessThanOrEqualTo(tiny.height + 0.5));
      expect(m.width * f.scale, lessThanOrEqualTo(tiny.width + 0.5));
    });

    test('120 characters (the limit) fit the plain shapes at a readable size', () {
      final text = List.filled(24, 'كلمات').join(' '); // ~143 chars; above the 120 cap on purpose
      for (final shape in kPlaceholderShapes) {
        final size = Size(shape.textArea.w * 512, shape.textArea.h * 512);
        final f = fitText(text: text.substring(0, 120), area: size, measure: fakeMeasure);
        expect(f.fits, isTrue, reason: shape.id);
        expect(f.fontSize, greaterThanOrEqualTo(12));
      }
    });

    test('empty words ask for nothing', () {
      expect(fitText(text: '   ', area: area, measure: fakeMeasure).fits, isTrue);
    });
  });

  group('outlineColorFor', () {
    test('dark words get a light outline and light words a dark one', () {
      expect(outlineColorFor(0xFF1B1B1B), 0xFFFFFFFF);
      expect(outlineColorFor(0xFFFFFFFF), 0xFF1B1B1B);
    });
  });

  group('encodeWithinLimit (the export size stepping)', () {
    Uint8List bytes(int n) => Uint8List(n)..fillRange(0, n, 1);

    test('stops at the first step that fits and does not try the rest', () async {
      final tried = <(int, double)>[];
      final out = await encodeWithinLimit((q, scale) async {
        tried.add((q, scale));
        return bytes(q * 1500); // 90 -> 135000, 80 -> 120000, 70 -> 105000, 60 -> 90000
      });
      expect(out!.length, 90000);
      expect(tried.map((t) => t.$1), [90, 80, 70, 60]);
      expect(tried.every((t) => t.$2 == 1), isTrue, reason: 'quality is lowered before the artwork shrinks');
    });

    test('then shrinks the artwork when quality alone is not enough', () async {
      final tried = <(int, double)>[];
      final out = await encodeWithinLimit((q, scale) async {
        tried.add((q, scale));
        return bytes(scale == 1 ? 200000 : 80000);
      });
      expect(out, isNotNull);
      expect(tried.last.$2, lessThan(1));
    });

    test('null when nothing fits, never an oversize file', () async {
      final out = await encodeWithinLimit((q, scale) async => bytes(kStickerMaxBytes + 1));
      expect(out, isNull);
    });

    test('exactly the limit is accepted; an encoder that returns nothing is skipped', () async {
      var n = 0;
      final out = await encodeWithinLimit((q, scale) async => ++n < 3 ? null : bytes(kStickerMaxBytes));
      expect(out!.length, kStickerMaxBytes);
    });

    test('the limit is the server\'s 100 KB at 512 x 512', () {
      expect(kStickerMaxBytes, 100 * 1024);
      expect(kStickerEdge, 512);
      expect(kStickerMaxText, 120);
    });
  });

  group('picker order and the first tab', () {
    const sections = [StickerSectionInfo(id: 'a', nameAr: 'أ'), StickerSectionInfo(id: 'b', nameAr: 'ب')];

    test('tabs: favourites, most used, my stickers, then the library as the server ordered it', () {
      final tabs = pickerTabs(const StickerHome(enabled: true, sections: sections));
      expect(tabs[0], isA<FavouritesTab>());
      expect(tabs[1], isA<MostUsedTab>());
      expect(tabs[2], isA<MineTab>());
      expect((tabs[3] as LibraryTab).section.id, 'a');
      expect((tabs[4] as LibraryTab).section.id, 'b');
      expect(tabs, hasLength(5));
    });

    test('a NEW account (all three empty) opens on the first library section', () {
      expect(initialPickerTab(const StickerHome(enabled: true, sections: sections)), 3);
    });

    test('an account with stickers opens on the first of its own lists that has any', () {
      expect(initialPickerTab(StickerHome(enabled: true, sections: sections, favourites: [s('1')])), 0);
      expect(initialPickerTab(StickerHome(enabled: true, sections: sections, mostUsed: [s('1')])), 1);
      expect(initialPickerTab(StickerHome(enabled: true, sections: sections, mine: [s('1')])), 2);
    });

    test('a new account with no library yet stays on the first tab (no crash)', () {
      expect(initialPickerTab(const StickerHome(enabled: true)), 0);
    });
  });

  group('boy and girl side by side', () {
    test('versions of one group are adjacent, boy before girl, whatever the server order', () {
      final groups = groupVersions([
        s('18-f', group: '18', version: StickerVersion.girl),
        s('7', group: '7', version: StickerVersion.both),
        s('18', group: '18', version: StickerVersion.boy),
      ]);
      expect(groups.map((g) => g.map((x) => x.id).toList()), [
        ['18', '18-f'],
        ['7'],
      ]);
    });

    test('a design is never split across two rows', () {
      final list = [
        for (var g = 0; g < 5; g++) ...[
          s('$g', group: '$g', version: StickerVersion.boy),
          s('$g-f', group: '$g', version: StickerVersion.girl),
        ],
      ];
      final rows = packRows(list);
      expect(rows.length, 3);
      for (final row in rows) {
        expect(row.fold<int>(0, (a, d) => a + d.length), lessThanOrEqualTo(4));
        for (final design in row) {
          expect(design.map((x) => x.group).toSet().length, 1);
        }
      }
      expect(rows.expand((r) => r).expand((d) => d).length, 10);
    });
  });

  group('parsing the server', () {
    test('home parses lists, sections and shapes; unusable rows are dropped', () {
      final home = StickerHome.parse({
        'enabled': true,
        'favourites': [
          {'id': 'f1', 'kind': 'library', 'thumbUrl': 'https://x/t', 'url': 'https://x/u', 'favourite': true},
          {'kind': 'library', 'url': 'https://x/u'},
          'junk',
        ],
        'mostUsed': [],
        'mine': [
          {'id': 'u1', 'kind': 'user', 'url': 'https://x/u', 'thumbUrl': '', 'text': 'أهلاً'},
        ],
        'sections': [
          {'id': 's1', 'slug': 'a', 'nameAr': 'أذكار', 'count': 3},
          {'nameAr': 'no id'},
        ],
        'shapes': [
          {
            'id': 'sh1',
            'key': 'k',
            'nameAr': 'شكل',
            'url': 'https://x/s',
            'textArea': {'x': 0.1, 'y': 0.2, 'w': 0.8, 'h': 0.4},
            'textColor': '#112233',
          },
          {'id': 'bad', 'url': 'https://x/s', 'textArea': {'x': 0, 'y': 0, 'w': 0, 'h': 1}},
        ],
      });
      expect(home.enabled, isTrue);
      expect(home.favourites.single.id, 'f1');
      expect(home.favourites.single.favourite, isTrue);
      expect(home.mine.single.isLibrary, isFalse);
      expect(home.mine.single.thumbUrl, 'https://x/u'); // no thumbnail: the picture itself
      expect(home.sections.single.nameAr, 'أذكار');
      expect(home.shapes.single.textColor, 0xFF112233);
    });

    test('enabled:false (or anything unreadable) is a disabled home', () {
      expect(StickerHome.parse({'enabled': false}).enabled, isFalse);
      expect(StickerHome.parse(null).enabled, isFalse);
      expect(StickerHome.parse('x').enabled, isFalse);
    });

    test('no server shapes yet: two plain placeholders', () {
      final home = StickerHome.parse({'enabled': true, 'shapes': []});
      expect(home.shapesOrPlaceholders, hasLength(2));
      expect(home.shapesOrPlaceholders.every((x) => x.url == null), isTrue);
    });
  });

  group('file sniffing (a ready .webp / .png from the file picker)', () {
    test('PNG and WebP are recognised by their bytes, anything else is not', () {
      final png = Uint8List.fromList([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0]);
      final webp = Uint8List.fromList([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
      final jpg = Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0]);
      expect(looksLikePngOrWebp(png), isTrue);
      expect(looksLikePngOrWebp(webp), isTrue);
      expect(looksLikePngOrWebp(jpg), isFalse);
      expect(looksLikePngOrWebp(Uint8List(3)), isFalse);
    });
  });
}
