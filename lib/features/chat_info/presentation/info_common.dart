import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';

/// What to tell the person when a request was refused: the server's own words when it sent any
/// (`AppError.serverMessage`), else the app's plain message for that kind of failure. Never a raw code.
String refusalText(Object error, L10n l10n) {
  if (error is AppError) {
    final said = error.serverMessage;
    if (said != null && said.trim().isNotEmpty) return said;
    return ErrorPresenter.present(error, l10n).title;
  }
  return l10n.ciActionFailed;
}

/// A titled block of the information page.
class InfoSection extends StatelessWidget {
  const InfoSection({super.key, required this.title, required this.children, this.trailing});

  final String title;
  final List<Widget> children;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing4, Spacing.spacing4, Spacing.spacing4, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text(title, style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
              if (trailing != null) Flexible(child: trailing!),
            ],
          ),
          const SizedBox(height: Spacing.spacing2),
          ...children,
        ],
      ),
    );
  }
}

/// A calm line of explanation or a refusal, above the actions it explains.
class InfoNote extends StatelessWidget {
  const InfoNote(this.text, {super.key, this.error = false});

  final String text;
  final bool error;

  @override
  Widget build(BuildContext context) {
    final tokens = JawwidTokens.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: Spacing.spacing2),
      child: Text(
        text,
        style: Theme.of(context).textTheme.bodyMedium?.copyWith(color: error ? tokens.colorStatusDangerFg : tokens.colorTextSecondary),
      ),
    );
  }
}

/// `YYYY-MM-DD` of the person's own calendar day, never shifted by a zone.
String calendarDay(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

DateTime? parseDay(String? s) {
  if (s == null || s.length < 10) return null;
  return DateTime.tryParse(s.substring(0, 10));
}

/// A day, long, in the reader's language (`12 Jan 2027` / `١٢ يناير ٢٠٢٧`).
String dayLabel(BuildContext context, String? iso) {
  final d = parseDay(iso);
  if (d == null) return iso ?? '';
  return DateFormat.yMMMd(Localizations.localeOf(context).toLanguageTag()).format(d);
}

/// Weekday name for ISO 1 (Monday) .. 7 (Sunday); 0 reads as Sunday too.
String weekdayName(BuildContext context, int weekday) {
  final w = weekday == 0 ? 7 : weekday;
  return DateFormat.EEEE(Localizations.localeOf(context).toLanguageTag()).format(DateTime(2024, 1, w));
}

/// Opens a bottom sheet that rises above the keyboard and scrolls, for a form.
Future<T?> showInfoSheet<T>(BuildContext context, WidgetBuilder builder) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (sheetContext) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(sheetContext).bottom),
      child: builder(sheetContext),
    ),
  );
}
