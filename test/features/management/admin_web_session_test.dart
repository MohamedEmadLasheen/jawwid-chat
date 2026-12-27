import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/management/application/admin_web_session.dart';

void main() {
  test('the web sign-out script reads the web\'s own token, targets the given API and carries no secret', () {
    final js = adminWebLogoutScript('https://api.example.com/api/v1/');
    expect(js, contains('"https://api.example.com/api/v1"'));
    expect(js, contains(adminWebTabKey));
    expect(js, contains(adminWebDeviceKey));
    expect(js, contains("credentials: 'omit'"));
    expect(js, contains('AppDone.postMessage'));
  });

  test('an API address cannot break out of the script string', () {
    final js = adminWebLogoutScript('https://x.test/";alert(1);//');
    expect(js, contains(r'\";alert(1)')); // the quote is escaped inside the string literal
  });
}
