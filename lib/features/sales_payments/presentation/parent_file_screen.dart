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
import '../data/family_occasion_repository.dart';
import 'parent_file_children.dart';
import 'parent_file_history.dart';
import 'parent_file_money.dart';
import 'parent_file_ownership.dart';
import 'parent_file_panels.dart';

/// The parent's file, session-bound so one account's answer is never shown to the next.
final parentFileProvider = FutureProvider.autoDispose.family<ParentFile, String>((ref, contactId) {
  ref.watch(principalIdProvider);
  return ref.watch(parentFileRepositoryProvider).file(contactId);
});

/// The FAMILY FILE (the Admin Web's Parent Profile page), opened in full for management accounts (owner decision
/// 2027-01-02). Every field and button is the server's answer: the record, `access.canEdit`, the money's
/// `canRecord`; a refusal is shown as the server worded it. For any account that is not a management account this
/// draws nothing at all (and the route redirects before it is built).
/// The parent's birth and joining dates, only where the server answers this viewer (it refuses all but the super
/// admin and managers): a refusal is null here and the section is simply not offered.
final _occasionProvider = FutureProvider.autoDispose.family<OccasionDates?, String>((ref, contactId) async {
  ref.watch(principalIdProvider);
  try {
    return await ref.watch(familyOccasionRepositoryProvider).dates(contactId);
  } catch (_) {
    return null;
  }
});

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

  /// Every chat of this parent or family among the conversations the viewer has: the latest activity, and whether any.
  ({DateTime? last, bool any}) _contact(ParentFile file) {
    final sections = ref.watch(conversationsControllerProvider).value ?? const [];
    DateTime? last;
    var any = false;
    for (final section in sections) {
      for (final c in section.conversations) {
        if (c.isArchived) continue;
        if (c.familyId == file.familyId || c.members.any((m) => m.actorKind == 'contact' && m.actorId == file.id)) {
          any = true;
          final at = c.lastMessageAt ?? c.updatedAt;
          if (last == null || at.isAfter(last)) last = at;
        }
      }
    }
    return (last: last, any: any);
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
                // Four segments do not fit a phone at large text: the tabs wrap onto a second line.
                child: Wrap(
                  key: const ValueKey('pf-tabs'),
                  spacing: Spacing.spacing2,
                  runSpacing: Spacing.spacing2,
                  children: [
                    for (final (t, label) in [
                      (_Tab.overview, l10n.pfTabOverview),
                      (_Tab.money, l10n.pfTabMoney),
                      (_Tab.children, l10n.pfTabChildren),
                      if (historyShown) (_Tab.history, l10n.pfTabHistory),
                    ])
                      ChoiceChip(label: Text(label), selected: tab == t, onSelected: (_) => setState(() => _tab = t)),
                  ],
                ),
              ),
              Expanded(
                child: switch (tab) {
                  _Tab.overview => _Overview(
                      file: value,
                      lastContact: _contact(value).last,
                      hasChat: _contact(value).any,
                      onOpenTab: (t) => setState(() => _tab = t == 'children' ? _Tab.children : _Tab.money),
                    ),
                  _Tab.money => ParentFileMoney(file: value),
                  _Tab.children => ParentFileChildren(file: value),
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
  const _Overview({required this.file, required this.lastContact, required this.hasChat, required this.onOpenTab});

  final ParentFile file;
  final DateTime? lastContact;
  final bool hasChat;
  final void Function(String tab) onOpenTab;

  Future<void> _edit(BuildContext context, WidgetRef ref, {required bool note}) async {
    final saved = await showInfoSheet<bool>(context, (_) => _EditSheet(file: file, note: note));
    if (saved == true) ref.invalidate(parentFileProvider(file.id));
  }

  /// Read only: the clock the country implies where the app gave none, or a hint when they differ.
  static String? _zoneText(L10n l10n, ParentContact c, {required bool arabic}) {
    String city(String zone) => (zone.split('/').last).replaceAll('_', ' ');
    final country = arabic ? c.countryAr : c.countryEn;
    if (c.appZone == null && c.estimatedZone != null) return l10n.pfZoneEstimate(city(c.estimatedZone!));
    if (c.zoneMismatch && c.appZone != null && country != null) return l10n.pfZoneHint(country, city(c.appZone!));
    return null;
  }

  Future<void> _editDates(BuildContext context, WidgetRef ref, OccasionDates dates) async {
    final saved = await showInfoSheet<bool>(context, (_) => _DatesSheet(file: file, dates: dates));
    if (saved == true) ref.invalidate(_occasionProvider(file.id));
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
        ParentFilePanels(file: file, lastContact: lastContact, hasChat: hasChat, onOpenTab: onOpenTab),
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
                    if (_zoneText(l10n, c, arabic: locale == 'ar') case final z?) row(l10n.pfTimeZone, z, key: const ValueKey('pf-timezone')),
                  ],
                ),
              ),
            ),
          ],
        ),
        ParentFileOwnership(familyId: file.familyId, onSetSignIn: () => _setSignIn(context, ref)),
        if (ref.watch(_occasionProvider(file.id)).value case final dates?)
          InfoSection(
            title: l10n.pfEditDates,
            trailing: TextButton(key: const ValueKey('pf-edit-dates'), onPressed: () => _editDates(context, ref, dates), child: Text(l10n.pfEdit)),
            children: [
              Card(
                margin: EdgeInsets.zero,
                child: Padding(
                  padding: const EdgeInsets.all(Spacing.spacing4),
                  child: Column(children: [
                    row(l10n.pfBirthDate, dates.birth == null ? null : dayLabel(context, dates.birth), key: const ValueKey('pf-birth')),
                    row(l10n.pfJoinedOn, dates.joinedOn == null ? null : dayLabel(context, dates.joinedOn), key: const ValueKey('pf-joined')),
                  ]),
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

/// Edit the parent's birth and joining dates (`PATCH /occasions/people/contact/:id`): only changed fields are sent,
/// an emptied one clears the date, and a date cannot be in the future. The server's refusal is shown as it worded it.
class _DatesSheet extends ConsumerStatefulWidget {
  const _DatesSheet({required this.file, required this.dates});

  final ParentFile file;
  final OccasionDates dates;

  @override
  ConsumerState<_DatesSheet> createState() => _DatesSheetState();
}

class _DatesSheetState extends ConsumerState<_DatesSheet> {
  late String? _birth = widget.dates.birth;
  late String? _joined = widget.dates.joinedOn;
  bool _busy = false;
  String? _error;

  Future<String?> _pick(String? current) async {
    final d = await showDatePicker(
      context: context,
      initialDate: DateTime.tryParse(current ?? '') ?? DateTime.now(),
      firstDate: DateTime(1900),
      lastDate: DateTime.now(),
    );
    return d == null ? current : calendarDay(d);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    Widget field(Key key, String label, String? value, void Function(String?) set) => Row(children: [
          Expanded(
            child: OutlinedButton(
              key: key,
              onPressed: () async {
                final v = await _pick(value);
                if (mounted) setState(() => set(v));
              },
              child: Align(alignment: AlignmentDirectional.centerStart, child: Text('$label: ${value ?? l10n.pfNone}')),
            ),
          ),
          if (value != null) IconButton(tooltip: l10n.pfClearDate, icon: const Icon(Icons.close), onPressed: () => setState(() => set(null))),
        ]);
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(l10n.pfEditDates, style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: Spacing.spacing3),
          field(const ValueKey('pf-dates-birth'), l10n.pfBirthDate, _birth, (v) => _birth = v),
          const SizedBox(height: Spacing.spacing2),
          field(const ValueKey('pf-dates-joined'), l10n.pfJoinedOn, _joined, (v) => _joined = v),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: Spacing.spacing2), child: Text(_error!, key: const ValueKey('pf-error'), style: TextStyle(color: Theme.of(context).colorScheme.error))),
          const SizedBox(height: Spacing.spacing3),
          FilledButton(
            key: const ValueKey('pf-dates-save'),
            onPressed: _busy
                ? null
                : () async {
                    final birthChanged = _birth != widget.dates.birth;
                    final joinedChanged = _joined != widget.dates.joinedOn;
                    if (!birthChanged && !joinedChanged) return Navigator.of(context).pop(false);
                    setState(() {
                      _busy = true;
                      _error = null;
                    });
                    try {
                      await ref.read(familyOccasionRepositoryProvider).update(widget.file.id, setBirth: birthChanged, birth: _birth, setJoined: joinedChanged, joinedOn: _joined);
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
