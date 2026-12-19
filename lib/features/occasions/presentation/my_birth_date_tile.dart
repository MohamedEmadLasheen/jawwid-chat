import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../l10n/app_localizations.dart';
import '../data/occasions_repository.dart';

/// The signed-in person's own birth date (a teacher's), as the server holds it. Autodisposed, so Settings asks again each
/// time it opens.
final myBirthDateProvider = FutureProvider.autoDispose<MyBirthDate>((ref) => ref.watch(occasionsRepositoryProvider).birthDate());

/// Settings, teachers: "My birth date", a date picker. The day is the academy's to greet on; nobody else sees it here.
/// Not shown when the server says this account may not edit one.
class MyBirthDateTile extends ConsumerWidget {
  const MyBirthDateTile({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final mine = ref.watch(myBirthDateProvider).value;
    if (mine == null || !mine.editable) return const SizedBox.shrink();
    final date = mine.birthDate;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        ListTile(
          key: const ValueKey('settings-my-birth-date'),
          leading: const Icon(Icons.cake_outlined),
          title: Text(l10n.myBirthDateTitle),
          subtitle: Text(date == null ? l10n.myBirthDateNotSet : MaterialLocalizations.of(context).formatMediumDate(date)),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => _pick(context, ref, date),
        ),
        const Divider(),
      ],
    );
  }

  Future<void> _pick(BuildContext context, WidgetRef ref, DateTime? current) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final today = DateTime.now();
    final last = DateTime(today.year, today.month, today.day);
    final picked = await showDatePicker(
      context: context,
      helpText: l10n.myBirthDateHelp,
      initialDate: current ?? DateTime(today.year - 30, today.month, today.day),
      firstDate: DateTime(1900),
      lastDate: last,
      initialEntryMode: DatePickerEntryMode.calendarOnly,
    );
    if (picked == null || picked == current) return;
    try {
      await ref.read(occasionsRepositoryProvider).setBirthDate(DateTime(picked.year, picked.month, picked.day));
      ref.invalidate(myBirthDateProvider);
      messenger.showSnackBar(SnackBar(content: Text(l10n.myBirthDateSaved)));
    } on Object {
      messenger.showSnackBar(SnackBar(content: Text(l10n.myBirthDateSaveFailed)));
    }
  }
}
