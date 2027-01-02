/// Where the Academy tab and its read-only screens live. One place, so the manager tabs (Operations, Sales) and
/// the notification links open the same screens through the same constants.
abstract final class AcademyRoutes {
  /// The Academy tab itself (a shell tab of the role tab sets).
  static const academy = '/manage/academy';

  /// حصيلة المشرفات: the list of supervisors for one month (`?month=YYYY-MM`). Pushed with a Back.
  static const supervisorMonth = '/manage/supervisor-month';

  /// One supervisor's month (`/manage/supervisor-month/<staffId>?month=YYYY-MM`).
  static String supervisorMonthOf(String staffId, String month) =>
      '$supervisorMonth/${Uri.encodeComponent(staffId)}?month=$month';

  static String supervisorMonthAt(String month) => '$supervisorMonth?month=$month';

  /// The three read-only finance summaries (recording expenses and closing the month stay on the web).
  static const moneyIn = '/manage/money-in';
  static const moneyOut = '/manage/money-out';
  static const monthResult = '/manage/month-result';

  static String moneyInAt(String month) => '$moneyIn?month=$month';
  static String moneyOutAt(String month) => '$moneyOut?month=$month';
  static String monthResultAt(String month) => '$monthResult?month=$month';

  // TEMPORARY TARGETS. The native screens below belong to another agent's work; until they land, each constant
  // points at the Admin Web stand-in that already exists. Swap the value here (and nothing else) when the native
  // screen ships.

  /// TEMPORARY: the Admin Web organization page (people and departments).
  static const people = '/manage/people';

  /// TEMPORARY: the Admin Web new-teachers (applicants) page stands in for the native screen.
  static const newTeachers = '/manage/applicants';

  /// TEMPORARY: the Admin Web hiring page stands in for the native new-staff screen.
  static const newStaff = '/manage/hiring';
}
