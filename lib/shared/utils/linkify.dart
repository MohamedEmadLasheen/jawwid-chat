import 'package:url_launcher/url_launcher.dart';

/// Links in a message's text (owner, 2026-12-22): any http(s) address, or one that starts "www.", is a tappable
/// link for every viewer. Mirrors `apps/admin-web/src/features/chat/linkify.ts`. It only finds ranges: it never
/// changes a character, and only http/https ever becomes a link (no javascript:, tel:, data:).
class LinkRange {
  const LinkRange(this.start, this.end, this.href);

  /// UTF-16 offsets into the text, end exclusive.
  final int start;
  final int end;

  /// The address to open (always http or https).
  final String href;
}

final RegExp _urlAt = RegExp(r'(?:https?://|www\.)[^\s<>"' "'" r'`]+', caseSensitive: false);
final RegExp _scheme = RegExp(r'^(?:https?://|www\.)', caseSensitive: false);
final RegExp _httpScheme = RegExp(r'^https?://', caseSensitive: false);

/// Punctuation that ends a sentence, not an address (Latin and Arabic).
const String _trailing = '.,;:!?)]}»"\'،؛؟…';

int _count(String s, String ch) => ch.allMatches(s).length;

List<LinkRange> findLinks(String text) {
  if (text.isEmpty) return const [];
  final out = <LinkRange>[];
  for (final m in _urlAt.allMatches(text)) {
    var raw = m.group(0)!;
    // Trim sentence punctuation; a closing bracket stays only when it opened inside the address.
    while (raw.isNotEmpty && _trailing.contains(raw[raw.length - 1])) {
      final ch = raw[raw.length - 1];
      final open = ch == ')' ? '(' : ch == ']' ? '[' : ch == '}' ? '{' : null;
      if (open != null && _count(raw, open) >= _count(raw, ch)) break;
      raw = raw.substring(0, raw.length - 1);
    }
    final bare = raw.replaceFirst(_scheme, '');
    if (bare.length < 3 || !raw.replaceFirst(_httpScheme, '').contains('.')) continue;
    out.add(LinkRange(m.start, m.start + raw.length, _httpScheme.hasMatch(raw) ? raw : 'https://$raw'));
  }
  return out;
}

bool hasLink(String text) => findLinks(text).isNotEmpty;

/// Opens an address outside the app. Replaced in tests.
typedef LinkLauncher = Future<void> Function(Uri uri);

Future<void> _defaultLauncher(Uri uri) async {
  try {
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  } on Exception {
    // A device with no handler: nothing more to do than not crash.
  }
}

LinkLauncher linkLauncher = _defaultLauncher;
