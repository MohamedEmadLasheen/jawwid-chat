import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/trial_badge.dart';
import '../../../design/widgets/verified_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/utils/relative_time.dart';
import '../../../shared/utils/text_direction.dart';
import '../../lessons/presentation/lesson_card_view.dart' show cardPreviewTitle;
import '../../messages/application/chat_activity.dart';
import '../../messages/application/drafts_controller.dart' show DraftPreview;
import '../../messages/presentation/chat_status_line.dart';
import '../domain/management_feed.dart' show WaitTone, waitTone;

/// What a MANAGEMENT row shows on top of the ordinary one (the web's `ConversationRow`): whose chat it is, how long a
/// family has waited, who wrote the last message, the cover, favourite and pin marks, and a pending summons. Null for
/// everyone else, so a parent's and a teacher's row is exactly what it was.
class ManagementRowInfo {
  const ManagementRowInfo({required this.viewerId});

  /// The signed-in staff member: a supervisor's own chats do not name her, and a cover mark is for the cover herself.
  final String? viewerId;
}

/// One row of the chat list.
///
/// Laid out the way every messaging app this audience already uses lays it out: avatar,
/// then name over a single-line preview, with the timestamp and unread badge stacked at the
/// trailing edge. A flat row with a hairline separator rather than a floating card — a list
/// of cards cannot be scanned, and shadows are expensive on the low-end devices this
/// product targets (§47).
///
/// The unread state is carried by a count badge *and* by weight — never by colour alone,
/// which §53 forbids.
class ConversationTile extends StatelessWidget {
  const ConversationTile({
    super.key,
    required this.conversation,
    required this.now,
    this.onTap,
    this.onLongPress,
    this.onMenu,
    this.draft,
    this.draftPreview,
    this.activity,
    this.management,
  });

  final Conversation conversation;
  final DateTime now;

  /// Management accounts only: the extra facts of the management list (see [ManagementRowInfo]).
  final ManagementRowInfo? management;

  /// Someone typing or recording here right now: said instead of the last message, in the accent colour.
  final ChatActivitySummary? activity;

  /// PD-37: this person's unsent text here. Shown instead of the last message,
  /// after "Draft:", as WhatsApp does.
  final String? draft;

  /// PD-95: the same, with whose it is (a colleague's shared draft) and a photo / recording mark. Wins over [draft].
  final DraftPreview? draftPreview;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;

  /// The row's menu from a visible button, for the web where there is no long-press (the same actions as [onLongPress]).
  final VoidCallback? onMenu;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final unread = conversation.hasUnread;

    final timestamp = conversation.lastMessageAt;
    final stamp = timestamp == null
        ? ''
        : RelativeTime.forListRow(
            timestamp,
            now,
            locale: locale,
            todayLabel: l10n.todayLabel,
            yesterdayLabel: l10n.yesterdayLabel,
          );

    // One semantic string for the whole row, so a screen reader announces it as a unit
    // rather than reading five disconnected fragments.
    final semanticLabel = [
      conversation.displayTitle(
        l10n.supervisionChatTitle,
        trialGroupLabel: l10n.trialGroupTitle,
      ),
      if (conversation.isTrialGroup) l10n.trialBadge,
      if (conversation.handledByLabel != null)
        l10n.handledBy(conversation.handledByLabel!),
      if (conversation.hasHeld) l10n.heldRowLabel,
      if (conversation.unreadCount > 0)
        l10n.unreadCount(conversation.unreadCount)
      else if (conversation.markedUnread)
        l10n.markedUnreadLabel,
      if (conversation.isMentioned) l10n.mentionedMark,
      if (conversation.isPinned) l10n.favoriteLabel,
      if (conversation.isMuted) l10n.mutedLabel,
      if (conversation.isArchived) l10n.archivedLabel,
      if (management != null && conversation.isFavorite) l10n.favoriteLabel,
      if (management != null && conversation.needsReply)
        l10n.mgmtWaitedLabel(
          _waitedFor(l10n, now.difference(conversation.updatedAt)),
        ),
    ].join('. ');

    return Semantics(
      button: true,
      label: semanticLabel,
      child: ExcludeSemantics(
        child: Material(
          // PD-80: a chat with an undecided held message is red (a tint AND a labelled shield: never colour alone).
          color: conversation.hasHeld
              ? tokens.colorStatusDangerBg
              : Colors.transparent,
          child: InkWell(
            key: conversation.hasHeld
                ? const ValueKey('conversation-held-row')
                : null,
            onTap: onTap,
            onLongPress: onLongPress,
            // A right-click opens the same menu on a laptop.
            onSecondaryTap: onLongPress,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 76),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: Spacing.spacing5,
                  vertical: Spacing.spacing4,
                ),
                child: Row(
                  children: [
                    // The WHOLE row opens the conversation, avatar and name included,
                    // as in WhatsApp (owner 2026-10-24: tapping a group's avatar used to
                    // land on Group Info). Group Info and a person's profile are one tap
                    // further, from the chat header.
                    JawwidAvatar(
                      displayName: conversation.displayTitle(
                        l10n.supervisionChatTitle,
                        trialGroupLabel: l10n.trialGroupTitle,
                      ),
                      imageUrl: conversation.avatarUrl,
                      size: Sizes.avatarLg,
                    ),
                    const SizedBox(width: Spacing.spacing4),
                    Expanded(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          // Laid out in the name's own direction: this UI can be in
                          // English while every name in it is Arabic, and vice versa.
                          Row(
                            children: [
                              Flexible(
                                flex: 3,
                                child: ContentText(
                                  conversation.displayTitle(
                                    l10n.supervisionChatTitle,
                                    trialGroupLabel: l10n.trialGroupTitle,
                                  ),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: theme.textTheme.titleSmall?.copyWith(
                                    fontWeight: unread
                                        ? FontWeight.w700
                                        : FontWeight.w600,
                                  ),
                                ),
                              ),
                              // PD-97: a student with several subjects: the subject beside the name, on the primary subject's chat too
                              // (an added subject's chat title already carries it).
                              if (conversation.subjectName != null &&
                                  !conversation.title.contains(
                                    conversation.subjectName!,
                                  )) ...[
                                const SizedBox(width: Spacing.spacing2),
                                Flexible(
                                  flex: 2,
                                  child: ContentText(
                                    conversation.subjectName!,
                                    key: ValueKey(
                                      'conversation-subject-${conversation.id}',
                                    ),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: theme.textTheme.bodySmall?.copyWith(
                                      color: theme.colorScheme.onSurfaceVariant,
                                    ),
                                  ),
                                ),
                              ],
                              if (conversation.counterpartVerified) ...[
                                const SizedBox(width: Spacing.spacing1),
                                const VerifiedBadge(),
                              ],
                              // PD-32: a trial group says so beside its name.
                              if (conversation.isTrialGroup) ...[
                                const SizedBox(width: Spacing.spacing2),
                                const Flexible(child: TrialBadge()),
                              ],
                              if (conversation.hasHeld) ...[
                                const SizedBox(width: Spacing.spacing2),
                                Flexible(
                                  child: FittedBox(
                                    fit: BoxFit.scaleDown,
                                    child: _HeldMark(
                                      count: conversation.heldCount,
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                          if (management != null &&
                              conversation.supervisor != null &&
                              conversation.supervisor!.id !=
                                  management!.viewerId)
                            ContentText(
                              conversation.supervisor!.name,
                              key: const ValueKey('row-supervisor'),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: theme.colorScheme.onSurfaceVariant,
                              ),
                            ),
                          const SizedBox(height: Spacing.spacing1),
                          if (activity case final activity?)
                            Text(
                              activityLine(
                                l10n,
                                activity,
                                direct: conversation.kind.isDirect,
                              ),
                              key: const ValueKey('conversation-activity'),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: theme.colorScheme.primary,
                                fontStyle: FontStyle.italic,
                                fontWeight: FontWeight.w600,
                              ),
                            )
                          else
                            _Preview(
                              conversation: conversation,
                              unread: unread,
                              draft:
                                  draftPreview ??
                                  (draft == null
                                      ? null
                                      : DraftPreview(text: draft!)),
                              who: management == null
                                  ? null
                                  : _lastWho(l10n, conversation),
                            ),
                          if (conversation.labels.isNotEmpty) ...[
                            const SizedBox(height: Spacing.spacing1),
                            RowLabelChips(labels: conversation.labels),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(width: Spacing.spacing3),
                    // The trailing column is fixed at the row's start alignment so the stamp
                    // sits on the name's baseline and the badge hangs beneath it, exactly
                    // where the eye expects to find it.
                    Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        if (management != null && conversation.needsReply)
                          _WaitedMark(since: conversation.updatedAt, now: now)
                        else
                          Text(
                            stamp,
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: unread
                                  ? theme.colorScheme.primary
                                  : theme.colorScheme.onSurfaceVariant,
                              fontWeight: unread
                                  ? FontWeight.w700
                                  : FontWeight.w400,
                            ),
                          ),
                        const SizedBox(height: Spacing.spacing2),
                        _Marks(
                          wrap: management != null,
                          children: [
                            // PD-36: mentioned here, not opened since.
                            if (conversation.isMentioned)
                              Padding(
                                key: const ValueKey('conversation-mentioned'),
                                padding: const EdgeInsetsDirectional.only(
                                  end: Spacing.spacing2,
                                ),
                                child: Icon(
                                  Icons.alternate_email,
                                  size: 14,
                                  color: tokens.colorAccentStrong,
                                ),
                              ),
                            if (management != null &&
                                conversation.cover != null &&
                                conversation.cover!.coverId != null &&
                                conversation.cover!.coverId ==
                                    management!.viewerId)
                              Padding(
                                key: const ValueKey('conversation-cover-mark'),
                                padding: const EdgeInsetsDirectional.only(
                                  end: Spacing.spacing2,
                                ),
                                child: Tooltip(
                                  message: l10n.mgmtRowCoveringFor(
                                    conversation.cover!.supervisorName,
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Icon(
                                        Icons.swap_horiz,
                                        size: 14,
                                        color: tokens.colorAccentStrong,
                                      ),
                                      const SizedBox(width: 2),
                                      Flexible(
                                        child: Text(
                                          l10n.mgmtRowCovering,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: theme.textTheme.labelSmall
                                              ?.copyWith(
                                                color: tokens.colorAccentStrong,
                                              ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            if (management != null && conversation.isFavorite)
                              Padding(
                                key: const ValueKey(
                                  'conversation-favorite-mark',
                                ),
                                padding: const EdgeInsetsDirectional.only(
                                  end: Spacing.spacing2,
                                ),
                                child: Icon(
                                  Icons.favorite,
                                  size: 14,
                                  color: tokens.colorAccent,
                                ),
                              ),
                            if (conversation.isPinned)
                              Padding(
                                key: management != null
                                    ? const ValueKey('conversation-pinned-mark')
                                    : null,
                                padding: const EdgeInsetsDirectional.only(
                                  end: Spacing.spacing2,
                                ),
                                child: Icon(
                                  management != null
                                      ? Icons.push_pin
                                      : Icons.star,
                                  size: 14,
                                  color: tokens.colorAccent,
                                ),
                              ),
                            if (conversation.isMuted)
                              Padding(
                                padding: const EdgeInsetsDirectional.only(
                                  end: Spacing.spacing2,
                                ),
                                child: Icon(
                                  Icons.notifications_off_outlined,
                                  size: 14,
                                  color: theme.colorScheme.onSurfaceVariant,
                                ),
                              ),
                            if (management != null &&
                                conversation.summonsPending)
                              Container(
                                key: const ValueKey(
                                  'conversation-summoned-badge',
                                ),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: tokens.colorAccent.withValues(
                                    alpha: 0.18,
                                  ),
                                  borderRadius: const BorderRadius.all(
                                    Radii.radiusFull,
                                  ),
                                ),
                                child: Text(
                                  l10n.mgmtRowMentioned,
                                  style: theme.textTheme.labelSmall,
                                ),
                              )
                            else if (conversation.unreadCount > 0)
                              _UnreadBadge(count: conversation.unreadCount)
                            else if (conversation.markedUnread)
                              // PD-91: marked unread by hand: a plain dot, no number.
                              Container(
                                key: const ValueKey(
                                  'conversation-marked-unread-dot',
                                ),
                                width: 12,
                                height: 12,
                                margin: const EdgeInsetsDirectional.only(
                                  end: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: theme.colorScheme.primary,
                                  shape: BoxShape.circle,
                                ),
                              ),
                          ],
                        ),
                      ],
                    ),
                    if (onMenu != null)
                      IconButton(
                        key: const ValueKey('conversation-row-menu'),
                        icon: const Icon(Icons.more_vert, size: 20),
                        tooltip: MaterialLocalizations.of(context)
                            .showMenuTooltip,
                        visualDensity: VisualDensity.compact,
                        onPressed: onMenu,
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The small marks and the unread badge at the row's trailing edge. A management row carries more of them (cover,
/// favourite, pin, mute, the wait), so there they wrap onto a second line instead of pushing the row wider than the
/// phone; everyone else's row is the single line it always was.
class _Marks extends StatelessWidget {
  const _Marks({required this.wrap, required this.children});

  final bool wrap;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => wrap
      ? ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 132),
          child: Wrap(
            alignment: WrapAlignment.end,
            crossAxisAlignment: WrapCrossAlignment.center,
            runSpacing: 2,
            children: children,
          ),
        )
      : Row(mainAxisSize: MainAxisSize.min, children: children);
}

/// PD-80: the small red label on a chat that has a held message waiting for a decision.
class _HeldMark extends StatelessWidget {
  const _HeldMark({required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    return Row(
      key: const ValueKey('conversation-held-mark'),
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(
          Icons.shield_outlined,
          size: 14,
          color: tokens.colorStatusDangerFg,
        ),
        const SizedBox(width: Spacing.spacing1),
        Flexible(
          child: Text(
            count > 1 ? '${l10n.heldRowLabel} $count' : l10n.heldRowLabel,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.labelSmall?.copyWith(
              color: tokens.colorStatusDangerFg,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      ],
    );
  }
}

/// The second line: who is handling the thread if the backend said so, otherwise the last
/// message. One line, never two — two-line previews halve how many conversations fit on a
/// phone screen, and this list exists to be scanned.
class _Preview extends StatelessWidget {
  const _Preview({
    required this.conversation,
    required this.unread,
    this.draft,
    this.who,
  });

  final Conversation conversation;
  final bool unread;
  final DraftPreview? draft;

  /// Management rows: who wrote the last message ("You", or the writer), said before the text.
  final String? who;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);

    // Someone else's private chat that the viewer only reads: said on the row, so it is never mistaken for their own.
    if (conversation.isObserved) {
      return Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            l10n.conversationObservedTag,
            key: const ValueKey('conversation-observed-tag'),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.labelSmall?.copyWith(
              color: theme.colorScheme.tertiary,
            ),
          ),
          _PreviewText(
            conversation: conversation,
            unread: unread,
            draft: draft,
            who: who,
          ),
        ],
      );
    }

    final handledBy = conversation.handledByLabel;
    if (handledBy != null) {
      return Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ContentText(
            l10n.handledBy(handledBy),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.labelSmall?.copyWith(
              color: theme.colorScheme.primary,
            ),
          ),
          _PreviewText(
            conversation: conversation,
            unread: unread,
            draft: draft,
            who: who,
          ),
        ],
      );
    }

    return _PreviewText(
      conversation: conversation,
      unread: unread,
      draft: draft,
      who: who,
    );
  }
}

class _PreviewText extends StatelessWidget {
  const _PreviewText({
    required this.conversation,
    required this.unread,
    this.draft,
    this.who,
  });

  final Conversation conversation;
  final bool unread;
  final DraftPreview? draft;
  final String? who;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final style = theme.textTheme.bodySmall?.copyWith(
      color: unread
          ? theme.colorScheme.onSurface
          : theme.colorScheme.onSurfaceVariant,
      fontWeight: unread ? FontWeight.w600 : FontWeight.w400,
    );

    final l10n = L10n.of(context);
    final draft = this.draft;
    final words = draft == null ? null : draftWords(draft.text);
    // PD-95: the first words -- or, with none, a mark for the photo or the recording it holds.
    final shown =
        words ??
        (draft == null
            ? null
            : draft.hasPhoto
            ? l10n.draftPhotoMark
            : draft.hasRecording
            ? l10n.draftRecordingMark
            : null);
    if (draft != null && shown != null) {
      final owner = draft.ownerName;
      return Row(
        children: [
          Text(
            '${owner == null || owner.isEmpty ? l10n.chatDraftLabel : l10n.chatDraftFromLabel(owner)} ',
            style: style?.copyWith(
              color: theme.colorScheme.primary,
              fontWeight: FontWeight.w600,
            ),
          ),
          Flexible(
            child: ContentText(
              shown,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: style,
            ),
          ),
        ],
      );
    }

    // Without this, an Arabic sentence in an English UI puts its full stop on the left.
    final text = ContentText(
      previewText(conversation, L10n.of(context)),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: style,
    );
    final said = who;
    if (said == null || conversation.lastMessageKind == 'held') return text;
    // Management rows say who wrote it: "You:" / "Name:", then what was said in its own direction.
    return Row(
      children: [
        Flexible(
          flex: 2,
          child: Text(
            '$said: ',
            key: const ValueKey('conversation-last-who'),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: style?.copyWith(fontWeight: FontWeight.w600),
          ),
        ),
        Flexible(flex: 5, child: text),
      ],
    );
  }
}

/// A draft on one line: its line breaks and runs of spaces become one space.
/// Null when there is nothing to show.
String? draftWords(String draft) {
  final line = draft.trim().replaceAll(RegExp(r'\s+'), ' ');
  return line.isEmpty ? null : line;
}

class _UnreadBadge extends StatelessWidget {
  const _UnreadBadge({required this.count});

  final int count;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final label = count > 99 ? '99+' : '$count';

    return Container(
      constraints: const BoxConstraints(minWidth: 20),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: theme.colorScheme.primary,
        borderRadius: const BorderRadius.all(Radii.radiusFull),
      ),
      child: Text(
        label,
        textAlign: TextAlign.center,
        style: theme.textTheme.labelSmall?.copyWith(
          color: theme.colorScheme.onPrimary,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

/// The list row's preview line: the message's text, or -- for a photo, a voice
/// note, a video, a file, a deleted message or a system event -- a word for it
/// in the reader's language (the server sends the kind, never wording).
String previewText(Conversation conversation, L10n l10n) {
  if (conversation.lastMessagePreview.isNotEmpty)
    return conversation.lastMessagePreview;
  final kind = conversation.lastMessageKind;
  if (kind == null) return '';
  if (kind.startsWith('system:')) {
    return switch (kind.substring('system:'.length)) {
      'group.created' => l10n.systemGroupCreatedNoLearner,
      'group.archived' => l10n.systemGroupArchived,
      'group.supervisor_changed' => l10n.systemGroupSupervisorChangedNoName,
      'direct.supervisor_changed' => l10n.systemDirectSupervisorChangedNoName,
      'group.learner_detached' => l10n.systemGroupLearnerDetached,
      'group.learner_added' => l10n.systemGroupLearnerAddedNoName,
      'cover.started' || 'cover.extended' => l10n.systemCoverStartedNoName,
      'cover.ended' => l10n.systemCoverEndedNoName,
      'seat.joined' => l10n.systemSeatJoinedNoName,
      'seat.stepped_in' => l10n.systemSeatSteppedInNoName,
      'seat.added' => l10n.systemSeatAddedNoName,
      'seat.left' => l10n.systemSeatLeftNoName,
      _ => l10n.systemUpdate,
    };
  }
  // RQA-F4: a card (a lesson report, a make-up booked, ...) is named, never a blank row.
  if (kind.startsWith('card:'))
    return cardPreviewTitle(kind.substring('card:'.length), l10n) ??
        l10n.systemUpdate;
  return switch (kind) {
    'sticker' => l10n.stickerLabel,
    'image' => l10n.attachmentPhotoLabel,
    'voice' => l10n.attachmentVoiceLabel,
    'video' => l10n.attachmentVideoLabel,
    'file' => l10n.attachmentFileLabel,
    'deleted' => l10n.messageDeleted,
    // PD-80 (staff only): never what was found.
    'held' => l10n.heldPreview,
    _ => '',
  };
}

/// The colour of a label key ('1'..'8'); an unknown key reads as the first.
Color labelTone(String key) => labelTones[key] ?? labelTones['1']!;

/// A label as a small chip (the same look as on a row), for the filter row and the labels sheet.
class LabelChip extends StatelessWidget {
  const LabelChip({super.key, required this.name, required this.color});

  final String name;
  final String color;

  @override
  Widget build(BuildContext context) => _Chip(
    text: name,
    tone: labelTone(color),
    dark: Theme.of(context).brightness == Brightness.dark,
  );
}

/// How many chips a row shows before "+N".
const rowLabelsShown = 3;

/// The viewer's labels on a chat row: small slightly rounded chips on their own line, tinted with the label's colour and
/// lettered in a lighter or darker shade of it, three then "+N" (like WhatsApp; the web's `RowLabelChips`).
class RowLabelChips extends StatelessWidget {
  const RowLabelChips({super.key, required this.labels});

  final List<ConversationLabel> labels;

  @override
  Widget build(BuildContext context) {
    if (labels.isEmpty) return const SizedBox.shrink();
    final shown = labels.take(rowLabelsShown).toList();
    final more = labels.length - shown.length;
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Row(
      key: const ValueKey('row-labels'),
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final l in shown)
          Flexible(
            child: Padding(
              padding: const EdgeInsetsDirectional.only(end: 4),
              child: _Chip(
                key: const ValueKey('row-label-chip'),
                text: l.name,
                tone: labelTone(l.color),
                dark: dark,
              ),
            ),
          ),
        if (more > 0)
          _Chip(
            key: const ValueKey('row-label-more'),
            text: '+$more',
            ltr: true,
            tone: Theme.of(context).colorScheme.onSurfaceVariant,
            dark: dark,
          ),
      ],
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip({
    super.key,
    required this.text,
    required this.tone,
    required this.dark,
    this.ltr = false,
  });

  final String text;

  /// A "+N" is a number, not Arabic: in a right-to-left line its plus sign would land after the digits ("N+").
  final bool ltr;
  final Color tone;
  final bool dark;

  @override
  Widget build(BuildContext context) {
    final hsl = HSLColor.fromColor(tone);
    // Dark mode: a lighter shade of the colour on a deeper tint; light mode: a darker shade on a pale tint.
    final fg = hsl.withLightness(dark ? 0.78 : 0.30).toColor();
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(
        color: tone.withValues(alpha: dark ? 0.28 : 0.16),
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        text,
        textDirection: ltr ? TextDirection.ltr : null,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: fg,
          fontSize: 11,
          fontWeight: FontWeight.w500,
          height: 1.5,
        ),
      ),
    );
  }
}

/// Who wrote the newest message, as a management row says it: "You", or the writer's name; null when it is a system
/// event, or the payload does not name the writer.
String? _lastWho(L10n l10n, Conversation c) {
  final kind = c.lastMessageKind;
  if (kind != null && (kind.startsWith('system:') || kind == 'deleted'))
    return null;
  return c.lastFromViewer ? l10n.mgmtRowYou : c.lastAuthorName;
}

/// "18 minutes", "3 hours", "2 days": how long something has waited, in words.
String waitedFor(L10n l10n, Duration waited) => _waitedFor(l10n, waited);

String _waitedFor(L10n l10n, Duration waited) {
  final minutes = waited.inMinutes < 0 ? 0 : waited.inMinutes;
  if (minutes < 60) return l10n.mgmtWaitMinutes(minutes < 1 ? 1 : minutes);
  if (minutes < 1440) return l10n.mgmtWaitHours((minutes / 60).round());
  return l10n.mgmtWaitDays((minutes / 1440).round());
}

/// A family owed an answer: how long it has waited is the row's one emphasised fact, grey, then amber, then red. Never
/// colour alone: the hourglass and the words say it too.
class _WaitedMark extends StatelessWidget {
  const _WaitedMark({required this.since, required this.now});

  final DateTime since;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final tone = waitTone(since, now);
    final color = switch (tone) {
      WaitTone.calm => theme.colorScheme.onSurfaceVariant,
      WaitTone.soon => tokens.colorStatusWarningFg,
      WaitTone.late => tokens.colorStatusDangerFg,
    };
    final age = _waitedFor(l10n, now.difference(since));
    return Row(
      key: ValueKey('conversation-waited-${tone.name}'),
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.hourglass_bottom, size: 14, color: color),
        const SizedBox(width: 2),
        Text(
          age,
          style: theme.textTheme.labelSmall?.copyWith(
            color: color,
            fontWeight: FontWeight.w700,
          ),
        ),
      ],
    );
  }
}
