import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/router.dart' show openFromOverlay;
import '../../../../design/tokens.dart';
import '../../../../design/widgets/state_views.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../shared/utils/text_direction.dart';
import '../../../chat_info/presentation/info_common.dart' show refusalText;
import '../../presentation/home_widgets.dart' show openHomeTarget;

/// Opens [location] the way the management home does: a tab is gone to, anything else is pushed with a Back.
void openDeptTarget(BuildContext context, String location) => openHomeTarget(context, location);

/// Closes the sheet [context] is in, then opens [location] (the router is taken before the sheet goes away).
void closeSheetAndOpen(BuildContext context, String location) {
  final router = GoRouter.of(context);
  Navigator.of(context).pop();
  openFromOverlay(router, location);
}

/// A small filled label (a state, a count). The words carry the meaning; the tone only says how urgent.
class DeptChip extends StatelessWidget {
  const DeptChip(this.text, {super.key, this.tone = DeptTone.neutral});
  final String text;
  final DeptTone tone;

  @override
  Widget build(BuildContext context) {
    final tokens = JawwidTokens.of(context);
    final (fg, bg) = switch (tone) {
      DeptTone.danger => (tokens.colorStatusDangerFg, tokens.colorStatusDangerBg),
      DeptTone.warning => (tokens.colorStatusWarningFg, tokens.colorStatusWarningBg),
      DeptTone.good => (tokens.colorStatusSuccessFg, tokens.colorStatusSuccessBg),
      DeptTone.info => (tokens.colorStatusInfoFg, tokens.colorStatusInfoBg),
      DeptTone.neutral => (tokens.colorStatusNeutralFg, tokens.colorStatusNeutralBg),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3, vertical: 2),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(10)),
      child: Text(text, style: Theme.of(context).textTheme.labelSmall?.copyWith(color: fg, fontWeight: FontWeight.w700)),
    );
  }
}

enum DeptTone { neutral, info, good, warning, danger }

/// One tappable line: leading icon or widget, title, optional second line and chips, and a chevron that says it opens.
class DeptRow extends StatelessWidget {
  const DeptRow({super.key, required this.title, required this.onTap, this.icon, this.leading, this.subtitle, this.chips = const [], this.trailing, this.semanticsLabel});

  final String title;
  final String? subtitle;
  final IconData? icon;
  final Widget? leading;
  final List<Widget> chips;
  final Widget? trailing;
  final String? semanticsLabel;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    return Semantics(
      button: true,
      label: semanticsLabel,
      child: InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 56),
          child: Padding(
            padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing4, Spacing.spacing3, Spacing.spacing4, Spacing.spacing3),
            child: Row(
              children: [
                leading ?? (icon == null ? const SizedBox.shrink() : Icon(icon, color: tokens.colorAccentStrong)),
                if (leading != null || icon != null) const SizedBox(width: Spacing.spacing4),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      ContentText(title, style: theme.textTheme.bodyLarge),
                      if (subtitle != null) ContentText(subtitle!, style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorTextSecondary)),
                      if (chips.isNotEmpty) Padding(padding: const EdgeInsets.only(top: Spacing.spacing2), child: Wrap(spacing: Spacing.spacing2, runSpacing: Spacing.spacing1, children: chips)),
                    ],
                  ),
                ),
                if (trailing != null) ...[const SizedBox(width: Spacing.spacing3), trailing!],
                const SizedBox(width: Spacing.spacing2),
                Icon(Icons.chevron_right, color: tokens.colorTextSecondary),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The states every list owes: loading, the server's own refusal or failure with a retry, empty, or the content.
class DeptAsync<T> extends StatelessWidget {
  const DeptAsync({super.key, required this.value, required this.onRetry, required this.builder, this.isEmpty, this.emptyText});

  final AsyncValue<T> value;
  final VoidCallback onRetry;
  final Widget Function(BuildContext, T) builder;
  final bool Function(T)? isEmpty;
  final String? emptyText;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return value.when(
      loading: () => const JawwidLoadingView(),
      error: (e, _) => JawwidErrorView(title: refusalText(e, l10n), retryLabel: l10n.retryAction, onRetry: onRetry),
      data: (data) => isEmpty != null && isEmpty!(data) && emptyText != null ? JawwidEmptyView(title: emptyText!, icon: Icons.inbox_outlined) : builder(context, data),
    );
  }
}

/// A section title inside a list.
class DeptHeader extends StatelessWidget {
  const DeptHeader(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing5, Spacing.spacing5, Spacing.spacing2),
    child: Text(text, style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
  );
}
