import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/models/lesson.dart' show MessageCard;
import '../../../shared/utils/text_direction.dart';
import '../../billing/domain/money_format.dart';
import '../../conversations/presentation/conversation_tile.dart'
    show RowLabelChips;
import '../../sales_payments/application/sales_payments_providers.dart';
import 'chat_screen_route.dart';

/// What a management account reads under a chat's name (web `ChatThread` header): the subject (PD-97), how many members
/// a group has, the viewer's own labels, and the family's one urgent money fact. Never drawn for a parent or a teacher
/// (the caller gates on the account; the server sends none of it to them anyway).
class ChatHeaderStaffInfo extends ConsumerWidget {
  const ChatHeaderStaffInfo({
    super.key,
    required this.conversation,
    this.onOpenFamily,
  });

  final Conversation conversation;

  /// The family fact opens the chat's information (its Family tab).
  final VoidCallback? onOpenFamily;

  /// The line of facts: "subject · 5 members"; null when there is nothing to say.
  static String? factsLine(L10n l10n, Conversation c) {
    final parts = <String>[
      if (c.subjectName != null && c.subjectName!.isNotEmpty) c.subjectName!,
      if (!c.kind.isDirect && (c.memberCount ?? c.members.length) > 0)
        l10n.chatHeaderMembers(c.memberCount ?? c.members.length),
    ];
    return parts.isEmpty ? null : parts.join(' · ');
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final facts = factsLine(l10n, conversation);
    final familyId = conversation.familyId;
    final fact = familyId == null
        ? null
        : ChatFamilyFact(familyId: familyId, onOpen: onOpenFamily);
    if (facts == null && conversation.labels.isEmpty && fact == null) {
      return const SizedBox.shrink();
    }
    return Column(
      key: const ValueKey('chat-header-staff-info'),
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (facts != null)
          ContentText(
            facts,
            key: const ValueKey('chat-header-facts'),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.labelSmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        if (conversation.labels.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: RowLabelChips(labels: conversation.labels),
          ),
        ?fact,
      ],
    );
  }
}

/// The family's one money fact in the header (web `FamilyFact`): what is late in a red tag, else what is due, else
/// nothing. Read from the family's billing, which the server answers only to those who may read a family's money; for
/// anyone else (or while it loads, or on a failure) nothing is drawn, never an error.
class ChatFamilyFact extends ConsumerWidget {
  const ChatFamilyFact({super.key, required this.familyId, this.onOpen});

  final String familyId;
  final VoidCallback? onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final billing = ref.watch(familyBillingProvider(familyId)).value;
    if (billing == null) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final late = billing.totals.where((t) => t.overdueMinor > 0).firstOrNull;
    final due = billing.totals.where((t) => t.outstandingMinor > 0).firstOrNull;
    if (late == null && due == null) return const SizedBox.shrink();
    final text = late != null
        ? l10n.chatHeaderLate(
            formatMoney(late.overdueMinor, late.currency, locale),
          )
        : l10n.chatHeaderDue(
            formatMoney(due!.outstandingMinor, due.currency, locale),
          );
    final color = late != null
        ? theme.colorScheme.error
        : theme.colorScheme.onSurfaceVariant;
    final label = Text(
      text,
      key: const ValueKey('chat-header-family-fact'),
      style: theme.textTheme.labelSmall?.copyWith(
        color: color,
        fontWeight: late != null ? FontWeight.w700 : null,
      ),
    );
    return Padding(
      padding: const EdgeInsets.only(top: 2),
      child: onOpen == null ? label : InkWell(onTap: onOpen, child: label),
    );
  }
}

/// Group package lock: exceptional lessons running here; after the last one's report the group locks again (web
/// `PackageExtrasBanner`). Absent when the server sent none.
class PackageExtrasBanner extends StatelessWidget {
  const PackageExtrasBanner({super.key, required this.extras});

  final List<ExtraLessonsLeft> extras;

  @override
  Widget build(BuildContext context) {
    if (extras.isEmpty) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return Semantics(
      liveRegion: true,
      child: Container(
        key: const ValueKey('package-extras-banner'),
        width: double.infinity,
        color: theme.colorScheme.surfaceContainerHighest,
        padding: const EdgeInsets.symmetric(
          horizontal: Spacing.spacing5,
          vertical: Spacing.spacing3,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final c in extras)
              ContentText(
                l10n.packageExtrasLeft(c.lessonsLeft, c.name),
                style: theme.textTheme.bodySmall,
              ),
          ],
        ),
      ),
    );
  }
}

/// Whether the chat should show the mention banner: the viewer was asked in (a pending summons) and is not a member.
/// The members come from the detail answer; with none listed (the list row only) nothing is claimed.
bool mentionSummonsFor(Conversation c, String? viewerId) {
  final m = c.viewerMention;
  if (m == null || !m.isSummons || !m.isPending || c.members.isEmpty) {
    return false;
  }
  return viewerId != null && !c.members.any((x) => x.actorId == viewerId);
}

/// PD-36: the viewer was asked into a chat they are not a member of. They can already read it; the banner asks them to
/// take part VISIBLY (web `MentionBanner`): "Join" in a group, "Step in" in a 1:1, or "Not for me". While it is open the
/// composer waits (a client choice only: the server's send rule is unchanged).
class MentionBanner extends ConsumerStatefulWidget {
  const MentionBanner({
    super.key,
    required this.conversation,
    required this.mention,
    required this.guard,
  });

  final Conversation conversation;
  final ViewerMention mention;

  /// Runs an action and presents a refusal the way the chat screen does for every other action.
  final Future<void> Function(Future<void> Function() action) guard;

  @override
  ConsumerState<MentionBanner> createState() => _MentionBannerState();
}

class _MentionBannerState extends ConsumerState<MentionBanner> {
  bool _busy = false;

  Future<void> _run(Future<void> Function() action) async {
    setState(() => _busy = true);
    try {
      await widget.guard(action);
    } finally {
      if (mounted) setState(() => _busy = false);
      // The seat changes who the members are, what the chat lets them do, and the list row's "@".
      ref.invalidate(conversationRouteProvider(widget.conversation.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final direct = widget.conversation.kind.isDirect;
    final who =
        widget.conversation.members
            .where((m) => m.actorId == widget.mention.mentionedById)
            .map((m) => m.displayName)
            .where((n) => n.isNotEmpty)
            .firstOrNull ??
        l10n.mentionSomeoneHere;
    final at = widget.mention.at;
    final when = at == null
        ? null
        : DateFormat.MMMd(Localizations.localeOf(context).toLanguageTag())
              .add_jm()
              .format(at.toLocal());
    final repo = ref.read(mentionRepositoryProvider);
    return Material(
      key: const ValueKey('mention-banner'),
      color: theme.colorScheme.secondaryContainer,
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: Spacing.spacing5,
          vertical: Spacing.spacing3,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  Icons.alternate_email,
                  size: 16,
                  color: theme.colorScheme.onSecondaryContainer,
                ),
                const SizedBox(width: Spacing.spacing2),
                Expanded(
                  child: ContentText(
                    [l10n.mentionBannerLead, who, ?when].join(' '),
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: theme.colorScheme.onSecondaryContainer,
                    ),
                  ),
                ),
              ],
            ),
            Text(
              direct ? l10n.mentionStepInHint : l10n.mentionJoinHint,
              style: theme.textTheme.labelSmall?.copyWith(
                color: theme.colorScheme.onSecondaryContainer,
              ),
            ),
            const SizedBox(height: Spacing.spacing2),
            Wrap(
              spacing: Spacing.spacing2,
              children: [
                FilledButton(
                  key: const ValueKey('mention-join'),
                  onPressed: _busy
                      ? null
                      : () => _run(
                          () => repo.joinOnMention(
                            widget.conversation.id,
                            widget.mention.mentionId,
                          ),
                        ),
                  child: Text(
                    direct ? l10n.mentionStepInAction : l10n.mentionJoinAction,
                  ),
                ),
                TextButton(
                  key: const ValueKey('mention-dismiss'),
                  onPressed: _busy
                      ? null
                      : () =>
                            _run(() => repo.dismiss(widget.mention.mentionId)),
                  child: Text(l10n.mentionDismissAction),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// A case escalated to this department, in its room (web `CaseEscalatedCard`, PD-35 B6): who opened it and who owns it.
/// Never its title or subject: Escalations shows the case to those who may see it, and to no one else. The payload
/// carries ids and names only.
Widget? caseEscalatedCardView(
  BuildContext context,
  MessageCard card,
  Color foreground,
) {
  if (card.kind != 'case_escalated') return null;
  final openedBy = card.text('openedByName');
  if (card.text('caseId') == null || card.text('openedBy') == null) return null;
  final l10n = L10n.of(context);
  final theme = Theme.of(context);
  final owner = card.text('ownerName');
  return Semantics(
    container: true,
    child: Column(
      key: const ValueKey('case-escalated-card'),
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Row(
          children: [
            Icon(Icons.flag_outlined, size: 20, color: theme.colorScheme.error),
            const SizedBox(width: Spacing.spacing2),
            Flexible(
              child: ContentText(
                l10n.caseEscalatedBy(openedBy ?? ''),
                style: theme.textTheme.titleSmall?.copyWith(
                  color: foreground,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ],
        ),
        if (owner != null)
          Padding(
            padding: const EdgeInsets.only(top: Spacing.spacing1),
            child: ContentText(
              l10n.caseEscalatedOwner(owner),
              style: theme.textTheme.labelMedium?.copyWith(color: foreground),
            ),
          ),
      ],
    ),
  );
}
