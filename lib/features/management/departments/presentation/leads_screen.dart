import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../../../app/router.dart';
import '../../../../design/tokens.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../shared/utils/text_direction.dart';
import '../../../chat_info/presentation/info_common.dart' show refusalText;
import '../application/department_providers.dart';
import '../domain/department_hub.dart';
import '../domain/department_models.dart';
import 'dept_widgets.dart';

String leadStageLabel(L10n l10n, String stage) => switch (stage) {
  'contacted' => l10n.deptStageContacted,
  'trial_booked' => l10n.deptStageTrial_booked,
  'trial_completed' => l10n.deptStageTrial_completed,
  'converted' => l10n.deptStageConverted,
  'lost' => l10n.deptStageLost,
  _ => l10n.deptStageNew_lead,
};

DeptTone leadStageTone(String stage) => switch (stage) {
  'converted' => DeptTone.good,
  'lost' => DeptTone.neutral,
  'new_lead' => DeptTone.neutral,
  _ => DeptTone.info,
};

/// العملاء المحتملون: the pipeline by stage (with the server's own counts), the follow-ups that are due, and a search.
/// A row opens the lead.
class LeadsScreen extends ConsumerStatefulWidget {
  const LeadsScreen({super.key});

  @override
  ConsumerState<LeadsScreen> createState() => _LeadsScreenState();
}

class _LeadsScreenState extends ConsumerState<LeadsScreen> {
  String? _stage;
  bool _due = false;
  String _text = '';

  LeadQuery get _query => LeadQuery(stage: _stage, followUpDue: _due, text: _text);

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final page = ref.watch(leadsProvider(_query));
    // The chips' numbers come from the first unfiltered answer the server gave; while loading, the last known.
    final counts = page.value?.counts ?? const <String, int>{};
    final dueCount = page.value?.dueCount ?? 0;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.deptLeadsTitle)),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing4, Spacing.spacing3, Spacing.spacing4, 0),
            child: TextField(
              key: const ValueKey('leads-search'),
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: l10n.deptLeadsSearch, border: const OutlineInputBorder()),
              onSubmitted: (v) => setState(() => _text = v),
            ),
          ),
          SizedBox(
            height: 56,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsetsDirectional.symmetric(horizontal: Spacing.spacing4, vertical: Spacing.spacing2),
              children: [
                _chip(l10n.deptLeadsAll, null, selected: _stage == null && !_due, key: 'lead-chip-all', onTap: () => setState(() {
                  _stage = null;
                  _due = false;
                })),
                _chip(l10n.deptLeadsDue, dueCount, selected: _due, key: 'lead-chip-due', onTap: () => setState(() {
                  _due = !_due;
                  _stage = null;
                })),
                for (final s in leadStages)
                  _chip(leadStageLabel(l10n, s), counts[s], selected: _stage == s, key: 'lead-chip-$s', onTap: () => setState(() {
                    _stage = _stage == s ? null : s;
                    _due = false;
                  })),
              ],
            ),
          ),
          Expanded(
            child: DeptAsync<LeadPage>(
              value: page,
              onRetry: () => ref.invalidate(leadsProvider(_query)),
              isEmpty: (p) => p.leads.isEmpty,
              emptyText: l10n.deptLeadsEmpty,
              builder: (context, p) => RefreshIndicator(
                onRefresh: () async => ref.invalidate(leadsProvider(_query)),
                child: ListView.separated(
                  key: const ValueKey('dept-leads'),
                  physics: const AlwaysScrollableScrollPhysics(),
                  itemCount: p.leads.length + (p.truncated ? 1 : 0),
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (context, i) {
                    if (i == p.leads.length) {
                      return Padding(padding: const EdgeInsets.all(Spacing.spacing5), child: Text(l10n.deptLeadsTruncated, textAlign: TextAlign.center));
                    }
                    final r = p.leads[i];
                    return DeptRow(
                      key: ValueKey('lead-${r.id}'),
                      icon: Icons.trending_up_outlined,
                      title: r.name,
                      subtitle: [if (r.ownerName != null) l10n.deptLeadOwner(r.ownerName!), if (r.level != null) r.level!].join(' · '),
                      chips: [
                        DeptChip(leadStageLabel(l10n, r.stage), tone: leadStageTone(r.stage)),
                        if (r.followUpDue) DeptChip(l10n.deptLeadsDue, tone: DeptTone.warning),
                      ],
                      onTap: () => openDeptTarget(context, DeptRoutes.lead(r.id)),
                    );
                  },
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _chip(String label, int? count, {required bool selected, required String key, required VoidCallback onTap}) => Padding(
    padding: const EdgeInsetsDirectional.only(end: Spacing.spacing2),
    child: ChoiceChip(
      key: ValueKey(key),
      selected: selected,
      label: Text(count == null ? label : '$label  $count'),
      onSelected: (_) => onTap(),
    ),
  );
}

/// One lead: where it stands, how to reach them, and the two things Sales does from here (record a contact, turn it
/// into a family). What each write does is the server's; its refusal is shown in its own words.
class LeadScreen extends ConsumerStatefulWidget {
  const LeadScreen({super.key, required this.leadId});
  final String leadId;

  @override
  ConsumerState<LeadScreen> createState() => _LeadScreenState();
}

class _LeadScreenState extends ConsumerState<LeadScreen> {
  bool _busy = false;

  void _say(String text) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  Future<void> _contacted() async {
    final l10n = L10n.of(context);
    setState(() => _busy = true);
    try {
      await ref.read(departmentRepositoryProvider).markContacted(widget.leadId);
      ref.invalidate(leadProvider(widget.leadId));
      ref.invalidate(leadsProvider);
      if (mounted) _say(l10n.deptLeadContactedDone);
    } catch (e) {
      if (mounted) _say(refusalText(e, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _convert() async {
    final l10n = L10n.of(context);
    setState(() => _busy = true);
    try {
      final r = await ref.read(departmentRepositoryProvider).convertLead(widget.leadId);
      ref.invalidate(leadProvider(widget.leadId));
      ref.invalidate(leadsProvider);
      if (!mounted) return;
      switch (r.outcome) {
        case 'linked' when r.familyId != null:
          openDeptTarget(context, Routes.salesFamilyBilling(r.familyId!));
        case 'awaiting_enrolment':
          _say(l10n.deptLeadConvertAwaiting);
        default:
          _say(l10n.deptLeadConvertIntake);
      }
    } catch (e) {
      if (mounted) _say(refusalText(e, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final locale = Localizations.localeOf(context).toString();
    final detail = ref.watch(leadProvider(widget.leadId));
    return Scaffold(
      appBar: AppBar(title: Text(l10n.deptLeadsTitle)),
      body: DeptAsync<LeadDetailData>(
        value: detail,
        onRetry: () => ref.invalidate(leadProvider(widget.leadId)),
        builder: (context, d) {
          final r = d.row;
          final c = d.contact;
          String day(DateTime t) => DateFormat.yMMMd(locale).format(t);
          final canAct = r.stage == 'new_lead' || r.stage == 'contacted';
          return ListView(
            key: const ValueKey('dept-lead'),
            padding: const EdgeInsets.all(Spacing.spacing5),
            children: [
              ContentText(r.name, style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
              const SizedBox(height: Spacing.spacing2),
              Wrap(spacing: Spacing.spacing2, children: [
                DeptChip(leadStageLabel(l10n, r.stage), tone: leadStageTone(r.stage)),
                if (r.followUpDue) DeptChip(l10n.deptLeadsDue, tone: DeptTone.warning),
              ]),
              const SizedBox(height: Spacing.spacing4),
              if (r.ownerName != null) ContentText(l10n.deptLeadOwner(r.ownerName!)),
              if (r.nextFollowUpOn != null) Text(l10n.deptLeadFollowUp(r.nextFollowUpOn!)),
              if (r.lastContactedAt != null) Text(l10n.deptLeadLastContact(day(r.lastContactedAt!))),
              if (d.trialStartsAt != null) Text(l10n.deptLeadTrial(day(d.trialStartsAt!))),
              if (d.note != null) ...[const SizedBox(height: Spacing.spacing3), Text(l10n.deptLeadNote, style: theme.textTheme.labelMedium), ContentText(d.note!)],
              if (d.followUpNote != null) ContentText(d.followUpNote!),
              const SizedBox(height: Spacing.spacing4),
              if (c == null || (c.phone == null && c.whatsapp == null && c.email == null))
                Text(l10n.deptLeadNoContact)
              else ...[
                if (c.parentName != null) ContentText(c.parentName!, style: theme.textTheme.titleSmall),
                if (c.phone != null) _contact(l10n.deptLeadPhone, c.phone!, Icons.phone_outlined, Uri(scheme: 'tel', path: c.phone), 'lead-phone'),
                if (c.whatsapp != null) _contact(l10n.deptLeadWhatsapp, c.whatsapp!, Icons.chat_outlined, Uri.https('wa.me', '/${c.whatsapp!.replaceAll(RegExp(r'[^0-9]'), '')}'), 'lead-whatsapp'),
                if (c.email != null) _contact(l10n.deptLeadEmail, c.email!, Icons.mail_outline, Uri(scheme: 'mailto', path: c.email), 'lead-email'),
              ],
              const SizedBox(height: Spacing.spacing5),
              if (canAct)
                FilledButton.icon(
                  key: const ValueKey('lead-contacted'),
                  onPressed: _busy ? null : _contacted,
                  icon: const Icon(Icons.check),
                  label: Text(l10n.deptLeadMarkContacted),
                ),
              if (d.canConvert) ...[
                const SizedBox(height: Spacing.spacing3),
                OutlinedButton.icon(
                  key: const ValueKey('lead-convert'),
                  onPressed: _busy ? null : _convert,
                  icon: const Icon(Icons.family_restroom_outlined),
                  label: Text(l10n.deptLeadConvert),
                ),
              ],
              if (d.familyId != null) ...[
                const SizedBox(height: Spacing.spacing3),
                TextButton.icon(
                  key: const ValueKey('lead-open-family'),
                  onPressed: () => openDeptTarget(context, Routes.salesFamilyBilling(d.familyId!)),
                  icon: const Icon(Icons.open_in_new),
                  label: Text(l10n.deptLeadOpenFamily),
                ),
              ],
            ],
          );
        },
      ),
    );
  }

  Widget _contact(String label, String value, IconData icon, Uri uri, String key) => ListTile(
    key: ValueKey(key),
    contentPadding: EdgeInsets.zero,
    leading: Icon(icon),
    title: Text(label),
    subtitle: Directionality(textDirection: TextDirection.ltr, child: Align(alignment: AlignmentDirectional.centerStart, child: Text(value))),
    onTap: () => ref.read(deptUrlLauncherProvider)(uri),
  );
}
