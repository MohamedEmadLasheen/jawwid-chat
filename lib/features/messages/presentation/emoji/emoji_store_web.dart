import 'package:web/web.dart' as web;

import 'emoji_store.dart';

EmojiStore createEmojiStore() => KeyValueEmojiStore(
  (k) => web.window.localStorage.getItem(k),
  (k, v) => web.window.localStorage.setItem(k, v),
);
