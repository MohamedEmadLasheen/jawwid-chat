import 'dart:async';

import 'package:collection/collection.dart';
import 'package:flutter/foundation.dart' show defaultTargetPlatform, kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/data/repositories.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../core/media/media_picker.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/state_views.dart';
import '../../../design/widgets/trial_badge.dart';
import '../../../design/widgets/verified_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/models/lesson.dart';
import '../../../shared/models/message.dart';
import '../../../shared/models/supervision.dart';
import '../../../shared/models/trial.dart';
import '../../../shared/models/user_role.dart';
import '../../../shared/utils/app_clock.dart';
import '../../../shared/utils/relative_time.dart';
import '../../../shared/utils/search_fold.dart';
import '../../../shared/utils/text_direction.dart';
import '../../calls/application/call_capability.dart';
import '../../calls/application/call_controller.dart';
import '../../calls/application/conversation_calls.dart';
import '../../calls/domain/call_timeline.dart';
import '../../calls/presentation/call_card.dart';
import '../../calls/presentation/calls_actions.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../conversations/presentation/chat_archive_screen.dart' show confirmAndDeleteArchivedChat;
import '../../lessons/domain/lesson_menu.dart';
import '../../lessons/presentation/lesson_ticket_sheet.dart';
import '../../lessons/presentation/teacher_schedule_screen.dart';
import '../../moderation/application/blocks_controller.dart';
import '../../moderation/data/moderation_repository.dart';
import '../../moderation/presentation/block_actions.dart';
import '../../moderation/presentation/report_sheet.dart';
import '../../presence/application/presence.dart';
import '../../stickers/application/sticker_providers.dart';
import '../../stickers/presentation/sticker_create_screen.dart';
import '../../stickers/presentation/sticker_picker_sheet.dart';
import '../../supervision/presentation/supervision_ticket_sheet.dart';
import '../../trials/presentation/trial_report_sheet.dart';
import '../application/chat_activity.dart';
import '../application/drafts_controller.dart';
import '../application/marks_providers.dart';
import '../application/messages_controller.dart';
import '../application/staff_writing_tools.dart';
import '../application/voice_composer_controller.dart';
import '../data/draft_store.dart';
import '../data/message_draft_repository.dart';
import '../data/message_search_repository.dart';
import '../data/quick_reply_repository.dart';
import '../data/scheduled_message_repository.dart';
import '../domain/typing_sender.dart';
import 'attachment_preview.dart';
import 'chat_activity_bubble.dart';
import 'chat_record_sheets.dart';
import 'chat_staff_parts.dart';
import 'chat_status_line.dart';
import 'chat_theme_sheet.dart';
import 'chat_video_screen.dart';
import 'colleague_drafts_strip.dart';
import 'forward_sheet.dart';
import 'media_viewer.dart';
import 'message_actions.dart';
import 'message_bubble.dart';
import 'message_composer.dart';
import 'message_info_sheet.dart';
import 'package_closed_panel.dart';
import 'payment_lock_banner.dart';
import 'pinned_banner.dart';
import 'quick_replies_sheet.dart';
import 'reactions_who_sheet.dart';
import 'schedule_send_sheet.dart';
import 'scheduled_messages_sheet.dart';
import 'search_filter_bar.dart';
import 'shield_widgets.dart';
import 'swipe_to_reply.dart';
import 'teacher_away_banner.dart';

/// One conversation.
///
/// The list is **reversed**, which is what makes the two hard requirements cheap: new
/// messages append at offset zero without disturbing anything the user is reading, and
/// loading older pages extends the far end so scroll position is preserved for free (§19).
class ChatScreen extends ConsumerStatefulWidget {
  const ChatScreen({
    super.key,
    required this.conversationId,
    required this.title,
    this.subtitle,
    this.avatarUrl,
    this.kind = ConversationKind.jawwidSupport,
    this.requiresApproval = false,
    this.isReadOnly = false,
    this.isTeacherSupervision = false,
    this.isTrialGroup = false,
    this.onOpenMembers,
    this.onOpenProfile,
    this.focusMessageId,
    this.conversation,
    this.startVoiceRecording = false,
    this.banner,
    this.addedStaffBar,
    this.onOpenSubscriptions,
  });

  final String conversationId;

  /// PD-30: the locked banner's "Go to Subscriptions", opened at that child. Null hides
  /// the button.
  final ValueChanged<String>? onOpenSubscriptions;

  /// A strip above the thread for something about THIS conversation (PD-20: Sales'
  /// "Join this group" on a trial group). Null for nothing.
  final Widget? banner;

  /// The bar over the composer for a staff member a supervisor added to this group (their way out); null for everyone else.
  final Widget? addedStaffBar;

  /// Open at this message (a search hit from the chats list): older history is
  /// loaded until it is on screen, then it is briefly highlighted.
  final String? focusMessageId;

  /// The conversation as the server described it (the route loads it). Needed
  /// to schedule a call from here; without it the header offers no schedule.
  final Conversation? conversation;
  final String title;

  /// e.g. the owner line on the Jawwid thread. Never an internal handler id.
  final String? subtitle;

  /// The header picture: the other person's photo in a 1:1, the child's in a
  /// group about them (a signed link from the server), or null for initials.
  final String? avatarUrl;

  final ConversationKind kind;
  final bool requiresApproval;
  final bool isReadOnly;

  /// PD-12: the teacher's private conversation with the Teachers department. Only here
  /// does "+" ask the server for supervision tickets.
  final bool isTeacherSupervision;

  /// PD-11 T4: the teacher's trial group with Sales. Only here does "+" ask the server
  /// for trial reports.
  final bool isTrialGroup;
  final VoidCallback? onOpenMembers;

  /// Tapping the header — avatar or name — opens the profile, or group info for a
  /// student group. The same gesture people already use in every other chat app.
  final VoidCallback? onOpenProfile;

  /// Start the ordinary voice recorder as soon as the screen is up — the call
  /// screen's "Record voice message". The usual review → send flow follows; a
  /// read-only conversation never starts one.
  final bool startVoiceRecording;

  @override
  ConsumerState<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends ConsumerState<ChatScreen> with WidgetsBindingObserver {
  final _scrollController = ScrollController();

  /// One key per message, so jumping to a reply's original can actually find
  /// the widget. Keyed by the log's own identity — client id where we have one,
  /// server id otherwise — because a message that is still sending has no
  /// server id and a message from another device has no client id of ours.
  final _messageKeys = <String, GlobalKey>{};

  ReplyPreview? _replyingTo;

  /// The composer is in note mode (staff only): a file, a sticker or a recording sent now is an internal note, and
  /// nothing of it is kept as a server draft, which is a message to the family. Set by the composer; never sticky.
  bool _noteMode = false;

  /// PD-95: the reply last written into / read from the draft, so a change is reported once and a restored one is not echoed.
  String? _replyInDraft;
  late final DraftsController _drafts;

  /// Edit mode: the own message whose text is in the composer.
  EditTarget? _editing;

  /// The message currently tinted after being jumped to, and the timer that
  /// clears it. §6 and §9 both ask for a highlight that is *temporary*: a
  /// permanent one becomes part of the message.
  String? _highlightedKey;

  /// Select mode: the server ids of the chosen messages. Non-empty = selecting.
  final Set<String> _selected = {};
  bool get _selecting => _selected.isNotEmpty;

  /// iPhone: WhatsApp iOS style (long-press menu with "Select", circles, action bar at the BOTTOM).
  /// Everything else: WhatsApp Android style (long-press selects, action bar at the TOP).
  bool get _iosSelect => defaultTargetPlatform == TargetPlatform.iOS;

  /// Android style needs the marks routes (forward / star); without them the menu stays as it was.
  bool get _directSelect => !_iosSelect && ref.read(messageMarksRepositoryProvider).isAvailable;

  void _toggleSelected(Message message) {
    final id = message.id;
    if (id == null || !canActOn(message)) return;
    setState(() {
      if (!_selected.remove(id)) _selected.add(id);
    });
  }
  Timer? _highlightTimer;

  // Who else is typing or recording here comes from [chatActivityProvider] (one source for the header, the chat list
  // and this screen). And what this person says: "typing" while the draft changes (HTTP).
  TypingSender? _typingSender;

  /// True when the user has scrolled away from the newest message. While true, arrivals must
  /// not auto-scroll (cross-platform §3).
  bool _isAwayFromBottom = false;
  int _unseenWhileAway = 0;
  int? _lastNewestSeq;

  /// What was unread when this chat was opened, fixed for the visit. The route's
  /// conversation is read before anything is reported read, so it is the truth.
  late final int _unreadAtOpen = widget.conversation?.unreadCount ?? 0;

  /// The log key of the first unread message (the bar sits above it), once known;
  /// [_openDecided] says the open position (first unread, or the newest) is settled.
  /// Nothing is reported read before that: opening at the bar must not clear it.
  String? _unreadBarKey;
  bool _openDecided = false;
  final _barKey = GlobalKey();

  /// The highest sequence already reported as read, so the same watermark is
  /// not sent on every rebuild.
  int? _readThrough;

  // --- Search inside this chat (owner decision 2026-10-20) ---
  bool _searching = false;
  final _searchText = TextEditingController();
  Timer? _searchDebounce;
  String _searchedFor = '';
  SearchKind? _searchKind;
  List<Message> _hits = const [];
  bool _hitsMore = false;
  String? _hitsNextBefore;
  bool _searchLoading = false;
  int _hitIndex = 0;
  bool _focusDone = false;

  /// PD-30 (D-3, owner 2026-11-06): a child of this group whose new lesson bookings are
  /// paused. Informational only: the chat stays open, so nothing here hides the composer
  /// or the call button, whatever `readOnly` says.
  PaymentLock? get _paymentLock => widget.conversation?.paymentLock;

  /// The term to mark in bubbles while searching.
  String? get _highlightTerm => _searching && isSearchable(_searchedFor) ? _searchedFor : null;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _scrollController.addListener(_onScroll);
    // PD-95: read the server's copy of this chat's drafts (another device may have written since).
    _drafts = ref.read(draftsProvider.notifier);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) unawaited(_drafts.refresh(widget.conversationId));
    });
    final typingOut = ref.read(typingRepositoryProvider);
    if (typingOut.isAvailable && !widget.isReadOnly) {
      _typingSender = TypingSender(
        send: (typing) => unawaited(typingOut.typing(widget.conversationId, typing).catchError((Object _) {})),
      );
    }
    // PD-36: opening the chat is seeing its mention; the "@" on the list row goes.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(ref.read(conversationsControllerProvider.notifier).markMentionsSeen(widget.conversationId));
    });
    if (widget.startVoiceRecording && !widget.isReadOnly) {
      // After the frame: the composer that renders the recording is built then,
      // and a provider must not be written during build.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        final voice = voiceComposerProvider(widget.conversationId);
        unawaited(ref.read(voice.notifier).start(locked: true));
      });
    }
  }

  /// PD-91: "Mark as unread" was chosen here. From that moment this screen reports nothing read (it would clear the mark
  /// it just set) and it closes, back to the list.
  bool _markingUnread = false;

  Future<void> _markUnreadAndLeave() async {
    if (_markingUnread) return;
    setState(() => _markingUnread = true);
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref.read(conversationsControllerProvider.notifier).setMarkedUnread(widget.conversationId, true);
    } on Object catch (error) {
      if (!mounted) return;
      setState(() => _markingUnread = false);
      messenger.showSnackBar(SnackBar(content: Text(ErrorPresenter.present(asAppError(error), l10n).title)));
      return;
    }
    if (mounted) unawaited(Navigator.of(context).maybePop());
  }

  /// Report the conversation read up to the newest message on screen.
  ///
  /// Called after the frame rather than during build, because it writes to the
  /// conversations controller — and a provider written to mid-build throws.
  ///
  /// Only while the user is actually at the bottom: someone reading back
  /// through history has not read what arrived above them, and clearing the
  /// badge there would hide the very message they came back for.
  void _reportRead(MessagesState state) {
    if (!_openDecided || _isAwayFromBottom || _markingUnread) return;
    // PD-37: and only while the app is in front. A chat left open on a phone in
    // a pocket has not "read" what arrives -- it would turn the author's ticks
    // blue. Coming back to the app re-reports (didChangeAppLifecycleState).
    final life = WidgetsBinding.instance.lifecycleState;
    if (life != null && life != AppLifecycleState.resumed) return;

    final newest = state.log.highestSequence;
    if (newest == null) return;
    if (_readThrough != null && newest <= _readThrough!) return;

    _readThrough = newest;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(ref
          .read(conversationsControllerProvider.notifier)
          .markRead(widget.conversationId, throughSequence: newest)
          .then((ok) {
        // One transient failure must not leave the chat unread for as long as it stays open: forget what we
        // believed was reported, so the next build re-reports from the newest message.
        if (ok || !mounted || _readThrough != newest) return;
        // (No timer: the next rebuild -- a message, a scroll, the app coming back -- reports again.)
        _readThrough = null;
      }));
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Back in front: rebuild, so the newest message on screen is reported read.
    if (state == AppLifecycleState.resumed && mounted) {
      setState(() {});
      unawaited(_drafts.refresh(widget.conversationId));
    }
    // PD-95: going to the background saves the unsent words to the server.
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) {
      unawaited(_drafts.flush(widget.conversationId));
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    // PD-95: leaving the chat saves the unsent words to the server now, not a second later.
    unawaited(_drafts.flush(widget.conversationId));
    _typingSender?.dispose();
    _highlightTimer?.cancel();
    _searchDebounce?.cancel();
    _searchText.dispose();
    _scrollController.removeListener(_onScroll);
    _scrollController.dispose();
    super.dispose();
  }

  void _onScroll() {
    if (!_scrollController.hasClients) return;

    // In a reversed list, offset 0 is the newest message.
    final away = _scrollController.offset > 120;
    if (away != _isAwayFromBottom) {
      setState(() {
        _isAwayFromBottom = away;
        if (!away) _unseenWhileAway = 0;
      });
    }

    // Approaching the far end means the user is reaching back in time.
    final position = _scrollController.position;
    if (position.pixels > position.maxScrollExtent - 400) {
      ref
          .read(messagesControllerProvider(widget.conversationId).notifier)
          .loadOlder();
    }
  }

  // --- Sending a photo or a file ---------------------------------------------------------

  /// Pick, review, then send.
  ///
  /// Three steps, and the middle one is not optional (§16). The pick can be
  /// cancelled, refused, or return something too large; the review can be
  /// backed out of. Only the third step enqueues anything, and once it does the
  /// attachment takes the same outbox, idempotency key and retry as a text
  /// message.
  Future<void> _attach() async {
    // PD-11: the lesson tickets the server offers here were prefetched when the
    // chat opened; a fetch still in flight or failed simply offers none.
    // PD-15: one "Lesson report" entry per lesson (its absence is inside it), and
    // only THE relevant lesson of each child here (lessonMenu).
    // An internal note holds files only (as on the web): no lesson forms, which go to the family.
    final internal = _noteMode;
    final lessons = internal
        ? const LessonMenu()
        : lessonMenu(ref.read(lessonTicketsProvider(widget.conversationId)).value ?? const []);
    // Refetch behind the menu: the next "+" reflects anything another device closed.
    if (!internal) ref.invalidate(lessonTicketsProvider(widget.conversationId));
    final supervision = widget.isTeacherSupervision && !internal
        ? ref.read(supervisionTicketsProvider(widget.conversationId)).value ?? SupervisionTickets.none
        : SupervisionTickets.none;
    final trials = widget.isTrialGroup && !internal
        ? ref.read(trialTicketsProvider(widget.conversationId)).value ?? const <TrialTicket>[]
        : const <TrialTicket>[];
    if (widget.isTrialGroup && !internal) ref.invalidate(trialTicketsProvider(widget.conversationId));
    final choice = await showComposerMenu(
      context,
      tickets: lessons.tickets,
      otherUnreportedLessons: lessons.otherUnreported,
      moreLessons: lessons.more,
      supervisionTickets: supervision.kinds,
      trialTickets: trials,
      offerReportEntry: !internal && ref.read(currentRoleProvider) == UserRole.teacher && widget.kind == ConversationKind.studentGroup,
    );
    if (choice == null || !mounted) return;
    final AttachmentSource source;
    switch (choice) {
      case TicketChoice(:final ticket):
        await _openTicket(ticket);
        return;
      case NoReportOwedChoice():
        // The entry is always there; when no lesson is owed a report it says so, and where reports come from.
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(L10n.of(context).reportNoneOwed)));
        return;
      case UnreportedLessonsChoice():
        openScheduleNeedingReport(context, ref);
        return;
      case MoreLessonsChoice(:final tickets):
        final picked = await showMoreLessonTickets(context, tickets);
        if (picked != null && mounted) await _openTicket(picked);
        return;
      case SupervisionChoice(:final kind):
        await _openSupervisionTicket(kind, supervision.learners);
        return;
      case TrialChoice(:final ticket):
        await _openTrialReport(ticket);
        return;
      case AttachmentChoice(source: final picked):
        source = picked;
    }

    final picker = ref.read(mediaPickerProvider);

    final PendingAttachment? picked;
    try {
      picked = switch (source) {
        AttachmentSource.camera => await picker.captureImage(),
        AttachmentSource.photo => await picker.pickImage(),
        AttachmentSource.video => await picker.pickVideo(),
        AttachmentSource.recordVideo => await picker.recordVideo(),
        AttachmentSource.file => await picker.pickFile(),
      };
    } on MediaPickException catch (failure) {
      if (mounted) _sayPickFailed(failure.reason, source);
      return;
    }

    // Null means the user backed out of the picker. Nothing went wrong, so
    // nothing is said.
    if (picked == null || !mounted) return;

    final draft = await showAttachmentPreview(
      context,
      attachment: picked,
      canSendLater: _canSendLater,
      // A server draft is a message to the family (it carries no visibility), so a note's file is never kept as one.
      canSaveAsDraft: ref.read(messageDraftRepositoryProvider).isAvailable && !internal,
    );
    if (draft == null || !mounted) return;

    if (draft.saveAsDraft) {
      _keepPhotoAsDraft(draft);
      return;
    }

    if (draft.sendLater) {
      await _scheduleAttachment(draft, internal: internal);
      return;
    }

    ref.read(messagesControllerProvider(widget.conversationId).notifier)
        .sendAttachment(
          draft.attachment,
          body: draft.caption,
          replyTo: _replyingTo,
          internal: internal,
        );

    setState(() => _replyingTo = null);
    if (_isAwayFromBottom) _jumpToNewest();
  }

  /// PD-95: the photo stays as this chat's draft (saved to the server in the background); its caption joins the words.
  void _keepPhotoAsDraft(AttachmentDraft draft) {
    final a = draft.attachment;
    _drafts.setMedia(
      widget.conversationId,
      DraftMedia(
        kind: a.kind,
        mimeType: a.mimeType,
        byteSize: a.byteSize,
        fileName: a.fileName,
        localPath: a.filePath,
      ),
    );
    final caption = draft.caption.trim();
    if (caption.isNotEmpty) {
      final words = ref.read(draftsProvider).value?[widget.conversationId]?.text.trim() ?? '';
      _drafts.replaceText(widget.conversationId, words.isEmpty ? caption : '$words\n$caption');
    }
  }

  /// PD-95: Send with a photo or recording in the draft: the server sends the draft once, as me; the box was emptied for it.
  Future<void> _sendDraftWithMedia(String body, MessagesController controller) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await _drafts.sendNow(widget.conversationId);
    } on Object catch (error) {
      if (mounted) {
        messenger.showSnackBar(SnackBar(
          content: Text(error.isDraftStale ? l10n.draftStale : error.isDraftGone ? l10n.draftGone : l10n.draftFailed),
        ));
      }
      return;
    }
    if (!mounted) return;
    setState(() => _replyingTo = null);
    unawaited(controller.refreshLatest());
    if (_isAwayFromBottom) _jumpToNewest();
  }

  /// PD-95: the reply is part of the draft: a changed reply is reported to it once, after the frame; a draft that
  /// arrives with a reply puts it back above the box once the original is in the log.
  void _syncReplyWithDraft(MessagesState state) {
    final replyId = _replyingTo?.messageId;
    if (replyId != _replyInDraft) {
      final reported = replyId;
      _replyInDraft = reported;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _drafts.setReply(widget.conversationId, reported);
      });
    }
  }

  void _restoreReply(Draft? draft, MessagesState state) {
    final wanted = draft?.replyToMessageId;
    if (wanted == null || _replyingTo != null || _replyInDraft == wanted) return;
    final original = state.log.byServerId(wanted);
    if (original == null || original.isDeleted) return;
    _replyInDraft = wanted;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) setState(() => _replyingTo = _previewOf(original));
    });
  }

  /// PD-90: the sticker panel. A tap sends the sticker at once (the same outbox, idempotency key and
  /// order as any message); "make a sticker" opens create-your-own and sends what it makes.
  Future<void> _openStickers() async {
    final controller = ref.read(messagesControllerProvider(widget.conversationId).notifier);
    final internal = _noteMode;
    final result = await showStickerPicker(context);
    if (!mounted || result == null) return;

    switch (result) {
      case StickerChosen(:final sticker):
        controller.sendSticker(sticker, replyTo: _replyingTo, internal: internal);
      case StickerCreateRequested():
        final made = await showStickerCreate(context, conversationId: widget.conversationId);
        if (!mounted || made == null) return;
        controller.sendCreatedSticker(made.webp, words: made.words, sound: made.sound, clip: made.clip, replyTo: _replyingTo, internal: internal);
    }
    setState(() => _replyingTo = null);
    if (_isAwayFromBottom) _jumpToNewest();
  }

  /// PD-90: "حفظ الستيكر" on a received sticker.
  Future<void> _saveSticker(Message message) async {
    final id = message.id;
    if (id == null) return;
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref.read(stickerRepositoryProvider).saveReceived(id);
      // Its place in "My stickers" is read again the next time the panel opens.
      unawaited(ref.read(stickerHomeProvider.notifier).refresh());
      messenger.showSnackBar(SnackBar(content: Text(l10n.stickerSaved), behavior: SnackBarBehavior.floating));
    } on Object {
      messenger.showSnackBar(SnackBar(content: Text(l10n.stickerSaveFailed), behavior: SnackBarBehavior.floating));
    }
  }

  /// What this viewer may do to other people's messages here, from the server's own answers (`viewerModerates`, the
  /// `/me` staff role). Empty for a parent or a teacher, whose menu does not change.
  MessageRights get _rights {
    if (_roleOf(ref) != UserRole.sales) return MessageRights.none;
    String? staffRole;
    try {
      staffRole = ref.read(authControllerProvider).user?.staffRole;
    } on Object {
      staffRole = null;
    }
    return MessageRights(
      isStaff: true,
      isManager: staffRole == 'manager',
      moderates: widget.conversation?.viewerModerates ?? const {},
    );
  }

  /// PD-36: the open summons this viewer has not answered, when they are not a member (staff only).
  ViewerMention? get _mentionSummons {
    final c = widget.conversation;
    // Cheapest first: most chats carry no mention, and then nothing else is read.
    if (c == null || c.viewerMention == null || c.members.isEmpty || _roleOf(ref) != UserRole.sales) return null;
    return mentionSummonsFor(c, ref.watch(principalIdProvider)) ? c.viewerMention : null;
  }

  /// PD-81 "Send later": staff and teachers only (the server refuses everyone else), and only where this
  /// build has the routes.
  bool get _canSendLater {
    // The build's capability first: a build (or a test) without the routes never reads the session.
    if (!ref.read(scheduledMessageRepositoryProvider).isAvailable) return false;
    final role = ref.read(currentRoleProvider);
    return role != null && role != UserRole.parent;
  }

  void _say(String text) {
    ScaffoldMessenger.maybeOf(context)
      ?..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text)));
  }

  /// Hold Send on a typed message: ask for the time, then have the server keep it.
  Future<bool> _scheduleText(String body, List<MessageMention> mentions, {bool internal = false, bool asSupervisor = false}) async {
    final choice = await showScheduleSendSheet(context, preview: body);
    if (choice == null || !mounted) return false;
    final l10n = L10n.of(context);
    try {
      await ref.read(scheduledMessageRepositoryProvider).create(
            conversationId: widget.conversationId,
            sendAt: choice.sendAt,
            respectQuietHours: choice.respectQuietHours,
            body: body,
            mentions: [for (final m in mentions) m.toWire()],
            replyToMessageId: _replyingTo?.messageId,
            internal: internal,
            speakAsSupervisor: asSupervisor,
          );
      if (!mounted) return true;
      setState(() => _replyingTo = null);
      ref.invalidate(scheduledMessagesProvider(widget.conversationId));
      _say(l10n.scheduleDone);
      return true;
    } catch (error) {
      if (mounted) _say(scheduledErrorMessage(l10n, error));
      return false;
    }
  }

  /// Hold Send on an attachment: upload it now, have the server keep the message for its time.
  Future<void> _scheduleAttachment(AttachmentDraft draft, {bool internal = false}) async {
    final choice = await showScheduleSendSheet(context, preview: draft.caption);
    if (choice == null || !mounted) return;
    final l10n = L10n.of(context);
    try {
      final uploaded = await ref.read(messageRepositoryProvider).uploadAttachment(
            conversationId: widget.conversationId,
            attachment: draft.attachment,
            internal: internal,
          );
      await ref.read(scheduledMessageRepositoryProvider).create(
            conversationId: widget.conversationId,
            sendAt: choice.sendAt,
            respectQuietHours: choice.respectQuietHours,
            body: draft.caption,
            attachments: [uploaded],
            replyToMessageId: _replyingTo?.messageId,
            internal: internal,
          );
      if (!mounted) return;
      setState(() => _replyingTo = null);
      ref.invalidate(scheduledMessagesProvider(widget.conversationId));
      _say(l10n.scheduleDone);
    } catch (error) {
      if (mounted) _say(scheduledErrorMessage(l10n, error));
    }
  }

  /// Open a lesson ticket's form. Its card arrives through the ordinary message path;
  /// the tickets are refetched because the one just used is no longer offered.
  Future<void> _openTicket(LessonTicket ticket) async {
    final sent = await openLessonTicket(context, ticket);
    if (!mounted) return;
    ref.invalidate(lessonTicketsProvider(widget.conversationId));
    if (!sent) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(L10n.of(context).ticketSent)));
    unawaited(ref.read(messagesControllerProvider(widget.conversationId).notifier).refreshLatest());
    if (_isAwayFromBottom) _jumpToNewest();
  }

  /// Open a PD-12 request. Its card arrives through the ordinary message path.
  Future<void> _openSupervisionTicket(SupervisionTicketKind kind, List<SupervisionLearner> learners) async {
    final sent = await showSupervisionTicketSheet(context, kind, learners: learners);
    if (!mounted || !sent) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(L10n.of(context).ticketSent)));
    unawaited(ref.read(messagesControllerProvider(widget.conversationId).notifier).refreshLatest());
    if (_isAwayFromBottom) _jumpToNewest();
  }

  /// Open a PD-11 T4 trial report. Its card arrives through the ordinary message path.
  Future<void> _openTrialReport(TrialTicket ticket) async {
    final sent = await showTrialReportSheet(context, ticket);
    if (!mounted || !sent) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(L10n.of(context).ticketSent)));
    ref.invalidate(trialTicketsProvider(widget.conversationId));
    unawaited(ref.read(messagesControllerProvider(widget.conversationId).notifier).refreshLatest());
    if (_isAwayFromBottom) _jumpToNewest();
  }

  /// Say what went wrong in the user's terms — never the platform's (§31).
  ///
  /// The SOURCE changes two of these sentences and nothing else. A refused
  /// camera and a refused photo library are different permissions with
  /// different switches behind them, and "Jawwid needs permission to open your
  /// photos" is simply untrue after a camera denial — it would send a parent to
  /// the wrong row in Settings. Likewise a device with no camera is not a
  /// device that "can't pick files".
  void _sayPickFailed(MediaPickFailure reason, AttachmentSource source) {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final isCamera = source == AttachmentSource.camera || source == AttachmentSource.recordVideo;

    final text = switch (reason) {
      // Recording a video needs the camera AND the microphone: name both.
      MediaPickFailure.permissionDenied => source == AttachmentSource.recordVideo
          ? l10n.videoRecordPermissionDenied
          : isCamera
              ? l10n.cameraPermissionDenied
              : l10n.attachmentPermissionDenied,
      MediaPickFailure.tooLarge => l10n.attachmentTooLarge,
      MediaPickFailure.typeNotAllowed => l10n.attachmentTypeNotAllowed,
      MediaPickFailure.unsupported =>
        isCamera ? l10n.cameraUnavailable : l10n.attachmentUnsupported,
      MediaPickFailure.failed => l10n.attachmentPickFailed,
    };

    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(content: Text(text), behavior: SnackBarBehavior.floating),
    );
  }

  // --- Acting on a message ---------------------------------------------------------------

  /// Long press. The sheet decides what was asked for; this decides what to do.
  Future<void> _onLongPress(Message message, {bool forceMenu = false}) async {
    // Android style: a long press selects the message straight away; the menu comes from the bar's "more".
    if (!forceMenu && _directSelect) {
      _toggleSelected(message);
      return;
    }
    final controller =
        ref.read(messagesControllerProvider(widget.conversationId).notifier);

    final marks = ref.read(messageMarksRepositoryProvider);
    final info = ref.read(receiptRepositoryProvider);
    final result = await showMessageActions(
      context,
      message: message,
      withMarks: marks.isAvailable,
      withInfo: info.isAvailable,
      withReport: ref.read(moderationRepositoryProvider).isAvailable,
      rights: _rights,
    );
    if (result == null || !mounted) return;

    final reaction = result.reaction;
    if (reaction != null) {
      await _guard(() => controller.toggleReaction(message, reaction.emoji));
      return;
    }

    switch (result.action!) {
      case MessageAction.reply:
        setState(() => _replyingTo = _previewOf(message));
      case MessageAction.forward:
        final id = message.id;
        if (id != null) await _forward([id]);
      case MessageAction.select:
        _toggleSelected(message);
      case MessageAction.star:
        await _guard(() => _mark(message, star: true));
      case MessageAction.pin:
        await _guard(() => _mark(message, star: false));
      case MessageAction.copy:
        await _copy(message);
      case MessageAction.edit:
        final id = message.id;
        if (id != null) setState(() => _editing = EditTarget(messageId: id, body: message.body));
      case MessageAction.open:
        _openFirstAttachment(message);
      case MessageAction.saveSticker:
        await _saveSticker(message);
      case MessageAction.info:
        await _showInfo(message);
      case MessageAction.report:
        // PD-57: the sheet says what happened itself; nothing more to do here.
        final id = message.id;
        if (id != null) await showReportSheet(context, target: MessageReportTarget(id));
      case MessageAction.deleteForMe:
        await _guard(() => controller.deleteForMe(message));
      case MessageAction.deleteForEveryone:
        await _guard(() => controller.deleteForEveryone(message));
    }
  }

  /// PD-37: who read the viewer's own message, who has it, who does not yet.
  Future<void> _showInfo(Message message) async {
    final id = message.id;
    if (id == null) return;
    final repository = ref.read(receiptRepositoryProvider);
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheetContext) => MessageInfoSheet(load: repository.info(widget.conversationId, id)),
    );
  }

  /// Pick destinations and forward. The server checks the source is readable
  /// and each destination writable, and copies media; a refusal surfaces
  /// through [_guard].
  Future<void> _forward(List<String> messageIds) async {
    // The server's own cap (`MessageService.MAX_FORWARD_MESSAGES`): say so before asking where to, not after.
    if (forwardOverMessageLimit(messageIds.length)) {
      _say(L10n.of(context).forwardMaxMessages);
      return;
    }
    final targets = await showForwardSheet(context);
    if (targets == null || targets.isEmpty || !mounted) return;
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    await _guard(() async {
      await ref.read(messageMarksRepositoryProvider).forward(widget.conversationId, messageIds, targets);
      if (!mounted) return;
      setState(_selected.clear);
      messenger.showSnackBar(SnackBar(
        content: Text(l10n.forwardDone(targets.length)),
        behavior: SnackBarBehavior.floating,
        duration: const Duration(seconds: 2),
      ));
    });
  }

  /// The selection bar's bulk actions, over the messages still on screen.
  Future<void> _bulk(MessagesState state, Future<void> Function(Message m) action) async {
    final chosen = state.log.messages.where((m) => m.id != null && _selected.contains(m.id)).toList();
    await _guard(() async {
      for (final m in chosen) {
        await action(m);
      }
    });
    if (mounted) setState(_selected.clear);
  }

  /// The selection bar: Android = the top AppBar with the actions; iPhone = a bare top bar
  /// (cancel + count) and the actions in [_selectionBottomBar].
  PreferredSizeWidget _selectionBar(MessagesState state) {
    final l10n = L10n.of(context);
    return AppBar(
      key: const ValueKey('selection-top-bar'),
      leading: IconButton(
        icon: const Icon(Icons.close),
        tooltip: l10n.cancelSelection,
        onPressed: () => setState(_selected.clear),
      ),
      title: Text(l10n.selectedCount(_selected.length)),
      actions: _iosSelect ? const [] : _selectionActions(state),
    );
  }

  /// iPhone: the actions at the bottom, where the composer was.
  Widget _selectionBottomBar(MessagesState state) {
    return Material(
      key: const ValueKey('selection-bottom-bar'),
      color: Theme.of(context).colorScheme.surface,
      elevation: 3,
      child: SafeArea(
        top: false,
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
          children: _selectionActions(state),
        ),
      ),
    );
  }

  List<Widget> _selectionActions(MessagesState state) {
    final l10n = L10n.of(context);
    final marks = ref.read(messageMarksRepositoryProvider);
    final controller = ref.read(messagesControllerProvider(widget.conversationId).notifier);
    return [
        // Android: with exactly one message chosen the whole single-message menu stays reachable.
        if (!_iosSelect && _selected.length == 1)
          IconButton(
            key: const ValueKey('selection-more'),
            icon: const Icon(Icons.more_vert),
            tooltip: l10n.moreActions,
            onPressed: () {
              final id = _selected.first;
              final message = state.log.messages.firstWhereOrNull((m) => m.id == id);
              if (message == null) return;
              setState(_selected.clear);
              unawaited(_onLongPress(message, forceMenu: true));
            },
          ),
        IconButton(
          icon: const Icon(Icons.forward),
          tooltip: l10n.forwardAction,
          onPressed: () => _forward(_selected.toList()),
        ),
        IconButton(
          icon: const Icon(Icons.star_border),
          tooltip: l10n.starAction,
          onPressed: () => _bulk(state, (m) async {
            if (!m.isStarred) await marks.star(widget.conversationId, m.id!);
          }).then((_) => controller.refreshLatest()),
        ),
        IconButton(
          icon: const Icon(Icons.copy_outlined),
          tooltip: l10n.copyAction,
          onPressed: () async {
            final text = state.log.messages
                .where((m) => m.id != null && _selected.contains(m.id) && m.body.trim().isNotEmpty)
                .map((m) => m.body)
                .join('\n');
            await Clipboard.setData(ClipboardData(text: text));
            if (mounted) setState(_selected.clear);
          },
        ),
        IconButton(
          icon: const Icon(Icons.delete_outline),
          tooltip: l10n.deleteForMeAction,
          onPressed: () => _bulk(state, controller.deleteForMe),
        ),
    ];
  }

  /// Star (private) or pin (for everyone here) -- toggled from the message's
  /// own state -- then re-read the page (the flags) and the pinned bar. The
  /// server decides who may pin; a refusal surfaces through [_guard].
  Future<void> _mark(Message message, {required bool star}) async {
    final id = message.id;
    if (id == null) return;
    final marks = ref.read(messageMarksRepositoryProvider);
    final conversationId = widget.conversationId;
    if (star) {
      await (message.isStarred ? marks.unstar(conversationId, id) : marks.star(conversationId, id));
    } else {
      await (message.isPinned ? marks.unpin(conversationId, id) : marks.pin(conversationId, id));
    }
    if (!mounted) return;
    ref.invalidate(pinnedMessagesProvider(conversationId));
    await ref.read(messagesControllerProvider(conversationId).notifier).refreshLatest();
  }

  /// Copy to the clipboard, and say so without a dialog (§11).
  Future<void> _copy(Message message) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);

    await Clipboard.setData(ClipboardData(text: message.body));
    if (!mounted) return;

    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(
        content: Text(l10n.copiedConfirmation),
        duration: const Duration(seconds: 2),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  /// Run a controller action that may be refused, and say so if it is.
  ///
  /// Every one of these applies optimistically and rolls back on failure, so a
  /// bubble silently reappearing would read as a bug. The message is the
  /// localised one — never the code, never the status (§31).
  Future<void> _guard(Future<void> Function() action) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);

    try {
      await action();
    } on AppError catch (error) {
      if (!mounted) return;
      final message = ErrorPresenter.present(error, l10n);
      messenger.hideCurrentSnackBar();
      messenger.showSnackBar(
        SnackBar(
          content: Text(message.body ?? message.title),
          behavior: SnackBarBehavior.floating,
        ),
      );
    }
  }

  /// The quote to show in the composer when replying to [message].
  ///
  /// A message with no body — a photo, a voice note — still needs a line here,
  /// or the reply banner is a blank box with a name on it.
  ReplyPreview _previewOf(Message message) {
    final l10n = L10n.of(context);
    final body = message.body.trim();

    return ReplyPreview(
      messageId: message.id ?? message.clientMessageId,
      authorName: message.authorName,
      // PD-90: a sticker is quoted as "ستيكر", not by the words on it.
      excerpt: message.isSticker
          ? l10n.stickerLabel
          : body.isNotEmpty
          ? body
          : switch (message.attachments.firstOrNull?.kind ?? message.kind) {
              MessageKind.image => l10n.attachmentPhotoLabel,
              MessageKind.voice => l10n.attachmentVoiceLabel,
              MessageKind.file || MessageKind.video => l10n.attachmentFileLabel,
              _ => '',
            },
    );
  }

  /// Resolve the quote above a bubble.
  ///
  /// A message we just composed carries its own preview. One that came back
  /// from the server carries only an id, so the original is looked up in the
  /// log — and when it has not been paged in yet, a neutral placeholder stands
  /// in rather than a blank or, worse, the id.
  ReplyPreview? _resolveReply(Message message, MessagesState state) {
    if (message.replyTo != null) return message.replyTo;

    final targetId = message.replyToMessageId;
    if (targetId == null) return null;

    final l10n = L10n.of(context);
    final original = state.log.byServerId(targetId);
    if (original == null) {
      return ReplyPreview(
        messageId: targetId,
        authorName: l10n.replyOriginalUnavailable,
        excerpt: '',
      );
    }
    if (original.isDeleted) {
      return ReplyPreview(messageId: targetId, authorName: original.authorName, excerpt: l10n.replyOriginalDeleted);
    }
    return _previewOf(original);
  }

  void _onSearchChanged(String text) {
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 300), () => _runSearch(text.trim()));
    setState(() {});
  }

  Future<void> _runSearch(String query) async {
    if (!mounted) return;
    // A type filter needs no text: it lists every message of that kind.
    if (_searchKind == null && !isSearchable(query)) {
      setState(() {
        _searchedFor = query;
        _hits = const [];
        _hitsMore = false;
        _hitIndex = 0;
      });
      return;
    }
    setState(() => _searchLoading = true);
    MessageSearchPage? page;
    await _guard(() async {
      page = await ref
          .read(messageSearchRepositoryProvider)
          .searchIn(widget.conversationId, query, kind: _searchKind);
    });
    if (!mounted) return;
    setState(() => _searchLoading = false);
    final found = page;
    // A newer term was typed meanwhile: its own search will answer.
    if (found == null || _searchText.text.trim() != query) return;
    setState(() {
      _searchedFor = query;
      _hits = found.hits;
      _hitsMore = found.nextBefore != null;
      _hitsNextBefore = found.nextBefore;
      _hitIndex = 0;
    });
    final first = found.hits.firstOrNull?.id;
    if (first != null) await _revealMessage(first);
  }

  Future<void> _stepHit(int delta) async {
    if (_hits.isEmpty) return;
    // Older than every match loaded: fetch the next page of matches first.
    if (delta > 0 && _hitIndex >= _hits.length - 1 && _hitsMore && !_searchLoading) {
      final query = _searchedFor;
      setState(() => _searchLoading = true);
      MessageSearchPage? page;
      await _guard(() async {
        page = await ref
            .read(messageSearchRepositoryProvider)
            .searchIn(widget.conversationId, query, before: _hitsNextBefore, kind: _searchKind);
      });
      if (!mounted) return;
      setState(() => _searchLoading = false);
      final more = page;
      if (more == null || _searchedFor != query) return;
      setState(() {
        _hits = [..._hits, ...more.hits];
        _hitsMore = more.nextBefore != null;
        _hitsNextBefore = more.nextBefore;
      });
    }
    final next = (_hitIndex + delta).clamp(0, _hits.length - 1);
    if (next == _hitIndex) return;
    setState(() => _hitIndex = next);
    final id = _hits[next].id;
    if (id != null) await _revealMessage(id);
  }

  void _closeSearch() {
    _searchDebounce?.cancel();
    _searchText.clear();
    setState(() {
      _searching = false;
      _searchKind = null;
      _searchedFor = '';
      _hits = const [];
      _hitsMore = false;
      _hitsNextBefore = null;
      _hitIndex = 0;
    });
  }

  /// The viewer's own look for this chat: this session's latest choice, else
  /// what the server said when the chat was opened.
  ChatAppearance get _appearance =>
      ref.watch(chatAppearanceProvider)[widget.conversationId] ??
      (themeKey: widget.conversation?.themeKey, wallpaperUrl: widget.conversation?.wallpaperUrl);

  /// The link the wallpaper was last refreshed for: one fresh fetch per failed
  /// link, so a photo that is really gone cannot loop.
  String? _wallpaperRefreshedFor;

  /// The wallpaper link failed (it is signed and expires 1-2 hours after the
  /// chat was loaded, and the route keeps the chat for the session): read the
  /// chat again for a fresh link.
  Future<void> _refreshWallpaper(String failedUrl) async {
    if (_wallpaperRefreshedFor == failedUrl) return;
    _wallpaperRefreshedFor = failedUrl;
    try {
      final fresh = await ref.read(conversationRepositoryProvider).byId(widget.conversationId);
      // Only a NEW link replaces the failed one. No link from the server (removed
      // elsewhere, or not known yet) changes nothing visible -- a photo that
      // fails already shows the preset -- and never overwrites this session's choice.
      final next = fresh.wallpaperUrl;
      if (!mounted || next == null || next == failedUrl) return;
      // The preset is the viewer's latest choice this session, else the server's.
      final themeKey = ref.read(chatAppearanceProvider)[widget.conversationId]?.themeKey ?? fresh.themeKey;
      ref
          .read(chatAppearanceProvider.notifier)
          .set(widget.conversationId, (themeKey: themeKey, wallpaperUrl: next));
    } catch (_) {
      // Offline or refused: the preset stays, as before.
    }
  }

  void _openTheme() {
    final store = ref.read(chatAppearanceProvider.notifier);
    unawaited(showChatThemeSheet(
      context,
      conversationId: widget.conversationId,
      current: ref.read(chatAppearanceProvider)[widget.conversationId] ??
          (themeKey: widget.conversation?.themeKey, wallpaperUrl: widget.conversation?.wallpaperUrl),
      onChanged: (next) => store.set(widget.conversationId, next),
    ));
  }

  /// Bring a message onto the screen for a search hit, paging back through
  /// older history until it is loaded. Bounded, and only for a hit the user
  /// asked to see -- unlike a reply's original (see [_jumpToMessage]).
  Future<bool> _revealMessage(String messageId) async {
    final provider = messagesControllerProvider(widget.conversationId);
    final controller = ref.read(provider.notifier);
    // Bounded twice: pages loaded, and time spent waiting on a load already in
    // flight (a load that never settles must not keep this loop alive).
    var waits = 0;
    for (var page = 0; page < 40 && mounted; page++) {
      final state = ref.read(provider);
      if (state.log.byServerId(messageId) != null) break;
      if (!state.log.hasMoreOlder) return false;
      if (state.isLoadingOlder) {
        if (++waits > 200) return false; // 10 s
        await Future<void>.delayed(const Duration(milliseconds: 50));
        page--;
        continue;
      }
      await controller.loadOlder();
      if (ref.read(provider).olderError != null) return false;
    }
    if (!mounted) return false;
    final target = ref.read(provider).log.byServerId(messageId);
    if (target == null) return false;
    // The list builds lazily: walk towards older messages until the target's
    // widget exists, then let [_jumpToMessage] centre and highlight it.
    for (var step = 0; step < 80 && mounted; step++) {
      await WidgetsBinding.instance.endOfFrame;
      if (!mounted) return false;
      if (_messageKeys[_keyOf(target)]?.currentContext != null) break;
      if (!_scrollController.hasClients) return false;
      final position = _scrollController.position;
      if (position.pixels >= position.maxScrollExtent) break;
      _scrollController.jumpTo(
        (position.pixels + position.viewportDimension * 0.8).clamp(0.0, position.maxScrollExtent),
      );
    }
    if (!mounted) return false;
    _jumpToMessage(messageId, ref.read(provider));
    return true;
  }

  /// "Jump to date": pick a day and scroll to the first message from then on.
  Future<void> _jumpToDate() async {
    final day = await pickSearchDay(context);
    if (day == null || !mounted) return;
    String? id;
    await _guard(() async {
      id = await ref.read(messageSearchRepositoryProvider).firstMessageIdFrom(widget.conversationId, day);
    });
    if (!mounted) return;
    final target = id;
    if (target == null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(L10n.of(context).searchNoMessagesFromDate)));
      return;
    }
    await _revealMessage(target);
  }

  PreferredSizeWidget _searchBar(L10n l10n) {
    final typed = _searchText.text.trim();
    final status = typed.isEmpty && _searchKind == null
        ? ''
        : _searchKind == null && !isSearchable(typed)
            ? l10n.searchTooShort
            : _searchLoading && _hits.isEmpty
                ? '…'
                : _hits.isEmpty
                    ? l10n.searchNoMatches
                    : l10n.searchPosition(_hitIndex + 1, '${_hits.length}${_hitsMore ? '+' : ''}');
    return AppBar(
      leading: IconButton(
        icon: const Icon(Icons.close),
        tooltip: l10n.searchClose,
        onPressed: _closeSearch,
      ),
      titleSpacing: 0,
      bottom: PreferredSize(
        preferredSize: const Size.fromHeight(48),
        child: SearchFilterBar(
          kind: _searchKind,
          onKind: (kind) {
            setState(() {
              _searchKind = kind;
              _hits = const [];
              _hitIndex = 0;
            });
            unawaited(_runSearch(_searchText.text.trim()));
          },
          onPickDate: _jumpToDate,
        ),
      ),
      title: TextField(
        controller: _searchText,
        autofocus: true,
        textInputAction: TextInputAction.search,
        decoration: InputDecoration(
          hintText: l10n.searchMessagesHint,
          border: InputBorder.none,
        ),
        onChanged: _onSearchChanged,
        onSubmitted: (_) => _stepHit(1),
      ),
      actions: [
        Center(
          child: Text(status, style: Theme.of(context).textTheme.labelSmall),
        ),
        IconButton(
          icon: const Icon(Icons.keyboard_arrow_up),
          tooltip: l10n.searchOlder,
          onPressed: _hitIndex < _hits.length - 1 || (_hitsMore && !_searchLoading) ? () => _stepHit(1) : null,
        ),
        IconButton(
          icon: const Icon(Icons.keyboard_arrow_down),
          tooltip: l10n.searchNewer,
          onPressed: _hitIndex > 0 ? () => _stepHit(-1) : null,
        ),
      ],
    );
  }

  /// Tapping a quote: bring the original on screen -- paging back through older
  /// history if it is not loaded -- and tint it. An original that is deleted, or
  /// nowhere in the history, says so instead of moving anything.
  Future<void> _goToOriginal(String messageId) async {
    final loaded = ref.read(messagesControllerProvider(widget.conversationId)).log.byServerId(messageId);
    if (loaded != null && loaded.isDeleted) return _tellDeleted();
    final found = await _revealMessage(messageId);
    if (!found && mounted) _tellDeleted();
  }

  void _tellDeleted() {
    final messenger = ScaffoldMessenger.of(context);
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(content: Text(L10n.of(context).replyOriginalDeleted), behavior: SnackBarBehavior.floating),
    );
  }

  /// Scroll to a message and tint it briefly.
  ///
  /// Only works for a message already built into the list. Paging backwards
  /// until an arbitrarily old original is found would mean an unbounded number
  /// of requests on a mobile connection for a gesture the user can repeat, so
  /// an original that is not loaded simply does not move the viewport — nothing
  /// jumps, nothing lies.
  void _jumpToMessage(String messageId, MessagesState state) {
    final target = state.log.byServerId(messageId);
    if (target == null) return;

    final key = _messageKeys[_keyOf(target)];
    final targetContext = key?.currentContext;
    if (targetContext == null) return;

    _highlightTimer?.cancel();
    setState(() => _highlightedKey = _keyOf(target));

    Scrollable.ensureVisible(
      targetContext,
      duration: Motion.respecting(context, Motion.motionSlow),
      curve: Motion.easingStandard,
      alignment: 0.3,
    );

    _highlightTimer = Timer(const Duration(milliseconds: 1600), () {
      if (mounted) setState(() => _highlightedKey = null);
    });
  }

  /// A photo opens here; a document is handed to the phone.
  ///
  /// The split is deliberate. A photo belongs in the conversation's own viewer,
  /// where the parent can swipe between the pictures of that message and come
  /// straight back (§18). A document belongs to whatever already opens
  /// documents on their phone — this app has no viewer and should not grow one.
  Future<void> _openAttachment(Message message, Attachment attachment) async {
    if (attachment.kind == MessageKind.image) {
      final photos = message.attachments
          .where((a) => a.kind == MessageKind.image)
          .toList(growable: false);

      await showMediaViewer(
        context,
        photos: photos,
        initialIndex: photos.indexOf(attachment),
        takenAt: message.createdAt,
      );
      return;
    }

    // CHATSCHED-010: a video plays here, in the app; Safari could not play it and
    // showed its signed URL.
    if (attachment.kind == MessageKind.video && attachment.url != null) {
      await showChatVideo(context, url: attachment.url!, title: attachment.fileName);
      return;
    }

    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final url = attachment.url;

    final opened = url == null
        ? false
        : await ref.read(attachmentOpenerProvider).open(url);

    if (opened || !mounted) return;

    // Nothing on the device could open it, or the signed URL has expired. Both
    // read the same to the parent, and neither is their problem to diagnose.
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(
        content: Text(l10n.attachmentPickFailed),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  void _openFirstAttachment(Message message) {
    final first = message.attachments.firstWhereOrNull(
      (a) => a.kind == MessageKind.image || a.kind == MessageKind.file || a.kind == MessageKind.video,
    );
    if (first != null) _openAttachment(message, first);
  }

  /// The log's identity for a message — the same rule [MessageLog] uses.
  static String _keyOf(Message message) => message.clientMessageId.isNotEmpty
      ? message.clientMessageId
      : (message.id ?? '');

  /// Once the first page is in: with unread messages, show the bar above the first
  /// one and open the chat there, not at the bottom (WhatsApp). Decided once.
  void _decideOpenPosition(MessagesState state) {
    if (_openDecided || state.isLoadingInitial || state.initialError != null) return;
    if (state.log.isEmpty) return;
    final needed = _unreadAtOpen;
    Message? first;
    if (needed > 0) {
      // The unread are the newest messages from other people; mine and the
      // system's were never counted.
      final others = state.log.messages.where((m) => !m.isMine && !m.isSystem).toList();
      if (others.isNotEmpty) first = others[(others.length - needed).clamp(0, others.length - 1)];
    }
    _openDecided = true;
    if (first == null) return;
    _unreadBarKey = _keyOf(first);
    // A search hit or a notification names where to land; the bar still shows.
    if (widget.focusMessageId != null) return;
    _unseenWhileAway = needed;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) unawaited(_scrollToBar());
    });
  }

  /// Walk towards older messages until the bar's widget exists, then put it near the top.
  Future<void> _scrollToBar() async {
    for (var step = 0; step < 80 && mounted; step++) {
      await WidgetsBinding.instance.endOfFrame;
      if (!mounted || !_scrollController.hasClients) return;
      final barContext = _barKey.currentContext;
      if (barContext != null && barContext.mounted) {
        await Scrollable.ensureVisible(barContext, alignment: 0.1, duration: Duration.zero);
        if (mounted) setState(() => _isAwayFromBottom = _scrollController.offset > 120);
        return;
      }
      final position = _scrollController.position;
      if (position.pixels >= position.maxScrollExtent) {
        // The bar's message is older than what is loaded: page back, bounded.
        if (!ref.read(messagesControllerProvider(widget.conversationId)).log.hasMoreOlder) return;
        await ref.read(messagesControllerProvider(widget.conversationId).notifier).loadOlder();
        continue;
      }
      _scrollController.jumpTo(
        (position.pixels + position.viewportDimension * 0.8).clamp(0.0, position.maxScrollExtent),
      );
    }
  }

  void _jumpToNewest() {
    setState(() {
      _unseenWhileAway = 0;
      _isAwayFromBottom = false;
    });
    _scrollController.animateTo(
      0,
      duration: Motion.respecting(context, Motion.motionBase),
      curve: Motion.easingStandard,
    );
  }

  /// PD-37: this chat's saved draft, for the composer to put back. Watches
  /// only whether the drafts have loaded, so the screen rebuilds once, not on
  /// every keystroke.
  Draft? _savedDraft() {
    if (!ref.watch(draftsProvider.select((d) => d.hasValue))) return null;
    return ref.read(draftsProvider).value?[widget.conversationId];
  }

  /// PD-57: after a block or an unblock, the newest page, then each still-hidden message of
  /// someone no longer blocked (older than that page), so "Unblocking restores the history
  /// at once" holds for what is on screen. Bounded: a long history is restored as it pages.
  Future<void> _rereadAfterBlockChange(Set<String> blockedIds) async {
    final controller = ref.read(messagesControllerProvider(widget.conversationId).notifier);
    await controller.refreshLatest();
    if (!mounted) return;
    final stale = ref
        .read(messagesControllerProvider(widget.conversationId))
        .log
        .messages
        .where((m) => m.isHiddenByBlock && m.sequence != null && !blockedIds.contains(m.authorId))
        .take(30)
        .toList();
    for (final m in stale) {
      if (!mounted) return;
      await controller.refreshMessage(m.sequence!);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final controller =
        ref.read(messagesControllerProvider(widget.conversationId).notifier);
    final state = ref.watch(messagesControllerProvider(widget.conversationId));

    // The line under the title: "typing…" / "recording audio…" while someone is, else online / last seen
    // (direct chats), else the chat's own subtitle.
    final isDirectChat = widget.conversation?.kind.isDirect ?? false;
    final activity = summarizeActivity(ref.watch(chatActivityProvider.select((all) => all[widget.conversationId])));
    final presence = ref.watch(chatPresenceProvider((conversationId: widget.conversationId, direct: isDirectChat)));
    final isActive = activity != null;
    final headerLine = activity != null
        ? activityLine(l10n, activity, direct: isDirectChat)
        : presenceLine(l10n, presence,
                locale: Localizations.localeOf(context).toLanguageTag(), now: AppClock.now()) ??
            widget.subtitle;

    // PD-57: a block or an unblock made anywhere (the profile, a placeholder, Settings)
    // re-reads this thread, so the placeholders appear, or the history comes back, at once.
    ref.listen(blocksProvider, (previous, next) {
      final before = previous?.value;
      final after = next.value;
      if (before == null || after == null) return;
      final was = {for (final b in before) b.subject.id};
      final now = {for (final b in after) b.subject.id};
      if (was.length == now.length && was.containsAll(now)) return;
      unawaited(_rereadAfterBlockChange(now));
    });

    // PD-11: prefetch the lesson tickets so "+" opens without a round trip.
    ref.watch(lessonTicketsProvider(widget.conversationId));
    if (widget.isTeacherSupervision) ref.watch(supervisionTicketsProvider(widget.conversationId));
    if (widget.isTrialGroup) ref.watch(trialTicketsProvider(widget.conversationId));

    final voice = ref.watch(voiceComposerProvider(widget.conversationId));
    final voiceController =
        ref.read(voiceComposerProvider(widget.conversationId).notifier);

    final paymentLock = _paymentLock;

    // PD-95: the finished recording is part of this chat's draft (kept on the device, then the server), and goes with it
    // when it is deleted or sent.
    ref.listen(voiceComposerProvider(widget.conversationId), (previous, next) {
      final was = previous?.draft;
      final now = next.draft;
      // A note's recording is never kept as a server draft (a draft is a message to the family): it is sent as a note.
      if (now != null && now != was && !_noteMode) {
        _drafts.setMedia(
          widget.conversationId,
          DraftMedia(
            kind: MessageKind.voice,
            mimeType: now.mimeType,
            byteSize: now.byteSize,
            durationMs: now.duration.inMilliseconds,
            localPath: now.filePath,
          ),
        );
      } else if (was != null && now == null) {
        final held = ref.read(draftsProvider).value?[widget.conversationId]?.media;
        if (held != null && held.isVoice) _drafts.setMedia(widget.conversationId, null);
      }
    });
    // PD-95: the server's words arrived for this chat (the reply too): the reply above the box follows them.
    ref.listen(draftAdoptionProvider.select((m) => m[widget.conversationId]), (previous, next) {
      if (next == null || next.seq == previous?.seq) return;
      final wanted = next.draft.replyToMessageId;
      if (wanted == null) {
        if (_replyingTo != null && _replyInDraft != null) {
          _replyInDraft = null;
          setState(() => _replyingTo = null);
        }
        return;
      }
      _replyInDraft = null;
      _restoreReply(next.draft, state);
    });
    _restoreReply(_savedDraft(), state);
    _syncReplyWithDraft(state);

    // Count arrivals while the user is reading history, so the pill can say there is
    // something new without ever moving the viewport under them.
    // Counted by sequence, not by length: loading OLDER history lengthens the log too.
    final newestSeq = state.log.highestSequence;
    if (_isAwayFromBottom && newestSeq != null && _lastNewestSeq != null && newestSeq > _lastNewestSeq!) {
      _unseenWhileAway += state.log.messages
          .where((m) => !m.isMine && m.sequence != null && m.sequence! > _lastNewestSeq!)
          .length;
    }
    if (newestSeq != null && newestSeq != _lastNewestSeq) {
      final newest = state.log.messages.where((m) => m.sequence == newestSeq).firstOrNull;
      final author = newest?.authorId;
      if (newest != null && !newest.isMine && author != null) {
        // After the frame: a provider may not change while the widget tree is building.
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) ref.read(chatActivityProvider.notifier).clear(widget.conversationId, author);
        });
      }
    }
    _lastNewestSeq = newestSeq;

    _decideOpenPosition(state);
    _reportRead(state);

    // Opened at a message (a search hit): once the first page is in, go to it.
    final focus = widget.focusMessageId;
    if (focus != null && !_focusDone && !state.isLoadingInitial && !state.log.isEmpty) {
      _focusDone = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _revealMessage(focus);
      });
    }

    return PopScope(
      // Back leaves select mode first, as in every messaging app.
      canPop: !_selecting && !_searching,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (_selecting) {
          setState(_selected.clear);
        } else if (_searching) {
          _closeSearch();
        }
      },
      child: Scaffold(
      appBar: _selecting ? _selectionBar(state) : _searching ? _searchBar(l10n) : AppBar(
        titleSpacing: 0,
        title: InkWell(
          onTap: widget.onOpenProfile,
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: Spacing.spacing3,
              vertical: Spacing.spacing2,
            ),
            child: Row(
              children: [
                JawwidAvatar(
                  displayName: widget.title,
                  imageUrl: widget.avatarUrl,
                  size: Sizes.avatarSm,
                ),
                const SizedBox(width: Spacing.spacing3),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Row(
                        children: [
                          Flexible(
                            child: ContentText(
                              widget.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                          ),
                          if (widget.conversation?.counterpartVerified ?? false) ...[
                            const SizedBox(width: Spacing.spacing1),
                            const VerifiedBadge(),
                          ],
                          // PD-32: a trial group says so beside its name.
                          if (widget.isTrialGroup) ...[
                            const SizedBox(width: Spacing.spacing2),
                            const TrialBadge(),
                          ],
                        ],
                      ),
                      if (headerLine != null)
                        Semantics(
                          liveRegion: true,
                          child: ContentText(
                            headerLine,
                            key: const ValueKey('chat-header-status'),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.labelSmall?.copyWith(
                                  color: isActive ? Theme.of(context).colorScheme.primary : tokens.colorTextSecondary,
                                  fontStyle: isActive ? FontStyle.italic : null,
                                ),
                          ),
                        ),
                      // A management account also reads the subject, the members, its labels and the family's money.
                      if (widget.conversation != null && _roleOf(ref) == UserRole.sales)
                        ChatHeaderStaffInfo(conversation: widget.conversation!, onOpenFamily: widget.onOpenProfile),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        actions: [
          // W7: the call affordance. ABSENT unless the server authorizes a call
          // for this conversation, never disabled — `screens/call.md` §4. The
          // answer is advisory and uncached; `POST /calls` decides again.
          _CallAction(
            conversationId: widget.conversationId,
            title: widget.title,
            kind: widget.kind,
          ),
          if (ref.watch(messageSearchRepositoryProvider).isAvailable)
            IconButton(
              onPressed: () => setState(() => _searching = true),
              icon: const Icon(Icons.search),
              tooltip: l10n.searchInChat,
            ),
          if (widget.onOpenMembers != null)
            IconButton(
              onPressed: widget.onOpenMembers,
              icon: const Icon(Icons.group_outlined),
              tooltip: l10n.groupMembersTitle,
            ),
          _ChatMoreMenu(
              conversationId: widget.conversationId,
              conversation: widget.conversation,
              onMarkUnread: () => unawaited(_markUnreadAndLeave()),
              onOpenTheme: ref.watch(chatThemeRepositoryProvider).isAvailable ? () => _openTheme() : null,
              // PD-81: this chat's scheduled messages (staff and teachers only).
              onOpenScheduled: _canSendLater
                  ? () => unawaited(showScheduledMessagesSheet(context, conversationId: widget.conversationId))
                  : null,
            ),
        ],
      ),
      // The list resizes; the composer does not translate (handoff §5.8).
      resizeToAvoidBottomInset: true,
      body: Column(
        children: [
          if (state.isOffline)
            JawwidBanner(
              message: l10n.messageQueuedOffline,
              tone: JawwidBannerTone.warning,
            ),
          ?widget.banner,
          TeacherAwayBanner(conversationId: widget.conversationId),
          // PD-80: the lesson link sits above the pinned messages; absent when the server sends none.
          LessonLinkBar(link: widget.conversation?.lessonLink),
          PinnedBanner(
            conversationId: widget.conversationId,
            onJump: (messageId) => _jumpToMessage(messageId, state),
          ),
          Expanded(
            child: ChatBackground(
              appearance: _appearance,
              onPhotoFailed: (url) => unawaited(_refreshWallpaper(url)),
              child: _body(state, controller, l10n),
            ),
          ),
          // PD-30 (D-3): new lessons paused -- an informational strip above the composer,
          // never in its place. A teacher reads nothing financial.
          if (paymentLock != null)
            PaymentLockBanner(
              lock: paymentLock,
              financial: ref.watch(currentRoleProvider) != UserRole.teacher,
              onOpenSubscriptions: widget.onOpenSubscriptions,
            ),
          if (widget.conversation case final c? when c.packageExtras.isNotEmpty && _roleOf(ref) != UserRole.parent)
            PackageExtrasBanner(extras: c.packageExtras),
          ?widget.addedStaffBar,
          // PD-36: asked in while not a member -- the banner asks them to join (or step into a 1:1) visibly.
          if (_mentionSummons case final summons?)
            MentionBanner(conversation: widget.conversation!, mention: summons, guard: _guard),
          // PD-57: a direct chat with someone the user blocked says so where the composer was.
          // PD-63 stage 4: a parent's group with a finished package is read-only; this says why and how to renew.
          // PD-95: a colleague's shared draft in this chat (staff only; the server sends none to anyone else).
          ColleagueDraftsStrip(conversationId: widget.conversationId),
          if (_selecting && _iosSelect)
            _selectionBottomBar(state)
          else if (_mentionSummons != null)
            const SizedBox.shrink()
          else if (widget.conversation?.packageClosure case final closure? when !closure.canWrite)
            PackageClosedPanel(closure: closure, onOpenSubscriptions: widget.onOpenSubscriptions)
          else
          BlockedComposerGate(
            conversationId: widget.conversationId,
            kind: widget.conversation?.kind,
            child: MessageComposer(
            onAttach: widget.isReadOnly ? null : _attach,
            // PD-90: the sticker button, only where the server's feature flag is on for this account.
            onSticker: widget.isReadOnly || !ref.watch(stickersEnabledProvider) ? null : _openStickers,
            onSend: (body) {
              controller.send(body, replyTo: _replyingTo);
              setState(() => _replyingTo = null);
              if (_isAwayFromBottom) _jumpToNewest();
            },
            // PD-36: the @ list asks the server who it would accept here.
            mentionCandidates: ref.read(mentionRepositoryProvider).isAvailable
                ? (query) => ref.read(mentionRepositoryProvider).candidates(widget.conversationId, query)
                : null,
            // PD-81: hold Send -> "Send later" (staff and teachers).
            onScheduleSend: _canSendLater ? _scheduleText : null,
            // Staff writing tools (PD-61, notes, quick replies): only where the build offers them to this account.
            canWriteNote: ref.watch(staffWritingToolsProvider),
            onNoteChanged: (note) => _noteMode = note,
            speakAsName: ref.watch(staffWritingToolsProvider) ? widget.conversation?.speakAs?.supervisorName : null,
            showEmoji: kIsWeb || ref.watch(staffWritingToolsProvider),
            onSendStaff: ref.watch(staffWritingToolsProvider)
                ? (body, mentions, {required internal, required asSupervisor}) {
                    controller.send(body, replyTo: _replyingTo, mentions: mentions, internal: internal, asSupervisor: asSupervisor);
                    setState(() => _replyingTo = null);
                    if (_isAwayFromBottom) _jumpToNewest();
                  }
                : null,
            onScheduleStaff: ref.watch(staffWritingToolsProvider) && _canSendLater ? _scheduleText : null,
            quickReplySource: ref.watch(staffWritingToolsProvider) && ref.read(quickReplyRepositoryProvider).isAvailable
                ? () => ref.read(quickReplyRepositoryProvider).load()
                : null,
            onOpenQuickReplies: ref.watch(staffWritingToolsProvider) && ref.read(quickReplyRepositoryProvider).isAvailable
                ? (insert) => unawaited(showQuickRepliesSheet(context, onInsert: insert))
                : null,
            onSendWithMentions: (body, mentions) {
              controller.send(body, replyTo: _replyingTo, mentions: mentions);
              setState(() => _replyingTo = null);
              if (_isAwayFromBottom) _jumpToNewest();
            },
            replyingTo: _replyingTo,
            onCancelReply: () => setState(() => _replyingTo = null),
            editing: _editing,
            onCancelEdit: () => setState(() => _editing = null),
            onSaveEdit: (target, body) {
              final original = state.log.byServerId(target.messageId);
              setState(() => _editing = null);
              if (original != null) unawaited(_guard(() => controller.editMessage(original, body)));
            },
            // PD-37: "typing…" (a read-only chat says nothing), and the unsent
            // text kept as this chat's draft.
            // Keyed by the account: a switch with this chat open starts an
            // empty field with the NEW account's draft, never the last one's text.
            key: ValueKey(('composer', ref.watch(principalIdProvider))),
            initialDraft: _savedDraft(),
            onDraftChanged: _typingSender?.typed,
            onDraft: (draft) => ref.read(draftsProvider.notifier).set(widget.conversationId, draft),
            // PD-95: what the server holds goes in the box when nothing was typed since; the photo or recording the
            // draft holds shows above it, and is sent (by the server, once) with Send.
            draftAdoption: ref.watch(draftAdoptionProvider.select((m) => m[widget.conversationId])),
            draftMedia: ref.watch(draftsProvider.select((d) => d.value?[widget.conversationId]?.media)),
            onRemoveDraftMedia: () => _drafts.setMedia(widget.conversationId, null),
            onSendDraftMedia: (body) => unawaited(_sendDraftWithMedia(body, controller)),
            // LD-12: a text the content filter refused comes back to the field.
            contentRefusal: state.contentRefusal,
            onContentRefusalShown: controller.contentRefusalShown,
            conversationId: widget.conversationId,
            voice: voice,
            onStartRecording: voiceController.start,
            onStopRecording: voiceController.stop,
            onLockRecording: voiceController.lock,
            // Hold-release: stop and send in one go; too short sets a failure notice instead.
            onRecordingActivity: (r) => _noteMode ? null : unawaited(ref.read(typingRepositoryProvider).setRecording(widget.conversationId, r).catchError((Object _) {})),
            onReleaseRecording: () async {
              final internal = _noteMode;
              final draft = await voiceController.releaseToSend();
              if (draft == null || !mounted) return;
              controller.sendVoice(draft, replyTo: _replyingTo, internal: internal);
              setState(() => _replyingTo = null);
              if (_isAwayFromBottom) _jumpToNewest();
            },
            onCancelRecording: voiceController.cancel,
            onDismissVoiceFailure: voiceController.acknowledgeFailure,
            onSendRecording: () async {
              // stopAndTake() ends a locked recording first and then clears the
              // draft as it hands it over, so a second press cannot enqueue the
              // same recording twice.
              final internal = _noteMode;
              final draft = await voiceController.stopAndTake();
              if (draft == null || !mounted) return;
              controller.sendVoice(draft, replyTo: _replyingTo, internal: internal);
              setState(() => _replyingTo = null);
              if (_isAwayFromBottom) _jumpToNewest();
            },
            isReadOnly: widget.isReadOnly,
            requiresApproval: widget.requiresApproval,
          ),
          ),
        ],
      ),
      ),
    );
  }

  Widget _body(
    MessagesState state,
    MessagesController controller,
    L10n l10n,
  ) {
    final tokens = JawwidTokens.of(context);
    if (state.isLoadingInitial) {
      return JawwidLoadingView(label: l10n.tabChats);
    }

    final failure = state.initialError;
    if (failure != null) {
      final message = ErrorPresenter.present(failure, l10n);
      return JawwidErrorView(
        title: message.title,
        body: message.body,
        retryLabel: message.canRetry ? l10n.retryAction : null,
        onRetry: message.canRetry ? controller.loadInitial : null,
      );
    }

    // W7: the conversation's calls, derived from the authoritative call-history
    // record rather than persisted as system messages (see `call_timeline.dart`).
    // An empty list is the honest answer when calling is not wired or the fetch
    // failed, so the thread renders exactly as it did before.
    final calls = ref
            .watch(conversationCallsProvider(widget.conversationId))
            .asData
            ?.value ??
        const <CallHistoryEntry>[];

    if (state.isEmpty && calls.isEmpty) {
      return JawwidEmptyView(
        title: l10n.messagesEmptyTitle,
        body: l10n.messagesEmptyBody,
        icon: Icons.chat_bubble_outline,
      );
    }

    // Newest first, because the list is reversed.
    final ordered = mergeThread(messages: state.log.messages, calls: calls)
        .reversed
        .toList(growable: false);

    // WhatsApp's rule (DEC-25): a chat of two says who it is in its header, so no name on either side; a chat of
    // more than two names each run of messages. See showsSenderNames.
    final showsSenders = showsSenderNames(
      kind: widget.kind,
      memberCount: widget.conversation?.memberCount,
      isObserved: widget.conversation?.isObserved ?? false,
      otherSenders: state.log.messages
          .where((m) => !m.isMine && !m.isSystem && m.authorId != null)
          .map((m) => m.authorId)
          .toSet()
          .length,
    );

    final isDirectChat = widget.conversation?.kind.isDirect ?? false;
    final activity = summarizeActivity(ref.watch(chatActivityProvider.select((all) => all[widget.conversationId])));
    return Stack(
      children: [
        ListView.builder(
          controller: _scrollController,
          reverse: true,
          padding: const EdgeInsets.symmetric(vertical: Spacing.spacing3),
          // Virtualised: only what is on screen is built (handoff §9).
          itemCount: ordered.length + (state.isLoadingOlder ? 1 : 0) + (activity != null ? 1 : 0),
          itemBuilder: (context, rawIndex) {
            // The list is reversed: row 0 is the bottom, where the typing / recording bubble sits.
            if (activity != null && rawIndex == 0) {
              return ChatActivityBubble(summary: activity, showName: !isDirectChat);
            }
            final index = activity != null ? rawIndex - 1 : rawIndex;
            if (index >= ordered.length) {
              return const Padding(
                padding: EdgeInsets.all(Spacing.spacing5),
                child: Center(
                  child: SizedBox.square(
                    dimension: 20,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                ),
              );
            }

            final item = ordered[index];
            // The *next* index is the older item, because the list is reversed.
            final olderItem = index + 1 < ordered.length ? ordered[index + 1] : null;
            final showDaySeparator =
                olderItem == null || !_sameDay(olderItem.at, item.at);

            // W7: a call is an event in the thread, not a turn in the
            // conversation — no author, no reply, no reaction.
            if (item is CallItem) {
              return Column(
                children: [
                  if (showDaySeparator) _DaySeparator(when: item.at),
                  CallCard(call: item.call),
                ],
              );
            }

            final message = (item as MessageItem).message;
            // Author grouping looks past call cards: two messages from the same
            // person with a call between them are still the same person talking.
            final older = ordered
                .skip(index + 1)
                .whereType<MessageItem>()
                .firstOrNull
                ?.message;

            // RQA-F5: a card Jawwid posted (authorKind system -- "New teacher",
            // a lesson card the recorder could not sign) has no sender to show;
            // it used to fall back to "Member" with an "M" avatar.
            final fromSomeoneElse = showsSenders &&
                !message.isMine &&
                !message.isSystem &&
                message.authorRole != ParticipantRole.system;
            final showAuthor = fromSomeoneElse &&
                (older == null ||
                    older.authorId != message.authorId ||
                    older.isSystem ||
                    showDaySeparator);

            final key = _keyOf(message);
            final reply = _resolveReply(message, state);

            return Column(
              children: [
                if (showDaySeparator) _DaySeparator(when: message.createdAt),
                if (_unreadBarKey == key)
                  _UnreadBar(key: _barKey, label: l10n.unreadDividerLabel(_unreadAtOpen)),
                // PD-37: swipe toward the trailing side to reply, as on WhatsApp
                // -- never from the leading edge, which is the back gesture's.
                _SelectableRow(
                  // iPhone: a circle on the leading side of every message while selecting.
                  showCircle: _selecting && _iosSelect,
                  checked: message.id != null && _selected.contains(message.id),
                  enabled: canActOn(message),
                  onTap: () => _toggleSelected(message),
                  child: SwipeToReply(
                  enabled: canActOn(message) && !_selecting && !widget.isReadOnly,
                  onReply: () => setState(() => _replyingTo = _previewOf(message)),
                  child: MessageBubble(
                    key: _messageKeys.putIfAbsent(key, GlobalKey.new),
                    message: message,
                    showAuthor: showAuthor,
                    reserveSenderColumn: fromSomeoneElse,
                    replyTo: reply,
                    highlight: _highlightTerm,
                    isHighlighted: _highlightedKey == key ||
                        (message.id != null && _selected.contains(message.id)),
                    onRetry: message.canRetry
                        ? () => controller.retry(message.clientMessageId)
                        : null,
                    onDiscard: message.canRetry
                        ? () => controller.discard(message.clientMessageId)
                        : null,
                    // Absent rather than inert on a message nothing can be done
                    // to, so a long press there is a no-op the user feels once
                    // instead of an empty sheet they have to dismiss.
                    onLongPress: !canActOn(message)
                        ? null
                        : _selecting
                            ? () => _toggleSelected(message)
                            : () => _onLongPress(message),
                    onTap: _selecting ? () => _toggleSelected(message) : null,
                    onTapReply: reply == null
                        ? null
                        : () => unawaited(_goToOriginal(reply.messageId)),
                    onToggleReaction: message.id == null
                        ? null
                        : (emoji) =>
                            _guard(() => controller.toggleReaction(message, emoji)),
                    // A management account reads who reacted (names are the server's); nobody else's bubble changes.
                    onShowReactors: message.id != null && _roleOf(ref) == UserRole.sales
                        ? () => unawaited(showReactionsWhoSheet(context, message.reactions))
                        : null,
                    onOpenAttachment: (attachment) =>
                        _openAttachment(message, attachment),
                    // PARENT-017: a sending video shows how far it is, and can be taken back.
                    uploadProgress: state.uploadProgress[message.clientMessageId],
                    onCancelUpload: message.isPending && message.id == null
                        ? () => controller.cancelUpload(message.clientMessageId)
                        : null,
                  ),
                ),
                ),
              ],
            );
          },
        ),
        if (_isAwayFromBottom && _unseenWhileAway > 0)
          PositionedDirectional(
            bottom: Spacing.spacing5,
            start: 0,
            end: 0,
            child: Center(
              child: _NewMessagesPill(
                count: _unseenWhileAway,
                onTap: _jumpToNewest,
              ),
            ),
          )
        else if (_isAwayFromBottom)
          PositionedDirectional(
            bottom: Spacing.spacing5,
            end: Spacing.spacing5,
            child: Semantics(
              button: true,
              label: l10n.scrollToLatest,
              child: Material(
                color: tokens.colorBrandPrimary,
                shape: const CircleBorder(),
                elevation: 2,
                child: InkWell(
                  key: const ValueKey('scroll-to-latest'),
                  customBorder: const CircleBorder(),
                  onTap: _jumpToNewest,
                  child: Padding(
                    padding: const EdgeInsets.all(Spacing.spacing3),
                    child: Icon(Icons.arrow_downward, size: 20, color: tokens.colorBrandOnPrimary),
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }

  static bool _sameDay(DateTime a, DateTime b) =>
      a.year == b.year && a.month == b.month && a.day == b.day;
}

/// iPhone select mode: a WhatsApp-style circle on the leading side (right in Arabic) of a message;
/// a tap on it toggles. Outside select mode this is just [child].
class _SelectableRow extends StatelessWidget {
  const _SelectableRow({
    required this.showCircle,
    required this.checked,
    required this.enabled,
    required this.onTap,
    required this.child,
  });

  final bool showCircle;
  final bool checked;
  final bool enabled;
  final VoidCallback onTap;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    if (!showCircle) return child;
    final tokens = JawwidTokens.of(context);
    return Row(
      children: [
        GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: enabled ? onTap : null,
          child: Padding(
            padding: const EdgeInsetsDirectional.only(start: Spacing.spacing3, end: Spacing.spacing2),
            child: SizedBox(
              width: 24,
              child: enabled
                  ? Semantics(
                      checked: checked,
                      child: Icon(
                        checked ? Icons.check_circle : Icons.radio_button_unchecked,
                        key: ValueKey(checked ? 'select-circle-on' : 'select-circle-off'),
                        size: 24,
                        color: checked ? tokens.colorBrandPrimary : Theme.of(context).disabledColor,
                      ),
                    )
                  : null,
            ),
          ),
        ),
        Expanded(child: child),
      ],
    );
  }
}

/// The bar above the first unread message: "رسائل جديدة (N)".
class _UnreadBar extends StatelessWidget {
  const _UnreadBar({super.key, required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final tokens = JawwidTokens.of(context);
    return Semantics(
      container: true,
      label: label,
      child: Container(
        key: const ValueKey('unread-bar'),
        margin: const EdgeInsets.symmetric(vertical: Spacing.spacing3),
        padding: const EdgeInsets.symmetric(vertical: Spacing.spacing2, horizontal: Spacing.spacing4),
        color: tokens.colorMessageSystemBg,
        child: Center(
          child: Text(
            label,
            style: Theme.of(context).textTheme.labelMedium?.copyWith(color: tokens.colorMessageSystemText),
          ),
        ),
      ),
    );
  }
}

/// "New messages ↓" — the user is never scrolled without asking.
class _NewMessagesPill extends StatelessWidget {
  const _NewMessagesPill({required this.count, required this.onTap});

  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);

    return Material(
      color: tokens.colorBrandPrimary,
      borderRadius: const BorderRadius.all(Radii.radiusFull),
      child: InkWell(
        onTap: onTap,
        borderRadius: const BorderRadius.all(Radii.radiusFull),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: Spacing.spacing5,
            vertical: Spacing.spacing3,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              // The arrow points to the newest message, which is downward in both
              // directions — this is not a mirroring glyph.
              Icon(Icons.arrow_downward, size: 16, color: tokens.colorBrandOnPrimary),
              const SizedBox(width: Spacing.spacing3),
              Text(
                l10n.unreadCount(count),
                style: Theme.of(context)
                    .textTheme
                    .labelMedium
                    ?.copyWith(color: tokens.colorBrandOnPrimary),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DaySeparator extends StatelessWidget {
  const _DaySeparator({required this.when});

  final DateTime when;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: Spacing.spacing4),
      child: Center(
        child: Container(
          padding: const EdgeInsets.symmetric(
            horizontal: Spacing.spacing4,
            vertical: Spacing.spacing1,
          ),
          decoration: BoxDecoration(
            color: tokens.colorMessageSystemBg,
            borderRadius: const BorderRadius.all(Radii.radiusFull),
          ),
          child: Text(
            RelativeTime.forDaySeparator(
              when,
              AppClock.now(),
              locale: locale,
              todayLabel: l10n.todayLabel,
              yesterdayLabel: l10n.yesterdayLabel,
            ),
            style: Theme.of(context)
                .textTheme
                .labelSmall
                ?.copyWith(color: tokens.colorMessageSystemText),
          ),
        ),
      ),
    );
  }
}

/// The chat's "more" menu: Chat theme (when this build has a theme server) and
/// Schedule call (owner request 2026-10-20: schedule from inside the chat). The
/// latter is offered under the SAME server answer that draws the call button --
/// absent, not disabled, when the viewer may not start a call here (PD-7,
/// non-members). The menu itself is absent when it would be empty.
/// The signed-in role, or null when the session has none yet (a test, a build without a session).
UserRole? _roleOf(WidgetRef ref) {
  try {
    // read, not watch: the role changes only with a sign-in, which rebuilds the whole app; and this is also called from
    // event handlers, where watching is not allowed.
    return ref.read(currentRoleProvider);
  } on Object {
    return null;
  }
}

/// Staff (the Sales seat, which the super admin also uses). False when the session has no role yet.
bool _viewerIsStaff(WidgetRef ref) {
  try {
    return ref.watch(currentRoleProvider) == UserRole.sales;
  } on Object {
    return false;
  }
}

/// The organization's super admin (server `/me`), false when the session has none yet.
bool _viewerIsSuperAdmin(WidgetRef ref) {
  try {
    return ref.watch(authControllerProvider.select((a) => a.user?.isSuperAdmin ?? false));
  } on Object {
    return false;
  }
}

class _ChatMoreMenu extends ConsumerWidget {
  const _ChatMoreMenu({required this.conversationId, required this.conversation, required this.onMarkUnread, this.onOpenTheme, this.onOpenScheduled});

  final String conversationId;

  /// Null when the chat was opened without its list row (a notification): the menu then holds only what needs no row.
  final Conversation? conversation;

  /// PD-91: "Mark as unread" -- for every account that can open the chat. The screen closes after it.
  final VoidCallback onMarkUnread;

  /// PD-81: "Scheduled messages"; null for anyone who cannot schedule (parents) or in a build without the routes.
  final VoidCallback? onOpenScheduled;

  /// Chat theme (the viewer's own background); null when this build has no theme server.
  final VoidCallback? onOpenTheme;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final conversation = this.conversation;
    final canSchedule = ref.watch(canCallProvider(conversationId));
    // PD-80: staff may set this chat's own lesson link (the server decides who really may).
    final canSetLink = conversation != null &&
        _viewerIsStaff(ref) &&
        (conversation.lessonLink != null || conversation.kind == ConversationKind.studentGroup);
    final canDeleteArchived = conversation?.mayDeleteArchived ?? false;
    // Export and the full record: the super admin's alone (the server refuses everyone else and logs every export).
    final canExport = conversation != null && ref.watch(chatRecordRepositoryProvider).isAvailable && _viewerIsSuperAdmin(ref);
    final l10n = L10n.of(context);
    return PopupMenuButton<String>(
      icon: const Icon(Icons.more_vert),
      onSelected: (choice) {
        // The flow asks the server again, opens the sheet, and confirms that
        // the card was posted in this chat.
        if (choice == 'markUnread') onMarkUnread();
        if (choice == 'schedule' && conversation != null) unawaited(scheduleFlow(context, ref, conversation: conversation));
        if (choice == 'theme') onOpenTheme?.call();
        if (choice == 'lessonLink' && conversation != null) unawaited(editLessonLink(context, ref, conversation));
        if (choice == 'scheduled') onOpenScheduled?.call();
        if (choice == 'export') {
          unawaited(() async {
            final saved = await showExportChatDialog(context, conversationId: conversationId);
            if (saved && context.mounted) {
              ScaffoldMessenger.maybeOf(context)?.showSnackBar(SnackBar(content: Text(L10n.of(context).exportChatDone)));
            }
          }());
        }
        if (choice == 'fullRecord') unawaited(showFullRecordSheet(context, conversationId: conversationId));
        if (choice == 'deleteArchived') {
          unawaited(() async {
            final gone = await confirmAndDeleteArchivedChat(context, ref, conversation!);
            if (gone && context.mounted) Navigator.of(context).maybePop();
          }());
        }
      },
      itemBuilder: (context) => [
        PopupMenuItem<String>(
          key: const ValueKey('chat-menu-mark-unread'),
          value: 'markUnread',
          child: ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.mark_chat_unread_outlined),
            title: Text(l10n.markUnreadAction),
          ),
        ),
        if (onOpenTheme != null)
          PopupMenuItem<String>(
            value: 'theme',
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.palette_outlined),
              title: Text(l10n.chatThemeAction),
            ),
          ),
        if (canSetLink)
          PopupMenuItem<String>(
            value: 'lessonLink',
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.link),
              title: Text(l10n.lessonLinkOverrideAction),
            ),
          ),
        if (onOpenScheduled != null)
          PopupMenuItem<String>(
            value: 'scheduled',
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.schedule_send_outlined),
              title: Text(l10n.scheduledListTitle),
            ),
          ),
        if (canExport) ...[
          PopupMenuItem<String>(
            key: const ValueKey('chat-menu-export'),
            value: 'export',
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.ios_share),
              title: Text(l10n.exportChatAction),
            ),
          ),
          PopupMenuItem<String>(
            key: const ValueKey('chat-menu-full-record'),
            value: 'fullRecord',
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.fact_check_outlined),
              title: Text(l10n.fullRecordAction),
            ),
          ),
        ],
        if (canDeleteArchived)
          PopupMenuItem<String>(
            value: 'deleteArchived',
            child: ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(Icons.delete_forever_outlined, color: Theme.of(context).colorScheme.error),
              title: Text(l10n.chatArchiveDeletePermanently),
            ),
          ),
        if (canSchedule)
          PopupMenuItem<String>(
          value: 'schedule',
          child: ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.event_outlined),
            title: Text(l10n.callActionSchedule),
          ),
        ),
      ],
    );
  }
}

/// The call affordance in the conversation header (W7).
///
/// ABSENT, NOT DISABLED, wherever the server does not authorize a call —
/// `screens/call.md` §4 — who may call is live server data the client must never
/// infer (PD-7: never a direct teacher<->parent call). Loading, an error and a
/// refusal all render nothing, so there is no state in which this offers a call
/// the server would refuse.
///
/// TAPPING IT IS NOT PERMISSION EITHER. `CallController.start` posts to `/calls`,
/// which decides again from scratch; a relationship revoked between the answer and
/// the tap is refused there and shown as a plain "not available".
class _CallAction extends ConsumerWidget {
  const _CallAction({
    required this.conversationId,
    required this.title,
    required this.kind,
  });

  final String conversationId;

  /// The display name already on the header, reused as the call's label so the
  /// call screen names the same person the thread does. Never an id.
  final String title;

  /// A Student Group call is a group call. Taken from the conversation the header
  /// already describes rather than guessed from the participant count.
  final ConversationKind kind;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(canCallProvider(conversationId))) {
      return const SizedBox.shrink();
    }
    // What the button starts: the server's callType (a direct chat that would seat a third person is a group call),
    // else the one check on the conversation's kind.
    final isGroup = ref.watch(callCapabilityProvider(conversationId)).maybeWhen(
          data: (capability) =>
              capability.startsGroup(fallback: kind.isGroupCall),
          orElse: () => kind.isGroupCall,
        );

    final l10n = L10n.of(context);
    return IconButton(
      icon: const Icon(Icons.call_outlined),
      tooltip: l10n.callVoice,
      // STARTING IS ALL THIS DOES. It does not navigate: `CallPresenter` watches
      // the controller and puts the call on screen, which is the same path an
      // INCOMING call takes. One navigator for both means a call cannot end up on
      // screen twice, and a header button cannot leave the user on a call screen
      // for a call that was never started.
      onPressed: () => unawaited(
        ref.read(callControllerProvider.notifier).start(
              conversationId: conversationId,
              peerLabel: title,
              isGroup: isGroup,
            ),
      ),
    );
  }
}
