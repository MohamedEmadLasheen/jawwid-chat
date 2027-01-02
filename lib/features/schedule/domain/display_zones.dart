/// The zones the day board's clock may be drawn in (web `DISPLAY_ZONES`). Display only: lessons never move.
library;

import 'package:timezone/timezone.dart' as tz;

import '../../../shared/utils/app_clock.dart';
import '../../../shared/utils/cairo_time.dart';

class DisplayZone {
  const DisplayZone(this.zone, this.en, this.ar);
  final String zone;
  final String en;
  final String ar;
}

const displayZones = <DisplayZone>[
  DisplayZone(CairoTime.zoneName, 'Cairo', 'القاهرة'),
  DisplayZone('Asia/Dubai', 'UAE', 'الإمارات'),
  DisplayZone('Asia/Riyadh', 'Saudi Arabia', 'السعودية'),
  DisplayZone('Asia/Qatar', 'Qatar', 'قطر'),
  DisplayZone('Europe/London', 'UK', 'بريطانيا'),
  DisplayZone('America/New_York', 'US Eastern', 'شرق أمريكا'),
  DisplayZone('America/Chicago', 'US Central', 'وسط أمريكا'),
  DisplayZone('America/Los_Angeles', 'US Pacific', 'غرب أمريكا'),
];

bool isDisplayZone(Object? zone) => displayZones.any((z) => z.zone == zone);

/// How many minutes [zone]'s clock is ahead of the academy's on [day] (negative when behind), read at the academy's noon
/// so a clock change at night does not tilt the day.
int zoneShiftMinutes(String zone, String day) {
  if (zone == CairoTime.zoneName) return 0;
  AppClock.ensureInitialized();
  final cairo = tz.getLocation(CairoTime.zoneName);
  final noon = tz.TZDateTime(cairo, int.parse(day.substring(0, 4)), int.parse(day.substring(5, 7)), int.parse(day.substring(8, 10)), 12);
  final there = tz.TZDateTime.from(noon, tz.getLocation(zone));
  return there.timeZoneOffset.inMinutes - noon.timeZoneOffset.inMinutes;
}
