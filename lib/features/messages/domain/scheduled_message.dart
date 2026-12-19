/// PD-81: one message its author holds for later ("Send later"). A draft the server keeps; it becomes a
/// message only when the server sends it at its time, through the ordinary send path.
enum ScheduledMessageStatus {
  pending,
  sending,
  sent,

  /// Sent, but the contact shield holds it for review: never shown to its author as "sent".
  held,
  cancelled,
  failed;

  static ScheduledMessageStatus parse(Object? raw) => switch (raw) {
        'sending' => ScheduledMessageStatus.sending,
        'sent' => ScheduledMessageStatus.sent,
        'held' => ScheduledMessageStatus.held,
        'cancelled' => ScheduledMessageStatus.cancelled,
        'failed' => ScheduledMessageStatus.failed,
        _ => ScheduledMessageStatus.pending,
      };
}

class ScheduledMessage {
  const ScheduledMessage({
    required this.id,
    required this.conversationId,
    required this.body,
    required this.attachmentCount,
    required this.sendAt,
    required this.dueAt,
    required this.respectQuietHours,
    required this.status,
    this.failureCode,
  });

  final String id;
  final String conversationId;
  final String? body;
  final int attachmentCount;

  /// The time the author chose, an instant (UTC).
  final DateTime sendAt;

  /// When the server sends it: after [sendAt] only if quiet hours were respected.
  final DateTime dueAt;
  final bool respectQuietHours;
  final ScheduledMessageStatus status;
  final String? failureCode;

  bool get isWaiting => status == ScheduledMessageStatus.pending;
  bool get isFailed => status == ScheduledMessageStatus.failed;
  bool get waitsForQuietHours => respectQuietHours && dueAt.isAfter(sendAt);

  static ScheduledMessage? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    final conversationId = raw['conversationId'];
    final sendAt = DateTime.tryParse('${raw['sendAt']}');
    final dueAt = DateTime.tryParse('${raw['dueAt']}');
    if (id is! String || conversationId is! String || sendAt == null || dueAt == null) return null;
    return ScheduledMessage(
      id: id,
      conversationId: conversationId,
      body: raw['body'] as String?,
      attachmentCount: raw['attachments'] is List ? (raw['attachments'] as List).length : 0,
      sendAt: sendAt.toUtc(),
      dueAt: dueAt.toUtc(),
      respectQuietHours: raw['respectQuietHours'] == true,
      status: ScheduledMessageStatus.parse(raw['status']),
      failureCode: raw['failureCode'] as String?,
    );
  }
}
