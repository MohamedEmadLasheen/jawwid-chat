import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/data/repositories.dart';
import '../../../core/errors/app_error.dart';
import '../../../shared/models/message.dart';
import '../data/draft_store.dart';
import '../data/message_draft_repository.dart';
import '../data/pending_message_store.dart';
import '../domain/mentions.dart';

/// Where drafts are kept. In memory by default (tests, fixture builds); the
/// signed-in app keeps them in the phone's secure storage (bootstrap).
final draftStoreProvider = Provider<DraftStore>((ref) => InMemoryDraftStore());

/// Where UNSENT text messages are kept so they survive the app being killed. In memory by default; the signed-in app
/// keeps them in the phone's secure storage (bootstrap).
final pendingMessageStoreProvider = Provider<PendingMessageStore>((ref) => InMemoryPendingMessageStore());

/// PD-95: the server's copy of a draft arrived and the box should show it. [seq] changes every time, so the same
/// text announced twice still moves the box.
class DraftAdoption {
  const DraftAdoption(this.seq, this.draft);

  final int seq;
  final Draft draft;
}

/// The latest server text per chat that the message box must put in itself (the person had not typed since the
/// last save). A chat screen watches its own entry.
class DraftAdoptions extends Notifier<Map<String, DraftAdoption>> {
  var _seq = 0;

  @override
  Map<String, DraftAdoption> build() => const {};

  void announce(String conversationId, Draft draft) {
    state = {...state, conversationId: DraftAdoption(++_seq, draft)};
  }
}

final draftAdoptionProvider = NotifierProvider<DraftAdoptions, Map<String, DraftAdoption>>(DraftAdoptions.new);

/// PD-37 / PD-95: the unsent message of each conversation, for the person signed in.
///
/// WhatsApp's behaviour: leave a chat mid-sentence and the text is still there when you come back -- on this phone,
/// after closing the app, and on every other device of the same account -- and the Chats list says "مسودة:".
///
/// THE ORDER OF THINGS. Typing never waits for the network: a keystroke updates the copy in memory at once, the
/// copy on the device a moment later ([saveAfter]), and the server about a second after the last keystroke
/// ([syncAfter]). A save carries `baseRev` (the revision it started from); the server merges when that is not its
/// current one, and what it answers with is adopted into the box only if nothing was typed since that save began.
/// Offline, the device copy stays and is retried. An emptied box is a DELETE with the revision the person saw, so an
/// old empty copy can never wipe newer text (a stale delete is refused and the newer text comes back instead).
///
/// Belongs to one session: an account switch drops it from memory (SessionScoped), and sign-out deletes the copy on
/// the device (bootstrap's clearLocalData) -- none is left behind on a shared phone. The server keeps the draft.
class DraftsController extends AsyncNotifier<Map<String, Draft>> with SessionScoped<Map<String, Draft>> {
  /// How long after the last keystroke a draft is written to the device.
  static const saveAfter = Duration(milliseconds: 400);

  /// How long after the last keystroke a draft is sent to the server.
  static const syncAfter = Duration(seconds: 1);

  /// How long to wait before trying again after the network failed.
  static const retryAfter = Duration(seconds: 15);

  Timer? _save;
  Timer? _retry;
  String? _principal;
  ({Map<String, Draft> drafts, int generation})? _unsaved;

  /// Moves on at every change the person makes; a save that finds it moved knows they typed since.
  final _version = <String, int>{};
  final _syncTimers = <String, Timer>{};
  final _running = <String, Future<void>>{};

  /// Chats whose draft is being sent as a message: the box was emptied for the send, which is not a deletion.
  final _sending = <String>{};

  @override
  Map<String, Draft> get sessionEmptyValue => const {};

  MessageDraftRepository get _repo => ref.read(messageDraftRepositoryProvider);

  @override
  Future<Map<String, Draft>> build() async {
    bindToSession();
    final store = ref.read(draftStoreProvider);
    // Sign-out clears the store: the waiting save is cancelled and what this
    // holds is dropped at once, before the account switch reaches it. (The
    // store's generation also refuses any save already on its way.)
    final unsubscribe = store.onCleared(() {
      _cancelTimers();
      _unsaved = null;
      _version.clear();
      state = AsyncData(sessionEmptyValue);
    });
    ref.onDispose(() {
      unsubscribe();
      _cancelTimers();
    });
    final principal = ref.read(principalIdProvider);
    // A reload for the same account (a zone change) must not lose the last
    // keystrokes: what is still waiting to be saved is saved first. Another
    // account's are dropped -- sign-out deletes them anyway.
    _cancelTimers();
    final unsaved = _unsaved;
    _unsaved = null;
    if (unsaved != null && principal != null && principal == _principal) {
      await store.save(principal, unsaved.drafts, generation: unsaved.generation);
    }
    if (principal != _principal) _version.clear();
    _principal = principal;
    // No account (fixture builds, tests): drafts live in memory only.
    if (principal == null) return const {};
    final loaded = await store.load(principal);
    // A draft kept before the server held them (PD-37) has never been saved there: it is waiting to be.
    final mapped = {
      for (final e in loaded.entries) e.key: e.value.serverRev == 0 && !e.value.dirty ? e.value.copyWith(dirty: true) : e.value,
    };
    // After the load has landed: save whatever was left unsent (the connection dropped, the app was closed), and
    // read what the server holds (another device may have written since).
    unawaited(Future<void>.microtask(() {
      if (ref.mounted) unawaited(resume());
    }));
    return mapped;
  }

  void _cancelTimers() {
    _save?.cancel();
    _retry?.cancel();
    for (final t in _syncTimers.values) {
      t.cancel();
    }
    _syncTimers.clear();
  }

  bool get _ready {
    final current = state.value;
    return current != null && !state.isLoading && ref.read(principalIdProvider) == _principal;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Changes made by the person

  /// The draft of [conversationId] is now [draft] (its text, mentions and reply); a blank one removes it. The photo or
  /// recording the draft already carries stays: [setMedia] changes that.
  void set(String conversationId, Draft draft) {
    _change(conversationId, (prev) {
      final reply = draft.replyToMessageId ?? prev?.replyToMessageId;
      return (prev ?? const Draft('')).copyWith(
        text: draft.text,
        mentions: draft.mentions,
        replyToMessageId: reply,
        clearReply: reply == null,
        internal: draft.internal,
      );
    });
  }

  /// The message being replied to changed (null: the reply was cancelled).
  void setReply(String conversationId, String? messageId) {
    _change(conversationId, (prev) {
      if (prev == null || prev.isBlank) return prev;
      return prev.copyWith(replyToMessageId: messageId, clearReply: messageId == null);
    });
  }

  /// The photo or finished recording of the draft (null: it was removed or sent).
  void setMedia(String conversationId, DraftMedia? media) {
    _change(conversationId, (prev) {
      if (media == null) return prev?.copyWith(clearMedia: true);
      return (prev ?? const Draft('')).copyWith(media: media);
    });
  }

  /// Puts [text] in the draft and in the box (a photo's caption, kept as the draft's words).
  void replaceText(String conversationId, String text) {
    _change(conversationId, (prev) => (prev ?? const Draft('')).copyWith(text: text, mentions: const []));
    final now = state.value?[conversationId];
    if (now != null) ref.read(draftAdoptionProvider.notifier).announce(conversationId, now);
  }

  void _change(String conversationId, Draft? Function(Draft? prev) edit) {
    // Until the drafts have loaded -- or reloaded, for a new account -- a
    // keystroke must not write over the ones on the device.
    if (!_ready || _sending.contains(conversationId)) return;
    final current = state.value!;
    final prev = current[conversationId];
    final edited = edit(prev);
    if (edited == null) return;
    final next = Map.of(current);
    if (edited.isBlank) {
      // Nothing to keep. If the server holds one, the deletion waits (offline too) as a blank entry.
      if (prev == null) return;
      if (prev.serverRev == 0 || prev.draftId == null) {
        next.remove(conversationId);
      } else {
        if (prev.isBlank && prev.dirty) return;
        next[conversationId] = Draft('', serverRev: prev.serverRev, draftId: prev.draftId, dirty: true);
      }
    } else {
      if (prev != null && prev == edited) return;
      next[conversationId] = edited.copyWith(dirty: true);
    }
    _version[conversationId] = (_version[conversationId] ?? 0) + 1;
    state = AsyncData(next);
    _persist(next);
    _scheduleSync(conversationId);
  }

  void _persist(Map<String, Draft> drafts) {
    _save?.cancel();
    final principal = _principal;
    if (principal == null) return;
    final store = ref.read(draftStoreProvider);
    // The generation as of THIS keystroke: a sign-out in the next 400 ms wins.
    final pending = (drafts: drafts, generation: store.generation);
    _unsaved = pending;
    _save = Timer(saveAfter, () {
      _unsaved = null;
      unawaited(store.save(principal, pending.drafts, generation: pending.generation));
    });
  }

  // ------------------------------------------------------------------------------------------------------------
  // Talking to the server

  void _scheduleSync(String conversationId, {Duration delay = syncAfter}) {
    if (!_repo.isAvailable || _principal == null) return;
    _syncTimers[conversationId]?.cancel();
    _syncTimers[conversationId] = Timer(delay, () {
      _syncTimers.remove(conversationId);
      if (ref.mounted) unawaited(_sync(conversationId));
    });
  }

  void _retryLater() {
    _retry?.cancel();
    _retry = Timer(retryAfter, () {
      if (ref.mounted) unawaited(resume());
    });
  }

  /// Save [conversationId]'s draft now (leaving the chat, the tab hidden, the app paused). Completes when the server
  /// has it, or when it could not be reached (the device copy stays).
  Future<void> flush(String conversationId) async {
    _syncTimers.remove(conversationId)?.cancel();
    await _sync(conversationId);
  }

  /// The app is going to the background (or the tab was hidden): save every draft that is still waiting.
  Future<void> flushAll() async {
    if (!_ready || !_repo.isAvailable) return;
    await Future.wait([
      for (final e in state.value!.entries)
        if (e.value.dirty) flush(e.key),
    ]);
  }

  /// The app came back, the connection came back, or the account just loaded: save what is still unsent, and read
  /// what the server holds.
  Future<void> resume() async {
    if (!_ready || !_repo.isAvailable) return;
    final current = state.value!;
    await Future.wait([
      for (final e in current.entries)
        if (e.value.dirty) _sync(e.key),
    ]);
    if (!ref.mounted) return;
    await ref.read(serverDraftsProvider.notifier).refreshAll(reconcileMine: true);
  }

  Future<void> _sync(String conversationId) {
    if (!_ready || !_repo.isAvailable) return Future.value();
    return _running[conversationId] ??= _run(conversationId).whenComplete(() {
      _running.remove(conversationId);
    });
  }

  Future<void> _run(String conversationId) async {
    final principal = _principal;
    // Bounded: a person typing without a pause makes it go round again; it never spins on a failing server.
    for (var round = 0; round < 6; round++) {
      if (!ref.mounted || principal != _principal) return;
      final d = state.value?[conversationId];
      if (d == null || !d.dirty) return;
      final v = _version[conversationId] ?? 0;
      try {
        if (d.isBlank) {
          if (!await _pushDelete(conversationId, d, v)) return;
        } else {
          await _pushSave(conversationId, d, v);
        }
      } on Object catch (error) {
        // Offline, a busy server, a refusal: the copy on the device stays, and it is tried again.
        if (ref.mounted && !error.isDraftGone) _retryLater();
        return;
      }
      if (!ref.mounted || principal != _principal) return;
      if ((_version[conversationId] ?? 0) == v) return;
    }
  }

  Future<void> _pushSave(String conversationId, Draft d, int v) async {
    var media = d.media;
    if (media != null && media.id == null && media.objectKey == null) {
      media = await _upload(conversationId, media);
      if (!ref.mounted) return;
      // Remembered at once: a retry after a failed save must not push the bytes a second time.
      final uploaded = media;
      _patch(conversationId, (cur) => cur.media == d.media ? cur.copyWith(media: uploaded) : cur);
    }
    final request = DraftSaveRequest(
      text: d.text,
      attachments: [
        if (media != null)
          media.id != null
              ? {'id': media.id}
              : {
                  'kind': DraftAttachmentInfo.kindToWire(media.kind),
                  'objectKey': media.objectKey,
                  'mimeType': media.mimeType,
                  'byteSize': media.byteSize,
                  'originalName': ?media.fileName,
                  'durationMs': ?media.durationMs,
                },
      ],
      replyToMessageId: d.replyToMessageId,
      mentions: spansFor(d.text, d.mentions),
      baseRev: d.serverRev,
      internal: d.internal,
    );
    final result = await _repo.saveOwn(conversationId, request);
    if (!ref.mounted) return;
    _afterSave(conversationId, d, v, result);
  }

  Future<DraftMedia> _upload(String conversationId, DraftMedia media) async {
    final path = media.localPath;
    if (path == null) throw StateError('a draft attachment with nothing to upload');
    final messages = ref.read(messageRepositoryProvider);
    final UploadedAttachment uploaded;
    if (media.isVoice) {
      uploaded = await messages.uploadVoiceNote(
        conversationId: conversationId,
        note: PendingVoiceNote(
          filePath: path,
          mimeType: media.mimeType,
          byteSize: media.byteSize,
          duration: Duration(milliseconds: media.durationMs ?? 0),
        ),
      );
    } else {
      uploaded = await messages.uploadAttachment(
        conversationId: conversationId,
        attachment: PendingAttachment(
          filePath: path,
          kind: media.kind,
          mimeType: media.mimeType,
          byteSize: media.byteSize,
          fileName: media.fileName,
          duration: media.durationMs == null ? null : Duration(milliseconds: media.durationMs!),
        ),
      );
    }
    return media.copyWith(objectKey: uploaded.objectKey);
  }

  void _patch(String conversationId, Draft Function(Draft cur) edit) {
    final current = state.value;
    final cur = current?[conversationId];
    if (current == null || cur == null) return;
    final next = {...current, conversationId: edit(cur)};
    state = AsyncData(next);
    _persist(next);
  }

  void _afterSave(String conversationId, Draft sent, int v, DraftSaveResult result) {
    final current = state.value;
    if (current == null) return;
    final saved = result.draft;
    final cur = current[conversationId];
    final typedSince = (_version[conversationId] ?? 0) != v;
    if (typedSince) {
      if (cur == null || cur.isBlank) {
        // Emptied while the first save was on its way: the server now holds a draft this box no longer wants.
        final next = {...current, conversationId: Draft('', serverRev: saved.rev, draftId: saved.id, dirty: true)};
        state = AsyncData(next);
        _persist(next);
        return;
      }
      // Keep what was typed since. When the server merged, the typed text was written against the older copy: keep
      // the older revision as the base, so the next save is merged again and nothing the server added is written over.
      final next = {
        ...current,
        conversationId: cur.copyWith(
          serverRev: result.merged ? sent.serverRev : saved.rev,
          draftId: saved.id,
          media: _mediaFromServer(cur.media, saved),
          dirty: true,
        ),
      };
      state = AsyncData(next);
      _persist(next);
      return;
    }
    // Nothing typed since: this save is the whole draft. The text the server answered is what everyone now has.
    final adopted = _fromServer(saved);
    final next = {...current, conversationId: adopted};
    state = AsyncData(next);
    _persist(next);
    if (adopted.text != sent.text || adopted.internal != sent.internal) ref.read(draftAdoptionProvider.notifier).announce(conversationId, adopted);
  }

  /// The server's attachment for [local], so its id and link replace the path on this device.
  DraftMedia? _mediaFromServer(DraftMedia? local, ServerDraft saved) {
    if (local == null) return null;
    final fromServer = saved.media;
    if (fromServer == null) return local;
    // Only while it is the attachment this save carried (not one the person picked since).
    if (local.id != null && local.id != fromServer.id) return local;
    if (local.id == null && local.objectKey == null && local.localPath != null) return local;
    return DraftMedia.fromServer(fromServer);
  }

  Draft _fromServer(ServerDraft s) {
    final fromServer = s.media;
    return Draft(
      s.text,
      mentions: [
        for (final m in s.mentions)
          if (m.start >= 0 && m.length > 1 && m.start + m.length <= s.text.length)
            if (m.actorId != null)
              PickedMention.person(s.text.substring(m.start + 1, m.start + m.length), m.actorId!)
            else if (m.role != null)
              PickedMention.role(s.text.substring(m.start + 1, m.start + m.length), m.role!),
      ],
      replyToMessageId: s.replyToMessageId,
      media: fromServer == null ? null : DraftMedia.fromServer(fromServer),
      serverRev: s.rev,
      draftId: s.id,
      internal: s.visibility == 'internal',
    );
  }

  /// A blank entry: delete the server's copy. False when it must not go round again.
  Future<bool> _pushDelete(String conversationId, Draft d, int v) async {
    final id = d.draftId;
    if (id == null) {
      _drop(conversationId);
      return false;
    }
    try {
      await _repo.delete(id, rev: d.serverRev);
    } on Object catch (error) {
      if (error.isDraftStale) {
        // Somebody wrote more since this device last saw it: their text is NOT wiped by an old empty box.
        await _readMine(conversationId, force: true);
        return false;
      }
      if (!error.isDraftGone) rethrow;
    }
    if (!ref.mounted) return false;
    final cur = state.value?[conversationId];
    if (cur == null || (_version[conversationId] ?? 0) == v) {
      _drop(conversationId);
    } else if (!cur.isBlank) {
      // Typed again while the delete was on its way: it is a new draft for the server.
      _patch(conversationId, (c) => c.copyWith(serverRev: 0, clearDraftId: true, dirty: true));
    }
    return true;
  }

  void _drop(String conversationId) {
    final current = state.value;
    if (current == null || !current.containsKey(conversationId)) return;
    final next = Map.of(current)..remove(conversationId);
    state = AsyncData(next);
    _persist(next);
  }

  // ------------------------------------------------------------------------------------------------------------
  // Reading what the server holds

  /// Re-read this chat's drafts (the chat opened, the app came back, another device changed it).
  Future<void> refresh(String conversationId) async {
    if (!_ready || !_repo.isAvailable) return;
    await _readMine(conversationId);
  }

  Future<void> _readMine(String conversationId, {bool force = false}) async {
    final List<ServerDraft> found;
    try {
      found = await _repo.list(conversationId: conversationId);
    } on Object {
      return; // offline: what is on the device stays
    }
    if (!ref.mounted) return;
    ref.read(serverDraftsProvider.notifier).ingest(conversationId, found);
    reconcileMine(conversationId, found.where((d) => d.mine).firstOrNull, force: force);
  }

  /// [mine] is what the server holds as the signed-in person's own draft in the chat (null: none).
  void reconcileMine(String conversationId, ServerDraft? mine, {bool force = false}) {
    if (!_ready) return;
    final current = state.value!;
    final cur = current[conversationId];
    // Typing in progress, or a save still waiting: never overwritten. The save merges it with the server's.
    if (cur != null && cur.dirty && !force) {
      if (!_running.containsKey(conversationId) && !_syncTimers.containsKey(conversationId)) {
        _scheduleSync(conversationId, delay: Duration.zero);
      }
      return;
    }
    if (mine == null) {
      if (cur == null) return;
      // Sent or deleted from another device: it is gone here too.
      _drop(conversationId);
      ref.read(draftAdoptionProvider.notifier).announce(conversationId, const Draft(''));
      return;
    }
    if (cur != null && !force && cur.draftId == mine.id && mine.rev <= cur.serverRev) {
      // Nothing new. Fresh links for a photo or recording only.
      final media = _mediaFromServer(cur.media, mine);
      if (media != null && media.url != cur.media?.url && cur.media?.localPath == null) {
        state = AsyncData({...current, conversationId: cur.copyWith(media: media)});
      }
      return;
    }
    final adopted = _fromServer(mine);
    final next = {...current, conversationId: adopted};
    state = AsyncData(next);
    _persist(next);
    ref.read(draftAdoptionProvider.notifier).announce(conversationId, adopted);
  }

  /// `draft.changed` from the server, reaching this device. The device's own echo is ignored: only a revision newer
  /// than the one held, or someone else's draft, is worth a read.
  void onRemoteChange(String conversationId, {String? ownerId, int? rev, String? change}) {
    if (!_ready) return;
    final cur = state.value![conversationId];
    final mineEcho = ownerId != null && ownerId == _principal;
    if (mineEcho && change == 'saved' && rev != null && cur != null && rev <= cur.serverRev) return;
    unawaited(refresh(conversationId));
  }

  // ------------------------------------------------------------------------------------------------------------
  // Sending

  /// Send my draft of [conversationId] as a message, through the server (its photo or recording is already there),
  /// once. Throws what the server refused with; the draft stays then.
  Future<String?> sendNow(String conversationId) async {
    if (!_ready) throw StateError('drafts are not ready');
    // First, before anything is awaited: the box is emptied for the send, and that is not a deletion.
    _sending.add(conversationId);
    try {
      await flush(conversationId);
      final d = state.value?[conversationId];
      if (d == null || d.isBlank || d.draftId == null || d.dirty) {
        throw const AppError(AppErrorKind.network, code: AppError.connectFailed);
      }
      final id = await _repo.send(d.draftId!, rev: d.serverRev);
      _version[conversationId] = (_version[conversationId] ?? 0) + 1;
      _drop(conversationId);
      return id;
    } on Object catch (error) {
      // The draft stays; its words go back in the box.
      final kept = state.value?[conversationId];
      if (kept != null && ref.mounted) ref.read(draftAdoptionProvider.notifier).announce(conversationId, kept);
      if (error.isDraftStale || error.isDraftGone) unawaited(refresh(conversationId));
      rethrow;
    } finally {
      _sending.remove(conversationId);
    }
  }
}

final draftsProvider = AsyncNotifierProvider<DraftsController, Map<String, Draft>>(DraftsController.new);

/// PD-95: every draft I may see, per chat -- mine and (for staff) the colleagues' shared ones -- as the server
/// described them. Feeds the chat list ("مسودة:") and the strip above a message box. Read-only here: whose draft
/// is visible is the server's decision.
class ServerDraftsController extends AsyncNotifier<Map<String, List<ServerDraft>>>
    with SessionScoped<Map<String, List<ServerDraft>>> {
  @override
  Map<String, List<ServerDraft>> get sessionEmptyValue => const {};

  @override
  Future<Map<String, List<ServerDraft>>> build() async {
    bindToSession();
    final principal = ref.watch(principalIdProvider);
    final repo = ref.read(messageDraftRepositoryProvider);
    if (principal == null || !repo.isAvailable) return const {};
    try {
      return _group(await repo.list());
    } on Object {
      return const {};
    }
  }

  static Map<String, List<ServerDraft>> _group(List<ServerDraft> all) {
    final out = <String, List<ServerDraft>>{};
    for (final d in all) {
      (out[d.conversationId] ??= []).add(d);
    }
    for (final list in out.values) {
      list.sort((a, b) => (a.mine ? 0 : 1).compareTo(b.mine ? 0 : 1));
    }
    return out;
  }

  /// The whole list of chats again (the list loaded, the app came back). With [reconcileMine], my own drafts the
  /// device holds are brought in line too.
  Future<void> refreshAll({bool reconcileMine = false}) async {
    final repo = ref.read(messageDraftRepositoryProvider);
    if (!repo.isAvailable || ref.read(principalIdProvider) == null) return;
    final List<ServerDraft> all;
    try {
      all = await repo.list();
    } on Object {
      return;
    }
    if (!ref.mounted) return;
    final grouped = _group(all);
    state = AsyncData(grouped);
    if (!reconcileMine) return;
    final drafts = ref.read(draftsProvider.notifier);
    final held = ref.read(draftsProvider).value ?? const {};
    for (final conversationId in {...grouped.keys, ...held.keys}) {
      drafts.reconcileMine(conversationId, grouped[conversationId]?.where((d) => d.mine).firstOrNull);
    }
  }

  /// One chat's drafts, as just read.
  void ingest(String conversationId, List<ServerDraft> drafts) {
    final next = Map.of(state.value ?? const <String, List<ServerDraft>>{});
    if (drafts.isEmpty) {
      next.remove(conversationId);
    } else {
      next[conversationId] = _group(drafts)[conversationId] ?? const [];
    }
    state = AsyncData(next);
  }

  /// Another person's draft: send it as me, once. Throws what the server refused with.
  Future<void> sendColleague(ServerDraft draft) async {
    final repo = ref.read(messageDraftRepositoryProvider);
    try {
      await repo.send(draft.id, rev: draft.rev);
    } on Object catch (error) {
      if (error.isDraftStale || error.isDraftBusy || error.isDraftGone) await _reread(draft.conversationId);
      rethrow;
    }
    _forget(draft);
  }

  /// Remove a draft for everyone (after the person confirmed).
  Future<void> deleteColleague(ServerDraft draft) async {
    final repo = ref.read(messageDraftRepositoryProvider);
    try {
      await repo.delete(draft.id, rev: draft.rev);
    } on Object catch (error) {
      if (error.isDraftStale) {
        await _reread(draft.conversationId);
        rethrow;
      }
      if (!error.isDraftGone) rethrow;
    }
    _forget(draft);
  }

  /// Change another person's draft text; everyone then sees the new version. The server merges when it changed meanwhile.
  Future<ServerDraft> editColleague(ServerDraft draft, String text) async {
    final repo = ref.read(messageDraftRepositoryProvider);
    final result = await repo.saveItem(
      draft.id,
      DraftSaveRequest(
        text: text,
        attachments: [for (final a in draft.attachments) {'id': a.id}],
        replyToMessageId: draft.replyToMessageId,
        mentions: text == draft.text ? draft.mentions : const [],
        baseRev: draft.rev,
      ),
    );
    final current = state.value ?? const <String, List<ServerDraft>>{};
    final list = [
      for (final d in current[draft.conversationId] ?? const <ServerDraft>[]) d.id == draft.id ? result.draft : d,
    ];
    state = AsyncData({...current, draft.conversationId: list});
    return result.draft;
  }

  Future<void> _reread(String conversationId) async {
    try {
      ingest(conversationId, await ref.read(messageDraftRepositoryProvider).list(conversationId: conversationId));
    } on Object {
      // offline: the strip keeps what it had
    }
  }

  void _forget(ServerDraft draft) {
    final current = state.value ?? const <String, List<ServerDraft>>{};
    final list = [for (final d in current[draft.conversationId] ?? const <ServerDraft>[]) if (d.id != draft.id) d];
    final next = Map.of(current);
    if (list.isEmpty) {
      next.remove(draft.conversationId);
    } else {
      next[draft.conversationId] = list;
    }
    state = AsyncData(next);
  }
}

final serverDraftsProvider =
    AsyncNotifierProvider<ServerDraftsController, Map<String, List<ServerDraft>>>(ServerDraftsController.new);

/// What the chat list shows for a chat's draft: whose it is (null: mine), the first words, and what else it holds.
class DraftPreview {
  const DraftPreview({required this.text, this.ownerName, this.hasPhoto = false, this.hasRecording = false, this.writtenAt});

  final String text;

  /// Null: my own draft.
  final String? ownerName;
  final bool hasPhoto;
  final bool hasRecording;

  /// When the server last saw this draft written; null while only this device has it (a second or so). The chat list lifts
  /// a chat that holds a draft, the one written last on top.
  final DateTime? writtenAt;
}

/// The draft each chat row shows: mine first (the device copy answers at once), otherwise a colleague's.
/// Absent for a chat with none.
final draftPreviewsProvider = Provider<Map<String, DraftPreview>>((ref) {
  final mine = ref.watch(draftsProvider).value ?? const <String, Draft>{};
  final server = ref.watch(serverDraftsProvider).value ?? const <String, List<ServerDraft>>{};
  final out = <String, DraftPreview>{};
  for (final e in server.entries) {
    final own = e.value.where((d) => d.mine && !(d.text.trim().isEmpty && d.media == null)).firstOrNull;
    final theirs = e.value.where((d) => !d.mine).firstOrNull;
    if (own != null) {
      out[e.key] = DraftPreview(
        text: own.text,
        hasPhoto: own.media?.kind == MessageKind.image,
        hasRecording: own.media?.isVoice ?? false,
        writtenAt: own.updatedAt,
      );
    } else if (theirs != null) {
      out[e.key] = DraftPreview(
        text: theirs.text,
        ownerName: theirs.ownerName,
        hasPhoto: theirs.media?.kind == MessageKind.image,
        hasRecording: theirs.media?.isVoice ?? false,
        writtenAt: theirs.updatedAt,
      );
    }
  }
  for (final e in mine.entries) {
    if (e.value.isBlank) {
      // Emptied on this device, the deletion waiting: no draft of mine shows, whatever the server list still says.
      final theirs = server[e.key]?.where((d) => !d.mine).firstOrNull;
      if (theirs == null) {
        out.remove(e.key);
      } else {
        out[e.key] = DraftPreview(text: theirs.text, ownerName: theirs.ownerName, writtenAt: theirs.updatedAt);
      }
      continue;
    }
    out[e.key] = DraftPreview(
      text: e.value.text,
      hasPhoto: e.value.media?.kind == MessageKind.image,
      hasRecording: e.value.media?.isVoice ?? false,
      // The server's time when it has a copy; a draft only this device holds yet has none and sits under the timed ones.
      writtenAt: server[e.key]?.where((d) => d.mine).firstOrNull?.updatedAt,
    );
  }
  return out;
});
