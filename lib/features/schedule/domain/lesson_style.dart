/// What a lesson block says about itself. Mirrors `copy.ts` (`notTaught`, `statusOf`) and `Timeline.tsx`.
library;

import 'calendar_models.dart';

/// A lesson nobody teaches -- cancelled, excused, the teacher absent -- is `active` to `calendar_status`, so its block
/// would read "Active" like a booked one. For these the block says its outcome. Their time still counts as booked.
const _notTaught = <String>{'admin_cancelled', 'student_apology', 'teacher_apology', 'teacher_no_show'};

/// Outcomes whose time is not delivered, on top of [_notTaught].
const _notDelivered = <String>{'rescheduled', 'suspended'};

bool notTaught(CalendarLesson l) => !l.anonymous && l.outcome != null && _notTaught.contains(l.outcome);

/// Whether the lesson's time is not given: nobody teaches it, or it moved or stopped.
bool undelivered(CalendarLesson l) => notTaught(l) || (!l.anonymous && l.outcome != null && _notDelivered.contains(l.outcome));

/// A lesson that takes the teacher's time: not moved away, not paused, not called off.
bool isLive(CalendarLesson l) => l.status != CalendarStatus.moved && l.status != CalendarStatus.paused && !notTaught(l);

/// The supervisor colours: a key the server stores, drawn here.
const paletteKeys = <String>['sky', 'green', 'purple', 'teal', 'amber', 'indigo', 'olive', 'slate'];

bool isPaletteKey(String? k) => k != null && paletteKeys.contains(k);
