import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../../shared/models/work_task.dart';
import '../../../shared/utils/app_clock.dart';
import '../../billing/domain/money_format.dart';
import '../../lessons/presentation/lesson_ticket_sheet.dart';

/// What a task says, as the web's `titleOf` does: a person's words for a manual task, ours for a system task, filled from
/// the parameters the server sent. A source type this build has no words for shows the server's title, or a plain line
/// that says it is a task from the academy.
String managedTaskTitle(BuildContext context, WorkTask t) {
  final source = t.sourceType;
  if (source == null) return t.title;
  final l10n = L10n.of(context);
  final locale = Localizations.localeOf(context).toLanguageTag();
  String str(Object? v) => v == null ? '' : '$v';
  String day(Object? v) {
    final s = v is String && RegExp(r'^\d{4}-\d{2}-\d{2}').hasMatch(v)
        ? DateTime.tryParse('${v.substring(0, 10)}T12:00:00')
        : null;
    return s == null
        ? ''
        : MaterialLocalizations.of(context).formatMediumDate(s);
  }

  String when() {
    final at = AppClock.parse(t.titleParams['startsAt']);
    return at == null ? '' : lessonWhen(context, at);
  }

  String amount() {
    final minor = t.titleParams['amountMinor'];
    final currency = t.titleParams['currency'];
    if (minor is! num ||
        currency is! String ||
        !RegExp(r'^[A-Z]{3}$').hasMatch(currency))
      return '';
    return formatMoney(minor.toInt(), currency, locale);
  }

  String p(String name) => switch (name) {
    'learner' => str(t.titleParams['learnerName']),
    'teacher' => str(t.titleParams['teacherName']),
    'family' => str(t.titleParams['familyName']),
    'title' => str(t.titleParams['caseTitle']),
    'label' => str(t.titleParams['label']),
    'balance' => str(t.titleParams['balance']),
    'count' => str(t.titleParams['count']),
    'group' => str(t.titleParams['groupTitle']),
    'prospect' => str(t.titleParams['prospectName']),
    'name' => str(t.titleParams['printedName']),
    'when' => when(),
    'first' => day(t.titleParams['firstDay']),
    'last' => day(t.titleParams['lastDay']),
    'amount' => amount(),
    _ => '',
  };
  return _template(l10n, source, p) ??
      (t.title.isNotEmpty ? t.title : l10n.taskTitleFromAcademy);
}

String? _template(L10n l10n, String sourceType, String Function(String) p) =>
    switch (sourceType) {
      'lesson_report' => l10n.mgTaskTplLessonReport(p('learner'), p('when')),
      'report_correction' => l10n.mgTaskTplReportCorrection(
        p('learner'),
        p('when'),
      ),
      'lesson_ruling' => l10n.mgTaskTplLessonRuling(p('learner'), p('when')),
      'leave_decision' => l10n.mgTaskTplLeaveDecision(
        p('teacher'),
        p('first'),
        p('last'),
      ),
      'violation_decision' => l10n.mgTaskTplViolationDecision(p('teacher')),
      'case' => l10n.mgTaskTplCase(p('title')),
      'instalment' => l10n.mgTaskTplInstalment(
        p('family'),
        p('label'),
        p('amount'),
      ),
      'package_low' => l10n.mgTaskTplPackageLow(p('learner'), p('balance')),
      'renewal_request' => l10n.mgTaskTplRenewalRequest(p('learner')),
      'receipt_review' => l10n.mgTaskTplReceiptReview(p('family'), p('amount')),
      'checkout_failed' => l10n.mgTaskTplCheckoutFailed(
        p('family'),
        p('label'),
        p('amount'),
      ),
      'family_unsupervised' => l10n.mgTaskTplFamilyUnsupervised(
        p('family'),
        p('count'),
      ),
      'teacher_setup' => l10n.mgTaskTplTeacherSetup(p('teacher'), p('count')),
      'new_student_assign' => l10n.mgTaskTplNewStudentAssign(
        p('prospect'),
        p('when'),
      ),
      'new_student_group' => l10n.mgTaskTplNewStudentGroup(p('family')),
      'teacher_unsupervised' => l10n.mgTaskTplTeacherUnsupervised(p('teacher')),
      'trial_attendance' => l10n.mgTaskTplTrialAttendance(
        p('prospect'),
        p('when'),
      ),
      'trial_outcome' => l10n.mgTaskTplTrialOutcome(p('prospect'), p('when')),
      'certificate_accept' => l10n.mgTaskTplCertificateAccept(p('name')),
      'certificate_design' => l10n.mgTaskTplCertificateDesign(p('name')),
      'certificate_resubmit' => l10n.mgTaskTplCertificateResubmit(p('name')),
      'certificate_review' => l10n.mgTaskTplCertificateReview(p('name')),
      'certificate_send' => l10n.mgTaskTplCertificateSend(p('name')),
      'complaint' => l10n.mgTaskTplComplaint(p('teacher')),
      'feedback' => l10n.mgTaskTplFeedback(p('teacher'), p('learner')),
      'schedule_change' => l10n.mgTaskTplScheduleChange(p('learner')),
      'makeup_owed' => l10n.mgTaskTplMakeupOwed(p('learner'), p('when')),
      'family_without_account' => l10n.mgTaskTplFamilyWithoutAccount(
        p('family'),
        p('count'),
      ),
      'teacher_account_deleted' => l10n.mgTaskTplTeacherAccountDeleted,
      'teacher_deletion_request' => l10n.mgTaskTplTeacherDeletionRequest(
        p('teacher'),
      ),
      'learner_needs_teacher' => l10n.mgTaskTplLearnerNeedsTeacher(
        p('learner'),
        p('count'),
      ),
      'erased_teacher_payroll' => l10n.mgTaskTplErasedTeacherPayroll,
      'group_admin_absent' => l10n.mgTaskTplGroupAdminAbsent(p('group')),
      'contact_shield_hold' => l10n.mgTaskTplContactShieldHold,
      _ => null,
    };
