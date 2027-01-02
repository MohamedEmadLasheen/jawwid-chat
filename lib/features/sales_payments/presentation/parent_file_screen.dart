import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../shared/location/location.dart';
import '../../../shared/location/location_repository.dart';
import '../../calls/application/call_capability.dart';
import '../../calls/presentation/calls_actions.dart';
import '../../chat_info/presentation/info_common.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../../shared/models/conversation.dart';
import '../data/parent_file_repository.dart';
import 'parent_file_history.dart';
import 'parent_file_money.dart';
import 'parent_file_ownership.dart';

/// The parent's file, session-bound so one account's answer is never shown to the next.
final parentFileProvider = FutureProvider.autoDispose.family<ParentFile, String>((ref, contactId) {
  ref.watch(principalIdProvider);
  return ref.watch(parentFileRepositoryProvider).file(contactId);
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

enum _Tab { overview, money, children, history }

class _ParentFileScreenState extends ConsumerState<ParentFileScreen> {
  _Tab _tab = _Tab.overview;

  /// The viewer's own direct chat with this parent, among the conversations the server lists for them (the web's
  /// `directChat`): a direct chat that seats this parent, or one of this family with no member list.
  Conversation? _directChat(ParentFile file) {
    final sections = ref.watch(conversationsControllerProvider).value ?? const [];
    for (final section in sections) {
      for (final c in section.conversations) {
        if (!c.kind.isDirect || c.isArchived) continue;
        if (c.members.any((m) => m.actorKind == 'contact' && m.actorId == file.id)) return c;
        if (c.familyId == file.familyId && c.members.isEmpty) return c;
      }
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider).user;
    // Teacher, parent and student accounts: nothing is drawn, and nothing is asked of the server.
    if (user == null || user.managementKind == null) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    final file = ref.watch(parentFileProvider(widget.contactId));
    final loaded = file.value;
    final chat = loaded == null ? null : _directChat(loaded);
    // History is a tab only when the server answers either read for this viewer (the web's `hasHistory`).
    final historyShown = loaded != null &&
        (ref.watch(familyHistoryProvider(loaded.familyId)).hasValue || ref.watch(familyFeedbackProvider(loaded.familyId)).hasValue);
    final tab = _tab == _Tab.history && !historyShown ? _Tab.overview : _tab;
    return Scaffold(
      appBar: AppBar(
        title: Text(loaded?.name ?? widget.name ?? l10n.pfTitle),
        actions: [
          if (chat != null) ...[
            IconButton(
              key: const ValueKey('pf-chat'),
              tooltip: l10n.pfChat,
              icon: const Icon(Icons.chat_bubble_outline),
              onPressed: () => context.push(Routes.conversation(chat.id)),
            ),
            // The call button follows the server's own capability answer for that chat, never a role.
            if (ref.watch(canCallProvider(chat.id)))
              IconButton(
                key: const ValueKey('pf-call'),
                tooltip: l10n.pfCall,
                icon: const Icon(Icons.call_outlined),
                onPressed: () => callConversation(context, ref, chat),
              ),
          ],
        ],
      ),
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
                    if (historyShown) ButtonSegment(value: _Tab.history, label: Text(l10n.pfTabHistory)),
                  ],
                  selected: {tab},
                  onSelectionChanged: (s) => setState(() => _tab = s.first),
                ),
              ),
              Expanded(
                child: switch (tab) {
                  _Tab.overview => _Overview(file: value),
                  _Tab.money => ParentFileMoney(file: value),
                  _Tab.children => _Children(file: value),
                  _Tab.history => ParentFileHistory(familyId: value.familyId),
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

  Future<void> _setSignIn(BuildContext context, WidgetRef ref) async {
    final saved = await showInfoSheet<bool>(context, (_) => _SignInSheet(file: file));
    if (saved == true) ref.invalidate(familyOwnershipProvider(file.familyId));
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
        ParentFileOwnership(familyId: file.familyId, onSetSignIn: () => _setSignIn(context, ref)),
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

  // Country and subdivision: the same `/geo` lists the web uses, chosen with the searchable picker.
  late String? _country = widget.file.contact.countryCode;
  late String? _sub = widget.file.contact.subdivisionCode;
  GeoCountries? _countries;
  List<GeoSubdivision> _subs = const [];
  bool _locationChanged = false;

  @override
  void initState() {
    super.initState();
    if (!widget.note) _loadGeo();
  }

  Future<void> _loadGeo() async {
    final repo = ref.read(locationRepositoryProvider);
    if (repo == null) return;
    try {
      final countries = await repo.countries();
      final subs = _country != null && countries.byCode(_country)?.hasSubdivisions == true ? await repo.subdivisions(_country!) : const <GeoSubdivision>[];
      if (mounted) {
        setState(() {
          _countries = countries;
          _subs = subs;
        });
      }
    } catch (_) {
      // No lists: the location fields are simply not offered.
    }
  }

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
        await repo.update(widget.file.id,
            name: _name.text, phone: _phone.text, email: _email.text, location: _locationChanged, countryCode: _country, subdivisionCode: _sub);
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

  List<Widget> _locationFields(BuildContext context, L10n l10n, GeoCountries countries) {
    final arabic = Localizations.localeOf(context).languageCode == 'ar';
    final current = countries.byCode(_country);
    return [
      const SizedBox(height: Spacing.spacing2),
      OutlinedButton(
        key: const ValueKey('pf-country-pick'),
        onPressed: () async {
          final v = await showSearchablePicker<String?>(context, title: l10n.pfPickCountry, selected: _country, options: [
            PickerOption(value: null, label: l10n.pfNone),
            for (final c in countries.countries) PickerOption(value: c.code, label: c.name.of(arabic)),
          ]);
          if (v == null || v.value == _country) return;
          final repo = ref.read(locationRepositoryProvider);
          final code = v.value;
          final subs = code != null && countries.byCode(code)?.hasSubdivisions == true && repo != null ? await repo.subdivisions(code) : const <GeoSubdivision>[];
          if (!mounted) return;
          setState(() {
            _country = code;
            _sub = null;
            _subs = subs;
            _locationChanged = true;
          });
        },
        child: Align(alignment: AlignmentDirectional.centerStart, child: Text('${l10n.pfCountry}: ${current?.name.of(arabic) ?? l10n.pfNone}')),
      ),
      if (current != null && current.hasSubdivisions) ...[
        const SizedBox(height: Spacing.spacing2),
        OutlinedButton(
          key: const ValueKey('pf-subdivision-pick'),
          onPressed: () async {
            final v = await showSearchablePicker<String?>(context, title: current.label.of(arabic), selected: _sub, options: [
              PickerOption(value: null, label: l10n.pfNone),
              for (final sd in _subs) PickerOption(value: sd.code, label: sd.name.of(arabic)),
            ]);
            if (v != null && mounted) {
              setState(() {
                _sub = v.value;
                _locationChanged = true;
              });
            }
          },
          child: Align(
            alignment: AlignmentDirectional.centerStart,
            child: Text('${current.label.of(arabic)}: ${_subs.where((x) => x.code == _sub).firstOrNull?.name.of(arabic) ?? l10n.pfNone}'),
          ),
        ),
      ],
    ];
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
            if (_countries != null) ..._locationFields(context, l10n, _countries!),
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

/// Set the parent's sign-in e-mail (`POST /family-intake/families/:id/sign-in-email`). The server decides who may.
class _SignInSheet extends ConsumerStatefulWidget {
  const _SignInSheet({required this.file});

  final ParentFile file;

  @override
  ConsumerState<_SignInSheet> createState() => _SignInSheetState();
}

class _SignInSheetState extends ConsumerState<_SignInSheet> {
  final _login = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _login.dispose();
    super.dispose();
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
          Text(l10n.pfSetSignIn, style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: Spacing.spacing3),
          TextField(key: const ValueKey('pf-signin-field'), controller: _login, keyboardType: TextInputType.emailAddress, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.pfSignInLogin)),
          if (_error != null) ...[const SizedBox(height: Spacing.spacing2), Text(_error!, key: const ValueKey('pf-error'), style: TextStyle(color: Theme.of(context).colorScheme.error))],
          const SizedBox(height: Spacing.spacing3),
          FilledButton(
            key: const ValueKey('pf-signin-save'),
            onPressed: _busy
                ? null
                : () async {
                    setState(() {
                      _busy = true;
                      _error = null;
                    });
                    try {
                      await ref.read(parentFileRepositoryProvider).setSignInLogin(widget.file.familyId, _login.text);
                      if (context.mounted) Navigator.of(context).pop(true);
                    } catch (e) {
                      if (mounted) {
                        setState(() {
                          _busy = false;
                          _error = refusalText(e, l10n);
                        });
                      }
                    }
                  },
            child: Text(l10n.pfSave),
          ),
        ],
      ),
    );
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
