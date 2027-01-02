import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../application/applicant_providers.dart';
import '../domain/applicant_models.dart';
import 'applicant_format.dart';

/// Where one applicant opens (outside the tab shell, with a Back). The circle and id are path pieces the router checks.
String applicantLocation(ApplicantCircle circle, String id) => '/manage/applicant/${circle.name}/${Uri.encodeComponent(id)}';

/// المعلمون الجدد / الموظفون الجدد: the applicants the SERVER lists for this account (a department's manager gets only
/// that department's, a teachers' supervisor all new teachers), filtered by stage with the server's counts. Every row
/// opens its own page. Opening a job and editing its form stay on the web.
class ApplicantsListScreen extends ConsumerStatefulWidget {
  const ApplicantsListScreen({super.key, required this.circle, this.initialStage});
  final ApplicantCircle circle;

  /// A stage from a link (the home row "new staff at the last step"); ignored when it is not a known stage.
  final String? initialStage;

  @override
  ConsumerState<ApplicantsListScreen> createState() => _ApplicantsListScreenState();
}

class _ApplicantsListScreenState extends ConsumerState<ApplicantsListScreen> {
  late String? _stage = widget.initialStage != null && applicantStages.contains(widget.initialStage) ? widget.initialStage : null;
  String _search = '';
  // The last counts the server sent, kept while another stage or search loads so the chips do not flicker away.
  Map<String, int> _counts = const {};
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final circle = widget.circle;
    final access = ref.watch(applicantAccessProvider(circle));
    final key = (circle: circle, stage: _stage, search: _search);
    // The list is asked for only once the server has said this account may see applicants.
    final list = access.value?.canView == true ? ref.watch(applicantListProvider(key)) : null;
    final fresh = list?.value?.counts;
    if (fresh != null) _counts = fresh;
    final title = circle == ApplicantCircle.teachers ? l10n.apNewTeachersTitle : l10n.apNewStaffTitle;
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: SafeArea(
        child: access.when(
          loading: () => const JawwidLoadingView(),
          error: (e, _) => _Unavailable(message: refusalText(e, l10n), onRetry: () => ref.invalidate(applicantAccessProvider(circle))),
          data: (a) {
            if (!a.canView) return _Unavailable(message: l10n.apNotAvailableBody);
            return Column(
              children: [
                Padding(
                  padding: const EdgeInsetsDirectional.fromSTEB(Spacing.pagePadding, Spacing.spacing3, Spacing.pagePadding, Spacing.spacing3),
                  child: TextField(
                    key: const ValueKey('ap-search'),
                    controller: _controller,
                    textInputAction: TextInputAction.search,
                    onSubmitted: (v) => setState(() => _search = v.trim()),
                    decoration: InputDecoration(
                      hintText: l10n.apSearchHint,
                      prefixIcon: const Icon(Icons.search),
                      suffixIcon: _search.isEmpty
                          ? null
                          : IconButton(
                              tooltip: l10n.closeAction,
                              icon: const Icon(Icons.close),
                              onPressed: () {
                                _controller.clear();
                                setState(() => _search = '');
                              },
                            ),
                    ),
                  ),
                ),
                _StageChips(counts: _counts, selected: _stage, onChanged: (s) => setState(() => _stage = s)),
                Expanded(
                  child: list!.when(
                    loading: () => const JawwidLoadingView(),
                    error: (e, _) => JawwidErrorView(
                      title: l10n.apLoadFailed,
                      body: refusalText(e, l10n),
                      retryLabel: l10n.retryAction,
                      onRetry: () => ref.invalidate(applicantListProvider(key)),
                    ),
                    data: (l) => l.items.isEmpty
                        ? JawwidEmptyView(key: const ValueKey('ap-empty'), icon: Icons.group_outlined, title: l10n.apEmpty)
                        : RefreshIndicator(
                            onRefresh: () async => ref.invalidate(applicantListProvider),
                            child: ListView.separated(
                              padding: const EdgeInsets.all(Spacing.pagePadding),
                              itemCount: l.items.length,
                              separatorBuilder: (_, _) => const SizedBox(height: Spacing.spacing3),
                              itemBuilder: (_, i) => _Row(circle: circle, row: l.items[i]),
                            ),
                          ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _StageChips extends StatelessWidget {
  const _StageChips({required this.counts, required this.selected, required this.onChanged});
  final Map<String, int> counts;
  final String? selected;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final stages = [for (final s in applicantStages) if (counts.containsKey(s) || s == selected) s];
    if (stages.isEmpty && selected == null) return const SizedBox.shrink();
    return SizedBox(
      height: 48,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: Spacing.pagePadding),
        children: [
          Padding(
            padding: const EdgeInsetsDirectional.only(end: Spacing.spacing3),
            child: ChoiceChip(
              key: const ValueKey('ap-chip-all'),
              label: Text(l10n.apFilterAll),
              selected: selected == null,
              onSelected: (_) => onChanged(null),
            ),
          ),
          for (final s in stages)
            Padding(
              padding: const EdgeInsetsDirectional.only(end: Spacing.spacing3),
              child: ChoiceChip(
                key: ValueKey('ap-chip-$s'),
                label: Text('${stageName(s, l10n)} · ${counts[s] ?? 0}'),
                selected: selected == s,
                onSelected: (_) => onChanged(selected == s ? null : s),
              ),
            ),
        ],
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.circle, required this.row});
  final ApplicantCircle circle;
  final ApplicantRow row;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final when = row.interviewAt != null
        ? l10n.apInterviewOn(interviewShort(row.interviewAt!, row.interviewTimeZone ?? 'Africa/Cairo', context))
        : row.createdAt != null
        ? l10n.apAppliedOn(dateShort(row.createdAt!, context))
        : null;
    return Card(
      margin: EdgeInsets.zero,
      child: InkWell(
        key: ValueKey('ap-row-${row.id}'),
        borderRadius: const BorderRadius.all(Radii.radiusMd),
        onTap: () => context.push(applicantLocation(circle, row.id)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 64),
          child: Padding(
            padding: const EdgeInsets.all(Spacing.spacing4),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(row.name, style: theme.textTheme.titleMedium, maxLines: 2, overflow: TextOverflow.ellipsis),
                      if (row.subtitle.isNotEmpty) Text(row.subtitle, style: theme.textTheme.bodyMedium),
                      if (when != null) Text(when, style: theme.textTheme.bodySmall),
                    ],
                  ),
                ),
                const SizedBox(width: Spacing.spacing3),
                Flexible(
                  child: Chip(
                    label: Text(stageName(row.stage, l10n, fallback: row.stageLabel), overflow: TextOverflow.ellipsis),
                    visualDensity: VisualDensity.compact,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Unavailable extends StatelessWidget {
  const _Unavailable({required this.message, this.onRetry});
  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return JawwidEmptyView(
      key: const ValueKey('ap-unavailable'),
      icon: Icons.group_outlined,
      title: l10n.apNotAvailableTitle,
      body: message,
      action: onRetry == null ? null : OutlinedButton(onPressed: onRetry, child: Text(l10n.retryAction)),
    );
  }
}
