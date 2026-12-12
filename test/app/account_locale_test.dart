import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';

/// Owner, 2026-12-12: without a choice in Settings the app speaks the ACCOUNT's language (the one the server writes
/// pushes and call cards in), then the phone's.
void main() {
  test('the account language is used when the app ships it', () {
    expect(JawwidApp.accountLocale('ar'), const Locale('ar'));
    expect(JawwidApp.accountLocale('en'), const Locale('en'));
  });

  test('anything else follows the phone', () {
    expect(JawwidApp.accountLocale(null), isNull);
    expect(JawwidApp.accountLocale(''), isNull);
    expect(JawwidApp.accountLocale('fr'), isNull);
  });
}
