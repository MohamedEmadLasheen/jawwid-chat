import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';

/// One quick reply: a shortcut and the text it puts in the message box. [isTeam] is the shared library any staff
/// member may edit; otherwise it is the viewer's own.
class QuickReply {
  const QuickReply({required this.id, required this.shortcut, required this.body, required this.isTeam});

  final String id;
  final String shortcut;
  final String body;
  final bool isTeam;

  static QuickReply? tryParse(Object? raw) {
    if (raw is! Map || raw['id'] is! String || raw['shortcut'] is! String || raw['body'] is! String) return null;
    return QuickReply(
      id: raw['id'] as String,
      shortcut: raw['shortcut'] as String,
      body: raw['body'] as String,
      isTeam: raw['scope'] == 'team',
    );
  }
}

/// Both libraries: the team's (shared) and the viewer's own.
class QuickReplies {
  const QuickReplies({this.team = const [], this.mine = const []});

  final List<QuickReply> team;
  final List<QuickReply> mine;

  /// Both as one list, the viewer's own first: what typing "/" suggests.
  List<QuickReply> get all => [...mine, ...team];

  /// Replies whose shortcut starts with [typed] (what follows the "/"), the viewer's own before the team's; at most 8.
  List<QuickReply> matching(String typed) {
    final needle = typed.toLowerCase();
    return all.where((r) => r.shortcut.toLowerCase().startsWith(needle)).take(8).toList();
  }
}

/// Quick replies (Admin Web's QuickRepliesDialog): staff only; the server refuses everyone else on every route.
/// Insert puts the text in the message box, nothing is sent.
abstract interface class QuickReplyRepository {
  bool get isAvailable;

  Future<QuickReplies> load();

  /// [team] true puts it in the shared library, false in the viewer's own.
  Future<QuickReply> create({required String shortcut, required String body, required bool team});

  Future<QuickReply> update(String id, {required String shortcut, required String body});

  Future<void> delete(String id);
}

class NoQuickReplyRepository implements QuickReplyRepository {
  const NoQuickReplyRepository();

  @override
  bool get isAvailable => false;
  @override
  Future<QuickReplies> load() async => const QuickReplies();
  @override
  Future<QuickReply> create({required String shortcut, required String body, required bool team}) =>
      throw UnimplementedError('quick replies are not available in this build');
  @override
  Future<QuickReply> update(String id, {required String shortcut, required String body}) =>
      throw UnimplementedError('quick replies are not available in this build');
  @override
  Future<void> delete(String id) async {}
}

/// A harmless default: a build without the routes offers no quick replies. Overridden at startup.
final quickReplyRepositoryProvider = Provider<QuickReplyRepository>((ref) => const NoQuickReplyRepository());

/// Both libraries; invalidated after every change.
final quickRepliesProvider = FutureProvider.autoDispose<QuickReplies>(
  (ref) => ref.watch(quickReplyRepositoryProvider).load(),
);

class HttpQuickReplyRepository implements QuickReplyRepository {
  HttpQuickReplyRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  bool get isAvailable => true;

  @override
  Future<QuickReplies> load() async {
    final response = await _client.get<Map<String, Object?>>('/quick-replies');
    List<QuickReply> rows(Object? raw) => [
          for (final r in (raw as List?) ?? const []) ?QuickReply.tryParse(r),
        ];
    final data = response.data ?? const {};
    return QuickReplies(team: rows(data['team']), mine: rows(data['mine']));
  }

  QuickReply _one(Object? data) {
    final parsed = QuickReply.tryParse(data);
    if (parsed == null) throw StateError('the quick reply response was not readable');
    return parsed;
  }

  @override
  Future<QuickReply> create({required String shortcut, required String body, required bool team}) async {
    final response = await _client.post<Map<String, Object?>>(
      '/quick-replies',
      data: {'shortcut': shortcut.trim(), 'body': body.trim(), 'scope': team ? 'team' : 'mine'},
    );
    return _one(response.data);
  }

  @override
  Future<QuickReply> update(String id, {required String shortcut, required String body}) async {
    final response = await _client.patch<Map<String, Object?>>(
      '/quick-replies/${Uri.encodeComponent(id)}',
      data: {'shortcut': shortcut.trim(), 'body': body.trim()},
    );
    return _one(response.data);
  }

  @override
  Future<void> delete(String id) async {
    await _client.delete<Object?>('/quick-replies/${Uri.encodeComponent(id)}');
  }
}
