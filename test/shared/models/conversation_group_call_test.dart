import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';

// PD-69: one check on the conversation kind decides the call label, so a family group is never labelled one-to-one.
void main() {
  group('ConversationKind.isGroupCall', () {
    test('every group the server sends is a group call, however the wire names it', () {
      for (final type in const [
        'student_group',
        'class_group',
        'family_group',
        'trial_group',
        'department_room',
      ]) {
        expect(
          WireMappers.conversationKind(type).isGroupCall,
          isTrue,
          reason: '$type is a group',
        );
      }
    });

    test('a private chat and the support thread are not', () {
      expect(WireMappers.conversationKind('official').isGroupCall, isFalse);
      expect(ConversationKind.adminDirect.isGroupCall, isFalse);
      expect(ConversationKind.teacherParentDirect.isGroupCall, isFalse);
      expect(ConversationKind.unknownDirect.isGroupCall, isFalse);
    });
  });
}
