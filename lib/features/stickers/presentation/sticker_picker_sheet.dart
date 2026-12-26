import 'package:flutter/gestures.dart' show kSecondaryButton;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../application/sticker_providers.dart';
import '../domain/sticker.dart';
import '../domain/sticker_layout.dart';
import 'sticker_clip_view.dart';
import 'sticker_image.dart';
import 'sticker_sound.dart';

/// What the person did in the panel.
sealed class StickerPickerResult {
  const StickerPickerResult();
}

class StickerChosen extends StickerPickerResult {
  const StickerChosen(this.sticker);
  final Sticker sticker;
}

class StickerCreateRequested extends StickerPickerResult {
  const StickerCreateRequested();
}

/// The sticker panel (PD-90): opens on the person's own stickers (Favourites, Most used, My
/// stickers), then the library's sections as tabs. One tap sends; a long press (right click on the
/// web) offers "أضف للمفضلة" and, in My stickers, "حذف من ستيكراتي".
Future<StickerPickerResult?> showStickerPicker(BuildContext context) {
  return showModalBottomSheet<StickerPickerResult>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (sheetContext) => SizedBox(
      height: MediaQuery.sizeOf(sheetContext).height * 0.62,
      child: const StickerPickerPanel(),
    ),
  );
}

class StickerPickerPanel extends ConsumerStatefulWidget {
  const StickerPickerPanel({super.key});

  @override
  ConsumerState<StickerPickerPanel> createState() => _StickerPickerPanelState();
}

class _StickerPickerPanelState extends ConsumerState<StickerPickerPanel> {
  int? _tab;

  @override
  void initState() {
    super.initState();
    // Fresh lists every time the panel opens (a send moves "most used"; a made sticker joins "mine").
    // The first paint uses what is already held.
    Future.microtask(() {
      if (mounted) ref.read(stickerHomeProvider.notifier).refresh();
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final home = ref.watch(stickerHomeProvider);

    return home.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (_, _) => _LoadFailed(onRetry: () => ref.invalidate(stickerHomeProvider)),
      data: (data) {
        final tabs = pickerTabs(data);
        // Decided once, from what the account holds when the panel first shows it.
        final selected = (_tab ?? initialPickerTab(data)).clamp(0, tabs.length - 1);
        return Column(
          children: [
            _TabBar(
              tabs: tabs,
              selected: selected,
              onSelect: (i) => setState(() => _tab = i),
              onCreate: () => Navigator.of(context).pop(const StickerCreateRequested()),
            ),
            const Divider(height: 1),
            Expanded(
              child: Directionality(
                textDirection: Directionality.of(context),
                child: _TabBody(
                  key: ValueKey('sticker-tab-$selected'),
                  tab: tabs[selected],
                  home: data,
                  l10n: l10n,
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _LoadFailed extends StatelessWidget {
  const _LoadFailed({required this.onRetry});
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(l10n.stickerLoadFailed),
          const SizedBox(height: Spacing.spacing3),
          OutlinedButton(
            key: const ValueKey('sticker-retry'),
            onPressed: onRetry,
            // The app theme gives buttons an unbounded minimum width: keep this one to its text.
            style: OutlinedButton.styleFrom(minimumSize: const Size(0, 44)),
            child: Text(l10n.stickerRetry),
          ),
        ],
      ),
    );
  }
}

class _TabBar extends StatefulWidget {
  const _TabBar({required this.tabs, required this.selected, required this.onSelect, required this.onCreate});

  final List<PickerTab> tabs;
  final int selected;
  final ValueChanged<int> onSelect;
  final VoidCallback onCreate;

  static String label(PickerTab tab, L10n l10n) => switch (tab) {
        FavouritesTab() => l10n.stickerTabFavourites,
        MostUsedTab() => l10n.stickerTabMostUsed,
        MineTab() => l10n.stickerTabMine,
        LibraryTab(:final section) => section.nameAr,
      };

  static IconData? icon(PickerTab tab) => switch (tab) {
        FavouritesTab() => Icons.star_outline,
        MostUsedTab() => Icons.history,
        MineTab() => Icons.person_outline,
        LibraryTab() => null,
      };

  @override
  State<_TabBar> createState() => _TabBarState();
}

class _TabBarState extends State<_TabBar> {
  final _selectedKey = GlobalKey();

  @override
  void initState() {
    super.initState();
    _reveal();
  }

  @override
  void didUpdateWidget(_TabBar old) {
    super.didUpdateWidget(old);
    if (old.selected != widget.selected) _reveal();
  }

  /// The open tab (a new account's first library section may be far along the row) is scrolled into view.
  void _reveal() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final ctx = _selectedKey.currentContext;
      if (ctx != null && ctx.mounted) {
        Scrollable.ensureVisible(ctx, alignment: 0.5, duration: const Duration(milliseconds: 150));
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return SizedBox(
      height: 56,
      child: Row(
        children: [
          // Pinned: the way to make a sticker never scrolls out of reach.
          Padding(
            padding: const EdgeInsetsDirectional.only(start: Spacing.spacing3, end: Spacing.spacing3),
            child: FilledButton.tonalIcon(
              key: const ValueKey('sticker-create-button'),
              onPressed: widget.onCreate,
              // The app theme gives buttons an unbounded minimum width; in a sideways row that cannot lay out.
              style: FilledButton.styleFrom(minimumSize: const Size(0, 40)),
              icon: const Icon(Icons.add),
              label: Text(l10n.stickerCreateButton),
            ),
          ),
          Expanded(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(vertical: Spacing.spacing3),
              child: Row(
                children: [
                  for (var i = 0; i < widget.tabs.length; i++)
                    Padding(
                      key: i == widget.selected ? _selectedKey : null,
                      padding: const EdgeInsetsDirectional.only(end: Spacing.spacing2),
                      child: ChoiceChip(
                        key: ValueKey('sticker-tab-chip-$i'),
                        selected: i == widget.selected,
                        onSelected: (_) => widget.onSelect(i),
                        avatar: _TabBar.icon(widget.tabs[i]) == null
                            ? null
                            : Icon(_TabBar.icon(widget.tabs[i]), size: 18),
                        label: Text(_TabBar.label(widget.tabs[i], l10n)),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _TabBody extends ConsumerWidget {
  const _TabBody({super.key, required this.tab, required this.home, required this.l10n});

  final PickerTab tab;
  final StickerHome home;
  final L10n l10n;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    switch (tab) {
      case FavouritesTab():
        return _FlatGrid(stickers: home.favourites, empty: l10n.stickerEmptyFavourites, home: home);
      case MostUsedTab():
        return _FlatGrid(stickers: home.mostUsed, empty: l10n.stickerEmptyMostUsed, home: home);
      case MineTab():
        return _FlatGrid(stickers: home.mine, empty: l10n.stickerEmptyMine, home: home, inMine: true);
      case LibraryTab(:final section):
        final list = ref.watch(stickerSectionProvider(section.id));
        return list.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (_, _) => _LoadFailed(onRetry: () => ref.invalidate(stickerSectionProvider(section.id))),
          data: (stickers) => stickers.isEmpty
              ? _Empty(text: l10n.stickerEmptySection)
              : _LibraryRows(stickers: stickers, home: home),
        );
    }
  }
}

class _Empty extends StatelessWidget {
  const _Empty({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(Spacing.spacing6),
          child: Text(text, textAlign: TextAlign.center, style: Theme.of(context).textTheme.bodyMedium),
        ),
      );
}

const _gap = 6.0;

class _FlatGrid extends StatelessWidget {
  const _FlatGrid({required this.stickers, required this.empty, required this.home, this.inMine = false});

  final List<Sticker> stickers;
  final String empty;
  final StickerHome home;
  final bool inMine;

  @override
  Widget build(BuildContext context) {
    if (stickers.isEmpty) return _Empty(text: empty);
    return GridView.builder(
      padding: const EdgeInsets.all(Spacing.spacing3),
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 4,
        mainAxisSpacing: _gap,
        crossAxisSpacing: _gap,
      ),
      itemCount: stickers.length,
      itemBuilder: (context, i) => StickerTile(sticker: stickers[i], home: home, inMine: inMine),
    );
  }
}

/// A library section: boy and girl versions of one design side by side, rows built lazily.
class _LibraryRows extends StatelessWidget {
  const _LibraryRows({required this.stickers, required this.home});

  final List<Sticker> stickers;
  final StickerHome home;

  @override
  Widget build(BuildContext context) {
    final rows = packRows(stickers);
    return LayoutBuilder(
      builder: (context, box) {
        final cell = (box.maxWidth - 2 * Spacing.spacing3 - 4 * _gap) / 4;
        return ListView.builder(
          padding: const EdgeInsets.all(Spacing.spacing3),
          itemCount: rows.length,
          itemBuilder: (context, r) => Padding(
            padding: const EdgeInsets.only(bottom: _gap),
            child: Row(
              children: [
                for (final design in rows[r])
                  for (final sticker in design)
                    Padding(
                      padding: const EdgeInsetsDirectional.only(end: _gap),
                      child: SizedBox.square(
                        dimension: cell,
                        child: StickerTile(sticker: sticker, home: home),
                      ),
                    ),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// One sticker in the panel. Tap sends; long press (secondary click on the web) opens the menu.
class StickerTile extends ConsumerWidget {
  const StickerTile({super.key, required this.sticker, required this.home, this.inMine = false});

  final Sticker sticker;
  final StickerHome home;
  final bool inMine;

  Future<void> _menu(BuildContext context, WidgetRef ref) async {
    final l10n = L10n.of(context);
    final favourite = home.favourites.any((s) => s.id == sticker.id);
    final removable = inMine || !sticker.isLibrary;
    final choice = await showModalBottomSheet<_TileAction>(
      context: context,
      useRootNavigator: true,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              key: const ValueKey('sticker-menu-favourite'),
              leading: Icon(favourite ? Icons.star : Icons.star_outline),
              title: Text(favourite ? l10n.stickerRemoveFavourite : l10n.stickerAddFavourite),
              onTap: () => Navigator.of(sheet).pop(favourite ? _TileAction.unfavourite : _TileAction.favourite),
            ),
            if (removable)
              ListTile(
                key: const ValueKey('sticker-menu-remove'),
                leading: Icon(Icons.delete_outline, color: Theme.of(sheet).colorScheme.error),
                title: Text(l10n.stickerRemoveMine, style: TextStyle(color: Theme.of(sheet).colorScheme.error)),
                onTap: () => Navigator.of(sheet).pop(_TileAction.removeMine),
              ),
          ],
        ),
      ),
    );
    if (choice == null || !context.mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    final notifier = ref.read(stickerHomeProvider.notifier);
    try {
      switch (choice) {
        case _TileAction.favourite:
          await notifier.setFavourite(sticker, true);
        case _TileAction.unfavourite:
          await notifier.setFavourite(sticker, false);
        case _TileAction.removeMine:
          await notifier.removeMine(sticker);
      }
    } catch (_) {
      messenger.showSnackBar(SnackBar(content: Text(l10n.stickerActionFailed), behavior: SnackBarBehavior.floating));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Listener(
      // Right click on the web / a desktop browser.
      onPointerDown: (event) {
        if (event.buttons == kSecondaryButton) _menu(context, ref);
      },
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => Navigator.of(context).pop(StickerChosen(sticker)),
        onLongPress: () => _menu(context, ref),
        child: Semantics(
          button: true,
          label: sticker.text.isNotEmpty ? sticker.text : L10n.of(context).stickerLabel,
          child: Stack(
            fit: StackFit.expand,
            children: [
              // A video sticker: the poster, with the clip playing muted on top for the few tiles
              // that are on screen (at most four at a time; the rest stay still).
              if (sticker.video != null)
                StickerClipView(
                  key: ValueKey('sticker-tile-clip-${sticker.id}'),
                  video: sticker.video!,
                  soundMark: false,
                  tapToPlay: false,
                  poster: StickerImage(
                    key: ValueKey('sticker-tile-${sticker.id}'),
                    id: sticker.id,
                    url: sticker.thumbUrl,
                  ),
                )
              else
                StickerImage(
                  key: ValueKey('sticker-tile-${sticker.id}'),
                  id: sticker.id,
                  url: sticker.thumbUrl,
                ),
              // A sticker with a sound carries the small mark (it plays in the chat, when tapped).
              if (sticker.hasSound)
                const PositionedDirectional(
                  bottom: 2,
                  end: 2,
                  child: StickerSoundMark(key: ValueKey('sticker-tile-sound'), size: 20),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

enum _TileAction { favourite, unfavourite, removeMine }
