import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/utils/text_direction.dart';

/// PD-63 stage 4: where a parent's composer was, when the package has no lessons left. The group stays readable; this says
/// so in plain words, what the package covered, and how to renew. No code, flag or internal state name is ever shown.
class PackageClosedPanel extends StatelessWidget {
  const PackageClosedPanel({super.key, required this.closure, this.onOpenSubscriptions});

  final PackageClosure closure;

  /// Opens Packages at the child; null hides the button.
  final ValueChanged<String>? onOpenSubscriptions;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final fg = tokens.colorStatusInfoFg;
    String day(DateTime d) => DateFormat.yMMMd(locale).format(d);

    // Group package lock: the group shows ONLY the server's notice (the parent's renewal text, or a teacher's "{student} is
    // stopped until renewal"). An older server sends none; the fuller text below is then the fallback.
    final notice = closure.noticeFor(Localizations.localeOf(context).languageCode);
    if (notice != null && notice.isNotEmpty) {
      return DecoratedBox(
        key: const ValueKey('package-closed-panel'),
        decoration: BoxDecoration(
          color: tokens.colorStatusInfoBg,
          border: Border(top: BorderSide(color: tokens.colorBorderSubtle)),
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4, vertical: Spacing.spacing3),
          child: Row(children: [
            Icon(Icons.lock_outline, size: 20, color: fg),
            const SizedBox(width: Spacing.spacing2),
            Expanded(
              child: ContentText(
                notice,
                key: const ValueKey('package-closed-notice'),
                style: theme.textTheme.bodyMedium?.copyWith(color: fg, fontWeight: FontWeight.w600),
              ),
            ),
          ]),
        ),
      );
    }

    return DecoratedBox(
      key: const ValueKey('package-closed-panel'),
      decoration: BoxDecoration(
        color: tokens.colorStatusInfoBg,
        border: Border(top: BorderSide(color: tokens.colorBorderSubtle)),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4, vertical: Spacing.spacing3),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(children: [
              Icon(Icons.event_available_outlined, size: 20, color: fg),
              const SizedBox(width: Spacing.spacing2),
              Expanded(
                child: Text(l10n.packageClosedTitle,
                    style: theme.textTheme.titleSmall?.copyWith(color: fg, fontWeight: FontWeight.w700)),
              ),
            ]),
            const SizedBox(height: Spacing.spacing2),
            Text(l10n.packageClosedRead, style: theme.textTheme.bodyMedium?.copyWith(color: fg)),
            for (final c in closure.children)
              if (c.lessonsIncluded != null)
                Padding(
                  key: ValueKey('package-closed-child-${c.id}'),
                  padding: const EdgeInsets.only(top: Spacing.spacing2),
                  child: ContentText(
                    c.startsOn != null && c.endsOn != null
                        ? l10n.packageClosedCovered(c.name, c.lessonsIncluded!, day(c.startsOn!), day(c.endsOn!))
                        : l10n.packageClosedCoveredShort(c.name, c.lessonsIncluded!),
                    style: theme.textTheme.bodyMedium?.copyWith(color: fg, fontWeight: FontWeight.w600),
                  ),
                ),
            const SizedBox(height: Spacing.spacing2),
            Text(l10n.packageClosedHow, style: theme.textTheme.bodyMedium?.copyWith(color: fg)),
            if (onOpenSubscriptions != null && closure.children.isNotEmpty) ...[
              const SizedBox(height: Spacing.spacing3),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: FilledButton(
                  key: const ValueKey('package-closed-open'),
                  onPressed: () => onOpenSubscriptions!(closure.children.first.id),
                  child: Text(l10n.lockBannerOpenSubscriptions),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
