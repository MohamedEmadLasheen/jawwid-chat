import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../core/errors/app_error.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../application/management_home_providers.dart';
import '../domain/management_home.dart';

/// Opens [location] the way every row of the home does: a tab is gone to, anything else is pushed with a Back.
void openHomeTarget(BuildContext context, String location) =>
    openFromOverlay(GoRouter.of(context), location);

String countLabel(DashTile tile) =>
    tile.capped ? '${tile.count}+' : '${tile.count}';

enum HomeTone { neutral, warning, danger }

/// A titled white card of the home.
class HomeCard extends StatelessWidget {
  const HomeCard({
    super.key,
    required this.title,
    required this.children,
    this.count,
    this.trailing,
    this.cardKey,
  });

  final String title;
  final int? count;
  final Widget? trailing;
  final List<Widget> children;
  final Key? cardKey;

  @override
  Widget build(BuildContext context) {
    final tokens = JawwidTokens.of(context);
    final theme = Theme.of(context);
    // A Material, not a decorated box: the rows inside are ListTiles and InkWells that paint on it.
    return Container(
      key: cardKey,
      margin: const EdgeInsetsDirectional.fromSTEB(
        Spacing.spacing5,
        Spacing.spacing3,
        Spacing.spacing5,
        Spacing.spacing3,
      ),
      child: Material(
        color: tokens.colorSurfaceRaised,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: tokens.colorBorderSubtle),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsetsDirectional.fromSTEB(
                Spacing.spacing4,
                Spacing.spacing4,
                Spacing.spacing4,
                Spacing.spacing2,
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      title,
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  if (count != null && count! > 0)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: Spacing.spacing3,
                        vertical: Spacing.spacing1,
                      ),
                      decoration: BoxDecoration(
                        color: tokens.colorStatusDangerBg,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        '$count',
                        style: theme.textTheme.labelLarge?.copyWith(
                          color: tokens.colorStatusDangerFg,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ?trailing,
                ],
              ),
            ),
            ...children,
            const SizedBox(height: Spacing.spacing2),
          ],
        ),
      ),
    );
  }
}

/// One line of a card that opens its place: icon, words, the number, and a chevron that says it opens.
class HomeRow extends StatelessWidget {
  const HomeRow({
    super.key,
    required this.icon,
    required this.label,
    required this.count,
    required this.location,
    this.subtitle,
    this.leading,
  });

  final IconData icon;
  final String label;
  final String? subtitle;
  final String count;
  final String location;
  final Widget? leading;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    return InkWell(
      onTap: () => openHomeTarget(context, location),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 48),
        child: Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(
            Spacing.spacing4,
            Spacing.spacing3,
            Spacing.spacing4,
            Spacing.spacing3,
          ),
          child: Row(
            children: [
              leading ?? Icon(icon, color: tokens.colorAccentStrong),
              const SizedBox(width: Spacing.spacing4),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(label, style: theme.textTheme.bodyLarge),
                    if (subtitle != null)
                      Text(subtitle!, style: theme.textTheme.bodySmall),
                  ],
                ),
              ),
              const SizedBox(width: Spacing.spacing3),
              Text(
                count,
                style: theme.textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(width: Spacing.spacing2),
              Icon(Icons.chevron_right, color: tokens.colorTextSecondary),
            ],
          ),
        ),
      ),
    );
  }
}

/// A number with its name that opens the place that resolves it. The tone is never the only signal: the icon and the
/// words say what it is, the tone only says it is waiting.
class CountTile extends StatelessWidget {
  const CountTile({
    super.key,
    required this.tileKey,
    required this.icon,
    required this.label,
    required this.tile,
    required this.location,
    this.tone = HomeTone.neutral,
  });

  final String tileKey;
  final IconData icon;
  final String label;
  final DashTile tile;
  final String location;
  final HomeTone tone;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final theme = Theme.of(context);
    final hot = tile.count > 0 ? tone : HomeTone.neutral;
    final (fg, bg) = switch (hot) {
      HomeTone.danger => (
        tokens.colorStatusDangerFg,
        tokens.colorStatusDangerBg,
      ),
      HomeTone.warning => (
        tokens.colorStatusWarningFg,
        tokens.colorStatusWarningBg,
      ),
      HomeTone.neutral => (tokens.colorTextPrimary, tokens.colorSurfaceMuted),
    };
    return Semantics(
      button: true,
      label: l10n.mgHomeTileCount(label, countLabel(tile)),
      child: ExcludeSemantics(
        child: Material(
          color: bg,
          borderRadius: BorderRadius.circular(14),
          child: InkWell(
            key: ValueKey('home-tile-$tileKey'),
            borderRadius: BorderRadius.circular(14),
            onTap: () => openHomeTarget(context, location),
            child: Padding(
              padding: const EdgeInsets.all(Spacing.spacing4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(icon, color: fg, size: 22),
                  const SizedBox(height: Spacing.spacing2),
                  Text(
                    countLabel(tile),
                    style: theme.textTheme.headlineSmall?.copyWith(
                      color: fg,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  Text(
                    label,
                    style: theme.textTheme.bodySmall?.copyWith(color: fg),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A part that could not be read: it says so and offers to try again. A part the server refuses is not drawn at all.
class PartFailed extends StatelessWidget {
  const PartFailed({super.key, required this.onRetry});

  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(
        Spacing.spacing5,
        Spacing.spacing3,
        Spacing.spacing5,
        Spacing.spacing3,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          JawwidBanner(
            message: l10n.mgHomeLoadFailed,
            tone: JawwidBannerTone.warning,
          ),
          TextButton(
            key: const ValueKey('home-part-retry'),
            onPressed: onRetry,
            child: Text(l10n.retryAction),
          ),
        ],
      ),
    );
  }
}

/// "Today": the numbers of the day the server returned for this viewer, each opening its own place. Used by the home and
/// by the tasks screen. A number the server left out is not drawn.
class TodayTiles extends ConsumerWidget {
  const TodayTiles({super.key});

  static const _lessonsToday = [
    'lessons.today_upcoming',
    'lessons.today_unreported',
    'lessons.today_held',
    'lessons.today_student_absent',
    'lessons.today_teacher_absent',
    'lessons.today_cancelled',
  ];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final lessons = ref.watch(dashSectionProvider('lessons'));
    final billing = ref.watch(dashSectionProvider('billing'));
    final structure = ref.watch(dashSectionProvider('structure'));

    final l = lessons.value;
    final b = billing.value;
    final s = structure.value;
    final failed = [
      lessons,
      billing,
      structure,
    ].any((a) => a.hasError && !isAbsent(a.error!));

    final todayParts = [for (final k in _lessonsToday) ?l?[k]];
    final tiles = <Widget>[
      if (todayParts.isNotEmpty)
        CountTile(
          tileKey: 'lessons.today',
          icon: Icons.event_outlined,
          label: l10n.mgHomeTileLessons,
          tile: DashTile(
            count: todayParts.fold(0, (a, t) => a + t.count),
            capped: todayParts.any((t) => t.capped),
          ),
          location: '/manage/schedule',
        ),
      if (l?['lessons.needs_outcome'] case final t?)
        CountTile(
          tileKey: 'lessons.needs_outcome',
          icon: Icons.assignment_late_outlined,
          label: l10n.mgHomeTileNoResult,
          tile: t,
          tone: HomeTone.warning,
          location: HomeTarget.web(ManageWebPage.needsAction),
        ),
      if (l?['lessons.today_teacher_absent'] case final t?)
        CountTile(
          tileKey: 'lessons.today_teacher_absent',
          icon: Icons.person_off_outlined,
          label: l10n.mgHomeTileTeacherAbsent,
          tile: t,
          tone: HomeTone.danger,
          location: '/manage/schedule',
        ),
      if (b?['instalments.overdue'] case final t?)
        CountTile(
          tileKey: 'instalments.overdue',
          icon: Icons.event_busy_outlined,
          label: l10n.mgHomeTileOverdue,
          tile: t,
          tone: HomeTone.danger,
          location: HomeTarget.web(ManageWebPage.instalments),
        ),
      if (b?['receipts.pending'] case final t?)
        CountTile(
          tileKey: 'receipts.pending',
          icon: Icons.receipt_long_outlined,
          label: l10n.mgHomeTileReceipts,
          tile: t,
          tone: HomeTone.warning,
          location: HomeTarget.web(ManageWebPage.receipts),
        ),
      if (s?['learners.unsupervised'] case final t?)
        CountTile(
          tileKey: 'learners.unsupervised',
          icon: Icons.supervisor_account_outlined,
          label: l10n.mgHomeTileUnsupervised,
          tile: t,
          tone: HomeTone.warning,
          location: HomeTarget.web(ManageWebPage.unsupervised),
        ),
    ];
    if (tiles.isEmpty && !failed) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(
            Spacing.spacing5,
            Spacing.spacing4,
            Spacing.spacing5,
            Spacing.spacing2,
          ),
          child: Text(
            l10n.mgHomeTodayTitle,
            style: Theme.of(context).textTheme.titleMedium
                ?.copyWith(fontWeight: FontWeight.w700),
          ),
        ),
        if (tiles.isNotEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
            child: LayoutBuilder(
              builder: (context, box) {
                // Large text or a narrow phone: two across, so a number and its words never truncate.
                final big =
                    MediaQuery.textScalerOf(context).scale(16) > 20 ||
                    box.maxWidth < 330;
                final columns = big ? 2 : 3;
                const gap = Spacing.spacing3;
                final width = (box.maxWidth - gap * (columns - 1)) / columns;
                return Wrap(
                  spacing: gap,
                  runSpacing: gap,
                  children: [
                    for (final t in tiles) SizedBox(width: width, child: t),
                  ],
                );
              },
            ),
          ),
        if (failed)
          PartFailed(
            onRetry: () {
              ref.invalidate(dashSectionProvider);
            },
          ),
      ],
    );
  }
}

/// The error a screen shows when something it needs could not be read at all.
Widget loadError(BuildContext context, Object error, VoidCallback retry) {
  final l10n = L10n.of(context);
  return JawwidErrorView(
    title: l10n.mgHomeLoadFailed,
    retryLabel: error is AppError && error.kind != AppErrorKind.forbidden
        ? l10n.retryAction
        : null,
    onRetry: retry,
  );
}
