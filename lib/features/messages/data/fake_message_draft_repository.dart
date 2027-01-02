import '../../../core/errors/app_error.dart';
import 'message_draft_repository.dart';

/// PD-95: the drafts API in memory, for tests and the fixture build. It keeps the server's rules that the client
/// depends on: one draft per person per chat, `rev` moves on every change, a save from an older `rev` MERGES
/// (never overwrites), a stale delete is refused, and a send happens once.
///
/// Who sees what is the real server's job and is tested there; here [viewerId] sees every draft in [_rows].
class FakeMessageDraftRepository implements MessageDraftRepository {
  FakeMessageDraftRepository({this.viewerId = 'me', this.viewerName = 'Me'});

  final String viewerId;
  final String viewerName;

  final _rows = <String, ServerDraft>{};
  var _next = 1;

  /// True: every call fails as if the network were down.
  bool offline = false;

  /// Every call made, in order, for a test to read: `list`, `saveOwn`, `saveItem`, `delete`, `send`.
  final calls = <String>[];

  /// Messages "sent" from a draft: `(draftId, rev)`.
  final sent = <(String, int?)>[];

  /// What a send answers with; a test can set an error to throw instead.
  Object? sendFailure;

  @override
  bool get isAvailable => true;

  void _guard(String call) {
    calls.add(call);
    if (offline) throw const AppError(AppErrorKind.network, code: AppError.connectFailed);
  }

  Iterable<ServerDraft> get all => _rows.values;

  /// A draft that someone else wrote (a colleague), as the server would hand it to this viewer.
  ServerDraft seed(
    String conversationId, {
    String ownerId = 'colleague',
    String ownerName = 'Colleague',
    String text = '',
    List<DraftAttachmentInfo> attachments = const [],
    String? replyToMessageId,
  }) {
    final draft = ServerDraft(
      id: 'd${_next++}',
      conversationId: conversationId,
      ownerId: ownerId,
      ownerName: ownerName,
      mine: ownerId == viewerId,
      rev: 1,
      text: text,
      attachments: attachments,
      replyToMessageId: replyToMessageId,
      updatedAt: DateTime.utc(2026, 1, 1),
    );
    _rows[draft.id] = draft;
    return draft;
  }

  /// Another device of mine, or a colleague, changes a draft behind the client's back.
  ServerDraft change(String id, {String? text, List<DraftAttachmentInfo>? attachments}) {
    final old = _rows[id]!;
    final next = _copy(old, rev: old.rev + 1, text: text ?? old.text, attachments: attachments ?? old.attachments);
    _rows[id] = next;
    return next;
  }

  void remove(String id) => _rows.remove(id);

  ServerDraft _copy(ServerDraft d, {int? rev, String? text, List<DraftAttachmentInfo>? attachments, String? replyTo, String? visibility}) => ServerDraft(
        id: d.id,
        conversationId: d.conversationId,
        ownerId: d.ownerId,
        ownerName: d.ownerName,
        mine: d.mine,
        rev: rev ?? d.rev,
        text: text ?? d.text,
        attachments: attachments ?? d.attachments,
        replyToMessageId: replyTo ?? d.replyToMessageId,
        visibility: visibility ?? d.visibility,
        mentions: d.mentions,
        updatedAt: d.updatedAt,
      );

  @override
  Future<List<ServerDraft>> list({String? conversationId}) async {
    _guard('list');
    return [
      for (final d in _rows.values)
        if (conversationId == null || d.conversationId == conversationId) d,
    ];
  }

  List<DraftAttachmentInfo> _attachments(DraftSaveRequest r, List<DraftAttachmentInfo> stored) {
    final out = <DraftAttachmentInfo>[];
    for (final a in r.attachments) {
      final id = a['id'];
      if (id is String) {
        out.addAll(stored.where((s) => s.id == id));
      } else {
        out.add(DraftAttachmentInfo(
          id: 'a${_next++}',
          kind: DraftAttachmentInfo.kindFromWire(a['kind']),
          mimeType: a['mimeType'] as String?,
          byteSize: (a['byteSize'] as num?)?.toInt(),
          durationMs: (a['durationMs'] as num?)?.toInt(),
          url: 'https://media.test/${a['objectKey']}',
        ));
      }
    }
    return out;
  }

  DraftSaveResult _save(ServerDraft? existing, String conversationId, DraftSaveRequest r, {required bool mine}) {
    if (existing == null) {
      final draft = ServerDraft(
        id: 'd${_next++}',
        conversationId: conversationId,
        ownerId: viewerId,
        ownerName: viewerName,
        mine: mine,
        rev: 1,
        text: r.text,
        attachments: _attachments(r, const []),
        replyToMessageId: r.replyToMessageId,
        visibility: r.internal ? 'internal' : 'customer',
        updatedAt: DateTime.utc(2026, 1, 1),
      );
      _rows[draft.id] = draft;
      return DraftSaveResult(draft, merged: false);
    }
    final stale = r.baseRev != existing.rev;
    // Same rule as the server: an edit from an older copy is merged with the newer text, never written over it.
    final text = !stale || existing.text == r.text || existing.text.isEmpty
        ? r.text
        : r.text.isEmpty
            ? existing.text
            : r.text.contains(existing.text)
                ? r.text
                : '${existing.text}\n${r.text}';
    final next = _copy(existing,
        rev: existing.rev + 1,
        text: text,
        attachments: stale && r.attachments.isEmpty ? existing.attachments : _attachments(r, existing.attachments),
        replyTo: r.replyToMessageId,
        // As the server: a stale copy keeps the row's visibility, a fresh one takes what it sent.
        visibility: stale ? existing.visibility : (r.internal ? 'internal' : 'customer'));
    _rows[existing.id] = next;
    return DraftSaveResult(next, merged: stale && text != r.text);
  }

  @override
  Future<DraftSaveResult> saveOwn(String conversationId, DraftSaveRequest request) async {
    _guard('saveOwn');
    final existing = _rows.values.where((d) => d.conversationId == conversationId && d.ownerId == viewerId).firstOrNull;
    return _save(existing, conversationId, request, mine: true);
  }

  @override
  Future<DraftSaveResult> saveItem(String draftId, DraftSaveRequest request) async {
    _guard('saveItem');
    final existing = _rows[draftId];
    if (existing == null) throw const AppError(AppErrorKind.notFound, code: 'COMM.DRAFT_NOT_FOUND');
    return _save(existing, existing.conversationId, request, mine: existing.mine);
  }

  @override
  Future<void> delete(String draftId, {required int rev}) async {
    _guard('delete');
    final existing = _rows[draftId];
    if (existing == null) return;
    if (existing.rev != rev) throw const AppError(AppErrorKind.unknown, code: 'COMM.DRAFT_STALE');
    _rows.remove(draftId);
  }

  @override
  Future<String?> send(String draftId, {int? rev}) async {
    _guard('send');
    final existing = _rows[draftId];
    if (existing == null) throw const AppError(AppErrorKind.notFound, code: 'COMM.DRAFT_NOT_FOUND');
    if (rev != null && existing.rev != rev) throw const AppError(AppErrorKind.unknown, code: 'COMM.DRAFT_STALE');
    final failure = sendFailure;
    if (failure != null) throw failure;
    _rows.remove(draftId);
    sent.add((draftId, rev));
    return 'm-$draftId';
  }
}
