import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/media/background_remover.dart';
import '../data/sticker_exporter.dart';
import '../data/sticker_frame_source.dart';
import '../data/sticker_image_loader.dart';
import '../data/sticker_source_picker.dart';
import '../data/sticker_video_picker.dart';
import '../domain/sticker.dart';
import 'sticker_video_maker.dart';

/// PD-90: the account's sticker home (favourites, most used, My stickers, sections, shapes),
/// read once per signed-in account and kept for the session. The lists belong to the account on
/// the server, so a new phone or the web sees the same.
///
/// `enabled: false` is the server's feature flag: the composer then shows no sticker button.
class StickerHomeController extends AsyncNotifier<StickerHome> {
  @override
  Future<StickerHome> build() {
    // A different account starts from its own lists.
    ref.watch(principalIdProvider);
    return ref.read(stickerRepositoryProvider).home();
  }

  /// Re-read after something changed (a send moves "most used"; a created sticker joins "mine").
  Future<void> refresh() async {
    try {
      final fresh = await ref.read(stickerRepositoryProvider).home();
      state = AsyncData(fresh);
    } catch (_) {
      // Keep what is shown; the next open tries again.
    }
  }

  /// Favourite or unfavourite, shown at once and put back if the server refuses.
  Future<void> setFavourite(Sticker sticker, bool favourite) async {
    final before = state.value;
    if (before == null) return;
    state = AsyncData(_withFavourite(before, sticker, favourite));
    try {
      await ref.read(stickerRepositoryProvider).setFavourite(sticker.id, favourite: favourite);
    } catch (_) {
      state = AsyncData(before);
      rethrow;
    }
  }

  Future<void> removeMine(Sticker sticker) async {
    final before = state.value;
    if (before == null) return;
    state = AsyncData(StickerHome(
      enabled: before.enabled,
      favourites: before.favourites.where((s) => s.id != sticker.id).toList(),
      mostUsed: before.mostUsed.where((s) => s.id != sticker.id).toList(),
      mine: before.mine.where((s) => s.id != sticker.id).toList(),
      sections: before.sections,
      shapes: before.shapes,
    ));
    try {
      await ref.read(stickerRepositoryProvider).removeMine(sticker.id);
    } catch (_) {
      state = AsyncData(before);
      rethrow;
    }
  }

  static StickerHome _withFavourite(StickerHome home, Sticker sticker, bool favourite) {
    Sticker mark(Sticker s) => s.id == sticker.id ? s.copyWith(favourite: favourite) : s;
    final favourites = home.favourites.where((s) => s.id != sticker.id).toList();
    if (favourite) favourites.insert(0, sticker.copyWith(favourite: true));
    return StickerHome(
      enabled: home.enabled,
      favourites: favourites,
      mostUsed: home.mostUsed.map(mark).toList(),
      mine: home.mine.map(mark).toList(),
      sections: home.sections,
      shapes: home.shapes,
    );
  }
}

final stickerHomeProvider =
    AsyncNotifierProvider<StickerHomeController, StickerHome>(StickerHomeController.new);

/// Whether the composer offers the sticker button: only when the server says the feature is on
/// for this account.
final stickersEnabledProvider = Provider<bool>((ref) {
  return ref.watch(stickerHomeProvider).value?.enabled ?? false;
});

/// One library section, loaded when its tab is first opened.
final stickerSectionProvider = FutureProvider.family<List<Sticker>, String>((ref, sectionId) {
  ref.watch(principalIdProvider);
  return ref.read(stickerRepositoryProvider).section(sectionId);
});

/// The picker's preview cache. A fresh in-memory one per signed-in account (the folder on the
/// phone is keyed by sticker id, which another account cannot name).
final stickerImageLoaderProvider = Provider<StickerImageLoader>((ref) {
  ref.watch(principalIdProvider);
  return StickerImageLoader();
});

/// Seams, so no test opens a platform picker, a native model or a WebP encoder.
final stickerSourcePickerProvider = Provider<StickerSourcePicker>((ref) => PluginStickerSourcePicker());

final backgroundRemoverProvider = Provider<BackgroundRemover>((ref) => PlatformBackgroundRemover());

final stickerExporterProvider = Provider<StickerExporter>((ref) => StickerExporter());

/// PD-90 PR 5 (video stickers): the camera / library picker, the frame reader (the poster) and the
/// maker, each a seam so no test opens a platform camera, a video decoder or an upload.
final stickerVideoPickerProvider = Provider<StickerVideoPicker>((ref) => PluginStickerVideoPicker());

final stickerFrameSourceProvider = Provider<StickerFrameSource>((ref) => platformStickerFrameSource());

final stickerVideoMakerProvider = Provider<StickerVideoMaker>((ref) => StickerVideoMaker(
      messages: ref.read(messageRepositoryProvider),
      stickers: ref.read(stickerRepositoryProvider),
      exporter: ref.read(stickerExporterProvider),
      frames: ref.read(stickerFrameSourceProvider),
    ));
