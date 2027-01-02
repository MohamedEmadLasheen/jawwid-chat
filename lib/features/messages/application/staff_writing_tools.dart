import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../shared/models/user_role.dart';
import '../../management/application/role_tabs_flag.dart';

/// Whether the composer and the settings offer the staff writing tools: internal note, speak as, quick replies,
/// the emoji panel on phones and "hide my last seen". Only a staff account (never a parent or a teacher) and, until
/// the role tabs ship, only behind [kRoleTabs]. It is the build's decision to OFFER; the server still decides every
/// write, and `speakAs` alone decides whether the supervisor's name is offered.
final staffWritingToolsProvider = Provider<bool>(
  (ref) => kRoleTabs && ref.watch(currentRoleProvider) == UserRole.sales,
);
