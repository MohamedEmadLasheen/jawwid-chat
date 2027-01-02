import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../l10n/app_localizations.dart';
import '../../chat_info/presentation/info_common.dart';
import '../../schedule_views/domain/saved_schedule_view.dart';
import '../application/schedule_providers.dart';

/// PD-38: the filters saved on the server under a name. Choosing one applies it; a refusal is shown in the server's words.
Future<void> showSavedViewsSheet(
  BuildContext context, {
  required void Function(SavedScheduleView) onApply,
  required SavedScheduleView Function(String name) current,
}) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (sheet) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(sheet).bottom),
      child: _Saved(onApply: onApply, current: current),
    ),
  );
}

class _Saved extends ConsumerStatefulWidget {
  const _Saved({required this.onApply, required this.current});
  final void Function(SavedScheduleView) onApply;
  final SavedScheduleView Function(String name) current;

  @override
  ConsumerState<_Saved> createState() => _SavedState();
}

class _SavedState extends ConsumerState<_Saved> {
  final _name = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() job) async {
    final l10n = L10n.of(context);
    setState(() => _error = null);
    try {
      await job();
    } catch (e) {
      if (mounted) setState(() => _error = refusalText(e, l10n));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final views = ref.watch(savedViewsProvider);
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(20, 0, 20, 4),
          child: Text(l10n.mgsSavedViews, style: theme.textTheme.titleMedium),
        ),
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(20, 0, 20, 8),
          child: Text(l10n.mgsSavedViewsHint, style: theme.textTheme.bodySmall),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Row(
            children: [
              Expanded(child: TextField(controller: _name, decoration: InputDecoration(hintText: l10n.mgsViewNamePlaceholder))),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: () => _run(() async {
                  final name = _name.text.trim();
                  if (name.isEmpty) return;
                  await ref.read(savedViewsProvider.notifier).save(widget.current(name));
                  _name.clear();
                }),
                child: Text(l10n.mgsViewSave),
              ),
            ],
          ),
        ),
        if (_error != null)
          Padding(padding: const EdgeInsets.all(20), child: Text(_error!, style: TextStyle(color: theme.colorScheme.error))),
        Flexible(
          child: views.when(
            loading: () => const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
            error: (e, _) => Padding(padding: const EdgeInsets.all(20), child: Text(refusalText(e, l10n))),
            data: (list) => ListView(
              shrinkWrap: true,
              children: [
                for (final v in list)
                  ListTile(
                    title: Text(v.name),
                    onTap: () {
                      widget.onApply(v);
                      Navigator.of(context).pop();
                    },
                    trailing: IconButton(
                      tooltip: l10n.mgsViewDelete,
                      icon: const Icon(Icons.delete_outline),
                      onPressed: () => _run(() => ref.read(savedViewsProvider.notifier).remove(v.id)),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
