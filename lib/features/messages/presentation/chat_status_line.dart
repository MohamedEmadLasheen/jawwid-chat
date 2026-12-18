import 'package:intl/intl.dart';

import '../../../core/realtime/chat_signal.dart';
import '../../../l10n/app_localizations.dart';
import '../../presence/data/presence_repository.dart';
import '../application/chat_activity.dart';

/// "typing…" / "Omar is typing…" / "recording audio…": what the chat header and the chat list
/// row say while someone is typing or recording. [direct]: a chat of two says it without a name.
String activityLine(L10n l10n, ChatActivitySummary summary, {required bool direct}) {
  final names = summary.names;
  if (summary.activity == ChatActivity.recording) {
    if (direct) return l10n.chatRecordingDirect;
    return names.length == 1 ? l10n.chatRecordingOne(names.first) : l10n.chatRecordingMany(names.length);
  }
  if (direct) return l10n.chatTypingDirect;
  return switch (names.length) {
    1 => l10n.typingOne(names[0]),
    2 => l10n.typingTwo(names[0], names[1]),
    _ => l10n.typingMany(names.length),
  };
}

/// "online" / "last seen today at 9:41" / "last seen yesterday at 9:41" / "last seen 12/3/2026".
/// Null when the server says nothing (hidden last seen, or never seen): no line beats a wrong one.
String? presenceLine(L10n l10n, PresenceInfo? presence, {required String locale, required DateTime now}) {
  if (presence == null) return null;
  if (presence.online) return l10n.presenceOnline;
  final seen = presence.lastSeenAt;
  if (seen == null) return null;
  final time = DateFormat.jm(locale).format(seen).replaceAll('\u202F', ' ');
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(seen.year, seen.month, seen.day);
  final days = today.difference(day).inDays;
  if (days <= 0) return l10n.presenceLastSeenToday(time);
  if (days == 1) return l10n.presenceLastSeenYesterday(time);
  return l10n.presenceLastSeenOn(DateFormat.yMd(locale).format(seen));
}
