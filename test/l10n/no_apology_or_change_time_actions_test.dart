import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// Owner, 2026-12-12: the student and the teacher accounts have no apology and no "change lesson time". The apology is
/// raised by the supervisor only, from Admin Web. So the words of those actions are not in the app, in either language.
void main() {
  const removed = [
    // The student's and the teacher's apology, and the late apology.
    'ticketApology', 'ticketTeacherApology', 'ticketLateApology', 'ticketLateApologyHint', 'ticketTeacherApologyHint',
    'ticketCategoryLabel', 'ticketCategoryStaffLabel', 'ticketFamilyDetails', 'ticketFamilyNoteOptional',
    // The apology request and its warnings.
    'apologyRequestSentTitle', 'apologyRequestSentBody', 'apologyRequestHint', 'apologyRequestDone', 'apologyRequestWarning',
    'apologyOutlookPosition', 'apologyOutlookLast', 'apologyOutlookWillCount',
    // "Change lesson time", moving one lesson and asking for new weekly times.
    'ticketChangeLessonTime', 'changeTimeOnce', 'changeTimeOnceHint', 'changeTimeWeekly', 'changeTimeWeeklyHint',
    'changeTimePickLesson', 'changeTimeNoLessons', 'changeTimeCurrent', 'changeTimeConfirm', 'changeTimeMovesLeft',
    'changeTimeTaken', 'moveRefusedAlreadyMoved', 'moveRefusedMonthlyLimit', 'moveRefusedNotMovable', 'moveRefusedStarted',
    'moveRefusedTooLate', 'scheduleChangeHint', 'scheduleChangeSend', 'weeklyAdd', 'weeklyChange', 'weeklyCurrentTitle',
    'weeklyFrom', 'weeklyPickAdded', 'weeklyPickReplacement', 'weeklyRemove', 'weeklySummaryAdded', 'weeklySummaryFrom',
    'weeklySummaryRemoved', 'weeklySummarySkipped', 'weeklySummaryUnchanged', 'weeklyUndo', 'weeklyWillStop',
  ];
  // What the owner read on the buttons, in each language. (A card in an old chat may still carry the word "apology" as a
  // title: a history line, not an action.)
  const words = {
    'en': ['Apologise for the lesson', "I can't teach this lesson", 'Late apology (emergency)', 'Change lesson time'],
    'ar': ['اعتذار متأخر (ظرف طارئ)', 'تغيير موعد الحصة'],
  };

  for (final lang in ['en', 'ar']) {
    test('the $lang strings of the apology and "change lesson time" actions are gone', () {
      final arb = jsonDecode(File('lib/l10n/app_$lang.arb').readAsStringSync()) as Map<String, dynamic>;
      for (final key in removed) {
        expect(arb.containsKey(key), isFalse, reason: key);
        expect(arb.containsKey('@$key'), isFalse, reason: '@$key');
      }
      final values = arb.entries.where((e) => !e.key.startsWith('@')).map((e) => e.value.toString()).toSet();
      for (final w in words[lang]!) {
        expect(values.contains(w), isFalse, reason: w);
      }
    });
  }
}
