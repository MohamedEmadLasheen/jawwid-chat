import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/data/http/http_message_repository.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_repository.dart';
import 'package:jawwid_chat/shared/models/message.dart';

import 'test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;

  @override
  Future<String?> refresh() async => null;

  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// PD-90 PR 5 over the real transport: the exact body of `POST /stickers/video` and of the send of a
/// video sticker. The server is scripted: this proves the app's half of the contract only.
void main() {
  late TestServer server;
  late ApiClient client;
  late Directory tmp;

  setUp(() async {
    server = await TestServer.start();
    client = buildApiClient(config: ApiConfig(baseUrl: server.baseUrl), tokens: _NoTokens());
    tmp = Directory.systemTemp.createTempSync('sticker_video_http');
  });

  tearDown(() async {
    if (tmp.existsSync()) tmp.deleteSync(recursive: true);
    await server.stop();
  });

  group('video stickers', () {
    test('POST /stickers/video body: conversation, original key, start, overlay key', () async {
      server.on('POST', '/stickers/video', [
        const Reply.ok({
          'objectKey': 'conversations/c1/clip',
          'mimeType': 'video/mp4',
          'byteSize': 400000,
          'durationMs': 6000,
          'width': 480,
          'height': 480,
          'hasAudio': false,
        }),
      ]);
      final clip = await HttpStickerRepository(client: client).makeVideo(
        conversationId: 'c1',
        objectKey: 'conversations/c1/orig',
        startMs: 3500,
        overlayObjectKey: 'conversations/c1/words',
      );
      expect(server.lastRequestTo('POST', '/stickers/video')!.json, {
        'conversationId': 'c1',
        'objectKey': 'conversations/c1/orig',
        'startMs': 3500,
        'overlayObjectKey': 'conversations/c1/words',
      });
      expect(clip.objectKey, 'conversations/c1/clip');
      expect(clip.hasAudio, isFalse);

      // No words: no overlay key at all.
      await HttpStickerRepository(client: client).makeVideo(conversationId: 'c1', objectKey: 'o', startMs: 0);
      expect(server.lastRequestTo('POST', '/stickers/video')!.json.containsKey('overlayObjectKey'), isFalse);
    });

    test('a refusal reaches the caller with its code; a body with no key is an error, not a clip', () async {
      final repo = HttpStickerRepository(client: client);
      server.on('POST', '/stickers/video', [Reply.commError(400, 'COMM.STICKER_INVALID')]);
      await expectLater(
        repo.makeVideo(conversationId: 'c1', objectKey: 'o', startMs: 0),
        throwsA(isA<AppError>().having((e) => e.code, 'code', 'COMM.STICKER_INVALID')),
      );
      server.on('POST', '/stickers/video', [const Reply.ok({'ok': true})]);
      await expectLater(repo.makeVideo(conversationId: 'c1', objectKey: 'o', startMs: 0), throwsA(isA<AppError>()));
    });

    test('send: {sticker:{create:true}} with the POSTER first and the clip (kind video) second, whatever order they finished in', () async {
      server.on('POST', '/conversations/c1/messages', [
        const Reply.ok({'id': 'm1', 'type': 'image', 'sticker': true, 'createdAt': '2026-12-26T10:00:00Z'}),
      ]);
      final messages = HttpMessageRepository(client: client, viewerActorId: () => 'me');
      await messages.send(const OutgoingMessage(
        clientMessageId: 'cid-v',
        conversationId: 'c1',
        kind: MessageKind.image,
        body: 'جَوِّد',
        stickerCreate: true,
        // The clip was uploaded first (the screen converted it), the poster afterwards.
        attachments: [
          UploadedAttachment(kind: MessageKind.video, objectKey: 'clip', mimeType: 'video/mp4', byteSize: 400000, durationMs: 6000),
          UploadedAttachment(kind: MessageKind.image, objectKey: 'poster', mimeType: 'image/webp', byteSize: 30000),
        ],
      ));
      final sent = server.lastRequestTo('POST', '/conversations/c1/messages')!;
      expect(sent.json['sticker'], {'create': true});
      expect(sent.json['body'], 'جَوِّد');
      final a = (sent.json['attachments']! as List).cast<Map>();
      expect(a.map((x) => x['kind']), ['image', 'video']);
      expect(a.map((x) => x['objectKey']), ['poster', 'clip']);
      expect(a[1]['mimeType'], 'video/mp4');
    });
  });
}
