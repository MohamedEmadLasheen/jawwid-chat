import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../../design/tokens.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../whiteboards/domain/board_emoji.dart' show kBoardEmojiFont;
import 'emoji_data.dart';
import 'emoji_source.dart';
import 'emoji_store.dart';

const double _cell = 44;
const double _headerHeight = 34;
const double _hPad = 8;
const Duration _scrollTime = Duration(milliseconds: 180);

/// How an emoji is drawn: in the browser the bundled Noto Color Emoji (the page cannot reach the device's own emoji
/// font), first so flags are never two letters; on a phone the system's own font.
TextStyle emojiTextStyle(double size) => TextStyle(
  fontSize: size,
  height: 1.15,
  fontFamily: kIsWeb ? kBoardEmojiFont : null,
  fontFamilyFallback: const [kBoardEmojiFont],
);

IconData _groupIcon(int g) => switch (g) {
  0 => Icons.sentiment_satisfied_alt_outlined,
  1 => Icons.emoji_people_outlined,
  3 => Icons.pets_outlined,
  4 => Icons.restaurant_outlined,
  5 => Icons.directions_car_outlined,
  6 => Icons.sports_soccer_outlined,
  7 => Icons.lightbulb_outline,
  8 => Icons.tag,
  _ => Icons.flag_outlined,
};

String _groupName(L10n l, int g) => switch (g) {
  0 => l.emojiGroupSmileys,
  1 => l.emojiGroupPeople,
  3 => l.emojiGroupAnimals,
  4 => l.emojiGroupFood,
  5 => l.emojiGroupTravel,
  6 => l.emojiGroupActivities,
  7 => l.emojiGroupObjects,
  8 => l.emojiGroupSymbols,
  _ => l.emojiGroupFlags,
};

class _Cell {
  const _Cell(this.shown, this.row);
  final String shown;
  final EmojiRow row;
}

/// One line of the list: a section title, or a line of emoji.
class _Line {
  const _Line.header(this.section) : cells = const [], recent = false;
  const _Line.cells(this.cells, {this.recent = false}) : section = null;
  final String? section;
  final List<_Cell> cells;

  /// A line of the recently used section (no skin-tone choice there: the emoji is already as it was sent).
  final bool recent;
}

/// The emoji panel of the web message box, built like WhatsApp Web's and like the Admin Web picker: a search box (Arabic
/// or English), a strip of sections, recently used first, and a skin tone remembered per emoji (right-click or press and
/// hold an emoji that has tones). Choosing one calls [onPick] and leaves the panel open; Esc closes it ([onClose]).
///
/// Nothing in it takes the keyboard focus except the search box, so the message box keeps its caret while a person picks.
class EmojiPicker extends StatefulWidget {
  const EmojiPicker({
    super.key,
    required this.onPick,
    required this.onClose,
    this.searchFocus,
    this.loader,
    this.store,
    this.height = 300,
  });

  final ValueChanged<String> onPick;
  final VoidCallback onClose;

  /// The search box's focus, so the message box knows whether to take it back after a pick.
  final FocusNode? searchFocus;

  /// Where the emoji come from (tests pass their own); default is the page's `emoji/emoji-data.json`.
  final EmojiLoader? loader;
  final EmojiStore? store;
  final double height;

  @override
  State<EmojiPicker> createState() => _EmojiPickerState();
}

class _EmojiPickerState extends State<EmojiPicker> {
  late final EmojiStore _store = widget.store ?? createEmojiStore();
  final _scroll = ScrollController();
  final _query = TextEditingController();
  FocusNode? _ownFocus;
  FocusNode get _searchFocus =>
      widget.searchFocus ?? (_ownFocus ??= FocusNode());

  List<EmojiRow>? _rows;
  EmojiIndex? _index;
  Map<String, EmojiRow> _byEmoji = {};
  bool _failed = false;
  late List<String> _recent = _store.loadRecent();
  late Map<String, int> _tones = _store.loadTones();
  EmojiRow? _tonesFor;
  String _active = '';

  // Laid out for the width we were last given.
  List<_Line> _lines = const [];
  final _sectionAt = <String, double>{};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _failed = false);
    try {
      final rows = await (widget.loader ?? loadEmojiRows)();
      if (!mounted) return;
      final by = <String, EmojiRow>{};
      for (final r in rows) {
        by[r.emoji] = r;
        for (final s in r.skins) {
          by[s.emoji] = r;
        }
      }
      setState(() {
        _rows = rows;
        _index = EmojiIndex(rows);
        _byEmoji = by;
      });
    } on Object {
      if (mounted) setState(() => _failed = true);
    }
  }

  @override
  void dispose() {
    _scroll.dispose();
    _query.dispose();
    _ownFocus?.dispose();
    super.dispose();
  }

  String _shown(EmojiRow row) {
    final t = _tones[row.emoji];
    if (t == null) return row.emoji;
    for (final s in row.skins) {
      if (s.tone == t) return s.emoji;
    }
    return row.emoji;
  }

  void _choose(String emoji) {
    setState(() => _recent = _store.pushRecent(emoji));
    widget.onPick(emoji);
  }

  void _chooseTone(EmojiRow row, int tone) {
    setState(() {
      _tones = _store.saveTone(row.emoji, tone);
      _tonesFor = null;
    });
    _choose(
      tone == 0
          ? row.emoji
          : row.skins
                .firstWhere(
                  (s) => s.tone == tone,
                  orElse: () => EmojiSkin(emoji: row.emoji, tone: 0),
                )
                .emoji,
    );
  }

  bool get _searching => _query.text.trim().isNotEmpty;

  /// Builds the lines (and where each section starts) for [cols] emoji across.
  void _layout(int cols) {
    final lines = <_Line>[];
    var y = 0.0;
    _sectionAt.clear();
    void add(_Line l, double h) {
      lines.add(l);
      y += h;
    }

    void section(String id, List<_Cell> cells) {
      _sectionAt[id] = y;
      add(_Line.header(id), _headerHeight);
      for (var i = 0; i < cells.length; i += cols) {
        add(
          _Line.cells(
            cells.sublist(i, i + cols > cells.length ? cells.length : i + cols),
            recent: id == 'recent',
          ),
          _cell,
        );
      }
    }

    final recent = [
      for (final e in _recent)
        if (_byEmoji[e] != null) _Cell(e, _byEmoji[e]!),
    ];
    if (recent.isNotEmpty) section('recent', recent);
    for (final g in kEmojiGroups) {
      final cells = [
        for (final r in _rows!)
          if (r.group == g) _Cell(_shown(r), r),
      ];
      if (cells.isNotEmpty) section('g$g', cells);
    }
    _lines = lines;
  }

  void _goTo(String id) {
    if (_searching) _query.clear();
    setState(() => _active = id);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final at = _sectionAt[id];
      if (at != null && _scroll.hasClients) {
        _scroll.animateTo(
          at.clamp(0, _scroll.position.maxScrollExtent),
          duration: _scrollTime,
          curve: Curves.easeOut,
        );
      }
    });
  }

  void _onScroll() {
    if (_searching || !_scroll.hasClients) return;
    String? current;
    for (final e in _sectionAt.entries) {
      if (e.value <= _scroll.offset + 24) current = e.key;
    }
    if (current != null && current != _active) {
      setState(() => _active = current!);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return Focus(
      canRequestFocus: false,
      skipTraversal: true,
      onKeyEvent: (_, e) {
        if (e is KeyDownEvent && e.logicalKey == LogicalKeyboardKey.escape) {
          if (_tonesFor != null) {
            setState(() => _tonesFor = null);
          } else {
            widget.onClose();
          }
          return KeyEventResult.handled;
        }
        return KeyEventResult.ignored;
      },
      child: Semantics(
        container: true,
        label: l10n.emojiPickerRegion,
        child: Material(
          key: const ValueKey('emoji-picker'),
          color: theme.colorScheme.surface,
          child: Container(
            height: widget.height,
            decoration: BoxDecoration(
              border: Border(
                top: BorderSide(color: theme.colorScheme.outlineVariant),
              ),
            ),
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    _hPad + 2,
                    8,
                    _hPad + 2,
                    4,
                  ),
                  child: SizedBox(
                    height: 40,
                    child: TextField(
                      key: const ValueKey('emoji-search'),
                      controller: _query,
                      focusNode: _searchFocus,
                      onChanged: (_) => setState(() => _tonesFor = null),
                      textInputAction: TextInputAction.search,
                      // Picking an emoji is a press outside this box: it must not end the search.
                      onTapOutside: (_) {},
                      decoration: InputDecoration(
                        isDense: true,
                        hintText: l10n.emojiSearchHint,
                        prefixIcon: const Icon(Icons.search, size: 20),
                        border: const OutlineInputBorder(
                          borderRadius: BorderRadius.all(Radius.circular(999)),
                        ),
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: Spacing.spacing3,
                        ),
                      ),
                    ),
                  ),
                ),
                if (_rows != null) _tabs(l10n, theme),
                Expanded(child: _body(l10n, theme)),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _tabs(L10n l10n, ThemeData theme) {
    final hasRecent = _recent.any(_byEmoji.containsKey);
    final tabs = <(String, IconData, String)>[
      if (hasRecent) ('recent', Icons.access_time, l10n.emojiRecent),
      for (final g in kEmojiGroups) ('g$g', _groupIcon(g), _groupName(l10n, g)),
    ];
    final current = _active.isNotEmpty && tabs.any((t) => t.$1 == _active)
        ? _active
        : tabs.first.$1;
    return SizedBox(
      height: 40,
      child: Row(
        children: [
          for (final t in tabs)
            Expanded(
              child: Semantics(
                button: true,
                selected: !_searching && current == t.$1,
                label: t.$3,
                excludeSemantics: true,
                child: Tooltip(
                  message: t.$3,
                  child: InkWell(
                    key: ValueKey('emoji-tab-${t.$1}'),
                    canRequestFocus: false,
                    onTap: () => _goTo(t.$1),
                    child: Container(
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        border: Border(
                          bottom: BorderSide(
                            width: 2,
                            color: !_searching && current == t.$1
                                ? theme.colorScheme.primary
                                : Colors.transparent,
                          ),
                        ),
                      ),
                      child: Icon(
                        t.$2,
                        size: 20,
                        color: !_searching && current == t.$1
                            ? theme.colorScheme.primary
                            : theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _body(L10n l10n, ThemeData theme) {
    if (_failed) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(l10n.emojiLoadFailed, key: const ValueKey('emoji-failed')),
            TextButton(onPressed: _load, child: Text(l10n.emojiRetry)),
          ],
        ),
      );
    }
    if (_rows == null) {
      return Center(
        child: Text(l10n.emojiLoading, style: theme.textTheme.bodySmall),
      );
    }
    if (_searching) {
      final found = _index!.search(_query.text);
      if (found.isEmpty) {
        return Center(
          child: Text(l10n.emojiNoMatch, key: const ValueKey('emoji-none')),
        );
      }
      return LayoutBuilder(
        builder: (_, box) {
          final cols = _colsFor(box.maxWidth);
          return Stack(
            children: [
              ListView.builder(
                key: const ValueKey('emoji-results'),
                padding: const EdgeInsets.symmetric(horizontal: _hPad),
                itemCount: (found.length / cols).ceil(),
                itemExtent: _cell,
                itemBuilder: (_, i) => _row([
                  for (final r in found.skip(i * cols).take(cols))
                    _Cell(_shown(r), r),
                ], cols),
              ),
              if (_tonesFor != null) _toneBar(l10n, theme),
            ],
          );
        },
      );
    }
    return LayoutBuilder(
      builder: (_, box) {
        final cols = _colsFor(box.maxWidth);
        _layout(cols);
        return Stack(
          children: [
            NotificationListener<ScrollNotification>(
              onNotification: (n) {
                if (n is ScrollUpdateNotification) _onScroll();
                return false;
              },
              child: ListView.builder(
                key: const ValueKey('emoji-list'),
                controller: _scroll,
                padding: const EdgeInsets.symmetric(horizontal: _hPad),
                itemCount: _lines.length,
                itemExtentBuilder: (i, _) =>
                    _lines[i].section != null ? _headerHeight : _cell,
                itemBuilder: (_, i) {
                  final line = _lines[i];
                  final s = line.section;
                  if (s != null) {
                    return Align(
                      alignment: AlignmentDirectional.centerStart,
                      child: Padding(
                        padding: const EdgeInsetsDirectional.only(start: 4),
                        child: Text(
                          s == 'recent'
                              ? l10n.emojiRecent
                              : _groupName(l10n, int.parse(s.substring(1))),
                          style: theme.textTheme.labelLarge?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ),
                    );
                  }
                  return _row(line.cells, cols, recent: line.recent);
                },
              ),
            ),
            if (_tonesFor != null) _toneBar(l10n, theme),
          ],
        );
      },
    );
  }

  int _colsFor(double width) =>
      ((width - 2 * _hPad) / _cell).floor().clamp(4, 14);

  Widget _row(List<_Cell> cells, int cols, {bool recent = false}) => Row(
    children: [
      for (final c in cells)
        SizedBox(
          width: _cell,
          height: _cell,
          child: _button(c, recent: recent),
        ),
    ],
  );

  Widget _button(_Cell c, {bool recent = false}) {
    final hasTones = !recent && c.row.skins.isNotEmpty;
    return Semantics(
      button: true,
      label: c.row.annotation,
      excludeSemantics: true,
      child: Tooltip(
        message: c.row.annotation,
        waitDuration: const Duration(milliseconds: 600),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          supportedDevices: const {
            PointerDeviceKind.mouse,
            PointerDeviceKind.touch,
            PointerDeviceKind.stylus,
            PointerDeviceKind.trackpad,
          },
          onSecondaryTap: hasTones
              ? () => setState(() => _tonesFor = c.row)
              : null,
          onLongPress: hasTones
              ? () => setState(() => _tonesFor = c.row)
              : null,
          child: InkWell(
            key: ValueKey('emoji-${c.shown}'),
            // The message box keeps its caret: a press here must not take the focus off it.
            canRequestFocus: false,
            borderRadius: BorderRadius.circular(8),
            onTap: () => _choose(c.shown),
            child: Stack(
              alignment: Alignment.center,
              children: [
                Text(
                  c.shown,
                  style: emojiTextStyle(26),
                  textDirection: TextDirection.ltr,
                ),
                if (hasTones)
                  PositionedDirectional(
                    bottom: 5,
                    end: 5,
                    child: Container(
                      width: 4,
                      height: 4,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: Theme.of(context).colorScheme.onSurfaceVariant
                            .withValues(alpha: .6),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _toneBar(L10n l10n, ThemeData theme) {
    final row = _tonesFor!;
    final choices = <(int, String)>[
      (0, row.emoji),
      for (final s in row.skins) (s.tone, s.emoji),
    ];
    return Positioned(
      top: 4,
      left: 0,
      right: 0,
      child: Center(
        child: Material(
          key: const ValueKey('emoji-tones'),
          elevation: 4,
          borderRadius: BorderRadius.circular(12),
          color: theme.colorScheme.surface,
          child: Padding(
            padding: const EdgeInsets.all(4),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (final c in choices)
                  SizedBox(
                    width: 40,
                    height: 40,
                    child: Semantics(
                      button: true,
                      selected: (_tones[row.emoji] ?? 0) == c.$1,
                      label: c.$1 == 0
                          ? l10n.emojiDefaultTone
                          : '${l10n.emojiTones} ${c.$1}',
                      excludeSemantics: true,
                      child: InkWell(
                        key: ValueKey('emoji-tone-${c.$1}'),
                        canRequestFocus: false,
                        borderRadius: BorderRadius.circular(8),
                        onTap: () => _chooseTone(row, c.$1),
                        child: Center(
                          child: Text(
                            c.$2,
                            style: emojiTextStyle(24),
                            textDirection: TextDirection.ltr,
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
