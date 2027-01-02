/// "Find a free teacher" (web `FindFree.tsx`): what the form sends and how a result is read. The server decides who is
/// free (`GET /calendar/find-free`); nothing here recomputes it.
library;

import 'calendar_models.dart';

const findFreeLengths = <int>[30, 45, 60];
const findFreeMinLength = 10;
const findFreeMaxLength = 240;

/// "15:00" + 45 minutes = "15:45" (wraps past midnight).
String slotEnd(String start, int minutes) {
  final total = int.parse(start.substring(0, 2)) * 60 + int.parse(start.substring(3, 5)) + minutes;
  return '${((total ~/ 60) % 24).toString().padLeft(2, '0')}:${(total % 60).toString().padLeft(2, '0')}';
}

bool validStart(String start) => RegExp(r'^\d{2}:\d{2}$').hasMatch(start);

bool validLength(String minutes) {
  if (!RegExp(r'^\d{1,3}$').hasMatch(minutes)) return false;
  final n = int.parse(minutes);
  return n >= findFreeMinLength && n <= findFreeMaxLength;
}

/// Ready to ask: at least one day, a start and a length in range.
bool findFreeReady(Set<int> days, String start, String minutes) => days.isNotEmpty && validStart(start) && validLength(minutes);

/// The query the server reads: weekdays (ISO, ascending), the start and the length.
Map<String, String> findFreeQuery(Set<int> days, String start, String minutes) => {
  'weekdays': (days.toList()..sort()).join(','),
  'start': start,
  'minutes': minutes,
};

/// The first date searched for [teacher]'s free weekdays, else the first of all: where "open calendar" lands.
String firstFreeDate(FindFreeResult data, FoundTeacher teacher) {
  final all = [for (final d in data.occurrences.values) ...d]..sort();
  final mine = [
    for (final e in data.occurrences.entries)
      if (teacher.freeWeekdays.contains(int.tryParse(e.key))) ...e.value,
  ]..sort();
  return mine.isNotEmpty ? mine.first : (all.isEmpty ? '' : all.first);
}
