import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/data/http/http_message_repository.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_repository.dart';
import 'package:jawwid_chat/l10n/app_localizations_ar.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;

  @override
  Future<String?> refresh() async => null;

  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// PD-90 over the real transport: the sticker routes, the exact send bodies (by id, and create +
/// one WebP upload like a photo), and the older-app fallback in the wire mapping. The server is
/// scripted: this proves the app's half of the contract, nothing about the backend.
void main() {
  late TestServer server;
  late ApiClient client;
  late HttpStickerRepository stickers;
  late HttpMessageRepository messages;
  late Directory tmp;

  setUp(() async {
    server = await TestServer.start();
    client = buildApiClient(config: ApiConfig(baseUrl: server.baseUrl), tokens: _NoTokens());
    stickers = HttpStickerRepository(client: client);
    messages = HttpMessageRepository(client: client, viewerActorId: () => 'me');
    tmp = Directory.systemTemp.createTempSync('sticker_http');
  });

  tearDown(() async {
    if (tmp.existsSync()) tmp.deleteSync(recursive: true);
    await server.stop();
  });

  const sentMessage = {
    'id': 'm1',
    'type': 'image',
    'sticker': true,
    'body': 'جَوِّد',
    'createdAt': '2026-12-24T10:00:00Z',
    'clientMessageId': 'cid-1',
    'attachments': [
      {'id': 'a1', 'kind': 'image', 'mimeType': 'image/webp', 'url': 'https://x/a1'},
    ],
  };

  group('the sticker routes', () {
    test('home, one section, favourite on and off, remove, save a received one', () async {
      server.on('GET', '/stickers/home', [
        const Reply.ok({'enabled': true, 'favourites': [], 'mostUsed': [], 'mine': [], 'sections': [], 'shapes': []}),
      ]);
      server.on('GET', '/stickers/library/s1', [
        const Reply.ok({
          'id': 's1',
          'nameAr': 'أ',
          'stickers': [
            {'id': 'k1', 'kind': 'library', 'url': 'https://x/k1', 'thumbUrl': 'https://x/t1', 'group': '18', 'version': 'girl'},
          ],
        }),
      ]);
      server.on('POST', '/stickers/k1/favourite', [const Reply.ok({'ok': true})]);
      server.on('DELETE', '/stickers/k1/favourite', [const Reply.ok({'ok': true})]);
      server.on('DELETE', '/stickers/u1', [const Reply.ok({'ok': true})]);
      server.on('POST', '/stickers/save', [const Reply.ok({'ok': true})]);

      expect((await stickers.home()).enabled, isTrue);
      final list = await stickers.section('s1');
      expect(list.single.group, '18');
      await stickers.setFavourite('k1', favourite: true);
      await stickers.setFavourite('k1', favourite: false);
      await stickers.removeMine('u1');
      await stickers.saveReceived('msg-9');

      expect(server.lastRequestTo('POST', '/stickers/save')!.json, {'messageId': 'msg-9'});
      expect(server.lastRequestTo('POST', '/stickers/k1/favourite'), isNotNull);
      expect(server.lastRequestTo('DELETE', '/stickers/k1/favourite'), isNotNull);
      expect(server.lastRequestTo('DELETE', '/stickers/u1'), isNotNull);
    });

    test('a flag that is off for the account is a disabled home', () async {
      server.on('GET', '/stickers/home', [const Reply.ok({'enabled': false, 'favourites': []})]);
      expect((await stickers.home()).enabled, isFalse);
    });

    test('the contract errors reach the caller with their code', () async {
      server.on('POST', '/stickers/save', [Reply.commError(404, 'COMM.STICKER_NOT_FOUND')]);
      await expectLater(
        stickers.saveReceived('gone'),
        throwsA(isA<AppError>().having((e) => e.code, 'code', 'COMM.STICKER_NOT_FOUND')),
      );
    });
  });

  group('sending', () {
    test('a ready sticker: {sticker: {id}}, type image, no attachments, the same clientMessageId', () async {
      server.on('POST', '/conversations/c1/messages', [const Reply.ok(sentMessage)]);

      final confirmed = await messages.send(const OutgoingMessage(
        clientMessageId: 'cid-1',
        conversationId: 'c1',
        kind: MessageKind.image,
        stickerId: 'k1',
      ));

      final sent = server.lastRequestTo('POST', '/conversations/c1/messages')!;
      expect(sent.json['sticker'], {'id': 'k1'});
      expect(sent.json['type'], 'image');
      expect(sent.json['clientMessageId'], 'cid-1');
      expect(sent.json.containsKey('attachments'), isFalse);
      expect(sent.headers['idempotency-key'] ?? sent.headers['x-idempotency-key'], isNotNull);
      expect(confirmed.isSticker, isTrue);
      expect(confirmed.clientMessageId, 'cid-1');
    });

    test('a created sticker: authorize image/webp, PUT the bytes, then {sticker: {create: true}} + ONE attachment + the words', () async {
      final bytes = Uint8List.fromList(List<int>.generate(300, (i) => (i * 5 + 1) % 256));
      final file = File('${tmp.path}/s.webp')..writeAsBytesSync(bytes);
      const key = 'conversations/c1/aaaa';
      server.on('POST', '/conversations/c1/messages/attachments/authorize', [
        Reply.ok({
          'objectKey': key,
          'uploadUrl': '${server.baseUrl}/storage/$key?sig=1',
          'method': 'PUT',
          'headers': {'content-type': 'image/webp'},
          'expiresAt': '2026-12-24T12:00:00Z',
        }),
      ]);
      server.on('PUT', '/storage/$key', [const Reply(201, null)]);
      server.on('POST', '/conversations/c1/messages', [const Reply.ok(sentMessage)]);

      final uploaded = await messages.uploadAttachment(
        conversationId: 'c1',
        attachment: PendingAttachment(
          filePath: file.path,
          kind: MessageKind.image,
          mimeType: 'image/webp',
          byteSize: bytes.length,
        ),
      );
      await messages.send(OutgoingMessage(
        clientMessageId: 'cid-2',
        conversationId: 'c1',
        kind: MessageKind.image,
        body: 'جَوِّد',
        attachments: [uploaded],
        stickerCreate: true,
      ));

      final authorize = server.lastRequestTo('POST', '/conversations/c1/messages/attachments/authorize')!;
      expect(authorize.json['mimeType'], 'image/webp');
      expect(authorize.json['byteSize'], bytes.length);
      expect(server.lastRequestTo('PUT', '/storage/$key')!.bodyBytes, orderedEquals(bytes));

      final sent = server.lastRequestTo('POST', '/conversations/c1/messages')!;
      expect(sent.json['sticker'], {'create': true});
      expect(sent.json['body'], 'جَوِّد');
      final attachments = sent.json['attachments']! as List;
      expect(attachments, hasLength(1));
      expect((attachments.single as Map)['objectKey'], key);
      expect((attachments.single as Map)['mimeType'], 'image/webp');
    });

    test('an ordinary photo carries no sticker field at all', () async {
      server.on('POST', '/conversations/c1/messages', [const Reply.ok({'id': 'm1', 'type': 'text', 'body': 'hi', 'createdAt': '2026-12-24T10:00:00Z'})]);
      await messages.send(const OutgoingMessage(
        clientMessageId: 'cid-3',
        conversationId: 'c1',
        kind: MessageKind.text,
        body: 'hi',
      ));
      expect(server.lastRequestTo('POST', '/conversations/c1/messages')!.json.containsKey('sticker'), isFalse);
    });
  });

  group('older server / older message: a picture is a picture', () {
    test('type image without the sticker flag is an ordinary photo (not a sticker)', () {
      final m = WireMappers.message(
        {...sentMessage}..remove('sticker'),
        viewerActorId: 'me',
      );
      expect(m.isSticker, isFalse);
      expect(m.kind, MessageKind.image);
      expect(m.attachments.single.kind, MessageKind.image);
    });

    test('sticker:true maps to a sticker; only a literal true counts', () {
      expect(WireMappers.message(sentMessage, viewerActorId: 'me').isSticker, isTrue);
      expect(WireMappers.message({...sentMessage, 'sticker': 'yes'}, viewerActorId: 'me').isSticker, isFalse);
    });

    test('the chat-list row says "ستيكر" for a sticker, "صورة" for a photo', () {
      final l10n = L10nAr();
      Map<String, Object?> conv(Map<String, Object?> last) => {
            'id': 'c1',
            'type': 'direct',
            'createdAt': '2026-12-24T10:00:00Z',
            'updatedAt': '2026-12-24T10:00:00Z',
            'lastMessage': last,
          };
      final sticker = WireMappers.conversation(
        conv({'type': 'image', 'sticker': true, 'text': null, 'createdAt': '2026-12-24T10:00:00Z'}),
        viewerRole: UserRole.parent,
        viewerActorId: 'me',
      );
      final photo = WireMappers.conversation(
        conv({'type': 'image', 'text': null, 'createdAt': '2026-12-24T10:00:00Z'}),
        viewerRole: UserRole.parent,
        viewerActorId: 'me',
      );
      expect(previewText(sticker, l10n), 'ستيكر');
      expect(previewText(photo, l10n), 'صورة');
    });
  });
}
