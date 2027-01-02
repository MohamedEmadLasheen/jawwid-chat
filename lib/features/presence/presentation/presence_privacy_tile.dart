import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../l10n/app_localizations.dart';
import '../data/presence_privacy_repository.dart';

/// PD-37: "Hide my last seen" in Settings (staff only; the server refuses anyone else). WhatsApp's switch, both
/// ways: on, nobody sees this person's last seen and they see nobody's. Online stays visible either way. Saved at
/// once; a refusal from the server is shown and the switch goes back.
class PresencePrivacyTile extends ConsumerStatefulWidget {
  const PresencePrivacyTile({super.key});

  @override
  ConsumerState<PresencePrivacyTile> createState() => _PresencePrivacyTileState();
}

class _PresencePrivacyTileState extends ConsumerState<PresencePrivacyTile> {
  bool? _hidden;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    ref.read(presencePrivacyRepositoryProvider).hideLastSeen().then((v) {
      if (mounted) setState(() => _hidden = v);
    }, onError: (Object _) {});
  }

  Future<void> _set(bool hide) async {
    final before = _hidden;
    setState(() {
      _hidden = hide;
      _saving = true;
      _error = null;
    });
    try {
      final saved = await ref.read(presencePrivacyRepositoryProvider).setHideLastSeen(hide);
      if (mounted) setState(() => _hidden = saved);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _hidden = before;
        _error = ErrorPresenter.present(
          error is AppError ? error : const AppError(AppErrorKind.unknown),
          L10n.of(context),
        ).title;
      });
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    // Nothing until the server has said what it holds: a switch must never show a guess.
    final hidden = _hidden;
    if (hidden == null) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    return Column(
      children: [
        SwitchListTile(
          key: const ValueKey('settings-hide-last-seen'),
          secondary: const Icon(Icons.visibility_off_outlined),
          title: Text(l10n.hideLastSeenTitle),
          subtitle: Text(l10n.hideLastSeenHint),
          value: hidden,
          onChanged: _saving ? null : _set,
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsetsDirectional.only(start: 72, end: 16, bottom: 8),
            child: Align(
              alignment: AlignmentDirectional.centerStart,
              child: Text(
                _error!,
                key: const ValueKey('settings-hide-last-seen-error'),
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          ),
      ],
    );
  }
}
