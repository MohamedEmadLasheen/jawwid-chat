import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../payroll/presentation/payroll_format.dart';
import '../application/academy_providers.dart';
import 'academy_routes.dart';
import 'academy_widgets.dart';
import 'finance_cards.dart';
import 'supervisor_month_screen.dart';

/// الأكاديمية (the super admin's tab): people and departments, حصيلة المشرفات with the total, new teachers, new
/// staff, and the financials (money in, total expenses, month result). Everything is an entry into its own
/// place; nothing is written here. What is drawn follows the server's answers (each feature's own `access`),
/// never a role name.
class AcademyScreen extends ConsumerStatefulWidget {
  const AcademyScreen({super.key, this.initialMonth});

  /// `YYYY-MM`; the current month when null. Tests pass one so no fixture crosses a month boundary.
  final String? initialMonth;

  @override
  ConsumerState<AcademyScreen> createState() => _AcademyScreenState();
}

class _AcademyScreenState extends ConsumerState<AcademyScreen> {
  late String _month = widget.initialMonth ?? monthKeyOf(DateTime.now());

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.tabAcademy)),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () async {
            ref.invalidate(supervisorMonthAccessProvider);
            ref.invalidate(supervisorMonthListProvider);
            ref.invalidate(moneyInAccessProvider);
            ref.invalidate(moneyOutAccessProvider);
            ref.invalidate(monthResultAccessProvider);
            ref.invalidate(moneyInMonthProvider);
            ref.invalidate(moneyOutMonthProvider);
            ref.invalidate(monthResultProvider);
          },
          child: ListView(
            padding: const EdgeInsets.all(Spacing.pagePadding),
            children: [
              AcademyMonthBar(month: _month, onChange: (m) => setState(() => _month = m)),
              const SizedBox(height: Spacing.spacing3),
              _EntryRow(
                rowKey: const ValueKey('ac-people'),
                icon: Icons.account_tree_outlined,
                title: l10n.acPeople,
                body: l10n.acPeopleBody,
                route: AcademyRoutes.people,
              ),
              SupervisorMonthEntryCard(month: _month),
              _EntryRow(
                rowKey: const ValueKey('ac-new-teachers'),
                icon: Icons.school_outlined,
                title: l10n.acNewTeachers,
                body: l10n.acNewTeachersBody,
                route: AcademyRoutes.newTeachers,
              ),
              _EntryRow(
                rowKey: const ValueKey('ac-new-staff'),
                icon: Icons.badge_outlined,
                title: l10n.acNewStaff,
                body: l10n.acNewStaffBody,
                route: AcademyRoutes.newStaff,
              ),
              Padding(
                padding: const EdgeInsetsDirectional.only(top: Spacing.spacing4, bottom: Spacing.spacing3),
                child: Semantics(
                  header: true,
                  child: Text(l10n.acFinance, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                ),
              ),
              FinanceSummary(month: _month),
            ],
          ),
        ),
      ),
    );
  }
}

class _EntryRow extends StatelessWidget {
  const _EntryRow({required this.rowKey, required this.icon, required this.title, required this.body, required this.route});
  final Key rowKey;
  final IconData icon;
  final String title;
  final String body;
  final String route;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return AcademyCard(
      onTap: () => openAcademyPlace(context, route),
      child: Semantics(
        button: true,
        child: Row(
          key: rowKey,
          children: [
            Icon(icon, color: theme.colorScheme.primary),
            const SizedBox(width: Spacing.spacing4),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                  Text(body, style: theme.textTheme.bodySmall),
                ],
              ),
            ),
            Icon(Directionality.of(context) == TextDirection.rtl ? Icons.chevron_left : Icons.chevron_right),
          ],
        ),
      ),
    );
  }
}
