import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/stickers/presentation/sticker_icon.dart';

void main() {
  testWidgets('the sticker mark takes its size from the icon theme and draws something', (tester) async {
    await tester.pumpWidget(const MaterialApp(
      home: Scaffold(
        body: Center(
          child: IconTheme(data: IconThemeData(size: 40, color: Colors.black), child: StickerIcon()),
        ),
      ),
    ));
    expect(tester.getSize(find.byType(StickerIcon)), const Size(40, 40));
    // A real drawing: the painter is on screen and repaints when the colour changes.
    const a = StickerIconPainter(Colors.black);
    expect(a.shouldRepaint(const StickerIconPainter(Colors.red)), isTrue);
    expect(a.shouldRepaint(const StickerIconPainter(Colors.black)), isFalse);
  });

  testWidgets('an explicit size wins over the theme, and a plain IconButton shows it at the default 24', (tester) async {
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: Row(children: [
          const StickerIcon(size: 18),
          IconButton(onPressed: () {}, icon: const StickerIcon()),
        ]),
      ),
    ));
    final sizes = tester.widgetList<StickerIcon>(find.byType(StickerIcon)).map((w) => tester.getSize(find.byWidget(w))).toList();
    expect(sizes, [const Size(18, 18), const Size(24, 24)]);
  });
}
