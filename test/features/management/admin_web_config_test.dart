import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/management/application/admin_web_config.dart';

void main() {
  test('derives the admin host from the api host', () {
    final c = AdminWebConfig.resolve(
      apiBaseUrl: 'https://api.example.com/api/v1',
    )!;
    expect(c.origin.toString(), 'https://admin.example.com');
    expect(
      c.page('/schedule').toString(),
      'https://admin.example.com/schedule?embedded=1',
    );
  });

  test('an explicit address wins and is cut to its origin', () {
    final c = AdminWebConfig.resolve(
      explicit: 'https://console.example.com/some/path?x=1',
      apiBaseUrl: 'https://api.example.com/api/v1',
    )!;
    expect(c.origin.toString(), 'https://console.example.com');
  });

  test('no guess: an unrecognised api host and no define means no address', () {
    expect(
      AdminWebConfig.resolve(apiBaseUrl: 'https://backend.example.com/api/v1'),
      isNull,
    );
    expect(AdminWebConfig.resolve(), isNull);
  });

  test('plain http is refused except for a local machine', () {
    expect(
      AdminWebConfig.resolve(explicit: 'http://admin.example.com'),
      isNull,
    );
    expect(
      AdminWebConfig.resolve(explicit: 'http://10.0.2.2:5173')!.origin.port,
      5173,
    );
  });

  test('owns: same origin only', () {
    final c = AdminWebConfig.resolve(explicit: 'https://admin.example.com')!;
    expect(c.owns(Uri.parse('https://admin.example.com/payroll')), isTrue);
    expect(c.owns(Uri.parse('https://admin.example.com.evil.test/')), isFalse);
    expect(c.owns(Uri.parse('http://admin.example.com/')), isFalse);
    expect(c.owns(Uri.parse('https://example.com/')), isFalse);
  });

  test('only listed areas resolve', () {
    expect(ManageArea.tryParse('schedule'), ManageArea.schedule);
    expect(ManageArea.tryParse('../../etc'), isNull);
  });
}
