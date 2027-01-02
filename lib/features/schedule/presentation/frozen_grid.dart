import 'package:flutter/material.dart';

/// One row of a [FrozenGrid]: the frozen head (a name, a day) and the track that scrolls sideways.
class FrozenRow {
  const FrozenRow({required this.height, required this.head, required this.track, this.key});
  final double height;
  final Widget head;
  final Widget track;
  final Object? key;
}

/// A true two-axis grid for a phone: the head column stays at the start while the tracks scroll sideways, and the top rows
/// (time axis, counts) stay on top while the rows scroll down. Both axes are ONE scroll each: the rows are built lazily
/// (`ListView.builder` with exact heights), so a board with 100 teachers and a thousand lessons only builds what is on
/// screen. Everything uses start/end, so `Directionality` mirrors the whole grid (head on the right in Arabic).
class FrozenGrid extends StatefulWidget {
  const FrozenGrid({
    super.key,
    required this.headWidth,
    required this.trackWidth,
    required this.topRows,
    required this.rows,
    this.initialOffset = 0,
    this.overlay,
    this.verticalController,
    this.horizontalController,
    this.onHorizontalReady,
  });

  final double headWidth;
  final double trackWidth;

  /// Rows that stay on top (drawn in this order, above the scrolling rows).
  final List<FrozenRow> topRows;
  final List<FrozenRow> rows;

  /// The sideways offset the grid opens at.
  final double initialOffset;

  /// Drawn over the tracks and scrolling with them (the "now" line). Gets the track area's width.
  final Widget? overlay;
  final ScrollController? verticalController;
  final ScrollController? horizontalController;
  final void Function(ScrollController)? onHorizontalReady;

  @override
  State<FrozenGrid> createState() => _FrozenGridState();
}

class _FrozenGridState extends State<FrozenGrid> {
  late final ScrollController _tracks = widget.verticalController ?? ScrollController();
  final ScrollController _heads = ScrollController();
  late final ScrollController _h = widget.horizontalController ?? ScrollController(initialScrollOffset: widget.initialOffset);
  bool _syncing = false;

  @override
  void initState() {
    super.initState();
    _tracks.addListener(_fromTracks);
    _heads.addListener(_fromHeads);
    widget.onHorizontalReady?.call(_h);
  }

  void _fromTracks() => _mirror(_tracks, _heads);
  void _fromHeads() => _mirror(_heads, _tracks);

  void _mirror(ScrollController from, ScrollController to) {
    if (_syncing || !from.hasClients || !to.hasClients) return;
    if ((to.offset - from.offset).abs() < 0.5) return;
    _syncing = true;
    to.jumpTo(from.offset.clamp(to.position.minScrollExtent, to.position.maxScrollExtent));
    _syncing = false;
  }

  @override
  void dispose() {
    _tracks.removeListener(_fromTracks);
    _heads.removeListener(_fromHeads);
    if (widget.verticalController == null) _tracks.dispose();
    _heads.dispose();
    if (widget.horizontalController == null) _h.dispose();
    super.dispose();
  }

  double get _topHeight => widget.topRows.fold(0.0, (n, r) => n + r.height);

  @override
  Widget build(BuildContext context) {
    final rows = widget.rows;
    final theme = Theme.of(context);
    // Rows of one height (the students board) use a fixed extent: a per-row extent builder makes every layout walk the
    // rows from the top, which for thousands of rows costs several times the frame budget.
    final uniform = rows.isNotEmpty && rows.every((r) => r.height == rows.first.height);
    Widget list(bool heads) => ListView.builder(
      controller: heads ? _heads : _tracks,
      padding: EdgeInsets.zero,
      itemCount: rows.length,
      itemExtent: uniform ? rows.first.height : null,
      itemExtentBuilder: uniform ? null : (i, _) => rows[i].height,
      itemBuilder: (context, i) => RepaintBoundary(key: ValueKey(rows[i].key ?? i), child: SizedBox(height: rows[i].height, child: heads ? rows[i].head : rows[i].track)),
    );

    // A phone with large text and the tools open can leave the grid less room than its own top rows: draw nothing rather
    // than overflow (the tools fold away, or scroll, to give it back).
    return LayoutBuilder(builder: (context, box) => box.maxHeight < _topHeight + 1 ? const SizedBox.shrink() : _frame(context, rows, theme, list));
  }

  Widget _frame(BuildContext context, List<FrozenRow> rows, ThemeData theme, Widget Function(bool) list) {
    return Row(
      children: [
        SizedBox(
          width: widget.headWidth,
          child: Column(
            children: [
              for (final r in widget.topRows) SizedBox(height: r.height, child: r.head),
              Expanded(child: list(true)),
            ],
          ),
        ),
        VerticalDivider(width: 1, thickness: 1, color: theme.dividerColor),
        Expanded(
          child: SingleChildScrollView(
            controller: _h,
            scrollDirection: Axis.horizontal,
            child: SizedBox(
              width: widget.trackWidth,
              child: Stack(
                children: [
                  Column(
                    children: [
                      for (final r in widget.topRows) SizedBox(height: r.height, child: r.track),
                      Expanded(child: list(false)),
                    ],
                  ),
                  if (widget.overlay != null)
                    PositionedDirectional(top: _topHeight, bottom: 0, start: 0, end: 0, child: IgnorePointer(child: widget.overlay)),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}
