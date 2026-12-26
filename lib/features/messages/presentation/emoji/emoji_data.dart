/// The web emoji picker's data and search: the same set the Admin Web picker uses (Emoji 17, the newest one WhatsApp
/// ships), read from `web/emoji/emoji-data.json`, which is a copy of `apps/admin-web/public/emoji/emoji-data.json`
/// (a test keeps the two identical). Pure Dart: nothing here touches the browser.
library;

class EmojiSkin {
  const EmojiSkin({required this.emoji, required this.tone});

  final String emoji;

  /// 1..5 (light .. dark). A pair of people has a list of tones in the data; those are not offered as a choice.
  final int tone;
}

class EmojiRow {
  const EmojiRow({
    required this.annotation,
    required this.emoji,
    required this.group,
    required this.order,
    required this.shortcodes,
    required this.tags,
    this.skins = const [],
  });

  factory EmojiRow.fromJson(Map<String, dynamic> j) => EmojiRow(
    annotation: j['annotation'] as String,
    emoji: j['emoji'] as String,
    group: j['group'] as int,
    order: j['order'] as int,
    shortcodes: [
      for (final s in (j['shortcodes'] as List? ?? const [])) s as String,
    ],
    tags: [for (final s in (j['tags'] as List? ?? const [])) s as String],
    skins: [
      for (final s in (j['skins'] as List? ?? const []))
        if ((s as Map)['tone'] is int)
          EmojiSkin(emoji: s['emoji'] as String, tone: s['tone'] as int),
    ],
  );

  /// The name, in Arabic.
  final String annotation;
  final String emoji;

  /// 0 smileys, 1 people, 3 animals, 4 food, 5 travel, 6 activities, 7 objects, 8 symbols, 9 flags.
  final int group;
  final int order;
  final List<String> shortcodes;

  /// Arabic and English search words.
  final List<String> tags;
  final List<EmojiSkin> skins;
}

List<EmojiRow> parseEmojiRows(List<dynamic> json) => [
  for (final r in json) EmojiRow.fromJson(r as Map<String, dynamic>),
];

/// The sections, in picker order. (The data has no group 2: that was "components".)
const kEmojiGroups = <int>[0, 1, 3, 4, 5, 6, 7, 8, 9];

final _marks = RegExp('[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]');
final _splitter = RegExp(r'[\s_\-:]+');

/// Lower case, no vowel marks or tatweel, the Arabic letters people mix (أ إ آ ا, ة ه, ى ي) made one.
String foldQuery(String s) => s
    .toLowerCase()
    .replaceAll(_marks, '')
    .replaceAll(RegExp('[أإآٱ]'), 'ا')
    .replaceAll('ة', 'ه')
    .replaceAll('ى', 'ي')
    .replaceAll('ئ', 'ي')
    .replaceAll('ؤ', 'و')
    .trim();

List<String> _tokens(String s) =>
    foldQuery(s).split(_splitter).where((w) => w.isNotEmpty).toList();

class EmojiIndex {
  EmojiIndex(this.rows)
    : words = [
        for (final r in rows)
          {
            ..._tokens(r.annotation),
            for (final t in r.tags) ..._tokens(t),
            for (final c in r.shortcodes) ..._tokens(c),
          }.toList(),
      ];

  final List<EmojiRow> rows;
  final List<List<String>> words;

  /// Every word typed must start some word of the emoji (Arabic or English); whole-word and name matches first.
  List<EmojiRow> search(String query, {int limit = 160}) {
    final q = _tokens(query);
    if (q.isEmpty) return const [];
    final folded = foldQuery(query);
    final hits = <(EmojiRow, int)>[];
    for (var i = 0; i < rows.length; i++) {
      final w = words[i];
      var score = 0;
      var all = true;
      for (final t in q) {
        if (w.contains(t)) {
          score += 2;
        } else if (w.any((x) => x.startsWith(t))) {
          score += 1;
        } else {
          all = false;
          break;
        }
      }
      if (!all) continue;
      if (foldQuery(rows[i].annotation).startsWith(folded)) score += 3;
      hits.add((rows[i], score));
    }
    hits.sort(
      (a, b) => b.$2 != a.$2
          ? b.$2.compareTo(a.$2)
          : a.$1.order.compareTo(b.$1.order),
    );
    return [for (final h in hits.take(limit)) h.$1];
  }
}

/// Puts [emoji] where the caret is in [text] (replacing a selection) and says where the caret goes. A caret that is not
/// in the text (the field was never touched: offset -1) means the end.
({String text, int caret}) insertAtCaret(
  String text,
  int start,
  int end,
  String emoji,
) {
  var a = start < 0 ? text.length : start.clamp(0, text.length);
  var b = end < 0 ? text.length : end.clamp(0, text.length);
  if (b < a) {
    final t = a;
    a = b;
    b = t;
  }
  return (
    text: text.substring(0, a) + emoji + text.substring(b),
    caret: a + emoji.length,
  );
}
