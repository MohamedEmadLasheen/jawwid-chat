import 'emoji_data.dart';
import 'emoji_source_stub.dart'
    if (dart.library.js_interop) 'emoji_source_web.dart'
    as impl;

/// Where the picker gets its emoji from. The browser fetches `emoji/emoji-data.json` from beside the page (the data is not
/// in the app bundle: the phone apps never show this picker, so they do not carry it).
typedef EmojiLoader = Future<List<EmojiRow>> Function();

List<EmojiRow>? _cached;

Future<List<EmojiRow>> loadEmojiRows() async =>
    _cached ??= await impl.fetchEmojiRows();
