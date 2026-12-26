import 'dart:convert';
import 'dart:js_interop';

import 'package:web/web.dart' as web;

import 'emoji_data.dart';

/// `/teacher/emoji/emoji-data.json`, whatever route is open (like the bundled font): not `/teacher/chat/x/emoji/...`.
Future<List<EmojiRow>> fetchEmojiRows() async {
  final url = Uri.parse(web.document.baseURI)
      .resolve('emoji/emoji-data.json')
      .toString();
  final response = await web.window.fetch(url.toJS).toDart;
  if (!response.ok) throw StateError('emoji data ${response.status}');
  final text = (await response.text().toDart).toDart;
  return parseEmojiRows(jsonDecode(text) as List<dynamic>);
}
