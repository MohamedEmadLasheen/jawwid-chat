import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../billing/domain/money_format.dart';
import '../../chat_info/presentation/info_common.dart';
import '../../chat_info/presentation/money_sheets.dart';
import '../data/family_money_repository.dart';
import '../data/parent_file_repository.dart';

/// The parent's file, session-bound so one account's answer is never shown to the next.
final parentFileProvider = FutureProvider.autoDispose.family<ParentFile, String>((ref, contactId) {
  ref.watch(principalIdProvider);
  return ref.watch(parentFileRepositoryProvider).file(contactId);
});

final _parentFileMoneyProvider = FutureProvider.autoDispose.family<FamilyMoney, String>((ref, familyId) {
  ref.watch(principalIdProvider);
  return ref.watch(familyMoneyRepositoryProvider).money(familyId);
});

/// The FAMILY FILE (the Admin Web's Parent Profile page), opened in full for management accounts (owner decision
/// 2027-01-02). Every field and button is the server's answer: the record, `access.canEdit`, the money's
/// `canRecord`; a refusal is shown as the server worded it. For any account that is not a management account this
/// draws nothing at all (and the route redirects before it is built).
class ParentFileScreen extends ConsumerStatefulWidget {
  const ParentFileScreen({super.key, required this.contactId, this.name});

  final String contactId;

  /// The parent's name as the opener knew it, for the title while the file loads.
  final String? name;

  @override
  ConsumerState<ParentFileScreen> createState() => _ParentFileScreenState();
}

enum _Tab { overview, money, children }

class _ParentFileScreenState extends ConsumerState<ParentFileScreen> {
  _Tab _tab = _Tab.overview;

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider).user;
    // Teacher, parent and student accounts: nothing is drawn, and nothing is asked of the server.
    if (user == null || user.managementKind == null) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    final file = ref.watch(parentFileProvider(widget.contactId));
    return Scaffold(
      appBar: AppBar(title: Text(file.value?.name ?? widget.name ?? l10n.pfTitle)),
      body: switch (file) {
        AsyncLoading() => const JawwidLoadingView(),
        AsyncError(:final error) => JawwidErrorView(
            key: const ValueKey('pf-refused'),
            title: refusalText(error, l10n),
            retryLabel: l10n.retryAction,
            onRetry: () => ref.invalidate(parentFileProvider(widget.contactId)),
          ),
        AsyncData(:final value) => Column(
            children: [
              Padding(
                padding: const EdgeInsets.all(Spacing.spacing3),
                child: SegmentedButton<_Tab>(
                  key: const ValueKey('pf-tabs'),
                  segments: [
                    ButtonSegment(value: _Tab.overview, label: Text(l10n.pfTabOverview)),
                    ButtonSegment(value: _Tab.money, label: Text(l10n.pfTabMoney)),
                    ButtonSegment(value: _Tab.children, label: Text(l10n.pfTabChildren)),
                  ],
                  selected: {_tab},
                  onSelectionChanged: (s) => setState(() => _tab = s.first),
                ),
              ),
              Expanded(
                child: switch (_tab) {
                  _Tab.overview => _Overview(file: value),
                  _Tab.money => _Money(file: value),
                  _Tab.children => _Children(file: value),
                },
              ),
            ],
          ),
      },
    );
  }
}

class _Overview extends ConsumerWidget {
  const _Overview({required this.file});

  final ParentFile file;

  Future<void> _edit(BuildContext context, WidgetRef ref, {required bool note}) async {
    final saved = await showInfoSheet<bool>(context, (_) => _EditSheet(file: file, note: note));
    if (saved == true) ref.invalidate(parentFileProvider(file.id));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).languageCode;
    final c = file.contact;
    Widget row(String label, String? value, {Key? key, bool ltr = false}) => Padding(
          key: key,
          padding: const EdgeInsets.symmetric(vertical: Spacing.spacing1),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(width: 110, child: Text(label, style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorTextSecondary))),
              Expanded(
                child: Text(value ?? l10n.pfNotSet, textDirection: ltr && value != null ? TextDirection.ltr : null, textAlign: TextAlign.start),
              ),
            ],
          ),
        );
    final location = locale == 'ar' ? c.locationAr : c.locationEn;
    return ListView(
      key: const ValueKey('pf-overview'),
      padding: const EdgeInsets.only(bottom: Spacing.spacing6),
      children: [
        Padding(
          padding: const EdgeInsets.all(Spacing.spacing4),
          child: Row(
            children: [
              JawwidAvatar(displayName: file.name, imageUrl: file.avatarUrl, size: Sizes.avatarLg),
              const SizedBox(width: Spacing.spacing3),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(file.name, key: const ValueKey('pf-name'), style: theme.textTheme.titleLarge),
                    Text(file.familyName, style: theme.textTheme.bodyMedium?.copyWith(color: tokens.colorTextSecondary)),
                    if (!file.isActive) Text(l10n.pfInactive, key: const ValueKey('pf-inactive')),
                  ],
                ),
              ),
            ],
          ),
        ),
        InfoSection(
          title: l10n.pfContact,
          trailing: file.canEdit
              ? TextButton(key: const ValueKey('pf-edit-contact'), onPressed: () => _edit(context, ref, note: false), child: Text(l10n.pfEdit))
              : null,
          children: [
            Card(
              margin: EdgeInsets.zero,
              child: Padding(
                padding: const EdgeInsets.all(Spacing.spacing4),
                child: Column(
                  children: [
                    row(l10n.pfPhone, c.phone, key: const ValueKey('pf-phone'), ltr: true),
                    row(l10n.pfEmail, c.email, key: const ValueKey('pf-email'), ltr: true),
                    row(l10n.pfLocation, location, key: const ValueKey('pf-location')),
                    if (c.oldRegion != null) row(l10n.pfOldRegion, c.oldRegion, key: const ValueKey('pf-old-region')),
                  ],
                ),
              ),
            ),
          ],
        ),
        InfoSection(
          title: l10n.pfNoteTitle,
          trailing: file.canEdit
              ? TextButton(key: const ValueKey('pf-edit-note'), onPressed: () => _edit(context, ref, note: true), child: Text(l10n.pfEdit))
              : null,
          children: [
            Card(
              margin: EdgeInsets.zero,
              child: Padding(
                padding: const EdgeInsets.all(Spacing.spacing4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(l10n.pfNoteHint, style: theme.textTheme.labelSmall?.copyWith(color: tokens.colorTextSecondary)),
                    const SizedBox(height: Spacing.spacing1),
                    Text(file.adminNote ?? l10n.pfNotSet, key: const ValueKey('pf-note')),
                  ],
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// Edit the contact (name, phone, e-mail) or the internal note. The server's refusal or validation message is
/// shown as it worded it.
class _EditSheet extends ConsumerStatefulWidget {
  const _EditSheet({required this.file, required this.note});

  final ParentFile file;
  final bool note;

  @override
  ConsumerState<_EditSheet> createState() => _EditSheetState();
}

class _EditSheetState extends ConsumerState<_EditSheet> {
  late final _name = TextEditingController(text: widget.file.name);
  late final _phone = TextEditingController(text: widget.file.contact.phone ?? '');
  late final _email = TextEditingController(text: widget.file.contact.email ?? '');
  late final _note = TextEditingController(text: widget.file.adminNote ?? '');
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _email.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final repo = ref.read(parentFileRepositoryProvider);
      if (widget.note) {
        await repo.update(widget.file.id, adminNote: _note.text);
      } else {
        await repo.update(widget.file.id, name: _name.text, phone: _phone.text, email: _email.text);
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(e, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(widget.note ? l10n.pfEditNote : l10n.pfEditContact, style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: Spacing.spacing3),
          if (widget.note)
            TextField(key: const ValueKey('pf-note-field'), controller: _note, minLines: 3, maxLines: 8, decoration: InputDecoration(labelText: l10n.pfNoteTitle, helperText: l10n.pfNoteHint))
          else ...[
            TextField(key: const ValueKey('pf-name-field'), controller: _name, decoration: InputDecoration(labelText: l10n.pfName)),
            const SizedBox(height: Spacing.spacing2),
            TextField(key: const ValueKey('pf-phone-field'), controller: _phone, keyboardType: TextInputType.phone, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfPhone)),
            const SizedBox(height: Spacing.spacing2),
            TextField(key: const ValueKey('pf-email-field'), controller: _email, keyboardType: TextInputType.emailAddress, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfEmail)),
          ],
          if (_error != null) ...[
            const SizedBox(height: Spacing.spacing2),
            Text(_error!, key: const ValueKey('pf-error'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
          const SizedBox(height: Spacing.spacing3),
          FilledButton(key: const ValueKey('pf-save'), onPressed: _busy ? null : _save, child: Text(l10n.pfSave)),
        ],
      ),
    );
  }
}

class _Money extends ConsumerWidget {
  const _Money({required this.file});

  final ParentFile file;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final money = ref.watch(_parentFileMoneyProvider(file.familyId));
    return switch (money) {
      AsyncLoading() => const JawwidLoadingView(),
      AsyncError(:final error) => JawwidErrorView(
          key: const ValueKey('pf-money-refused'),
          title: refusalText(error, l10n),
          retryLabel: l10n.retryAction,
          onRetry: () => ref.invalidate(_parentFileMoneyProvider(file.familyId)),
        ),
      AsyncData(:final value) => ListView(
          key: const ValueKey('pf-money'),
          padding: const EdgeInsets.all(Spacing.spacing4),
          children: [
            if (value.totals.every((t) => t.outstandingMinor <= 0))
              Text(l10n.pfMoneyNone, key: const ValueKey('pf-money-none'))
            else
              for (final t in value.totals.where((t) => t.outstandingMinor > 0))
                Text(
                  formatMoney(t.outstandingMinor, t.currency, locale),
                  key: ValueKey('pf-due-${t.currency}'),
                  style: theme.textTheme.headlineSmall?.copyWith(color: t.overdueMinor > 0 ? tokens.colorStatusDangerFg : tokens.colorTextPrimary),
                ),
            if (value.open.isNotEmpty) ...[
              const SizedBox(height: Spacing.spacing3),
              Text(l10n.pfOpenInstalments, style: theme.textTheme.titleSmall),
              for (final i in value.open)
                ListTile(
                  key: ValueKey('pf-instalment-${i.id}'),
                  contentPadding: EdgeInsets.zero,
                  title: Text(i.label),
                  subtitle: Text(i.dueDate),
                  trailing: Text(formatMoney(i.remainingMinor, i.currency, locale)),
                ),
            ],
            if (value.canRecord) ...[
              const SizedBox(height: Spacing.spacing3),
              FilledButton(
                key: const ValueKey('pf-record-payment'),
                onPressed: () async {
                  final kids = [for (final c in file.children) (id: c.id, name: c.name)];
                  final answer = await showInfoSheet<FamilyMoney>(
                    context,
                    (_) => RecordPaymentSheet(money: value, children: kids, repository: ref.read(familyMoneyRepositoryProvider)),
                  );
                  if (answer != null) ref.invalidate(_parentFileMoneyProvider(file.familyId));
                },
                child: Text(l10n.ciRecordPayment),
              ),
            ],
          ],
        ),
    };
  }
}

class _Children extends StatelessWidget {
  const _Children({required this.file});

  final ParentFile file;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    if (file.children.isEmpty) return Center(child: Text(l10n.pfNoChildren, key: const ValueKey('pf-no-children')));
    return ListView(
      key: const ValueKey('pf-children'),
      children: [
        for (final c in file.children)
          ListTile(key: ValueKey('pf-child-${c.id}'), leading: const Icon(Icons.child_care_outlined), title: Text(c.name)),
      ],
    );
  }
}
