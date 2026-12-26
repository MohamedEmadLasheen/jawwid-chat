import '../../../core/errors/app_error.dart';
import '../../../core/network/api_client.dart';
import '../domain/sticker.dart';
import '../domain/sticker_video.dart';

/// PD-90: the account's sticker lists and the library, over `/stickers/*`. Sending goes through
/// the message repository (a sticker is an ordinary message).
abstract interface class StickerRepository {
  /// Favourites, most used, My stickers, the library's sections and the ready shapes.
  /// `enabled: false` (the server's feature flag) means the app offers no sticker button.
  Future<StickerHome> home();

  /// One library section, in the server's order. Opened lazily, tab by tab.
  Future<List<Sticker>> section(String sectionId);

  Future<void> setFavourite(String stickerId, {required bool favourite});

  /// "حذف من ستيكراتي". Messages already sent are untouched (the server).
  Future<void> removeMine(String stickerId);

  /// "حفظ الستيكر": the sticker of a received message goes into My stickers.
  Future<void> saveReceived(String messageId);

  /// PD-90 PR 5: turn an uploaded original video (a normal video upload into [conversationId]) into
  /// the one sticker clip format: cut at [startMs] for up to 6 s, words overlay [overlayObjectKey]
  /// drawn on it, metadata removed. The server does the work (a few seconds).
  Future<StickerVideoClip> makeVideo({
    required String conversationId,
    required String objectKey,
    required int startMs,
    String? overlayObjectKey,
  });
}

/// A build without the routes: no sticker button anywhere.
class NoStickerRepository implements StickerRepository {
  const NoStickerRepository();

  @override
  Future<StickerHome> home() async => StickerHome.disabled;

  @override
  Future<List<Sticker>> section(String sectionId) async => const [];

  @override
  Future<void> setFavourite(String stickerId, {required bool favourite}) async {}

  @override
  Future<void> removeMine(String stickerId) async {}

  @override
  Future<void> saveReceived(String messageId) async {}

  @override
  Future<StickerVideoClip> makeVideo({
    required String conversationId,
    required String objectKey,
    required int startMs,
    String? overlayObjectKey,
  }) =>
      Future.error(StateError('video stickers are not available in this build'));
}

class HttpStickerRepository implements StickerRepository {
  HttpStickerRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<StickerHome> home() async {
    final response = await _client.get<Object?>('/stickers/home');
    return StickerHome.parse(response.data);
  }

  @override
  Future<List<Sticker>> section(String sectionId) async {
    final response = await _client.get<Object?>('/stickers/library/${Uri.encodeComponent(sectionId)}');
    final data = response.data;
    return Sticker.parseList(data is Map ? data['stickers'] : null);
  }

  @override
  Future<void> setFavourite(String stickerId, {required bool favourite}) async {
    final path = '/stickers/${Uri.encodeComponent(stickerId)}/favourite';
    if (favourite) {
      await _client.post<Object?>(path);
    } else {
      await _client.delete<Object?>(path);
    }
  }

  @override
  Future<void> removeMine(String stickerId) async {
    await _client.delete<Object?>('/stickers/${Uri.encodeComponent(stickerId)}');
  }

  @override
  Future<void> saveReceived(String messageId) async {
    await _client.post<Object?>('/stickers/save', data: {'messageId': messageId});
  }

  @override
  Future<StickerVideoClip> makeVideo({
    required String conversationId,
    required String objectKey,
    required int startMs,
    String? overlayObjectKey,
  }) async {
    final response = await _client.post<Object?>(
      '/stickers/video',
      data: stickerVideoRequest(
        conversationId: conversationId,
        objectKey: objectKey,
        startMs: startMs,
        overlayObjectKey: overlayObjectKey,
      ),
    );
    final clip = StickerVideoClip.tryParse(response.data);
    if (clip == null) {
      throw const AppError(
        AppErrorKind.server,
        code: 'malformed_sticker_video_response',
        debugDetail: 'POST /stickers/video carried no objectKey',
      );
    }
    return clip;
  }
}

/// In memory, for tests and the fixture backend. Behaves like the server for the parts the app
/// relies on: favourites and My stickers are per account, and a removed sticker leaves the lists.
class FakeStickerRepository implements StickerRepository {
  FakeStickerRepository({
    this.enabled = true,
    List<Sticker> favourites = const [],
    List<Sticker> mostUsed = const [],
    List<Sticker> mine = const [],
    this.sections = const [],
    Map<String, List<Sticker>> library = const {},
    this.shapes = const [],
  })  : favourites = [...favourites],
        mostUsed = [...mostUsed],
        mine = [...mine],
        library = {...library};

  bool enabled;
  final List<Sticker> favourites;
  final List<Sticker> mostUsed;
  final List<Sticker> mine;
  final List<StickerSectionInfo> sections;
  final Map<String, List<Sticker>> library;
  final List<StickerShapeInfo> shapes;

  int homeCalls = 0;
  final sectionCalls = <String>[];
  final saved = <String>[];
  final favouriteCalls = <(String, bool)>[];
  final removed = <String>[];

  /// The `makeVideo` calls (conversation, original key, start, overlay key), and what the next one
  /// answers. [failNext] makes one throw.
  final videoCalls = <({String conversationId, String objectKey, int startMs, String? overlayObjectKey})>[];
  StickerVideoClip videoAnswer = const StickerVideoClip(
    objectKey: 'conversations/fake/clip_1',
    mimeType: 'video/mp4',
    byteSize: 400000,
    durationMs: 6000,
    width: 480,
    height: 480,
    hasAudio: true,
  );

  /// A failure to throw from the next call, once.
  Object? failNext;

  void _maybeFail() {
    final failure = failNext;
    if (failure != null) {
      failNext = null;
      throw failure;
    }
  }

  @override
  Future<StickerHome> home() async {
    homeCalls++;
    _maybeFail();
    if (!enabled) return StickerHome.disabled;
    return StickerHome(
      enabled: true,
      favourites: [...favourites],
      mostUsed: [...mostUsed],
      mine: [...mine],
      sections: sections,
      shapes: shapes,
    );
  }

  @override
  Future<List<Sticker>> section(String sectionId) async {
    sectionCalls.add(sectionId);
    _maybeFail();
    return [...?library[sectionId]];
  }

  @override
  Future<void> setFavourite(String stickerId, {required bool favourite}) async {
    favouriteCalls.add((stickerId, favourite));
    _maybeFail();
    final all = [...mine, ...mostUsed, for (final l in library.values) ...l, ...favourites];
    final found = all.where((s) => s.id == stickerId).firstOrNull;
    favourites.removeWhere((s) => s.id == stickerId);
    if (favourite && found != null) favourites.insert(0, found.copyWith(favourite: true));
  }

  @override
  Future<void> removeMine(String stickerId) async {
    removed.add(stickerId);
    _maybeFail();
    mine.removeWhere((s) => s.id == stickerId);
  }

  @override
  Future<void> saveReceived(String messageId) async {
    saved.add(messageId);
    _maybeFail();
  }

  @override
  Future<StickerVideoClip> makeVideo({
    required String conversationId,
    required String objectKey,
    required int startMs,
    String? overlayObjectKey,
  }) async {
    videoCalls.add((conversationId: conversationId, objectKey: objectKey, startMs: startMs, overlayObjectKey: overlayObjectKey));
    _maybeFail();
    return videoAnswer;
  }
}
