import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/stickers/domain/webp_bytes.dart';

Uint8List _bytes(List<int> head) => Uint8List.fromList([...head, ...List.filled(20, 0)]);

void main() {
  // PD-90: Safari/WebKit answers a PNG when a canvas is asked for WebP. That must be told apart from real WebP,
  // because a sticker is uploaded as image/webp and the server refuses anything else.
  test('a real WebP header is recognised', () {
    final webp = _bytes([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
    expect(looksLikeWebp(webp), isTrue);
  });

  test('a PNG (what WebKit returns) is not WebP', () {
    final png = _bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
    expect(looksLikeWebp(png), isFalse);
  });

  test('RIFF that is not WebP (a WAV), and short or empty input, are not WebP', () {
    final wav = _bytes([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]);
    expect(looksLikeWebp(wav), isFalse);
    expect(looksLikeWebp(Uint8List.fromList([0x52, 0x49, 0x46, 0x46])), isFalse);
    expect(looksLikeWebp(Uint8List(0)), isFalse);
  });
}
