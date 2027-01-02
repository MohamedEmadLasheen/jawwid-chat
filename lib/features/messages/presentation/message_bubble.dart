import 'package:collection/collection.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../core/data/wire/wire_vocab.dart';
import '../../../core/media/cached_image.dart';
import '../../../core/media/local_image.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/verified_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/message.dart';
import '../../../shared/models/user_role.dart';
import '../../../shared/utils/byte_size_format.dart';
import '../../../shared/utils/relative_time.dart';
import '../../../shared/utils/text_direction.dart';
import '../../calls/presentation/scheduled_call_card_view.dart';
import '../../lessons/presentation/lesson_card_view.dart';
import '../../moderation/presentation/block_actions.dart';
import '../../stickers/presentation/sticker_picture.dart';
import '../../supervision/presentation/supervision_card_view.dart';
import '../../trials/presentation/trial_card_view.dart';
import 'chat_staff_parts.dart';
import 'shield_widgets.dart';
import 'system_message_text.dart';
import 'voice_message_player.dart';

/// A single message bubble.
///
/// The status line is the part that carries product meaning: §16 forbids showing
/// "Delivered" unless the backend said so, and §15/§26 require a pending-approval message to
/// read as *not yet visible to anyone else*. Both live in [_StatusLine] rather than being
/// spread across the widget.
class MessageBubble extends StatelessWidget {
  const MessageBubble({
    super.key,
    required this.message,
    required this.showAuthor,
    this.reserveSenderColumn = false,
    this.replyTo,
    this.onRetry,
    this.onDiscard,
    this.onLongPress,
    this.onTap,
    this.onTapReply,
    this.onToggleReaction,
    this.onShowReactors,
    this.onOpenAttachment,
    this.uploadProgress,
    this.onCancelUpload,
    this.isHighlighted = false,
    this.highlight,
  });

  /// PARENT-017: how far this message's attachment has uploaded, 0..1, while
  /// it uploads; null otherwise.
  final double? uploadProgress;

  /// PARENT-017: stops a sending video's upload and takes the message back.
  final VoidCallback? onCancelUpload;

  final Message message;

  /// While searching the chat: the term to mark in the text.
  final String? highlight;

  /// The first bubble of a run from someone else, where several people speak:
  /// their picture beside it and their name, in their colour, at its top --
  /// WhatsApp's group layout.
  final bool showAuthor;

  /// Keeps the picture's column on the later bubbles of that run, so they line
  /// up under the first. Set on every bubble from someone else in such a chat.
  final bool reserveSenderColumn;

  /// The quote to render above this bubble, already resolved.
  ///
  /// Resolved by the screen rather than read off the message, because a message
  /// from the server carries only `replyToMessageId` — the preview is assembled
  /// from the log the screen already holds.
  final ReplyPreview? replyTo;

  final VoidCallback? onRetry;
  final VoidCallback? onDiscard;

  /// Opens the actions sheet. Null on a message nothing can be done to.
  final VoidCallback? onLongPress;

  /// A plain tap -- set only in select mode, where it toggles the selection.
  final VoidCallback? onTap;

  /// Jump to the message this one answers.
  final VoidCallback? onTapReply;

  /// Add, replace or remove the viewer's reaction by tapping a chip.
  final void Function(String emoji)? onToggleReaction;

  /// "Who reacted": set only for a management account, whose reactions carry names (web `ReactionsWho`).
  final VoidCallback? onShowReactors;

  /// Open a photo full-screen, or a document.
  final void Function(Attachment attachment)? onOpenAttachment;

  /// Briefly tinted after being jumped to, so the eye lands on the right bubble
  /// (§6, §9). Temporary — the screen clears it.
  final bool isHighlighted;

  @override
  Widget build(BuildContext context) {
    if (message.isSystem) return _SystemMessage(message: message);
    // PD-57: the viewer blocked the author; the server sent no body. One line, Unblock on it.
    if (message.isHiddenByBlock) {
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4, vertical: Spacing.spacing1),
        child: Align(
          alignment: AlignmentDirectional.centerStart,
          child: HiddenByBlockLine(message: message),
        ),
      );
    }

    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final mine = message.isMine;
    final failed = message.deliveryState == DeliveryState.failed;

    // A message awaiting approval is muted, never the outgoing colour (§2.6): its sender must
    // not read it as published.
    // PD-80: a message the Shield holds is drawn as the sender's normal bubble (no "pending
    // approval" look); its own line says it is being reviewed. Staff see the held one stressed.
    final shield = message.shield;
    // Only staff are sent a holdId, so its presence is the staff view (the server decides who may).
    final staffHold = shield != null && shield.isHeld && shield.holdId != null && !mine;
    final shieldRefused = shield != null && shield.isRefused;
    final background = staffHold
        ? tokens.colorStatusWarningBg
        : shield != null
            ? (mine ? tokens.colorMessageOutgoingBg : tokens.colorMessageIncomingBg)
            : message.approvalState == ApprovalState.pending
        ? tokens.colorMessagePendingBg
        : mine
            ? tokens.colorMessageOutgoingBg
            : tokens.colorMessageIncomingBg;

    final foreground =
        mine ? tokens.colorMessageOutgoingText : tokens.colorMessageIncomingText;

    final card = message.isDeleted ? null : message.card;
    final cardView = card == null
        ? null
        : lessonCardView(context, card, foreground, conversationId: message.conversationId) ??
            supervisionCardView(context, card, foreground) ??
            trialCardView(context, card, foreground) ??
            caseEscalatedCardView(context, card, foreground) ??
            scheduledCallCardView(context, card, foreground,
                conversationId: message.conversationId);

    // A withheld message is visually de-emphasised so its sender can see at a glance that
    // it has not reached anyone yet.
    final withheld = message.approvalState.isWithheld && shield == null;

    // A voice message carries exactly one audio attachment. Reading it here
    // rather than switching on `message.kind` means a malformed voice message
    // with no attachment falls back to its body instead of rendering an empty
    // player.
    final voiceAttachment = message.attachments
        .where((a) => a.kind == MessageKind.voice)
        .firstOrNull;

    final photos = message.attachments
        .where((a) => a.kind == MessageKind.image)
        .toList(growable: false);
    // PD-90: a sticker is drawn without a bubble and without a caption. Only a picture message the
    // server flagged: an older server (no flag) or a picture without one stays an ordinary photo.
    final isStickerBubble =
        message.isSticker && !message.isDeleted && photos.isNotEmpty && cardView == null;
    final documents = message.attachments
        .where((a) => a.kind == MessageKind.file)
        .toList(growable: false);
    // CHATSCHED-010: a video is a video tile that plays in the app, not a file.
    final videos = message.attachments
        .where((a) => a.kind == MessageKind.video)
        .toList(growable: false);

    final senderColumn = reserveSenderColumn && !mine;

    final bubble = ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth:
              MediaQuery.sizeOf(context).width * Sizes.maxBubbleWidthFraction,
        ),
        child: Opacity(
          opacity: withheld ? 0.72 : (shieldRefused ? 0.6 : 1),
          child: Column(
            crossAxisAlignment:
                mine ? CrossAxisAlignment.end : CrossAxisAlignment.start,
            children: [
              // The long press lives on the bubble, not on the reaction chips
              // below it: pressing a chip is how you change your reaction, and
              // a long press that opened the sheet from there would make the
              // quicker gesture unreachable.
              GestureDetector(
                onLongPress: onLongPress,
                onTap: onTap,
                // Feedback matters here — without it a long press that opens
                // nothing (a system message, a failed send) is indistinguishable
                // from one the app missed.
                behavior: HitTestBehavior.opaque,
                child: _decorated(context, background, failed, withheld, mine, [
                  if (showAuthor && !mine)
                    Padding(
                      padding: const EdgeInsets.only(bottom: Spacing.spacing1),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Flexible(
                            child: ContentText(
                              _authorLabel(message, l10n),
                              style: theme.textTheme.labelLarge?.copyWith(
                                color: senderColor(
                                  message.authorId ?? message.authorName,
                                  theme.brightness,
                                ),
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          if (message.authorVerified) ...[
                            const SizedBox(width: Spacing.spacing1),
                            const VerifiedBadge(size: 13),
                          ],
                        ],
                      ),
                    ),
                  // Staff-only: labelled so it can never be read as something the family
                  // saw. A parent or teacher is never sent one; rendered the same if so.
                  if (message.isInternal)
                    Padding(
                      key: const ValueKey('message-internal-label'),
                      padding: const EdgeInsets.only(bottom: Spacing.spacing1),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.lock_outline, size: 12, color: JawwidTokens.of(context).colorStatusWarningFg),
                          const SizedBox(width: Spacing.spacing1),
                          Text(
                            l10n.internalNoteLabel,
                            style: theme.textTheme.labelSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                              color: JawwidTokens.of(context).colorStatusWarningFg,
                            ),
                          ),
                        ],
                      ),
                    ),
                  if (message.isForwarded)
                    Padding(
                      padding: const EdgeInsets.only(bottom: Spacing.spacing1),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.forward, size: 12, color: theme.colorScheme.onSurfaceVariant),
                          const SizedBox(width: Spacing.spacing1),
                          Text(
                            l10n.forwardedLabel,
                            style: theme.textTheme.labelSmall?.copyWith(
                              fontStyle: FontStyle.italic,
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  // A substitute wrote this under the covering supervisor's name; the teacher is told who really did.
                  // DEC-26 (staff): the server's attribution says it for each side (web `ChatThread`).
                  if (message.attribution?.viaCover == true || message.sentByName != null)
                    Padding(
                      key: const ValueKey('message-sent-by-covering'),
                      padding: const EdgeInsets.only(bottom: Spacing.spacing1),
                      child: Text(
                        coveringLabel(l10n, message),
                        style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                      ),
                    ),
                  // PD-21: an administrator wrote this as its author, in a support session.
                  if (message.isSentBySupport)
                    Padding(
                      key: const ValueKey('message-sent-by-support'),
                      padding: const EdgeInsets.only(bottom: Spacing.spacing1),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.support_agent, size: 12, color: theme.colorScheme.error),
                          const SizedBox(width: Spacing.spacing1),
                          Text(
                            l10n.sentBySupportLabel,
                            style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.error),
                          ),
                        ],
                      ),
                    ),
                  if (staffHold)
                    Padding(
                      key: const ValueKey('shield-staff-label'),
                      padding: const EdgeInsets.only(bottom: Spacing.spacing1),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.shield_outlined, size: 12, color: tokens.colorStatusWarningFg),
                          const SizedBox(width: Spacing.spacing1),
                          Text(
                            l10n.shieldStaffHeldLabel,
                            style: theme.textTheme.labelSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                              color: tokens.colorStatusWarningFg,
                            ),
                          ),
                        ],
                      ),
                    ),
                  if (replyTo != null)
                    _QuotedMessage(reply: replyTo!, onTap: onTapReply),
                  if (message.isDeleted)
                    Text(
                      l10n.messageDeleted,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        fontStyle: FontStyle.italic,
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    )
                  else ...[
                    // A sticker's sound is not a voice note: it is the small mark on the sticker itself.
                    if (voiceAttachment != null && !isStickerBubble)
                      VoiceMessagePlayer(
                        conversationId: message.conversationId,
                        attachment: voiceAttachment,
                        foreground: foreground,
                      ),
                    if (isStickerBubble)
                      StickerPicture(
                        attachment: photos.first,
                        sound: voiceAttachment,
                        video: message.stickerVideo,
                        conversationId: message.conversationId,
                        isSending: message.isPending,
                        hasFailed: failed,
                      )
                    else
                      for (final photo in photos)
                        _PhotoAttachment(
                          attachment: photo,
                          isSending: message.isPending,
                          hasFailed: failed,
                          onTap: onOpenAttachment == null
                              ? null
                              : () => onOpenAttachment!(photo),
                        ),
                    for (final video in videos)
                      _VideoAttachment(
                        attachment: video,
                        isSending: message.isPending,
                        progress: uploadProgress,
                        onCancel: onCancelUpload,
                        onTap: onOpenAttachment == null
                            ? null
                            : () => onOpenAttachment!(video),
                      ),
                    for (final document in documents)
                      _FileAttachment(
                        attachment: document,
                        foreground: foreground,
                        isSending: message.isPending,
                        onTap: onOpenAttachment == null
                            ? null
                            : () => onOpenAttachment!(document),
                      ),
                    // PD-11: a ticket's card replaces the body it also carries
                    // as plain text; an unknown card kind keeps the body.
                    if (cardView != null)
                      cardView
                    // Message bodies resolve their own base direction, so a
                    // mixed Arabic/English message reads correctly either way
                    // (§4).
                    // A sticker's words are on the picture; they are written out only for the people
                    // who must decide on a held one (staff) or see why it was refused (its sender).
                    else if (message.body.isNotEmpty && (!isStickerBubble || shield != null))
                      Padding(
                        padding: EdgeInsets.only(
                          top: message.attachments.isEmpty
                              ? 0
                              : Spacing.spacing2,
                        ),
                        child: ContentText(
                          message.body,
                          highlight: highlight,
                          marks: staffHold
                              ? [for (final sp in shield.spans) (sp.start, sp.end)]
                              : const [],
                          strike: shieldRefused,
                          linkify: true,
                          // PD-36: "@..." as chips; the viewer's own is drawn stronger.
                          chips: [
                            for (final m in message.mentions)
                              (
                                start: m.start,
                                length: m.length,
                                // The bubble's gold rule says "you"; the chips stay alike.
                                mine: false,
                              ),
                          ],
                          style:
                              theme.textTheme.bodyLarge?.copyWith(color: foreground),
                        ),
                      ),
                  ],
                  const SizedBox(height: Spacing.spacing1),
                  if (staffHold)
                    ShieldDecisionBar(key: ValueKey('shield-bar-${message.id}'), message: message)
                  else if (shield != null && mine)
                    ShieldNoticeLine(
                      shield: shield,
                      stamp: RelativeTime.forBubble(
                        message.createdAt,
                        locale: Localizations.localeOf(context).toLanguageTag(),
                      ),
                    )
                  else
                    _StatusLine(
                      message: message,
                      onRetry: onRetry,
                      onDiscard: onDiscard,
                    ),
                ], mentionsMe: message.mentionsMe && !message.isDeleted, sticker: isStickerBubble && shield == null),
              ),
              if (message.reactions.isNotEmpty && !message.isDeleted)
                _ReactionChips(
                  reactions: message.reactions,
                  onToggle: onToggleReaction,
                  onShowReactors: onShowReactors,
                ),
            ],
          ),
        ),
      );

    return Align(
      alignment: mine ? AlignmentDirectional.centerEnd : AlignmentDirectional.centerStart,
      child: !senderColumn
          ? bubble
          : Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Padding(
                  padding: const EdgeInsetsDirectional.only(
                    start: Spacing.spacing3,
                    top: Spacing.spacing1,
                  ),
                  child: showAuthor
                      ? Semantics(
                          excludeSemantics: true,
                          child: JawwidAvatar(
                            displayName: _authorLabel(message, l10n),
                            // A signed link: loaded with no bearer header.
                            imageUrl: message.authorAvatarUrl,
                            size: senderAvatarSize,
                          ),
                        )
                      : const SizedBox(width: senderAvatarSize),
                ),
                Flexible(child: bubble),
              ],
            ),
    );
  }

  /// Who sent this, as a group member needs to see it.
  ///
  /// `MessageDto` carries `authorId` and `authorKind` but **no display name**,
  /// and `ConversationMemberDto` has no name field either (gap O3), so over
  /// HTTP `authorName` is empty today. This used to render that empty string:
  /// a blank, bolded line above every incoming group message, which is worse
  /// than saying nothing and much worse than saying something true.
  ///
  /// The role is the thing the client *does* have — `authorKind` is on the
  /// DTO — and in a Student Group it is also the thing that matters: a parent
  /// needs to know a message came from the teacher rather than from Jawwid,
  /// more than they need the teacher's given name. The actor id is never a
  /// fallback (§25).
  static String _authorLabel(Message message, L10n l10n) {
    final name = message.authorName.trim();
    if (name.isNotEmpty) return name;

    return switch (message.authorRole) {
      ParticipantRole.teacher => l10n.groupMemberRoleTeacher,
      ParticipantRole.admin => l10n.groupMemberRoleAdmin,
      ParticipantRole.parent => l10n.groupMemberRoleParent,
      ParticipantRole.system || ParticipantRole.unknown =>
        l10n.groupMemberUnresolved,
    };
  }

  /// The bubble's own box. Extracted only so the child list above stays
  /// readable — nothing else builds one.
  Widget _decorated(
    BuildContext context,
    Color background,
    bool failed,
    bool withheld,
    bool mine,
    List<Widget> children, {
    bool mentionsMe = false,
    bool sticker = false,
  }) {
    final tokens = JawwidTokens.of(context);

    return AnimatedContainer(
      duration: Motion.respecting(context, Motion.motionSlow),
      curve: Motion.easingStandard,
      // Beside a sender's picture the bubble sits close to it, as in WhatsApp.
      margin: reserveSenderColumn && !mine
          ? const EdgeInsetsDirectional.only(
              start: Spacing.spacing2,
              end: Spacing.spacing4,
              top: Spacing.spacing1,
              bottom: Spacing.spacing1,
            )
          : const EdgeInsets.symmetric(
              horizontal: Spacing.spacing4,
              vertical: Spacing.spacing1,
            ),
      padding: sticker
          ? const EdgeInsets.symmetric(horizontal: Spacing.spacing1, vertical: Spacing.spacing1)
          : const EdgeInsets.symmetric(
              horizontal: Spacing.spacing4,
              vertical: Spacing.spacing3,
            ),
      decoration: sticker
          // PD-90: no bubble. A jumped-to sticker still gets the brand tint so the eye lands on it.
          ? BoxDecoration(
              color: isHighlighted ? tokens.colorBrandSubtle : null,
              borderRadius: const BorderRadius.all(Radii.radiusLg),
            )
          : BoxDecoration(
        // A bubble jumped to from a reply is tinted for a moment, then settles
        // back. The tint is the brand's own subtle fill rather than a yellow
        // highlighter: it has to read as "this one" without reading as "this
        // one is wrong".
        color: isHighlighted ? tokens.colorBrandSubtle : background,
        borderRadius: _bubbleRadius(mine),
        // A permanently failed bubble stays in place with a red border and an inline
        // retry — never dropped, never retried forever (handoff §8).
        border: failed
            ? Border.all(color: tokens.colorMessageFailedBorder)
            : Border.all(
                color: isHighlighted
                    ? tokens.colorBrandPrimary
                    : withheld
                        ? tokens.colorBorderStrong
                        // PD-36: a message that mentions the viewer carries a gold rule.
                        : mentionsMe
                            ? tokens.colorAccent
                            : tokens.colorBorderSubtle,
              ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: children,
      ),
    );
  }
}

/// The sender's picture in a group, beside the first bubble of their run.
const double senderAvatarSize = 36;

/// One of eight name colours, stable per sender, as WhatsApp colours names in a
/// group. Each is at least 4.5:1 on the incoming bubble in its theme -- the
/// same eight as Admin Web's chat, so a person reads the same everywhere.
Color senderColor(String seed, Brightness brightness) {
  var h = 0;
  for (final unit in seed.codeUnits) {
    h = (h * 31 + unit) & 0x7fffffff;
  }
  final palette =
      brightness == Brightness.dark ? SenderNameColors.dark : SenderNameColors.light;
  return palette[h % palette.length];
}

/// `radius.lg` on three corners, `radius.bubbleTail` on the one nearest the author.
///
/// Directional, so the tail follows the bubble when the layout mirrors: own messages sit on
/// the reading-start-opposite edge — left in Arabic, right in English (cross-platform §4).
BorderRadiusDirectional _bubbleRadius(bool mine) {
  return BorderRadiusDirectional.only(
    topStart: Radii.radiusLg,
    topEnd: Radii.radiusLg,
    bottomStart: mine ? Radii.radiusLg : Radii.radiusBubbleTail,
    bottomEnd: mine ? Radii.radiusBubbleTail : Radii.radiusLg,
  );
}

/// Timestamp plus the message's honest state.
class _StatusLine extends StatelessWidget {
  const _StatusLine({required this.message, this.onRetry, this.onDiscard});

  final Message message;
  final VoidCallback? onRetry;
  final VoidCallback? onDiscard;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final muted = theme.textTheme.labelSmall?.copyWith(
      color: theme.colorScheme.onSurfaceVariant,
    );

    // Approval outranks delivery: a message the server accepted but has not published is
    // "pending approval", never "sent" (§15, §26).
    if (message.approvalState == ApprovalState.pending) {
      return _Status(
        icon: Icons.schedule,
        label: l10n.messageStatePendingApproval,
        style: muted,
      );
    }

    if (message.approvalState == ApprovalState.rejected) {
      final reason = message.rejectionReason;
      return _Status(
        icon: Icons.block,
        label: reason == null || reason.isEmpty
            ? l10n.messageStateRejected
            : l10n.messageRejectedReason(reason),
        style: muted?.copyWith(color: theme.colorScheme.error),
      );
    }

    if (message.deliveryState == DeliveryState.failed) {
      // LD-12: a caption the content filter refused fails identically on a retry, so the
      // bubble says why and offers only Discard.
      final refused = message.failureCode == WireErrors.contentNotAllowed;
      // A private chat the sender is not a member of: it will fail identically on a retry, and says so plainly.
      final notMember = message.failureCode == WireErrors.notConversationMember;
      return Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.error_outline, size: 14, color: theme.colorScheme.error),
          const SizedBox(width: Spacing.spacing2),
          Flexible(
            child: Text(
              refused ? l10n.messageContentNotAllowed : notMember ? l10n.messageNotMember : l10n.messageStateFailed,
              style: muted?.copyWith(color: theme.colorScheme.error),
            ),
          ),
          if (onRetry != null && !refused && !notMember) ...[
            const SizedBox(width: Spacing.spacing3),
            _InlineAction(label: l10n.messageRetry, onPressed: onRetry!),
          ],
          if (onDiscard != null) ...[
            const SizedBox(width: Spacing.spacing3),
            _InlineAction(label: l10n.messageDiscard, onPressed: onDiscard!),
          ],
        ],
      );
    }

    if (message.deliveryState.isInFlight) {
      return _Status(
        icon: Icons.schedule,
        label: l10n.messageStateSending,
        style: muted,
      );
    }

    // Confirmed states, straight from the backend.
    final (icon, label) = switch (message.deliveryState) {
      DeliveryState.read => (Icons.done_all, l10n.messageStateRead),
      DeliveryState.delivered => (Icons.done_all, l10n.messageStateDelivered),
      _ => (Icons.done, l10n.messageStateSent),
    };

    final stamp = RelativeTime.forBubble(message.createdAt, locale: locale);

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        // Pinned (for everyone) and starred (the viewer's own), each with a
        // spoken label -- never the glyph alone (§53).
        if (message.isPinned) ...[
          Semantics(
            label: l10n.pinnedMark,
            child: Icon(Icons.push_pin, size: 12, color: theme.colorScheme.onSurfaceVariant),
          ),
          const SizedBox(width: Spacing.spacing1),
        ],
        if (message.isStarred) ...[
          Semantics(
            label: l10n.starredMark,
            child: Icon(Icons.star, size: 12, color: theme.colorScheme.onSurfaceVariant),
          ),
          const SizedBox(width: Spacing.spacing1),
        ],
        // The author changed the text after sending (the server keeps the original).
        if (message.editedAt != null && !message.isDeleted) ...[
          Text(l10n.editedMark, style: muted?.copyWith(fontStyle: FontStyle.italic)),
          const SizedBox(width: Spacing.spacing1),
        ],
        Text(stamp, style: muted),
        if (message.isMine) ...[
          const SizedBox(width: Spacing.spacing2),
          // Icon plus an accessible label — state is never conveyed by the glyph alone
          // (§53).
          Semantics(
            label: label,
            child: Icon(
              icon,
              size: 14,
              // WhatsApp's blue for "read", whatever the brand colour is: grey ticks never turn brand-coloured.
              color: message.deliveryState == DeliveryState.read ? kReadTickColor : theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ],
    );
  }
}

class _Status extends StatelessWidget {
  const _Status({required this.icon, required this.label, this.style});

  final IconData icon;
  final String label;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 14, color: style?.color),
        const SizedBox(width: Spacing.spacing2),
        Flexible(child: Text(label, style: style)),
      ],
    );
  }
}

class _InlineAction extends StatelessWidget {
  const _InlineAction({required this.label, required this.onPressed});

  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return InkWell(
      onTap: onPressed,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 2),
        child: Text(
          label,
          style: theme.textTheme.labelSmall?.copyWith(
            color: theme.colorScheme.primary,
            fontWeight: FontWeight.w700,
            decoration: TextDecoration.underline,
          ),
        ),
      ),
    );
  }
}

class _QuotedMessage extends StatelessWidget {
  const _QuotedMessage({required this.reply, this.onTap});

  final ReplyPreview reply;

  /// Jump to the original. §9 — tapping the quote scrolls to the message it
  /// quotes and highlights it there.
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return InkWell(
      onTap: onTap,
      borderRadius: Radii.card,
      child: Container(
      margin: const EdgeInsets.only(bottom: Spacing.spacing2),
      padding: const EdgeInsets.symmetric(
        horizontal: Spacing.spacing3,
        vertical: Spacing.spacing2,
      ),
      decoration: BoxDecoration(
        color: theme.colorScheme.surface.withValues(alpha: 0.55),
        borderRadius: Radii.card,
        // A leading edge marker that mirrors correctly in RTL.
        border: BorderDirectional(
          start: BorderSide(color: theme.colorScheme.primary, width: 3),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ContentText(
            reply.authorName,
            style: theme.textTheme.labelSmall?.copyWith(
              color: theme.colorScheme.primary,
              fontWeight: FontWeight.w700,
            ),
          ),
          ContentText(
            reply.excerpt,
            linkify: true,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.bodySmall,
          ),
        ],
      ),
      ),
    );
  }
}

/// The line "sent by X on behalf of Y" (DEC-26; web `ChatThread`): the attribution when the server sent one, else the
/// older `sentBy` name.
String coveringLabel(L10n l10n, Message message) {
  final a = message.attribution;
  if (a != null && a.viaCover) {
    final shownAs = a.shownAsName;
    if (shownAs == null || shownAs.isEmpty) {
      return l10n.sentByCoveringNoSupervisor(a.senderName.isEmpty ? message.authorName : a.senderName);
    }
    if (a.mine) return l10n.sentByYouCovering(shownAs);
    if (a.underMyName) return l10n.sentByForYou(a.senderName);
    return l10n.sentByCoveringLabel(a.senderName, shownAs);
  }
  return l10n.sentByCoveringLabel(message.sentByName ?? '', message.authorName);
}

/// The reactions on a message, under its bubble.
///
/// Deliberately outside the bubble rather than inside it: a reaction is a note
/// *about* the message, and putting it in the same box makes a long message
/// with four reactions read as a message that ends in emoji.
class _ReactionChips extends StatelessWidget {
  const _ReactionChips({required this.reactions, this.onToggle, this.onShowReactors});

  final List<Reaction> reactions;
  final void Function(String emoji)? onToggle;
  final VoidCallback? onShowReactors;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();

    return Padding(
      padding: const EdgeInsetsDirectional.only(
        start: Spacing.spacing5,
        end: Spacing.spacing5,
        bottom: Spacing.spacing2,
      ),
      child: Wrap(
        spacing: Spacing.spacing2,
        runSpacing: Spacing.spacing2,
        children: [
          for (final reaction in reactions)
            Semantics(
              button: onToggle != null,
              selected: reaction.mine,
              label: reaction.mine
                  ? l10n.reactionYoursSemantics(reaction.emoji)
                  : l10n.reactionCountSemantics(reaction.emoji, reaction.count),
              // The chip's own children already say it; the label above is the
              // spoken version and would otherwise be read twice.
              excludeSemantics: true,
              child: InkWell(
                onTap: onToggle == null ? null : () => onToggle!(reaction.emoji),
                borderRadius: const BorderRadius.all(Radii.radiusFull),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: Spacing.spacing3,
                    vertical: Spacing.spacing1,
                  ),
                  decoration: BoxDecoration(
                    color: reaction.mine
                        ? tokens.colorBrandSubtle
                        : tokens.colorSurfaceMuted,
                    borderRadius: const BorderRadius.all(Radii.radiusFull),
                    // The viewer's own reaction is outlined as well as filled:
                    // §30 forbids carrying state on colour alone.
                    border: Border.all(
                      color: reaction.mine
                          ? tokens.colorBrandPrimary
                          : tokens.colorBorderSubtle,
                    ),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(reaction.emoji, style: const TextStyle(fontSize: 13)),
                      if (reaction.count > 1) ...[
                        const SizedBox(width: Spacing.spacing2),
                        Text(
                          NumberFormat.decimalPattern(locale)
                              .format(reaction.count),
                          style: theme.textTheme.labelSmall,
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          if (onShowReactors != null)
            ActionChip(
              key: const ValueKey('reactions-who'),
              label: Text(l10n.reactionsWhoAction, style: theme.textTheme.labelSmall),
              visualDensity: VisualDensity.compact,
              onPressed: onShowReactors,
            ),
        ],
      ),
    );
  }
}

/// A photo in a bubble.
///
/// Bounded, not intrinsic: a tall portrait photo given its own aspect ratio
/// pushes the whole conversation off screen, and the parent then has to scroll
/// past one picture to reach the message under it.
class _PhotoAttachment extends StatelessWidget {
  const _PhotoAttachment({
    required this.attachment,
    required this.isSending,
    required this.hasFailed,
    this.onTap,
  });

  final Attachment attachment;
  final bool isSending;
  final bool hasFailed;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);

    return Padding(
      padding: const EdgeInsets.only(bottom: Spacing.spacing2),
      child: Semantics(
        image: true,
        button: onTap != null,
        label: l10n.attachmentPhotoLabel,
        child: InkWell(
          onTap: onTap,
          borderRadius: Radii.card,
          child: ClipRRect(
            borderRadius: Radii.card,
            child: Stack(
              alignment: Alignment.center,
              children: [
                ConstrainedBox(
                  constraints: const BoxConstraints(
                    maxHeight: 240,
                    minWidth: 160,
                    minHeight: 120,
                  ),
                  child: _photo(attachment),
                ),
                // While the bytes are still going up the photo is dimmed with a
                // spinner over it, so the sender can see it is theirs and that
                // it has not arrived yet.
                if (isSending)
                  ColoredBox(
                    color: tokens.colorMediaScrim,
                    child: Padding(
                      padding: const EdgeInsets.all(Spacing.spacing5),
                      child: SizedBox.square(
                        dimension: 24,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: tokens.colorMediaOnSurface,
                        ),
                      ),
                    ),
                  ),
                if (hasFailed)
                  ColoredBox(
                    color: tokens.colorMediaScrimStrong,
                    child: Padding(
                      padding: const EdgeInsets.all(Spacing.spacing5),
                      child: Icon(
                        Icons.error_outline,
                        color: tokens.colorMediaOnSurface,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// On disk while uploading, behind a signed URL once sent.
  static Widget _photo(Attachment attachment) {
    final url = attachment.url;
    if (url == null || url.isEmpty) return const _AttachmentUnavailable();

    if (attachment.isLocal) {
      return Image(
        image: localImageProvider(url),
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) => const _AttachmentUnavailable(),
      );
    }

    // The small picture first (the viewer opens the full one), kept on the phone so a reopened chat shows it at once.
    final thumb = attachment.thumbnailUrl;
    return Image(
      image: cachedNetworkImage(thumb != null && thumb.isNotEmpty ? thumb : url),
      fit: BoxFit.cover,
      loadingBuilder: (context, child, progress) => progress == null
          ? child
          : const SizedBox.square(
              dimension: 120,
              child: Center(
                child: SizedBox.square(
                  dimension: 20,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              ),
            ),
      errorBuilder: (_, _, _) => const _AttachmentUnavailable(),
    );
  }
}

class _AttachmentUnavailable extends StatelessWidget {
  const _AttachmentUnavailable();

  @override
  Widget build(BuildContext context) {
    return SizedBox.square(
      dimension: 120,
      child: Center(
        child: Icon(
          Icons.image_not_supported_outlined,
          color: Theme.of(context).colorScheme.onSurfaceVariant,
        ),
      ),
    );
  }
}

/// A document in a bubble: icon, name, size, and a way in.
///
/// No object key, no bucket, no content type — §25 and §31 keep storage out of
/// a parent's sight. The name the sender chose and how big it is are the two
/// things that help someone decide whether to open it.
/// CHATSCHED-010: a video in a bubble -- a play tile with its length when
/// known; tapping it plays the video in the app (ChatVideoScreen).
class _VideoAttachment extends StatelessWidget {
  const _VideoAttachment({required this.attachment, required this.isSending, this.progress, this.onCancel, this.onTap});

  final Attachment attachment;
  final bool isSending;

  /// PARENT-017: the upload's progress (0..1) while it sends; a spinner when unknown.
  final double? progress;

  /// PARENT-017: "Cancel sending", shown while it sends.
  final VoidCallback? onCancel;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final duration = attachment.duration;
    final length = duration == null
        ? null
        : '${duration.inMinutes}:${(duration.inSeconds % 60).toString().padLeft(2, '0')}';
    return Padding(
      padding: const EdgeInsets.only(bottom: Spacing.spacing2),
      child: Semantics(
        button: true,
        label: l10n.attachmentVideoLabel,
        child: InkWell(
          key: const ValueKey('video-attachment'),
          onTap: isSending ? null : onTap,
          borderRadius: Radii.card,
          child: Container(
            width: 220,
            height: 124,
            decoration: BoxDecoration(color: tokens.colorMediaSurface, borderRadius: Radii.card),
            child: Stack(
              alignment: Alignment.center,
              children: [
                if (isSending)
                  Semantics(
                    label: progress == null ? null : l10n.uploadingPercent('${(progress! * 100).round()}'),
                    child: CircularProgressIndicator(
                      key: const ValueKey('video-upload-progress'),
                      value: progress,
                      color: tokens.colorMediaOnSurface,
                    ),
                  )
                else
                  Icon(Icons.play_circle_fill, color: tokens.colorMediaOnSurface, size: 52),
                if (isSending && onCancel != null)
                  PositionedDirectional(
                    top: 0,
                    end: 0,
                    child: IconButton(
                      key: const ValueKey('video-upload-cancel'),
                      tooltip: l10n.cancelUpload,
                      // 48 px: the tap target the app keeps for every control.
                      constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                      icon: Icon(Icons.close, color: tokens.colorMediaOnSurface),
                      onPressed: onCancel,
                    ),
                  ),
                PositionedDirectional(
                  start: Spacing.spacing3,
                  bottom: Spacing.spacing2,
                  child: Text(
                    length == null ? l10n.attachmentVideoLabel : '${l10n.attachmentVideoLabel} · $length',
                    style: TextStyle(color: tokens.colorMediaOnSurface, fontSize: 12),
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

class _FileAttachment extends StatelessWidget {
  const _FileAttachment({
    required this.attachment,
    required this.foreground,
    required this.isSending,
    this.onTap,
  });

  final Attachment attachment;
  final Color foreground;
  final bool isSending;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final byteSize = attachment.byteSize;

    return Padding(
      padding: const EdgeInsets.only(bottom: Spacing.spacing2),
      child: InkWell(
        onTap: isSending ? null : onTap,
        borderRadius: Radii.card,
        child: Container(
          constraints: const BoxConstraints(minHeight: Sizes.minTouchTarget),
          padding: const EdgeInsets.all(Spacing.spacing3),
          decoration: BoxDecoration(
            color: tokens.colorSurfaceDefault.withValues(alpha: 0.6),
            borderRadius: Radii.card,
            border: Border.all(color: tokens.colorBorderSubtle),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (isSending)
                const SizedBox.square(
                  dimension: 24,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              else
                Icon(
                  _iconFor(attachment.mimeType),
                  color: tokens.colorBrandPrimary,
                ),
              const SizedBox(width: Spacing.spacing3),
              Flexible(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    ContentText(
                      // A file with no name is still a file. The generic word
                      // is better than an object key or an empty line.
                      attachment.fileName?.trim().isNotEmpty == true
                          ? attachment.fileName!
                          : l10n.attachmentFileLabel,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodyMedium
                          ?.copyWith(color: foreground, fontWeight: FontWeight.w600),
                    ),
                    Text(
                      isSending
                          ? l10n.attachmentUploading
                          : byteSize == null
                              ? l10n.attachmentFileLabel
                              : ByteSizeFormat.format(byteSize, l10n, locale: locale),
                      style: theme.textTheme.labelSmall
                          ?.copyWith(color: theme.colorScheme.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  static IconData _iconFor(String? mimeType) {
    final type = mimeType ?? '';
    if (type.contains('pdf')) return Icons.picture_as_pdf_outlined;
    if (type.contains('sheet') || type.contains('excel')) {
      return Icons.table_chart_outlined;
    }
    if (type.contains('presentation') || type.contains('powerpoint')) {
      return Icons.slideshow_outlined;
    }
    if (type.startsWith('video/')) return Icons.movie_outlined;
    if (type.startsWith('text/')) return Icons.description_outlined;
    return Icons.insert_drive_file_outlined;
  }
}

/// Operational events — teacher changed, class rescheduled, coverage active (§27). Centred
/// and visually distinct so they never read as somebody's message.
class _SystemMessage extends StatelessWidget {
  const _SystemMessage({required this.message});

  final Message message;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);

    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: Spacing.spacing7,
        vertical: Spacing.spacing3,
      ),
      child: Center(
        child: Container(
          padding: const EdgeInsets.symmetric(
            horizontal: Spacing.spacing4,
            vertical: Spacing.spacing3,
          ),
          decoration: BoxDecoration(
            color: tokens.colorMessageSystemBg,
            borderRadius: Radii.card,
          ),
          child: ContentText(
            systemMessageText(message.body, L10n.of(context)),
            textAlign: TextAlign.center,
            style: theme.textTheme.bodySmall?.copyWith(
              color: tokens.colorMessageSystemText,
            ),
          ),
        ),
      ),
    );
  }
}
