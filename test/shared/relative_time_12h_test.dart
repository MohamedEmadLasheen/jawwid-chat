import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:jawwid_chat/shared/utils/relative_time.dart';

/// Owner, 2026-12-12: every time in the app is 12-hour with AM / PM, the chat stamps included.
void main() {
  setUpAll(() async => initializeDateFormatting());

  final at = DateTime(2026, 12, 12, 16, 5);

  test('a chat bubble stamp is 12-hour', () {
    expect(RelativeTime.forBubble(at, locale: 'en'), '4:05 PM');
    expect(RelativeTime.forBubble(DateTime(2026, 12, 12, 0, 30), locale: 'en'), '12:30 AM');
    expect(RelativeTime.forBubble(at, locale: 'ar'), isNot(contains('16')));
    expect(RelativeTime.forBubble(at, locale: 'ar'), contains('م'));
  });

  test('a chat-list row from today is 12-hour', () {
    expect(
      RelativeTime.forListRow(at, at, locale: 'en', todayLabel: 'Today', yesterdayLabel: 'Yesterday'),
      '4:05 PM',
    );
  });
}
