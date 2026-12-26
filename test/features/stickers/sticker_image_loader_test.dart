import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_image_loader.dart';

/// The picker's pictures never appeared on a phone: the loader's own "done" bookkeeping returned the very future it was
/// completing, so every load waited on itself forever (no picture, no spinner, no error). A load must finish.
void main() {
  test('a load finishes with the fetched bytes (it does not wait on itself)', () async {
    final loader = StickerImageLoader(fetch: (_) async => Uint8List.fromList([1, 2, 3]), folder: () async => null);
    final bytes = await loader.load('p-a', 'https://x.invalid/a').timeout(const Duration(seconds: 2));
    expect(bytes, [1, 2, 3]);
  });

  test('two tiles asking for the same sticker share one fetch, and the second ask later is served from memory', () async {
    var calls = 0;
    final loader = StickerImageLoader(
      fetch: (_) async {
        calls++;
        return Uint8List.fromList([9]);
      },
      folder: () async => null,
    );
    final both = await Future.wait([loader.load('p-b', 'u'), loader.load('p-b', 'u')]).timeout(const Duration(seconds: 2));
    expect(both.map((b) => b?.length), [1, 1]);
    expect(await loader.load('p-b', 'u').timeout(const Duration(seconds: 2)), isNotNull);
    expect(calls, 1);
  });

  test('a failed fetch answers null (the tile shows its broken-picture mark) and a later ask tries again', () async {
    var fail = true;
    final loader = StickerImageLoader(
      fetch: (_) async {
        if (fail) throw StateError('offline');
        return Uint8List.fromList([7]);
      },
      folder: () async => null,
    );
    expect(await loader.load('p-c', 'u').timeout(const Duration(seconds: 2)), isNull);
    fail = false;
    expect(await loader.load('p-c', 'u').timeout(const Duration(seconds: 2)), [7]);
  });
}
