import 'sticker.dart';

/// A library section laid out in rows of [slotsPerRow] cells, boy and girl versions of one design
/// side by side. Each inner list is one design's versions; a row holds as many whole designs as
/// fit, so a design is never split across two rows.
List<List<List<Sticker>>> packRows(List<Sticker> stickers, {int slotsPerRow = 4}) {
  final rows = <List<List<Sticker>>>[];
  var row = <List<Sticker>>[];
  var used = 0;
  for (final design in groupVersions(stickers)) {
    // A design wider than a row is cut at the row's width (never seen with boy / girl / both).
    final parts = <List<Sticker>>[];
    for (var i = 0; i < design.length; i += slotsPerRow) {
      parts.add(design.sublist(i, i + slotsPerRow > design.length ? design.length : i + slotsPerRow));
    }
    for (final part in parts) {
      if (used > 0 && used + part.length > slotsPerRow) {
        rows.add(row);
        row = [];
        used = 0;
      }
      row.add(part);
      used += part.length;
    }
  }
  if (row.isNotEmpty) rows.add(row);
  return rows;
}
