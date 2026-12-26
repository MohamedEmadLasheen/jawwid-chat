import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/messages/presentation/emoji/emoji_data.dart';
import 'package:jawwid_chat/features/messages/presentation/emoji/emoji_store.dart';

/// The code points a TrueType font maps (its cmap, format 12).
Set<int> _cmap(Uint8List f) {
  final d = ByteData.sublistView(f);
  var cmap = -1;
  for (var i = 0; i < d.getUint16(4); i++) {
    final at = 12 + 16 * i;
    if (String.fromCharCodes(f.sublist(at, at + 4)) == 'cmap') cmap = d.getUint32(at + 8);
  }
  final out = <int>{};
  for (var i = 0; i < d.getUint16(cmap + 2); i++) {
    final start = cmap + d.getUint32(cmap + 4 + 8 * i + 4);
    if (d.getUint16(start) != 12) continue;
    for (var g = 0; g < d.getUint32(start + 12); g++) {
      final at = start + 16 + 12 * g;
      for (var c = d.getUint32(at); c <= d.getUint32(at + 4); c++) {
        out.add(c);
      }
    }
  }
  return out;
}

List<EmojiRow> _rows() => parseEmojiRows(jsonDecode(File('web/emoji/emoji-data.json').readAsStringSync()) as List);

void main() {
  test('the portal carries the same emoji data as the Admin Web picker (Emoji 17), byte for byte', () {
    expect(
      File('web/emoji/emoji-data.json').readAsBytesSync(),
      File('apps/admin-web/public/emoji/emoji-data.json').readAsBytesSync(),
      reason: 'copy apps/admin-web/public/emoji/emoji-data.json to web/emoji/ after `npm run emoji:build`',
    );
  });

  test('the whole set loads: 1,914 emoji in the nine sections, with tones for people', () {
    final rows = _rows();
    expect(rows.length, 1914);
    expect({for (final r in rows) r.group}, kEmojiGroups.toSet());
    expect(rows.every((r) => r.annotation.isNotEmpty && r.emoji.isNotEmpty), isTrue);
    final wave = rows.firstWhere((r) => r.emoji == '👋');
    expect(wave.skins.map((s) => s.tone), [1, 2, 3, 4, 5]);
    expect(wave.skins.first.emoji, '👋🏻');
    expect(rows.any((r) => r.emoji == '🇪🇬'), isTrue, reason: 'flags');
  });

  test('the bundled font can draw every emoji of the set: none is an empty box in the browser', () {
    final mapped = _cmap(File('web/fonts/NotoColorEmoji.ttf').readAsBytesSync());
    final missing = <String>[];
    for (final r in _rows()) {
      for (final e in [r.emoji, ...r.skins.map((s) => s.emoji)]) {
        // A sequence is drawn from its parts: a joiner and the emoji-style mark have no glyph of their own.
        if (e.runes.any((c) => c != 0x200D && c != 0xFE0F && !mapped.contains(c))) missing.add(e);
      }
    }
    expect(missing, isEmpty, reason: 'update web/fonts/NotoColorEmoji.ttf (and its licence note) for the new emoji');
  });

  group('Arabic and English search', () {
    final index = EmojiIndex(_rows());
    List<String> find(String q) => [for (final r in index.search(q)) r.emoji];

    test('an Arabic name finds it, whichever way the letters are spelled', () {
      expect(find('قلب').take(10), contains('❤️'));
      expect(find('ابتسامة'), contains('😀'));
      expect(find('ابتسامه'), contains('😀'), reason: 'ة and ه are the same letter for search');
      expect(find('أسنان'), equals(find('اسنان')), reason: 'أ and ا too');
    });

    test('English works, every word must match, and nothing found gives an empty list', () {
      expect(find('heart'), contains('❤️'));
      expect(find('grinning face'), contains('😀'));
      expect(find('zzzzqq'), isEmpty);
      expect(find('   '), isEmpty);
    });

    test('a vowel mark or a tatweel does not stop a match', () {
      expect(foldQuery('قَلْب'), 'قلب');
      expect(foldQuery('قلــب'), 'قلب');
    });
  });

  group('inserting at the caret', () {
    test('goes where the caret is and moves the caret after it', () {
      final r = insertAtCaret('مرحبا بك', 5, 5, '😀');
      expect(r.text, 'مرحبا😀 بك');
      expect(r.caret, 5 + '😀'.length);
    });

    test('replaces a selection, keeps the rest', () {
      expect(insertAtCaret('abcdef', 2, 4, '👍').text, 'ab👍ef');
    });

    test('a field never touched (no caret, -1) takes it at the end; a backwards selection is read forwards', () {
      expect(insertAtCaret('hi', -1, -1, '😀').text, 'hi😀');
      expect(insertAtCaret('hi', 99, 99, '😀').text, 'hi😀');
      expect(insertAtCaret('abcdef', 4, 2, '👍').text, 'ab👍ef');
      expect(insertAtCaret('', 0, 0, '😀').caret, '😀'.length);
    });
  });

  group('what the picker remembers', () {
    test('recent: newest first, no duplicates, at most 32', () {
      final s = MemoryEmojiStore();
      s.pushRecent('😀');
      s.pushRecent('👍');
      expect(s.pushRecent('😀'), ['😀', '👍']);
      for (var i = 0; i < 40; i++) {
        s.pushRecent(String.fromCharCode(0x1F600 + i));
      }
      expect(s.loadRecent().length, kRecentMax);
    });

    test('a tone is kept per emoji, and 0 puts it back', () {
      final s = MemoryEmojiStore();
      expect(s.saveTone('👋', 3), {'👋': 3});
      expect(s.loadTones(), {'👋': 3});
      expect(s.saveTone('👋', 0), isEmpty);
    });

    test('a damaged or blocked store is read as empty, never a crash', () {
      final bad = KeyValueEmojiStore((_) => '{not json', (_, __) => throw StateError('blocked'));
      expect(bad.loadRecent(), isEmpty);
      expect(bad.loadTones(), isEmpty);
      expect(() => bad.pushRecent('😀'), returnsNormally);
    });
  });
}
