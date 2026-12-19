import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

/// A time of day as the reader's locale writes it -- its digits included.
///
/// In place of `MaterialLocalizations.formatTimeOfDay`, which writes Arabic times with
/// LATIN digits ("4:00 م") while every [DateFormat] in the app -- the chat timestamps, the
/// dates beside these very times -- writes them Arabic-Indic ("١٦:٢٦"). One screen showed
/// both. Built on [DateFormat] so a time reads like the date next to it.
///
/// ALWAYS the 12-hour clock with AM / PM ("٤:٠٠ م", "4:00 PM"), whatever the phone's own clock setting says (owner,
/// 2026-12-12: every time in the app is 12-hour). There is deliberately no 24-hour switch.
String formatClockTime(BuildContext context, TimeOfDay time) {
  final locale = Localizations.localeOf(context).toLanguageTag();
  final at = DateTime(2000, 1, 1, time.hour, time.minute);
  final text = DateFormat.jm(locale).format(at);
  // CLDR puts a narrow no-break space before "PM"; MaterialLocalizations (and so every
  // English time until now) wrote a plain one. Kept plain, so English reads exactly as
  // before and only the digits change, in the locales whose digits differ.
  return text.replaceAll('\u202F', ' ');
}

/// An hour of the day as a calendar's axis writes it: short and 12-hour ("1 PM", "١ م").
/// 24 is the next midnight. The Schedule reads on a 12-hour clock everywhere (owner,
/// 2026-10-28), its hour axis included.
String formatClockHour(BuildContext context, int hour) {
  final locale = Localizations.localeOf(context).toLanguageTag();
  return DateFormat.j(locale).format(DateTime(2000, 1, 1, hour % 24)).replaceAll(' ', ' ');
}

/// A wall-clock 'HH:MM' as the server sends a weekly time, written like [formatClockTime]
/// ("17:00" -> "5:00 PM"). Anything that is not one is shown as sent.
String formatWallClock(BuildContext context, String hhmm) {
  final m = RegExp(r'^(\d{1,2}):(\d{2})$').firstMatch(hhmm);
  if (m == null) return hhmm;
  return formatClockTime(context, TimeOfDay(hour: int.parse(m[1]!) % 24, minute: int.parse(m[2]!)));
}

/// The time picker, forced to the 12-hour dial with AM / PM like every time the app writes (a phone set to 24-hour would
/// otherwise open a 24-hour picker).
Future<TimeOfDay?> showTime12(
  BuildContext context, {
  required TimeOfDay initialTime,
  String? helpText,
}) => showTimePicker(
  context: context,
  initialTime: initialTime,
  helpText: helpText,
  builder: (context, child) => MediaQuery(
    data: MediaQuery.of(context).copyWith(alwaysUse24HourFormat: false),
    child: child ?? const SizedBox.shrink(),
  ),
);
