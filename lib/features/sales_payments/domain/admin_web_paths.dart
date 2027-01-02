/// The one place that names the Admin Web's instalments page. The administration paths are confined to this feature
/// (PD-20, `test/security/student_profile_privacy_guard_test.dart`); the management home opens this PAGE (a web page, not
/// an API call) from its "overdue instalments" number, as the web's own dashboard does, until a native screen exists.
const instalmentsAdminWebPage = '/instalments';
