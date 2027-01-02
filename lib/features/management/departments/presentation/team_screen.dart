import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../../../l10n/app_localizations.dart';
import '../application/department_providers.dart';
import '../domain/department_hub.dart';
import '../domain/department_models.dart';
import 'dept_widgets.dart';

/// الفريق والبدلاء: the department the server returns for this account (a manager's own; the server scopes it), its
/// supervisors with how many students each holds, and the backup links. A supervisor opens that supervisor's chats; a
/// backup link opens the chats of the supervisor it covers. Changing the structure stays on the web.
class TeamScreen extends ConsumerWidget {
  const TeamScreen({super.key});

  static String _status(L10n l10n, String s) => switch (s) {
    'active' => l10n.deptBackupActive,
    'expired' => l10n.deptBackupExpired,
    'deactivated' => l10n.deptBackupDeactivated,
    'ended' => l10n.deptBackupEnded,
    _ => l10n.deptBackupDormant,
  };

  static DeptTone _tone(String s) => switch (s) {
    'active' => DeptTone.good,
    'expired' || 'deactivated' => DeptTone.warning,
    _ => DeptTone.neutral,
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    final structure = ref.watch(orgStructureProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.deptTeamTitle)),
      body: DeptAsync<List<OrgDepartment>>(
        value: structure,
        onRetry: () => ref.invalidate(orgStructureProvider),
        isEmpty: (d) => d.isEmpty,
        emptyText: l10n.deptTeamEmpty,
        builder: (context, departments) => RefreshIndicator(
          onRefresh: () async => ref.invalidate(orgStructureProvider),
          child: ListView(
            key: const ValueKey('dept-team'),
            physics: const AlwaysScrollableScrollPhysics(),
            children: [
              for (final d in departments) ...[
                DeptHeader(d.name),
                Padding(
                  padding: const EdgeInsetsDirectional.symmetric(horizontal: 20),
                  child: Text(d.manager == null ? l10n.deptTeamNoManager : l10n.deptTeamManager(d.manager!.name), style: Theme.of(context).textTheme.bodySmall),
                ),
                for (final m in d.members)
                  DeptRow(
                    key: ValueKey('team-member-${m.person.id}'),
                    icon: m.isBackupPosition ? Icons.swap_horiz : Icons.person_outline,
                    title: m.person.name,
                    subtitle: l10n.deptStudentsCount(m.studentCount),
                    chips: [
                      if (m.isBackupPosition) DeptChip(l10n.deptTeamBackupPosition, tone: DeptTone.info),
                      if (!m.person.active) DeptChip(l10n.deptTeamInactive, tone: DeptTone.warning),
                    ],
                    onTap: () => openDeptTarget(context, DeptRoutes.supervisorChats(m.person.id)),
                  ),
                if (d.backups.isNotEmpty) DeptHeader(l10n.deptTeamBackups),
                for (final b in d.backups.where((b) => b.primary != null))
                  DeptRow(
                    key: ValueKey('team-backup-${b.id}'),
                    icon: Icons.swap_horiz,
                    title: l10n.deptTeamCovers(b.backup?.name ?? '', b.primary?.name ?? ''),
                    subtitle: b.activeUntil == null ? null : l10n.deptTeamUntil(DateFormat.yMMMd(locale).format(b.activeUntil!)),
                    chips: [DeptChip(_status(l10n, b.status), tone: _tone(b.status))],
                    onTap: () => openDeptTarget(context, DeptRoutes.supervisorChats(b.primary!.id)),
                  ),
              ],
              const SizedBox(height: 24),
            ],
          ),
        ),
      ),
    );
  }
}
