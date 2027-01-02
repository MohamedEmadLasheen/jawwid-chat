import 'dart:async';

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';

import '../../../core/media/local_image.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/lesson.dart';
import '../../../shared/models/message.dart';
import '../../../shared/models/supervision.dart';
import '../../../shared/models/trial.dart';
import '../../lessons/presentation/lesson_ticket_sheet.dart';
import '../../stickers/presentation/sticker_icon.dart';
import '../../supervision/presentation/supervision_ticket_sheet.dart';
import '../../whiteboards/data/board_emoji_font.dart';
import '../application/drafts_controller.dart' show DraftAdoption;
import '../application/messages_controller.dart' show ContentRefusal;
import '../application/voice_composer_controller.dart';
import '../data/draft_store.dart';
import '../data/mention_repository.dart';
import '../data/quick_reply_repository.dart';
import '../domain/mentions.dart';
import 'emoji/emoji_data.dart';
import 'emoji/emoji_picker.dart';
import 'emoji/emoji_source.dart';
import 'emoji/emoji_store.dart';
import 'voice_hold_button.dart';
import 'voice_message_player.dart';
import 'voice_recorder_bar.dart';

/// The message composer.
///
/// Edge cases §71 calls out and that are handled here: an empty or whitespace-only message
/// cannot be sent; a very long message is capped rather than silently truncated on the
/// server; the field grows to a bounded number of lines; and the text direction follows the
/// content, so an Arabic user typing an English word keeps a sane caret.
/// The own message the composer is editing.
class EditTarget {
  const EditTarget({required this.messageId, required this.body});

  final String messageId;
  final String body;
}

class MessageComposer extends StatefulWidget {
  const MessageComposer({
    super.key,
    required this.onSend,
    this.replyingTo,
    this.onCancelReply,
    this.onAttach,
    this.onSticker,
    this.onStartRecording,
    this.onReleaseRecording,
    this.onLockRecording,
    this.onRecordingActivity,
    this.voice,
    this.conversationId = '',
    this.onStopRecording,
    this.onCancelRecording,
    this.onSendRecording,
    this.onDismissVoiceFailure,
    this.isReadOnly = false,
    this.requiresApproval = false,
    this.maxCharacters = 4000,
    this.mentionCandidates,
    this.onSendWithMentions,
    this.onDraftChanged,
    this.initialDraft,
    this.onDraft,
    this.draftAdoption,
    this.draftMedia,
    this.onRemoveDraftMedia,
    this.onSendDraftMedia,
    this.contentRefusal,
    this.onContentRefusalShown,
    this.editing,
    this.onSaveEdit,
    this.onCancelEdit,
    this.onScheduleSend,
    this.showEmoji = kIsWeb,
    this.emojiLoader,
    this.emojiStore,
    this.canWriteNote = false,
    this.onNoteChanged,
    this.speakAsName,
    this.onSendStaff,
    this.onScheduleStaff,
    this.quickReplySource,
    this.onOpenQuickReplies,
  });

  /// Staff only: offer the internal-note switch (a note never reaches the family). The server decides whether the
  /// note is accepted; this only offers it. Null/false for parents and teachers: nothing changes for them.
  final bool canWriteNote;

  /// Told whenever note mode turns on or off, so what the screen sends without going through the text field (a file,
  /// a sticker, a voice note) goes out as internal too while a note is being written. Never sticky past the chat.
  final ValueChanged<bool>? onNoteChanged;

  /// PD-61: the responsible supervisor's name, ONLY when the server sent `speakAs` for this chat. Offers "Me /
  /// Supervisor X" per message (never sticky, never on a note). Null = no choice.
  final String? speakAsName;

  /// Used instead of [onSendWithMentions]/[onSend] when set: the text, its mentions, and the two staff choices.
  final void Function(String body, List<MessageMention> mentions, {required bool internal, required bool asSupervisor})?
      onSendStaff;

  /// Like [onScheduleSend] but carrying the staff choices (a scheduled note stays a note).
  final Future<bool> Function(String body, List<MessageMention> mentions, {required bool internal, required bool asSupervisor})?
      onScheduleStaff;

  /// Quick replies for the "/" suggestions (staff only). Null offers none.
  final Future<QuickReplies> Function()? quickReplySource;

  /// The quick replies button: opens the sheet; [insert] puts the chosen text in the message box.
  final void Function(ValueChanged<String> insert)? onOpenQuickReplies;

  /// Edit mode: the own message being changed. Its text fills the field, a banner says so, and send SAVES it
  /// through [onSaveEdit] instead of posting a new message.
  final EditTarget? editing;
  final void Function(EditTarget target, String body)? onSaveEdit;
  final VoidCallback? onCancelEdit;

  /// PD-81 "Send later": a long-press on Send. Given the text and its picked mentions, the screen
  /// asks for a date and time and schedules it; true = scheduled (the field is cleared). Null for
  /// everyone but staff and teachers: no long-press, nothing offered (the server refuses a parent anyway).
  final Future<bool> Function(String body, List<MessageMention> mentions)? onScheduleSend;

  /// LD-12 / MG-3: a text the server's content filter refused. Its words go back in the
  /// field -- unless the person has typed something else since -- with a notice that stays
  /// until they change them. Each refusal is applied once.
  final ContentRefusal? contentRefusal;

  /// Called once [contentRefusal] has been applied, so the screen can let it go and a
  /// chat opened later does not put the same words back again.
  final VoidCallback? onContentRefusalShown;

  /// PD-37: the conversation's saved draft, put back in the field with its
  /// picked mentions. Adopted while the field is still untouched -- drafts
  /// load a moment after the screen opens -- and never over what the person
  /// has typed since.
  final Draft? initialDraft;

  /// PD-37: the unsent message -- its text and its picked mentions -- every
  /// time the text changes (a blank one after sending), to keep as the draft.
  final void Function(Draft draft)? onDraft;

  /// PD-95: the server's text for this chat arrived (another device wrote it, or a save was merged) while nothing
  /// was typed since the last save. Put in the field when [DraftAdoption.seq] changes -- never typed over.
  final DraftAdoption? draftAdoption;

  /// PD-95: the photo or finished recording this chat's draft holds (shown above the field), and how to take it out.
  final DraftMedia? draftMedia;
  final VoidCallback? onRemoveDraftMedia;

  /// PD-95: Send while the draft holds a photo or recording: the draft is sent as it is (the server sends its
  /// media). The field is emptied for it; the screen puts the words back if the send fails.
  final void Function(String body)? onSendDraftMedia;

  /// PD-37: every change of the draft (an empty one after sending), so the
  /// screen can say "typing…". Null says nothing.
  final void Function(String draft)? onDraftChanged;

  final void Function(String body) onSend;

  /// PD-36: the @ list's source -- who the server would accept here. Null offers no @ list.
  final Future<MentionCandidates> Function(String query)? mentionCandidates;

  /// PD-36: used instead of [onSend] when set, with the "@..." spans found in the text.
  final void Function(String body, List<MessageMention> mentions)? onSendWithMentions;
  final ReplyPreview? replyingTo;
  final VoidCallback? onCancelReply;
  final VoidCallback? onAttach;

  /// PD-90: opens the sticker panel. Null hides the button (the feature is off for this account,
  /// or the chat is read-only).
  final VoidCallback? onSticker;
  final VoidCallback? onStartRecording;

  /// Finger lifted on a hold-recording: send it.
  final VoidCallback? onReleaseRecording;
  final VoidCallback? onLockRecording;

  /// True while a recording is being captured, false otherwise — for the
  /// "recording audio…" indicator the other side sees.
  final ValueChanged<bool>? onRecordingActivity;

  /// Recording state, when the screen has wired voice notes up. Null leaves the
  /// composer exactly as it was.
  final VoiceComposerState? voice;

  final String conversationId;
  final VoidCallback? onStopRecording;
  final VoidCallback? onCancelRecording;
  final VoidCallback? onSendRecording;
  final VoidCallback? onDismissVoiceFailure;

  /// The user can no longer post here — removed from the group, or archived server-side.
  final bool isReadOnly;

  /// Show the standing notice that messages here are reviewed (§26).
  final bool requiresApproval;

  final int maxCharacters;

  /// The emoji button and panel. On in the browser only (the teacher portal): a phone's own keyboard has emoji, so
  /// the phone apps are unchanged. [emojiLoader] and [emojiStore] are for tests.
  final bool showEmoji;
  final EmojiLoader? emojiLoader;
  final EmojiStore? emojiStore;

  @override
  State<MessageComposer> createState() => _MessageComposerState();
}

class _MessageComposerState extends State<MessageComposer> {
  final _controller = TextEditingController();
  final _focus = FocusNode();
  final _emojiSearchFocus = FocusNode();
  bool _emojiOpen = false;

  // PD-36: who was picked from the @ list, and the list for the query being typed.
  final _picked = <PickedMention>[];
  MentionQuery? _query;
  MentionCandidates? _options;
  int _request = 0;

  /// Note mode: what is written stays inside the team. Its own look, its own words; never sticky past the chat.
  bool _note = false;

  /// PD-61: per message, never sticky: every message starts under the sender's own name.
  bool _asSupervisor = false;

  // Quick replies: typed "/" then a shortcut at the start of an empty box suggests the matching ones.
  QuickReplies? _quick;
  bool _quickLoading = false;
  static final _slash = RegExp(r'^/([^\s/]*)$');

  String? get _slashQuery {
    if (widget.quickReplySource == null || widget.editing != null) return null;
    return _slash.firstMatch(_controller.text)?.group(1);
  }

  bool get _canSend =>
      _controller.text.trim().isNotEmpty || (widget.draftMedia != null && widget.editing == null && !_note);

  /// The person has typed here: a draft arriving later no longer applies.
  bool _edited = false;
  bool _restoring = false;

  /// The text [MessageComposer.onDraftChanged] last heard about. The
  /// controller also notifies for a caret or selection move -- a tap in the
  /// field -- and that is not typing.
  String _reported = '';

  /// LD-12: the field's text when the refusal notice went up. The notice stays while the
  /// text is unchanged, and goes once the person edits it.
  String? _refusedText;
  int? _appliedRefusal;

  @override
  void initState() {
    super.initState();
    // The portal draws emoji in its bundled font; fetch it once (a phone has nothing to load).
    if (widget.showEmoji) unawaited(loadBoardEmojiFont());
    _restore(widget.initialDraft);
    // Before the listener: putting the words back is not typing.
    _applyRefusal(widget.contentRefusal);
    _controller.addListener(_onChanged);
  }

  void _applyRefusal(ContentRefusal? refusal) {
    if (refusal == null || refusal.seq == _appliedRefusal) return;
    _appliedRefusal = refusal.seq;
    if (_controller.text.trim().isEmpty && refusal.text.isNotEmpty) {
      final text = refusal.text;
      // Not typing (no "typing…" for the others), but it is the draft again.
      _reported = text;
      _controller.value = TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: text.length),
      );
      widget.onDraft?.call(Draft(text));
    }
    _refusedText = _controller.text;
    final shown = widget.onContentRefusalShown;
    if (shown != null) WidgetsBinding.instance.addPostFrameCallback((_) => shown());
  }

  @override
  void didUpdateWidget(MessageComposer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialDraft != oldWidget.initialDraft && !_edited && _controller.text.isEmpty) {
      _restore(widget.initialDraft);
    }
    final adoption = widget.draftAdoption;
    if (adoption != null && adoption.seq != oldWidget.draftAdoption?.seq && widget.editing == null) {
      _adopt(adoption.draft);
    }
    if (widget.contentRefusal != oldWidget.contentRefusal) _applyRefusal(widget.contentRefusal);
    final editing = widget.editing;
    if (editing?.messageId != oldWidget.editing?.messageId) {
      // Entering edit mode loads the message's text; leaving it (saved or cancelled) empties the field.
      // Neither is "typing": the words are put in place, not typed.
      _restoring = true;
      final text = editing?.body ?? '';
      _picked.clear();
      _reported = text;
      _controller.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
      _restoring = false;
      if (editing != null) _focus.requestFocus();
    }
    _syncRecordingActivity(oldWidget);
  }

  // --- voice-note recorder wiring (hold hint, recording activity) ---

  bool _holdHint = false;
  Timer? _holdHintTimer;

  void _showHoldHint() {
    _holdHintTimer?.cancel();
    setState(() => _holdHint = true);
    _holdHintTimer = Timer(const Duration(seconds: 2), () {
      if (mounted) setState(() => _holdHint = false);
    });
  }

  /// Tells the screen when capture starts or stops, for "recording audio…".
  void _syncRecordingActivity(MessageComposer old) {
    final was = old.voice?.isRecording ?? false;
    final now = widget.voice?.isRecording ?? false;
    if (was != now) widget.onRecordingActivity?.call(now);
  }

  /// Puts a saved draft back, caret at the end, its mentions picked again.
  /// Restoring is not typing: it says nothing to [MessageComposer.onDraftChanged],
  /// now or at the first tap in the field.
  void _restore(Draft? draft) {
    if (draft == null || draft.text.isEmpty) return;
    _takeNoteFrom(draft);
    final text = draft.text;
    _picked
      ..clear()
      ..addAll(draft.mentions);
    _reported = text;
    _restoring = true;
    _controller.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
    _restoring = false;
  }

  /// The server's text, put in the field. Not typing: it says nothing to [MessageComposer.onDraftChanged] or
  /// [MessageComposer.onDraft] (the draft already is this).
  void _adopt(Draft draft) {
    final text = draft.text;
    if (_controller.text == text) {
      if (_controller.text.isNotEmpty) _takeNoteFrom(draft); // runs in didUpdateWidget: the build follows
      return;
    }
    _takeNoteFrom(draft);
    _picked
      ..clear()
      ..addAll(draft.mentions);
    _reported = text;
    _edited = false;
    _restoring = true;
    _controller.value = TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length));
    _restoring = false;
  }

  @override
  void dispose() {
    _holdHintTimer?.cancel();
    _controller.removeListener(_onChanged);
    _controller.dispose();
    _focus.dispose();
    _emojiSearchFocus.dispose();
    super.dispose();
  }

  void _reportDraft() {
    widget.onDraft?.call(Draft(
      _controller.text,
      mentions: [for (final p in _picked) if (_controller.text.contains(p.label)) p],
      replyToMessageId: widget.replyingTo?.messageId,
      internal: _note,
    ));
  }

  /// A draft that was a note comes back as one (only where the build offers notes).
  void _takeNoteFrom(Draft draft) {
    final note = draft.internal && widget.canWriteNote;
    if (note == _note) return;
    _note = note;
    widget.onNoteChanged?.call(note);
  }

  void _onChanged() {
    setState(() {
      if (_refusedText != null && _controller.text != _refusedText) _refusedText = null;
    });
    if (_restoring) return;
    if (_controller.text != _reported) {
      _reported = _controller.text;
      if (_reported.isNotEmpty) _edited = true;
      // A note announces nothing: "typing…" reaches the family.
      if (!_note) widget.onDraftChanged?.call(_reported);
      // An edit is not this chat's draft: the saved draft stays what it was.
      if (widget.editing == null) _reportDraft();
    }
    _loadQuickReplies();
    final source = widget.mentionCandidates;
    if (source == null) return;
    final caret = _controller.selection.baseOffset;
    final q = caret < 0 ? null : activeMentionQuery(_controller.text, caret);
    if (q == _query) return;
    _query = q;
    if (q == null) {
      setState(() => _options = null);
      return;
    }
    // Only the latest request is drawn: a slow answer for "@La" never replaces "@Lai".
    final ticket = ++_request;
    source(q.query).then((found) {
      if (!mounted || ticket != _request) return;
      setState(() => _options = found);
    }, onError: (Object _) {
      if (!mounted || ticket != _request) return;
      setState(() => _options = const MentionCandidates());
    });
  }

  Future<void> _loadQuickReplies() async {
    final source = widget.quickReplySource;
    if (source == null || _slashQuery == null || _quickLoading) return;
    // Read once per "/" start: a reply edited meanwhile shows the next time.
    if (_quick != null && _controller.text.length > 1) return;
    _quickLoading = true;
    try {
      final found = await source();
      if (mounted) setState(() => _quick = found);
    } catch (_) {
      if (mounted) setState(() => _quick = const QuickReplies());
    } finally {
      _quickLoading = false;
    }
  }

  /// A suggested quick reply replaces the "/shortcut" that was typed; the sheet's one goes where the caret is.
  void _useQuickReply(String body) {
    _controller.value = TextEditingValue(text: body, selection: TextSelection.collapsed(offset: body.length));
    _focus.requestFocus();
  }

  void _insertQuickReply(String body) {
    final value = _controller.value;
    final sel = value.selection;
    final at = insertAtCaret(value.text, sel.start, sel.end, body);
    if (at.text.length > widget.maxCharacters) return;
    _controller.value = TextEditingValue(text: at.text, selection: TextSelection.collapsed(offset: at.caret));
    _focus.requestFocus();
  }

  void _setNote(bool note) {
    if (note == _note) return;
    setState(() {
      _note = note;
      // A note is always under the own name.
      if (note) _asSupervisor = false;
    });
    widget.onNoteChanged?.call(note);
    // The draft is a note (or not) too: saved to the server as such, so it comes back as it was.
    if (widget.editing == null && _controller.text.trim().isNotEmpty) _reportDraft();
    // Entering a note ends any "typing…" already announced; leaving it says what is in the box.
    widget.onDraftChanged?.call(note ? '' : _controller.text);
  }

  void _pick(String label, PickedMention picked) {
    final q = _query;
    if (q == null) return;
    final caret = _controller.selection.baseOffset;
    final next = insertMention(_controller.text, caret, q.start, label);
    _picked.add(picked);
    _query = null;
    _options = null;
    _request++;
    _controller.value = TextEditingValue(
      text: next.text,
      selection: TextSelection.collapsed(offset: next.caret),
    );
    _focus.requestFocus();
  }

  /// Puts [emoji] where the caret is (replacing a selection), without closing the panel or touching the rest of the text.
  /// The caret of a field that was never touched is the end. A message at its length limit takes no more.
  void _insertEmoji(String emoji) {
    final value = _controller.value;
    final sel = value.selection;
    final at = insertAtCaret(value.text, sel.start, sel.end, emoji);
    if (at.text.length > widget.maxCharacters && at.text.length > value.text.length) return;
    _controller.value = TextEditingValue(text: at.text, selection: TextSelection.collapsed(offset: at.caret));
    // Back to the message box, unless the person is typing in the panel's search box.
    if (!_emojiSearchFocus.hasFocus) _focus.requestFocus();
  }

  void _send() {
    final body = _controller.text.trim();
    // PD-95: a draft with a photo or recording is sent as it is, words or none.
    final media = widget.draftMedia;
    if (media != null && !_note && widget.editing == null && widget.onSendDraftMedia != null) {
      widget.onSendDraftMedia!(body);
      _picked.clear();
      _controller.clear();
      return;
    }
    // Guard again at the call site: a whitespace-only message must never leave the device,
    // even if the button somehow became enabled.
    if (body.isEmpty) return;

    final editing = widget.editing;
    if (editing != null) {
      if (body == editing.body.trim()) {
        widget.onCancelEdit?.call(); // nothing changed: leave edit mode
      } else {
        widget.onSaveEdit?.call(editing, body);
      }
      return;
    }

    final staff = widget.onSendStaff;
    final withMentions = widget.onSendWithMentions;
    if (staff != null) {
      staff(body, spansFor(body, _picked), internal: _note, asSupervisor: _asSupervisor && !_note);
    } else if (withMentions != null) {
      withMentions(body, spansFor(body, _picked));
    } else {
      widget.onSend(body);
    }
    // Per message, never sticky.
    _asSupervisor = false;
    _picked.clear();
    _controller.clear();
    // Keep focus so a parent can send several messages without re-tapping the field.
    _focus.requestFocus();
  }

  /// PD-81: hold Send to send later. The text stays in the field unless it was scheduled.
  Future<void> _scheduleSend() async {
    final staff = widget.onScheduleStaff;
    final schedule = widget.onScheduleSend;
    final body = _controller.text.trim();
    if ((schedule == null && staff == null) || body.isEmpty) return;
    final mentions = spansFor(body, _picked);
    final done = staff != null
        ? await staff(body, mentions, internal: _note, asSupervisor: _asSupervisor && !_note)
        : await schedule!(body, mentions);
    if (!done || !mounted) return;
    _asSupervisor = false;
    _picked.clear();
    _controller.clear();
    _focus.requestFocus();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);

    if (widget.isReadOnly) {
      return _Notice(text: l10n.composerReadOnly, icon: Icons.lock_outline);
    }

    final voice = widget.voice;
    final failure = voice?.failure;

    return SafeArea(
      top: false,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (widget.requiresApproval)
            _Notice(text: l10n.groupApprovalNotice, icon: Icons.verified_outlined),
          if (_holdHint)
            _Notice(
              key: const ValueKey('voice-hold-hint'),
              text: l10n.voiceHoldToRecord,
              icon: Icons.mic_none,
            ),
          if (failure != null)
            VoiceFailureNotice(
              failure: failure,
              onDismiss: widget.onDismissVoiceFailure ?? () {},
            ),
          if (_slashQuery != null)
            _QuickReplyList(
              replies: _quick?.matching(_slashQuery!),
              empty: (_quick?.all.isEmpty ?? true),
              onPick: (r) => _useQuickReply(r.body),
            )
          else if (_query != null && _options != null)
            _MentionList(
              // An internal note is staff only: only staff can read it, so only staff are offered, never a role.
              options: _note
                  ? MentionCandidates(people: [for (final p in _options!.people) if (p.actorKind == 'staff') p])
                  : _options!,
              onPick: _pick,
            ),
          if (widget.editing != null)
            _EditBanner(onCancel: widget.onCancelEdit),
          if (widget.draftMedia != null && widget.editing == null && !(voice != null && voice.isActive))
            _DraftMediaBar(
              media: widget.draftMedia!,
              conversationId: widget.conversationId,
              onRemove: widget.onRemoveDraftMedia,
            ),
          if (widget.replyingTo != null)
            _ReplyBanner(
              reply: widget.replyingTo!,
              onCancel: widget.onCancelReply,
            ),
          // LD-12: the words stay in the field below; this says why they were not sent.
          if (_refusedText != null)
            _Notice(
              key: const ValueKey('composer-content-not-allowed'),
              text: l10n.composerContentNotAllowed,
              icon: Icons.error_outline,
            ),
          // While a recording is live or under review it owns the input row.
          // Leaving the text field visible alongside it is how a user ends up
          // sending the wrong one.
          if (voice != null && voice.isActive && !voice.isHolding)
            VoiceRecorderBar(
              conversationId: widget.conversationId,
              state: voice,
              onStop: widget.onStopRecording ?? () {},
              onCancel: widget.onCancelRecording ?? () {},
              onSend: widget.onSendRecording ?? () {},
            )
          else ...[
          if (widget.showEmoji && _emojiOpen)
            EmojiPicker(
              searchFocus: _emojiSearchFocus,
              loader: widget.emojiLoader,
              store: widget.emojiStore,
              height: (MediaQuery.sizeOf(context).height * 0.4).clamp(220.0, 320.0),
              onPick: _insertEmoji,
              onClose: () {
                setState(() => _emojiOpen = false);
                _focus.requestFocus();
              },
            ),
          if (widget.canWriteNote || widget.speakAsName != null)
            _WritingModes(
              canWriteNote: widget.canWriteNote && widget.editing == null,
              speakAsName: widget.editing == null ? widget.speakAsName : null,
              note: _note,
              asSupervisor: _asSupervisor,
              onNote: _setNote,
              onAsSupervisor: (v) => setState(() => _asSupervisor = v),
            ),
          Container(
            key: const ValueKey('composer-surface'),
            padding: const EdgeInsets.symmetric(
              horizontal: Spacing.spacing3,
              vertical: Spacing.spacing3,
            ),
            decoration: BoxDecoration(
              // A note looks clearly different: the family is never told by colour alone (the flag above says it too).
              color: _note && widget.editing == null
                  ? theme.colorScheme.tertiaryContainer
                  : theme.colorScheme.surface,
              border: Border(
                top: BorderSide(
                  color: _note && widget.editing == null
                      ? theme.colorScheme.tertiary
                      : theme.colorScheme.outlineVariant,
                  width: _note && widget.editing == null ? 2 : 1,
                ),
              ),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                // A note takes files, stickers and voice too, as on the web: the screen sends them as internal
                // (it is told by [MessageComposer.onNoteChanged]), so they never reach the family.
                if (widget.onAttach != null && !(widget.voice?.isHolding ?? false))
                  IconButton(
                    onPressed: widget.onAttach,
                    // A plus, not a paperclip. §7 asks for `[ + ]` and it is the
                    // better sign for this audience anyway: a paperclip means
                    // "attachment" to people who have used email, and a plus
                    // means "more" to everyone.
                    icon: const Icon(Icons.add),
                    tooltip: l10n.composerAttach,
                  ),
                if (widget.onSticker != null && !(widget.voice?.isHolding ?? false))
                  IconButton(
                    key: const ValueKey('composer-sticker'),
                    onPressed: widget.onSticker,
                    icon: const StickerIcon(),
                    tooltip: l10n.composerSticker,
                  ),
                if (widget.onOpenQuickReplies != null && widget.editing == null && !(widget.voice?.isHolding ?? false))
                  IconButton(
                    key: const ValueKey('composer-quick-replies'),
                    onPressed: () => widget.onOpenQuickReplies!(_insertQuickReply),
                    icon: const Icon(Icons.quickreply_outlined),
                    tooltip: l10n.quickRepliesTitle,
                  ),
                if (widget.showEmoji && !(widget.voice?.isHolding ?? false))
                  IconButton(
                    key: const ValueKey('composer-emoji'),
                    onPressed: () => setState(() => _emojiOpen = !_emojiOpen),
                    isSelected: _emojiOpen,
                    icon: const Icon(Icons.emoji_emotions_outlined),
                    selectedIcon: const Icon(Icons.emoji_emotions),
                    tooltip: l10n.composerEmoji,
                  ),
                Expanded(
                  key: const ValueKey('composer-input'),
                  child: (widget.voice?.isHolding ?? false)
                      ? HoldRecordingStrip(state: widget.voice!)
                      : TextField(
                    controller: _controller,
                    focusNode: _focus,
                    minLines: 1,
                    maxLines: 5,
                    maxLength: widget.maxCharacters,
                    textCapitalization: TextCapitalization.sentences,
                    keyboardType: TextInputType.multiline,
                    textInputAction: TextInputAction.newline,
                    decoration: InputDecoration(
                      hintText: _note && widget.editing == null ? l10n.composerNoteHint : l10n.composerHint,
                      // The counter is noise until the user is near the cap.
                      counterText: _controller.text.length >
                              widget.maxCharacters - 200
                          ? null
                          : '',
                      border: const OutlineInputBorder(
                        borderRadius: BorderRadius.all(Radii.radiusLg),
                      ),
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: Spacing.spacing4,
                        vertical: Spacing.spacing3,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: Spacing.spacing2),
                // Voice note when there is nothing to send, send button once there is —
                // familiar, and it keeps the row to one trailing control.
                if (_canSend)
                  (widget.onScheduleSend == null && widget.onScheduleStaff == null)
                      ? IconButton.filled(
                          onPressed: _send,
                          icon: const Icon(Icons.send),
                          tooltip: l10n.composerSend,
                        )
                      // PD-81: a long-press opens "Send later". No tooltip here: its own long-press
                      // popup would open over the sheet.
                      : Semantics(
                          label: l10n.composerSend,
                          button: true,
                          onLongPressHint: l10n.scheduleSendLater,
                          child: GestureDetector(
                            key: const ValueKey('composer-send-later'),
                            onLongPress: _scheduleSend,
                            child: IconButton.filled(
                              onPressed: _send,
                              icon: const Icon(Icons.send),
                            ),
                          ),
                        )
                else if (widget.onStartRecording != null)
                  HoldToRecordButton(
                    key: const ValueKey('composer-mic'),
                    voice: widget.voice ?? const VoiceComposerState(),
                    onStart: widget.onStartRecording!,
                    onRelease: widget.onReleaseRecording ?? () {},
                    onCancel: widget.onCancelRecording ?? () {},
                    onLock: widget.onLockRecording ?? () {},
                    onTap: _showHoldHint,
                  ),
              ],
            ),
          ),
          ],
        ],
      ),
    );
  }
}

/// PD-95: the photo or recording the draft holds, above the field: seen, heard, or taken out.
class _DraftMediaBar extends StatelessWidget {
  const _DraftMediaBar({required this.media, required this.conversationId, this.onRemove});

  final DraftMedia media;
  final String conversationId;
  final VoidCallback? onRemove;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final source = media.source;
    final Widget body;
    if (media.isVoice) {
      body = source == null
          ? Text(l10n.draftRecordingLabel, style: theme.textTheme.labelMedium)
          : VoiceMessagePlayer(
              conversationId: conversationId,
              attachment: Attachment(
                id: 'draft-voice',
                kind: MessageKind.voice,
                url: source,
                mimeType: media.mimeType,
                byteSize: media.byteSize,
                durationMs: media.durationMs,
              ),
              foreground: tokens.colorTextPrimary,
            );
    } else {
      body = Row(
        children: [
          ClipRRect(
            borderRadius: const BorderRadius.all(Radii.radiusMd),
            child: SizedBox(
              width: 48,
              height: 48,
              child: source == null
                  ? const Icon(Icons.image_outlined)
                  : Image(
                      image: media.localPath != null ? localImageProvider(media.localPath!) : NetworkImage(source),
                      fit: BoxFit.cover,
                      errorBuilder: (context, _, _) => const Icon(Icons.image_not_supported_outlined),
                    ),
            ),
          ),
          const SizedBox(width: Spacing.spacing3),
          Expanded(child: Text(l10n.draftPhotoLabel, style: theme.textTheme.labelMedium)),
        ],
      );
    }
    return Container(
      key: const ValueKey('composer-draft-media'),
      color: theme.colorScheme.surfaceContainerHighest,
      padding: const EdgeInsetsDirectional.only(start: Spacing.spacing4, end: Spacing.spacing1, top: Spacing.spacing2, bottom: Spacing.spacing2),
      child: Row(
        children: [
          Expanded(child: body),
          IconButton(
            key: const ValueKey('composer-draft-media-remove'),
            onPressed: onRemove,
            icon: const Icon(Icons.close),
            tooltip: l10n.draftRemoveMedia,
          ),
        ],
      ),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({super.key, required this.text, required this.icon});

  final String text;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Container(
      width: double.infinity,
      color: theme.colorScheme.surfaceContainerHighest,
      padding: const EdgeInsets.symmetric(
        horizontal: Spacing.spacing5,
        vertical: Spacing.spacing3,
      ),
      child: Row(
        children: [
          Icon(icon, size: 16, color: theme.colorScheme.onSurfaceVariant),
          const SizedBox(width: Spacing.spacing3),
          Expanded(
            child: Text(
              text,
              style: theme.textTheme.labelSmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// "Editing message" above the field, with a cancel; the field holds the text being changed.
class _EditBanner extends StatelessWidget {
  const _EditBanner({this.onCancel});

  final VoidCallback? onCancel;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return Container(
      key: const ValueKey('composer-edit-banner'),
      color: theme.colorScheme.surfaceContainerHighest,
      padding: const EdgeInsetsDirectional.only(start: Spacing.spacing5, end: Spacing.spacing2),
      child: Row(
        children: [
          Icon(Icons.edit_outlined, size: 18, color: theme.colorScheme.primary),
          const SizedBox(width: Spacing.spacing3),
          Expanded(
            child: Text(
              l10n.editingMessageBanner,
              style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.primary, fontWeight: FontWeight.w700),
            ),
          ),
          IconButton(
            key: const ValueKey('composer-edit-cancel'),
            onPressed: onCancel,
            icon: const Icon(Icons.close),
            tooltip: l10n.editingMessageCancel,
          ),
        ],
      ),
    );
  }
}

class _ReplyBanner extends StatelessWidget {
  const _ReplyBanner({required this.reply, this.onCancel});

  final ReplyPreview reply;
  final VoidCallback? onCancel;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);

    return Container(
      color: theme.colorScheme.surfaceContainerHighest,
      padding: const EdgeInsetsDirectional.only(start: Spacing.spacing5, end: Spacing.spacing2),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                const SizedBox(height: Spacing.spacing3),
                Text(
                  l10n.replyingTo(reply.authorName),
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: theme.colorScheme.primary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(
                  reply.excerpt,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodySmall,
                ),
                const SizedBox(height: Spacing.spacing3),
              ],
            ),
          ),
          IconButton(
            onPressed: onCancel,
            icon: const Icon(Icons.close),
            tooltip: l10n.cancelAction,
          ),
        ],
      ),
    );
  }
}

/// The `+` menu: the camera, a photo, or a file.
///
/// Three entries, in that order (`screens/parent-chat.md` §6). Camera is first
/// because the commonest reason anyone attaches anything is something in front
/// of them right now, and for that the library is the wrong door. It stops at
/// three: a menu that grows past what fits on one glance has stopped being a
/// shortcut.
Future<AttachmentSource?> showAttachmentMenu(BuildContext context) {
  return showModalBottomSheet<AttachmentSource>(
    context: context,
    useRootNavigator: true,
    showDragHandle: true,
    builder: (sheetContext) {
      final l10n = L10n.of(sheetContext);

      return SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Camera first: the commonest reason a parent attaches anything at
            // all is something in front of them right now -- a page of
            // homework, a certificate -- not a file they saved earlier.
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: Text(l10n.attachCamera),
              onTap: () =>
                  Navigator.of(sheetContext).pop(AttachmentSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_outlined),
              title: Text(l10n.attachPhoto),
              onTap: () =>
                  Navigator.of(sheetContext).pop(AttachmentSource.photo),
            ),
            ListTile(
              key: const ValueKey('attach-video'),
              leading: const Icon(Icons.video_library_outlined),
              title: Text(l10n.attachVideo),
              onTap: () => Navigator.of(sheetContext).pop(AttachmentSource.video),
            ),
            ListTile(
              key: const ValueKey('attach-record-video'),
              leading: const Icon(Icons.videocam_outlined),
              title: Text(l10n.attachRecordVideo),
              onTap: () => Navigator.of(sheetContext).pop(AttachmentSource.recordVideo),
            ),
            ListTile(
              leading: const Icon(Icons.insert_drive_file_outlined),
              title: Text(l10n.attachFile),
              onTap: () => Navigator.of(sheetContext).pop(AttachmentSource.file),
            ),
          ],
        ),
      );
    },
  );
}

/// Where an attachment comes from.
///
/// All three end in the SAME place: one `PendingAttachment`, through the same
/// authorize -> upload -> send pipeline, arriving as the same message. The
/// source is a question about the picker and about which permission is asked
/// for; it is not a question about the attachment.
/// PARENT-017: `video` is a video from the library, `recordVideo` one recorded with the camera.
enum AttachmentSource { camera, photo, video, recordVideo, file }

/// What the user picked from "+": an attachment source, or a lesson ticket.
sealed class ComposerChoice {
  const ComposerChoice();
}

class AttachmentChoice extends ComposerChoice {
  const AttachmentChoice(this.source);
  final AttachmentSource source;
}

/// The teacher's "Lesson report" entry when NO lesson is owed one right now: it is still there (so it is never "missing
/// from the app"), and says why nothing can be written yet.
class NoReportOwedChoice extends ComposerChoice {
  const NoReportOwedChoice();
}

class TicketChoice extends ComposerChoice {
  const TicketChoice(this.ticket);
  final LessonTicket ticket;
}

/// "Other unreported lessons (N)": open the Schedule, filtered to the lessons still
/// owed a report.
class UnreportedLessonsChoice extends ComposerChoice {
  const UnreportedLessonsChoice();
}

/// "Other lessons (N)": the later lessons and owed make-ups, to pick one from.
class MoreLessonsChoice extends ComposerChoice {
  const MoreLessonsChoice(this.tickets);
  final List<LessonTicket> tickets;
}

/// The tickets set aside under "Other lessons", each naming its child and date.
/// Resolves to the one picked, or null.
Future<LessonTicket?> showMoreLessonTickets(BuildContext context, List<LessonTicket> tickets) {
  return showModalBottomSheet<LessonTicket>(
    context: context,
    useRootNavigator: true,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (sheet) {
      final l10n = L10n.of(sheet);
      return SafeArea(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing2),
                child: Text(l10n.lessonsOtherLessonsTitle, style: Theme.of(sheet).textTheme.titleMedium),
              ),
              for (final t in tickets)
                ListTile(
                  key: ValueKey('more-ticket-${t.kind.name}-${t.lessonId}'),
                  leading: Icon(lessonTicketIcon(t.kind)),
                  title: Text(lessonTicketLabel(l10n, t.kind)),
                  subtitle: Text([
                    if (t.learnerName.isNotEmpty) t.learnerName,
                    if (t.startsAt != null) lessonWhen(sheet, t.startsAt!),
                  ].join(' · ')),
                  onTap: () => Navigator.of(sheet).pop(t),
                ),
            ],
          ),
        ),
      );
    },
  );
}

/// PD-12: a request filed in the teacher's supervision conversation.
class SupervisionChoice extends ComposerChoice {
  const SupervisionChoice(this.kind);
  final SupervisionTicketKind kind;
}

/// PD-11 T4: a trial report filed in the teacher's trial group.
class TrialChoice extends ComposerChoice {
  const TrialChoice(this.ticket);
  final TrialTicket ticket;
}

/// The `+` menu with PD-11's lesson tickets under the three attachment entries.
///
/// The attachments stay first and stay three. The tickets are a second, titled
/// group, and they appear only when the server offers one for this member, here,
/// now -- a parent with no lesson today sees exactly the menu they always saw.
/// Each ticket names its lesson, because a teacher may owe two at once.
///
/// [otherUnreportedLessons]: lessons still owed a report beyond the one offered
/// (lessonMenu); when there are any, a link to the Schedule filtered to them follows.
///
/// [moreLessons]: the later lessons and owed make-ups set aside (lessonMenu), behind
/// one "Other lessons (N)" entry.
Future<ComposerChoice?> showComposerMenu(
  BuildContext context, {
  List<LessonTicket> tickets = const [],
  int otherUnreportedLessons = 0,
  List<LessonTicket> moreLessons = const [],
  List<SupervisionTicketKind> supervisionTickets = const [],
  List<TrialTicket> trialTickets = const [],
  // A teacher in a lesson group always sees the report entry, even when no lesson is owed one yet.
  bool offerReportEntry = false,
}) {
  final showReportNone = offerReportEntry && !tickets.any((t) => t.kind == LessonTicketKind.report);
  // Nothing set aside is ever dropped: "Other lessons" and the unreported link open the block on their own.
  final hasLessonBlock = tickets.isNotEmpty || showReportNone || otherUnreportedLessons > 0 || moreLessons.isNotEmpty;
  if (!hasLessonBlock && supervisionTickets.isEmpty && trialTickets.isEmpty) {
    return showAttachmentMenu(context).then((s) => s == null ? null : AttachmentChoice(s));
  }
  return showModalBottomSheet<ComposerChoice>(
    context: context,
    useRootNavigator: true,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (sheetContext) {
      final l10n = L10n.of(sheetContext);
      final theme = Theme.of(sheetContext);
      void pick(ComposerChoice c) => Navigator.of(sheetContext).pop(c);

      return SafeArea(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ListTile(
                leading: const Icon(Icons.photo_camera_outlined),
                title: Text(l10n.attachCamera),
                onTap: () => pick(const AttachmentChoice(AttachmentSource.camera)),
              ),
              ListTile(
                leading: const Icon(Icons.photo_outlined),
                title: Text(l10n.attachPhoto),
                onTap: () => pick(const AttachmentChoice(AttachmentSource.photo)),
              ),
              ListTile(
                key: const ValueKey('attach-video'),
                leading: const Icon(Icons.video_library_outlined),
                title: Text(l10n.attachVideo),
                onTap: () => pick(const AttachmentChoice(AttachmentSource.video)),
              ),
              ListTile(
                key: const ValueKey('attach-record-video'),
                leading: const Icon(Icons.videocam_outlined),
                title: Text(l10n.attachRecordVideo),
                onTap: () => pick(const AttachmentChoice(AttachmentSource.recordVideo)),
              ),
              ListTile(
                leading: const Icon(Icons.insert_drive_file_outlined),
                title: Text(l10n.attachFile),
                onTap: () => pick(const AttachmentChoice(AttachmentSource.file)),
              ),
              if (supervisionTickets.isNotEmpty) ...[
                const Divider(),
                Padding(
                  padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing2, Spacing.spacing5, Spacing.spacing1),
                  child: Text(
                    l10n.supervisionTicketsHeader,
                    style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.primary),
                  ),
                ),
                for (final k in supervisionTickets)
                  ListTile(
                    key: ValueKey('supervision-ticket-${k.name}'),
                    leading: Icon(supervisionTicketIcon(k)),
                    title: Text(supervisionTicketLabel(l10n, k)),
                    onTap: () => pick(SupervisionChoice(k)),
                  ),
              ],
              if (trialTickets.isNotEmpty) ...[
                const Divider(),
                Padding(
                  padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing2, Spacing.spacing5, Spacing.spacing1),
                  child: Text(
                    l10n.trialTicketsHeader,
                    style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.primary),
                  ),
                ),
                for (final t in trialTickets)
                  ListTile(
                    key: ValueKey('trial-ticket-${t.trialId}'),
                    leading: const Icon(Icons.menu_book_outlined),
                    title: Text(l10n.trialReportTitle),
                    subtitle: Text('${t.prospectName} · ${lessonWhen(sheetContext, t.startsAt)}'),
                    onTap: () => pick(TrialChoice(t)),
                  ),
              ],
              if (hasLessonBlock) ...[
              const Divider(),
              Padding(
                padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing2, Spacing.spacing5, Spacing.spacing1),
                child: Text(
                  l10n.lessonTicketsHeader,
                  style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.primary),
                ),
              ),
              if (showReportNone)
                ListTile(
                  key: const ValueKey('ticket-report-none-owed'),
                  leading: Icon(lessonTicketIcon(LessonTicketKind.report)),
                  title: Text(l10n.ticketWriteReport),
                  subtitle: Text(l10n.reportNoneOwed),
                  onTap: () => pick(const NoReportOwedChoice()),
                ),
              for (final t in tickets)
                ListTile(
                  key: ValueKey('ticket-${t.kind.name}-${t.lessonId ?? t.learnerId}'),
                  leading: Icon(lessonTicketIcon(t.kind)),
                  title: Text(lessonTicketLabel(l10n, t.kind)),
                  subtitle: Text([
                    if (t.learnerName.isNotEmpty) t.learnerName,
                    if (t.startsAt != null) lessonWhen(sheetContext, t.startsAt!),
                  ].join(' · ')),
                  onTap: () => pick(TicketChoice(t)),
                ),
              if (otherUnreportedLessons > 0)
                ListTile(
                  key: const ValueKey('ticket-other-unreported'),
                  leading: const Icon(Icons.event_note_outlined),
                  title: Text(l10n.lessonsOtherUnreported(otherUnreportedLessons)),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => pick(const UnreportedLessonsChoice()),
                ),
              if (moreLessons.isNotEmpty)
                ListTile(
                  key: const ValueKey('ticket-more-lessons'),
                  leading: const Icon(Icons.more_time_outlined),
                  title: Text(l10n.lessonsOtherLessons(moreLessons.length)),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => pick(MoreLessonsChoice(moreLessons)),
                ),
              ],
            ],
          ),
        ),
      );
    },
  );
}

/// PD-36: the @ list above the text field -- the people (and, for a parent, the two roles)
/// the server would accept here. Someone not in the chat is marked "Asked to join".
class _MentionList extends StatelessWidget {
  const _MentionList({required this.options, required this.onPick});

  final MentionCandidates options;
  final void Function(String label, PickedMention picked) onPick;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    String roleLabel(String role) => role == 'admin' ? l10n.mentionRoleAdmin : l10n.mentionRoleSupervisor;
    String roleHint(String role) => role == 'admin' ? l10n.mentionRoleAdminHint : l10n.mentionRoleSupervisorHint;
    String? staffRole(String? role) => switch (role) {
          'super_admin' => l10n.roleSuperAdmin,
          'manager' => l10n.mentionStaffManager,
          'admin' => l10n.mentionStaffSupervisor,
          'coverage' => l10n.mentionStaffCoverage,
          _ => null,
        };
    final empty = options.people.isEmpty && options.roles.isEmpty;

    // A Material of its own, so the rows' ink is drawn on it rather than hidden under a fill.
    return Material(
      color: theme.colorScheme.surface,
      child: Container(
        constraints: const BoxConstraints(maxHeight: 220),
        decoration: BoxDecoration(
          border: Border(top: BorderSide(color: theme.colorScheme.outlineVariant)),
        ),
        child: Semantics(
          label: l10n.mentionListLabel,
          container: true,
          child: empty
              ? Padding(
                  padding: const EdgeInsets.all(Spacing.spacing4),
                  child: Text(l10n.mentionNoMatch, style: theme.textTheme.bodySmall),
                )
              : ListView(
                  shrinkWrap: true,
                  padding: EdgeInsets.zero,
                  children: [
                    for (final role in options.roles)
                      ListTile(
                        dense: true,
                        leading: const Icon(Icons.alternate_email),
                        title: Text('@${roleLabel(role)}'),
                        subtitle: Text(roleHint(role)),
                        onTap: () => onPick(roleLabel(role), PickedMention.role(roleLabel(role), role)),
                      ),
                    for (final p in options.people)
                      ListTile(
                        dense: true,
                        leading: const Icon(Icons.person_outline),
                        title: Text('@${p.displayName}'),
                        subtitle: staffRole(p.staffRole) == null ? null : Text(staffRole(p.staffRole)!),
                        trailing: p.isMember ? null : Text(l10n.mentionAskedToJoin, style: theme.textTheme.labelSmall),
                        onTap: () => onPick(p.displayName, PickedMention.person(p.displayName, p.actorId)),
                      ),
                  ],
                ),
        ),
      ),
    );
  }
}

/// Staff only: the note switch ("Message" / "Internal note") and, where the server offered `speakAs`, whose name the
/// message goes under. A note says in words that the family never sees it, so colour alone does not carry it.
class _WritingModes extends StatelessWidget {
  const _WritingModes({
    required this.canWriteNote,
    required this.speakAsName,
    required this.note,
    required this.asSupervisor,
    required this.onNote,
    required this.onAsSupervisor,
  });

  final bool canWriteNote;
  final String? speakAsName;
  final bool note;
  final bool asSupervisor;
  final ValueChanged<bool> onNote;
  final ValueChanged<bool> onAsSupervisor;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final speak = speakAsName;
    if (!canWriteNote && speak == null) return const SizedBox.shrink();
    return Material(
      color: note ? theme.colorScheme.tertiaryContainer : theme.colorScheme.surface,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3, vertical: Spacing.spacing1),
        child: Wrap(
          spacing: Spacing.spacing2,
          runSpacing: Spacing.spacing1,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            if (canWriteNote)
              SegmentedButton<bool>(
                key: const ValueKey('composer-note-switch'),
                showSelectedIcon: false,
                style: const ButtonStyle(visualDensity: VisualDensity.compact),
                segments: [
                  ButtonSegment(value: false, label: Text(l10n.composerModeMessage)),
                  ButtonSegment(
                    value: true,
                    icon: const Icon(Icons.lock_outline, size: 16),
                    label: Text(l10n.composerModeNote),
                  ),
                ],
                selected: {note},
                onSelectionChanged: (s) => onNote(s.first),
              ),
            if (note)
              Row(
                key: const ValueKey('composer-note-flag'),
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.lock_outline, size: 14, color: theme.colorScheme.onTertiaryContainer),
                  const SizedBox(width: Spacing.spacing1),
                  Flexible(
                    child: Text(
                      l10n.composerNoteStaffOnly,
                      style: theme.textTheme.labelMedium?.copyWith(color: theme.colorScheme.onTertiaryContainer),
                    ),
                  ),
                ],
              ),
            if (speak != null && !note)
              Semantics(
                label: l10n.composerSpeakAsLabel,
                container: true,
                child: SegmentedButton<bool>(
                  key: const ValueKey('composer-speak-as'),
                  showSelectedIcon: false,
                  style: const ButtonStyle(visualDensity: VisualDensity.compact),
                  segments: [
                    ButtonSegment(value: false, label: Text(l10n.composerSpeakAsSelf)),
                    ButtonSegment(value: true, label: Text(l10n.composerSpeakAsSupervisor(speak))),
                  ],
                  selected: {asSupervisor},
                  onSelectionChanged: (s) => onAsSupervisor(s.first),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Quick replies matching the "/..." typed in an empty box (staff only). Tap puts the reply's text in the box.
class _QuickReplyList extends StatelessWidget {
  const _QuickReplyList({required this.replies, required this.empty, required this.onPick});

  /// Null while they load.
  final List<QuickReply>? replies;

  /// Neither library holds any reply at all.
  final bool empty;
  final ValueChanged<QuickReply> onPick;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final rows = replies;
    return Material(
      key: const ValueKey('composer-quick-list'),
      color: theme.colorScheme.surface,
      child: Container(
        constraints: const BoxConstraints(maxHeight: 220),
        decoration: BoxDecoration(border: Border(top: BorderSide(color: theme.colorScheme.outlineVariant))),
        child: rows == null
            ? const Padding(padding: EdgeInsets.all(Spacing.spacing4), child: Text('…'))
            : rows.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(Spacing.spacing4),
                    child: Text(empty ? l10n.quickNone : l10n.quickNoMatch, style: theme.textTheme.bodySmall),
                  )
                : ListView(
                    shrinkWrap: true,
                    padding: EdgeInsets.zero,
                    children: [
                      for (final r in rows)
                        ListTile(
                          key: ValueKey('composer-quick-${r.id}'),
                          dense: true,
                          title: Text('/${r.shortcut}', maxLines: 1, overflow: TextOverflow.ellipsis),
                          subtitle: Text(r.body, maxLines: 2, overflow: TextOverflow.ellipsis),
                          trailing: Text(r.isTeam ? l10n.quickTeam : l10n.quickMine, style: theme.textTheme.labelSmall),
                          onTap: () => onPick(r),
                        ),
                    ],
                  ),
      ),
    );
  }
}
