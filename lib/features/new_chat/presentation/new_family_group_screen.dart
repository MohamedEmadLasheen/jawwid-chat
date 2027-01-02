import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../conversations/application/conversations_controller.dart';
import '../application/new_chat_providers.dart';
import '../data/new_chat_repository.dart';

/// New family group (NewFamilyGroupDialog.tsx): family, then children who share one supervisor, parents, teachers,
/// an optional name. The lists are exactly what `GET /org/group-candidates` says this person acts for; the creation
/// request re-checks every person, and a refusal is shown as the server worded it.
class NewFamilyGroupScreen extends ConsumerStatefulWidget {
  const NewFamilyGroupScreen({super.key, required this.onCreated});

  final void Function(String conversationId) onCreated;

  @override
  ConsumerState<NewFamilyGroupScreen> createState() => _NewFamilyGroupScreenState();
}

class _NewFamilyGroupScreenState extends ConsumerState<NewFamilyGroupScreen> {
  final _title = TextEditingController();
  FamilyCandidate? _family;
  final _children = <String>{};
  Set<String>? _parents; // null = the defaults (every parent who may be messaged)
  Set<String>? _teachers; // null = the defaults (every teacher of the chosen children)
  bool _touched = false;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _title.dispose();
    super.dispose();
  }

  List<FamilyChild> get _chosen => [
    for (final c in _family?.children ?? const <FamilyChild>[])
      if (_children.contains(c.id)) c,
  ];

  /// One supervisor per group: the first child chosen fixes it.
  String? get _supervisorId => _chosen.isEmpty ? null : _chosen.first.supervisor.id;

  List<NamedRef> get _teacherOptions {
    final seen = <String, NamedRef>{};
    for (final c in _chosen) {
      final t = c.teacher;
      if (t != null) seen[t.id] = t;
    }
    return seen.values.toList();
  }

  Set<String> get _parentIds => _parents ?? {for (final p in _family?.parents ?? const <NamedRef>[]) p.id};
  Set<String> get _teacherIds {
    final options = {for (final t in _teacherOptions) t.id};
    return (_teachers ?? options).intersection(options);
  }

  Future<void> _pickFamily(List<FamilyCandidate> families) async {
    final l10n = L10n.of(context);
    final picked = await showSearchablePicker<FamilyCandidate>(
      context,
      title: l10n.newChatFamilyPickTitle,
      options: [for (final f in families) PickerOption(value: f, label: f.displayName)],
      selected: _family,
    );
    if (picked == null || !mounted) return;
    setState(() {
      _family = picked.value;
      _children.clear();
      _parents = null;
      _teachers = null;
      _error = null;
    });
  }

  Future<void> _create() async {
    setState(() => _touched = true);
    if (_chosen.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final id = await ref
          .read(newChatRepositoryProvider)
          .createFamilyGroup(
            NewFamilyGroup(
              learnerIds: [for (final c in _chosen) c.id],
              contactIds: _parentIds.toList(),
              teacherIds: _teacherIds.toList(),
              title: _title.text,
            ),
          );
      ref.invalidate(conversationsControllerProvider);
      if (mounted) widget.onCreated(id);
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(error, L10n.of(context));
        });
      }
    }
  }

  Set<String> _toggle(Set<String> set, String id) =>
      set.contains(id) ? (Set.of(set)..remove(id)) : (Set.of(set)..add(id));

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final candidates = ref.watch(familyCandidatesProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.newChatFamilyGroup)),
      bottomNavigationBar: candidates.value?.isNotEmpty == true
          ? SafeArea(
              minimum: const EdgeInsets.all(Spacing.spacing4),
              child: FilledButton(
                key: const ValueKey('family-create'),
                onPressed: _busy || _family == null ? null : _create,
                child: Text(l10n.newChatFamilyCreate),
              ),
            )
          : null,
      body: switch (candidates) {
        AsyncLoading() => const JawwidLoadingView(),
        AsyncError(:final error) => JawwidErrorView(
          title: l10n.errorServerTitle,
          body: refusalText(error, l10n),
          retryLabel: l10n.retryAction,
          onRetry: () => ref.invalidate(familyCandidatesProvider),
        ),
        AsyncData(:final value) when value.isEmpty => JawwidEmptyView(
          title: l10n.newChatFamilyNone,
          icon: Icons.groups_outlined,
        ),
        AsyncData(:final value) => ListView(
          padding: const EdgeInsets.all(Spacing.spacing5),
          children: [
            Text(l10n.newChatFamilyHint, style: theme.textTheme.bodySmall),
            const SizedBox(height: Spacing.spacing4),
            ListTile(
              key: const ValueKey('family-pick'),
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.newChatFamilyPick),
              subtitle: Text(_family?.displayName ?? '—'),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: _busy ? null : () => _pickFamily(value),
            ),
            if (_family != null) ..._familyBody(context, l10n, _family!),
            if (_error != null) ...[
              const SizedBox(height: Spacing.spacing3),
              Text(
                _error!,
                key: const ValueKey('family-error'),
                style: TextStyle(color: theme.colorScheme.error),
              ),
            ],
          ],
        ),
      },
    );
  }

  List<Widget> _familyBody(BuildContext context, L10n l10n, FamilyCandidate family) {
    final theme = Theme.of(context);
    final supervisorId = _supervisorId;
    return [
      Text(l10n.newChatFamilyChildren, style: theme.textTheme.titleSmall),
      for (final c in family.children)
        CheckboxListTile(
          key: ValueKey('family-child-${c.id}'),
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          value: _children.contains(c.id),
          // Another supervisor's child would be refused: steer away, the server still decides.
          onChanged: _busy || (supervisorId != null && c.supervisor.id != supervisorId)
              ? null
              : (_) => setState(() => _children.contains(c.id) ? _children.remove(c.id) : _children.add(c.id)),
          title: Text('${c.name} — ${c.supervisor.name}'),
          subtitle: supervisorId != null && c.supervisor.id != supervisorId
              ? Text(l10n.newChatFamilyOtherSupervisor)
              : null,
        ),
      if (_touched && _chosen.isEmpty)
        Text(l10n.newChatFamilyPickChild, style: TextStyle(color: theme.colorScheme.error)),
      const SizedBox(height: Spacing.spacing3),
      Text(l10n.newChatFamilyParents, style: theme.textTheme.titleSmall),
      if (family.parents.isEmpty) Text(l10n.newChatFamilyNoParents, style: theme.textTheme.bodySmall),
      for (final p in family.parents)
        CheckboxListTile(
          key: ValueKey('family-parent-${p.id}'),
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          value: _parentIds.contains(p.id),
          onChanged: _busy ? null : (_) => setState(() => _parents = _toggle(_parentIds, p.id)),
          title: Text(p.name),
        ),
      if (_chosen.isNotEmpty) ...[
        const SizedBox(height: Spacing.spacing3),
        Text(l10n.newChatFamilyTeachers, style: theme.textTheme.titleSmall),
        if (_teacherOptions.isEmpty) Text(l10n.newChatFamilyNoTeachers, style: theme.textTheme.bodySmall),
        for (final t in _teacherOptions)
          CheckboxListTile(
            key: ValueKey('family-teacher-${t.id}'),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _teacherIds.contains(t.id),
            onChanged: _busy ? null : (_) => setState(() => _teachers = _toggle(_teacherIds, t.id)),
            title: Text(t.name),
          ),
      ],
      const SizedBox(height: Spacing.spacing3),
      TextField(
        key: const ValueKey('family-title'),
        controller: _title,
        maxLength: 120,
        decoration: InputDecoration(labelText: l10n.newChatFamilyTitle),
      ),
    ];
  }
}
