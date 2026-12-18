import 'package:timezone/timezone.dart' as tz;

import 'app_clock.dart';

/// PD-79: "send later" is picked and shown in CAIRO time, whatever the phone's own zone is, so two
/// staff members in two countries read the same clock. The server stores the instant in UTC.
abstract final class CairoTime {
  static const zoneName = 'Africa/Cairo';

  static tz.Location get _zone {
    AppClock.ensureInitialized();
    return tz.getLocation(zoneName);
  }

  /// A wall-clock time read in Cairo, as the instant it names (UTC).
  static DateTime wallClockToUtc(int year, int month, int day, int hour, int minute) =>
      tz.TZDateTime(_zone, year, month, day, hour, minute).toUtc();

  /// [instant] as Cairo's wall clock: its `year`/`day`/`hour`/`minute` are what a clock in Cairo reads.
  static DateTime view(DateTime instant) => tz.TZDateTime.from(instant, _zone);

  static DateTime now() => view(DateTime.now());
}
