import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../payroll/presentation/payroll_format.dart';

/// The first month the supervisor month (PD-103) exists for: the server refuses earlier ones.
const svmFirstMonth = '2027-01';

/// Opens an Academy place the way every row of the management tabs does: a tab is gone to, the rest is pushed
/// with a Back.
void openAcademyPlace(BuildContext context, String location) =>
    openFromOverlay(GoRouter.of(context), location);

/// One amount per currency as paid ("AED 18,000 + USD 500"); each currency alone, never converted.
String paidText(Map<String, int> byCurrency, String locale) =>
    byCurrency.entries.map((e) => payMoney(e.value, e.key, locale)).join(' + ');

/// A month switcher (previous / month / next). [minMonth] stops going back past the first month that exists.
class AcademyMonthBar extends StatelessWidget {
  const AcademyMonthBar({super.key, required this.month, required this.onChange, this.minMonth});
  final String month;
  final ValueChanged<String> onChange;
  final String? minMonth;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    final rtl = Directionality.of(context) == TextDirection.rtl;
    final canGoBack = minMonth == null || month.compareTo(minMonth!) > 0;
    return Row(
      children: [
        IconButton(
          key: const ValueKey('ac-month-prev'),
          tooltip: l10n.prMonthPrev,
          icon: Icon(rtl ? Icons.chevron_right : Icons.chevron_left),
          onPressed: canGoBack ? () => onChange(shiftMonth(month, -1)) : null,
        ),
        Expanded(
          child: Semantics(
            label: l10n.prMonth,
            child: Text(
              monthTitle(month, locale),
              key: const ValueKey('ac-month'),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
          ),
        ),
        IconButton(
          key: const ValueKey('ac-month-next'),
          tooltip: l10n.prMonthNext,
          icon: Icon(rtl ? Icons.chevron_left : Icons.chevron_right),
          onPressed: () => onChange(shiftMonth(month, 1)),
        ),
      ],
    );
  }
}

/// A titled block of a detail screen.
class AcademySection extends StatelessWidget {
  const AcademySection({super.key, required this.title, required this.children, this.sectionKey});
  final String title;
  final List<Widget> children;
  final Key? sectionKey;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      key: sectionKey,
      padding: const EdgeInsetsDirectional.only(top: Spacing.spacing5),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Semantics(
            header: true,
            child: Text(title, style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
          ),
          const SizedBox(height: Spacing.spacing3),
          ...children,
        ],
      ),
    );
  }
}

/// A white card with a tappable body (an entry into another place). The whole card is the target.
class AcademyCard extends StatelessWidget {
  const AcademyCard({super.key, required this.child, this.onTap, this.tint});
  final Widget child;
  final VoidCallback? onTap;
  final Color? tint;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsetsDirectional.only(bottom: Spacing.spacing3),
      child: Material(
        color: tint ?? scheme.surfaceContainerLow,
        shape: RoundedRectangleBorder(borderRadius: Radii.card, side: BorderSide(color: scheme.outlineVariant)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: child),
        ),
      ),
    );
  }
}

/// A numbers line: label on the start side, value (always left-to-right) on the end side.
class FigureRow extends StatelessWidget {
  const FigureRow({super.key, required this.label, required this.value, this.strong = false});
  final String label;
  final String value;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.bodyMedium?.copyWith(fontWeight: strong ? FontWeight.w700 : null);
    return Padding(
      padding: const EdgeInsetsDirectional.symmetric(vertical: Spacing.spacing2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: Text(label, style: style)),
          const SizedBox(width: Spacing.spacing3),
          Flexible(child: Text(value, style: style, textAlign: TextAlign.end, textDirection: TextDirection.ltr)),
        ],
      ),
    );
  }
}
