import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../domain/applicant_models.dart';
import 'applicant_format.dart';

/// A new teacher's sign-in, shown once (the web's `FirstLoginCodeDialog`): the code only when the server sent one (a
/// teachers' supervisor's answer carries none), otherwise whether it was e-mailed or already issued.
Future<void> showApplicantFirstLogin(BuildContext context, ApplicantFirstLogin login) {
  final l10n = L10n.of(context);
  final theme = Theme.of(context);
  return showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (context) => AlertDialog(
      key: const ValueKey('ap-first-login'),
      title: Text(l10n.apFirstLoginTitle),
      content: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (login.code != null) ...[
              Text(l10n.apFirstLoginHint),
              const SizedBox(height: Spacing.spacing4),
              Text(l10n.apSignInLabel, style: theme.textTheme.labelLarge),
              SelectableText(login.signIn, textDirection: TextDirection.ltr),
              const SizedBox(height: Spacing.spacing3),
              Text(l10n.apCodeLabel, style: theme.textTheme.labelLarge),
              SelectableText(login.code!, key: const ValueKey('ap-first-login-code'), textDirection: TextDirection.ltr, style: theme.textTheme.titleLarge),
              if (login.expiresAt != null) ...[
                const SizedBox(height: Spacing.spacing3),
                Text(l10n.apCodeValidUntil(dateTimeShort(login.expiresAt!, context))),
              ],
              Text(login.emailed ? l10n.apCodeEmailed : l10n.apCodeNotEmailed),
            ] else if (login.alreadyIssued)
              Text(l10n.apCodeAlreadyIssued)
            else
              Text(login.emailed ? l10n.apCodeEmailed : l10n.apCodeAskManager),
          ],
        ),
      ),
      actions: [TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l10n.apDone))],
    ),
  );
}
