import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../l10n/app_localizations.dart';
import 'students_list.dart';

/// The students list as a page of its own (route `/students`), for a management account. The supervisor tab and the
/// manager screens embed [MgmtStudentsList] directly.
class MgmtStudentsListScreen extends StatelessWidget {
  const MgmtStudentsListScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.smStudentsTitle)),
      body: MgmtStudentsList(onOpen: (s) => context.push(Routes.studentProfile(s.id), extra: s.name)),
    );
  }
}
