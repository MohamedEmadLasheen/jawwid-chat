import 'package:flutter/painting.dart';

/// The browser keeps its own HTTP cache.
ImageProvider cachedNetworkImage(String url) => NetworkImage(url);

Future<void> clearCachedImages() async {}
