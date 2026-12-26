/// PD-90 stickers: what `GET /stickers/home` and `GET /stickers/library/:id` return.
///
/// Parsed by hand and forgivingly: a row without an id or a picture link is dropped, never
/// shown half-made.
library;

import 'sticker_video.dart';

enum StickerVersion {
  boy,
  girl,
  both;

  static StickerVersion? parse(Object? raw) => switch (raw) {
        'boy' => StickerVersion.boy,
        'girl' => StickerVersion.girl,
        'both' => StickerVersion.both,
        _ => null,
      };
}

class Sticker {
  const Sticker({
    required this.id,
    required this.isLibrary,
    required this.thumbUrl,
    required this.url,
    this.group,
    this.version,
    this.text = '',
    this.width = 512,
    this.height = 512,
    this.favourite = false,
    this.soundMs,
    this.video,
  });

  final String id;

  /// A library sticker (`kind: 'library'`) as against one of the person's own (`'user'`).
  final bool isLibrary;

  /// Ties the boy / girl / both versions of one design together (`18`, `18-f`, `18-b`).
  final String? group;
  final StickerVersion? version;

  /// Its words. Never shown under the picture: the picture already carries them.
  final String text;

  final String thumbUrl;
  final String url;
  final int width;
  final int height;
  final bool favourite;

  /// PD-90 4/4: the length of the sound that goes with this sticker (a sticker the person made with
  /// a recording), or null. The library is silent. Only a small mark in the panel; it plays in the
  /// chat, when tapped.
  final int? soundMs;

  /// PD-90 PR 5: the clip of a video sticker (`video` in the lists), or null for a still one. The
  /// picture ([thumbUrl], [url]) is then its poster.
  final StickerVideo? video;

  bool get hasSound => soundMs != null;

  bool get isVideo => video != null;

  Sticker copyWith({bool? favourite}) => Sticker(
        id: id,
        isLibrary: isLibrary,
        thumbUrl: thumbUrl,
        url: url,
        group: group,
        version: version,
        text: text,
        width: width,
        height: height,
        favourite: favourite ?? this.favourite,
        soundMs: soundMs,
        video: video,
      );

  static Sticker? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    final url = raw['url'];
    final thumb = raw['thumbUrl'];
    if (id is! String || id.isEmpty) return null;
    final full = url is String && url.isNotEmpty ? url : null;
    final small = thumb is String && thumb.isNotEmpty ? thumb : null;
    if (full == null && small == null) return null;
    return Sticker(
      id: id,
      isLibrary: raw['kind'] != 'user',
      group: raw['group'] is String && (raw['group'] as String).isNotEmpty ? raw['group'] as String : null,
      version: StickerVersion.parse(raw['version']),
      text: raw['text'] is String ? raw['text'] as String : '',
      thumbUrl: small ?? full!,
      url: full ?? small!,
      width: (raw['width'] as num?)?.toInt() ?? 512,
      height: (raw['height'] as num?)?.toInt() ?? 512,
      favourite: raw['favourite'] == true,
      soundMs: _soundMs(raw['sound']),
      video: StickerVideo.tryParse(raw['video']),
    );
  }

  /// `sound: {durationMs}` or null. A malformed value is "no sound", never an error.
  static int? _soundMs(Object? raw) {
    if (raw is! Map) return null;
    final ms = raw['durationMs'];
    return ms is num && ms > 0 ? ms.toInt() : null;
  }

  static List<Sticker> parseList(Object? raw) => [
        for (final row in (raw is List ? raw : const []))
          ?tryParse(row),
      ];

  @override
  bool operator ==(Object other) => other is Sticker && other.id == id && other.favourite == favourite;

  @override
  int get hashCode => Object.hash(id, favourite);
}

class StickerSectionInfo {
  const StickerSectionInfo({required this.id, required this.nameAr, this.count = 0});

  final String id;
  final String nameAr;
  final int count;
}

/// A ready shape for a words-only sticker. [textArea] is in fractions of the picture.
class StickerShapeInfo {
  const StickerShapeInfo({
    required this.id,
    required this.nameAr,
    required this.textArea,
    required this.textColor,
    this.url,
    this.placeholder,
  });

  final String id;
  final String nameAr;

  /// The artwork (server). Null for the two plain placeholders drawn in code.
  final String? url;

  /// Which plain shape to draw when there is no [url].
  final PlaceholderShape? placeholder;

  final TextArea textArea;

  /// ARGB.
  final int textColor;

  static StickerShapeInfo? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    final url = raw['url'];
    final area = raw['textArea'];
    if (id is! String || id.isEmpty || url is! String || url.isEmpty || area is! Map) return null;
    final x = (area['x'] as num?)?.toDouble();
    final y = (area['y'] as num?)?.toDouble();
    final w = (area['w'] as num?)?.toDouble();
    final h = (area['h'] as num?)?.toDouble();
    if (x == null || y == null || w == null || h == null || w <= 0 || h <= 0) return null;
    return StickerShapeInfo(
      id: id,
      nameAr: raw['nameAr'] is String ? raw['nameAr'] as String : '',
      url: url,
      textArea: TextArea(x: x, y: y, w: w, h: h),
      textColor: parseHexColor(raw['textColor']) ?? 0xFF1B1B1B,
    );
  }
}

enum PlaceholderShape { roundedRectangle, cloud }

/// Where the words go, as fractions (0..1) of the 512x512 picture.
class TextArea {
  const TextArea({required this.x, required this.y, required this.w, required this.h});

  final double x;
  final double y;
  final double w;
  final double h;
}

/// `#RRGGBB` / `#AARRGGBB` to an ARGB int; null when it is not one.
int? parseHexColor(Object? raw) {
  if (raw is! String) return null;
  var s = raw.trim();
  if (s.startsWith('#')) s = s.substring(1);
  if (s.length == 6) s = 'FF$s';
  if (s.length != 8) return null;
  return int.tryParse(s, radix: 16);
}

/// The two plain shapes used until the server lists its own.
const kPlaceholderShapes = <StickerShapeInfo>[
  StickerShapeInfo(
    id: 'placeholder-rounded',
    nameAr: 'مستطيل',
    placeholder: PlaceholderShape.roundedRectangle,
    textArea: TextArea(x: 0.1, y: 0.25, w: 0.8, h: 0.5),
    textColor: 0xFF1B1B1B,
  ),
  StickerShapeInfo(
    id: 'placeholder-cloud',
    nameAr: 'سحابة',
    placeholder: PlaceholderShape.cloud,
    textArea: TextArea(x: 0.14, y: 0.3, w: 0.72, h: 0.4),
    textColor: 0xFF1B1B1B,
  ),
];

class StickerHome {
  const StickerHome({
    required this.enabled,
    this.favourites = const [],
    this.mostUsed = const [],
    this.mine = const [],
    this.sections = const [],
    this.shapes = const [],
  });

  static const disabled = StickerHome(enabled: false);

  final bool enabled;
  final List<Sticker> favourites;
  final List<Sticker> mostUsed;
  final List<Sticker> mine;
  final List<StickerSectionInfo> sections;
  final List<StickerShapeInfo> shapes;

  /// The shapes the create screen offers: the server's, or the two plain ones until it has any.
  List<StickerShapeInfo> get shapesOrPlaceholders => shapes.isEmpty ? kPlaceholderShapes : shapes;

  static StickerHome parse(Object? raw) {
    if (raw is! Map || raw['enabled'] != true) return disabled;
    return StickerHome(
      enabled: true,
      favourites: Sticker.parseList(raw['favourites']),
      mostUsed: Sticker.parseList(raw['mostUsed']),
      mine: Sticker.parseList(raw['mine']),
      sections: [
        for (final s in (raw['sections'] is List ? raw['sections'] as List : const []))
          if (s is Map && s['id'] is String && (s['id'] as String).isNotEmpty)
            StickerSectionInfo(
              id: s['id'] as String,
              nameAr: s['nameAr'] is String ? s['nameAr'] as String : '',
              count: (s['count'] as num?)?.toInt() ?? 0,
            ),
      ],
      shapes: [
        for (final s in (raw['shapes'] is List ? raw['shapes'] as List : const []))
          ?StickerShapeInfo.tryParse(s),
      ],
    );
  }
}

/// One tab of the picker panel.
sealed class PickerTab {
  const PickerTab();
}

class FavouritesTab extends PickerTab {
  const FavouritesTab();
}

class MostUsedTab extends PickerTab {
  const MostUsedTab();
}

class MineTab extends PickerTab {
  const MineTab();
}

class LibraryTab extends PickerTab {
  const LibraryTab(this.section);
  final StickerSectionInfo section;
}

/// The picker's tabs in the owner's order: Favourites, Most used, My stickers, then the library
/// sections as the server ordered them.
List<PickerTab> pickerTabs(StickerHome home) => [
      const FavouritesTab(),
      const MostUsedTab(),
      const MineTab(),
      for (final s in home.sections) LibraryTab(s),
    ];

/// Which tab the panel opens on: the first of Favourites, Most used and My stickers that has
/// something in it (the panel opens on the person's own stickers). A NEW account, with all three
/// empty, opens on the first library section.
int initialPickerTab(StickerHome home) {
  if (home.favourites.isNotEmpty) return 0;
  if (home.mostUsed.isNotEmpty) return 1;
  if (home.mine.isNotEmpty) return 2;
  return home.sections.isEmpty ? 0 : 3;
}

/// Boy and girl versions of one design, side by side: the stickers of a section grouped by
/// `group`, the boy version first, then the girl, then the rest. Stickers without a group stand
/// alone. The server's order between groups is kept.
List<List<Sticker>> groupVersions(List<Sticker> stickers) {
  final order = <String>[];
  final byGroup = <String, List<Sticker>>{};
  for (final s in stickers) {
    final key = s.group ?? '\u0000${s.id}';
    if (!byGroup.containsKey(key)) order.add(key);
    byGroup.putIfAbsent(key, () => []).add(s);
  }
  int rank(Sticker s) => switch (s.version) {
        StickerVersion.boy => 0,
        StickerVersion.girl => 1,
        _ => 2,
      };
  return [
    for (final key in order)
      (byGroup[key]!.toList()..sort((a, b) => rank(a).compareTo(rank(b)))),
  ];
}
