import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/design/tokens.dart';
import 'package:jawwid_chat/design/widgets/avatar_loader.dart';
import 'package:jawwid_chat/design/widgets/jawwid_avatar.dart';

// A 1x1 PNG.
final _png = Uint8List.fromList(const [
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01,
  0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9C, 0x63, 0xF8, 0xFF, 0xFF, 0x3F, 0x00, 0x05, 0xFE, 0x02, 0xFE, 0xA7, 0x35, 0x81, 0x84, 0x00, 0x00, 0x00,
  0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
]);

const _url = 'https://api.example/media/avatars/staff.1.ctx?v=o&a=me&e=1&s=sig1&k=abcd1234';
const _sameFile = 'https://api.example/media/avatars/staff.1.ctx?v=o&a=me&e=2&s=sig2&k=abcd1234';
const _newPicture = 'https://api.example/media/avatars/staff.1.ctx?v=o&a=me&e=2&s=sig2&k=ffff0000';

void main() {
  late Directory dir;

  setUp(() {
    dir = Directory.systemTemp.createTempSync('avatars_test');
    AvatarLoader.reset();
    AvatarLoader.directoryOverride = dir;
    AvatarLoader.retryDelays = const [Duration.zero, Duration.zero];
  });

  tearDown(() {
    AvatarLoader.reset();
    dir.deleteSync(recursive: true);
  });

  test('the disk key ignores the hour\'s signature but follows the picture\'s fingerprint', () {
    expect(AvatarLoader.keyOf(_url), AvatarLoader.keyOf(_sameFile));
    expect(AvatarLoader.keyOf(_url), isNot(AvatarLoader.keyOf(_newPicture)));
  });

  test('a failed request is retried and the picture arrives', () async {
    var calls = 0;
    AvatarLoader.fetcher = (_) async {
      calls++;
      if (calls < 3) throw const SocketException('down');
      return _png;
    };
    expect(await AvatarLoader.load(_url), _png);
    expect(calls, 3);
  });

  test('after every attempt has failed it answers null (letters), never throws', () async {
    var calls = 0;
    AvatarLoader.fetcher = (_) async {
      calls++;
      throw const SocketException('down');
    };
    expect(await AvatarLoader.load(_url), isNull);
    expect(calls, AvatarLoader.attempts);
  });

  test('a picture is kept on disk: a new session (and a new signature) does not download it again', () async {
    var calls = 0;
    AvatarLoader.fetcher = (_) async {
      calls++;
      return _png;
    };
    await AvatarLoader.load(_url);
    await Future<void>.delayed(const Duration(milliseconds: 100)); // the file write
    AvatarLoader.reset();
    AvatarLoader.directoryOverride = dir;
    AvatarLoader.fetcher = (_) async {
      calls++;
      return _png;
    };
    expect(await AvatarLoader.load(_sameFile), _png);
    expect(calls, 1);
  });

  testWidgets('the avatar shows the picture, and asks again when the app returns after a failure', (tester) async {
    await tester.runAsync(() async {
      var fail = true;
      AvatarLoader.fetcher = (_) async {
        if (fail) throw const SocketException('offline');
        return _png;
      };
      await tester.pumpWidget(MaterialApp(
        theme: ThemeData(extensions: [JawwidTokens.light]),
        home: const Scaffold(body: Center(child: JawwidAvatar(displayName: 'Dina Fathy', imageUrl: _url))),
      ));
      await Future<void>.delayed(const Duration(milliseconds: 50));
      await tester.pump();
      expect(find.byType(Image), findsNothing);
      expect(find.text('DF'), findsOneWidget);

      fail = false;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      await tester.pump();
      expect(find.byType(Image), findsOneWidget);
    });
  });
}
