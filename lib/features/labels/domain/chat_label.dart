/// The eight label colours the server knows ('1'..'8'), the same as the web's `LABEL_COLORS`.
const labelColorKeys = <String>['1', '2', '3', '4', '5', '6', '7', '8'];

/// The longest a label's name may be (the web's `maxLength`, and the server's).
const labelNameMaxLength = 40;

/// A staff member's label (`GET /me/labels`). Shared as the SERVER shares them: the supervisor's own, and her backup's
/// or manager's or the super admin's view of them. [ownerId] is the supervisor the label belongs to (null from an older
/// server: then it is the viewer's own). [canEdit] is the server's answer for this viewer.
class ChatLabel {
  const ChatLabel({
    required this.id,
    required this.name,
    required this.color,
    this.ownerId,
    this.canEdit = true,
    this.conversationCount = 0,
  });

  final String id;
  final String name;
  final String color;
  final String? ownerId;
  final bool canEdit;
  final int conversationCount;

  ChatLabel copyWith({String? name, String? color}) => ChatLabel(
    id: id,
    name: name ?? this.name,
    color: color ?? this.color,
    ownerId: ownerId,
    canEdit: canEdit,
    conversationCount: conversationCount,
  );

  static ChatLabel? fromWire(Object? raw) {
    if (raw is! Map || raw['id'] is! String || raw['name'] is! String)
      return null;
    final name = (raw['name'] as String).trim();
    if (name.isEmpty) return null;
    final color = raw['color']?.toString() ?? '1';
    return ChatLabel(
      id: raw['id'] as String,
      name: name,
      color: labelColorKeys.contains(color) ? color : '1',
      ownerId: raw['ownerId'] is String ? raw['ownerId'] as String : null,
      canEdit: raw['canEdit'] != false,
      conversationCount: (raw['conversationCount'] as num?)?.toInt() ?? 0,
    );
  }
}
