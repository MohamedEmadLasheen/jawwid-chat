import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../application/sticker_providers.dart';

/// A small sticker preview, loaded lazily (only when its tile is built) and cached by sticker id.
class StickerImage extends ConsumerStatefulWidget {
  const StickerImage({super.key, required this.id, required this.url, this.fit = BoxFit.contain});

  final String id;
  final String url;
  final BoxFit fit;

  @override
  ConsumerState<StickerImage> createState() => _StickerImageState();
}

class _StickerImageState extends ConsumerState<StickerImage> {
  Uint8List? _bytes;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(StickerImage old) {
    super.didUpdateWidget(old);
    if (old.id != widget.id) {
      _bytes = null;
      _failed = false;
      _load();
    }
  }

  void _load() {
    final loader = ref.read(stickerImageLoaderProvider);
    final key = 'p-${widget.id}';
    final hit = loader.peek(key);
    if (hit != null) {
      _bytes = hit;
      return;
    }
    final id = widget.id;
    loader.load(key, widget.url).then((bytes) {
      if (!mounted || id != widget.id) return;
      setState(() {
        _bytes = bytes;
        _failed = bytes == null;
      });
    });
  }

  @override
  Widget build(BuildContext context) {
    final bytes = _bytes;
    if (bytes != null) {
      return Image.memory(
        bytes,
        fit: widget.fit,
        gaplessPlayback: true,
        errorBuilder: (_, _, _) => const Icon(Icons.broken_image_outlined),
      );
    }
    return _failed
        ? const Center(child: Icon(Icons.broken_image_outlined, size: 20))
        // Still loading: a small quiet spinner, never an empty square.
        : const Center(child: SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)));
  }
}
