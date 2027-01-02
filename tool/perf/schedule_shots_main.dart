// Screenshot driver (fake data only). Not part of the shipped app.
//
//   flutter run -d <simulator> -t tool/perf/schedule_shots_main.dart --dart-define=ARABIC=true --dart-define=DARK=true
//
// Mounts the management ScheduleScreen on a small synthetic academy and walks through the panels, printing `SHOT <name>` each
// time a screen is ready so a script can take the picture with `xcrun simctl io <device> screenshot`.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/schedule/application/schedule_providers.dart';
import 'package:jawwid_chat/features/schedule/data/schedule_repository.dart';
import 'package:jawwid_chat/features/schedule/domain/calendar_models.dart';
import 'package:jawwid_chat/features/schedule/presentation/schedule_screen.dart';
import 'package:jawwid_chat/features/schedule_views/data/schedule_views_repository.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

import '../../test/features/schedule/schedule_fixtures.dart';

const _arabic = bool.fromEnvironment('ARABIC');
const _dark = bool.fromEnvironment('DARK');
const _scalePercent = int.fromEnvironment('SCALE', defaultValue: 100);

class _Repo extends NoScheduleRepository {
  late final CalendarWindow data = _build();

  static CalendarWindow _build() {
    const names = _arabic
        ? ['منى', 'هدى', 'سلمى', 'ياسمين', 'نور', 'رنا', 'دعاء', 'آلاء', 'ليلى', 'ريم', 'أسماء', 'إيمان']
        : ['Mona', 'Huda', 'Salma', 'Yasmin', 'Noor', 'Rana', 'Doaa', 'Alaa', 'Layla', 'Reem', 'Asmaa', 'Iman'];
    const cats = ['full_shift', 'full_shift', 'full_shift', 'part_shift', 'part_shift', 'hourly', 'hourly', 'hourly', 'full_shift', 'part_shift', 'hourly', 'unset'];
    const keys = ['sky', 'green', 'purple', 'teal', 'amber', 'indigo', 'olive', 'slate'];
    final teachers = [for (var i = 0; i < names.length; i++) teacher('t$i', names[i], cats[i])];
    final lessons = <CalendarLesson>[
      for (var i = 0; i < names.length - 1; i++)
        for (var h = 14; h < 20; h += (i % 3) + 1) lesson('t$i', '$h:00', '$h:45', colorKey: keys[(i + h) % keys.length], kind: (i + h) % 7 == 0 ? 'makeup' : 'regular'),
      lesson('t0', '14:15', '15:00', colorKey: 'green'),
      lesson('t2', '17:00', '17:45', colorKey: 'sky', suspendedFor: 'payment'),
      lesson('t3', '14:00', '14:45', colorKey: 'amber', status: 'paused'),
    ];
    return windowOf(
      teachers: teachers,
      days: [for (var i = 0; i < names.length; i++) i == 1 ? dayOf('t$i', leave: [[at('13:00'), at('17:00')]]) : dayOf('t$i')],
      lessons: lessons,
    );
  }

  @override
  Future<CalendarOptions> options() async => CalendarOptions.fromWire({
    'zone': 'Africa/Cairo',
    'viewer': {'staffId': 's', 'scope': 'academy'},
    'teachers': [for (final t in data.teachers) {'id': t.id, 'name': t.name, 'category': t.category.wire}],
    'supervisors': [
      {'id': 'sup1', 'name': _arabic ? 'المشرفة الأولى' : 'Supervisor One', 'role': 'supervisor', 'colorKey': 'sky'},
      {'id': 'sup2', 'name': _arabic ? 'المشرفة الثانية' : 'Supervisor Two', 'role': 'supervisor', 'colorKey': 'green'},
      {'id': 'sup3', 'name': _arabic ? 'المشرفة الثالثة' : 'Supervisor Three', 'role': 'supervisor', 'colorKey': 'purple'},
    ],
    'learners': [],
  });

  @override
  Future<CalendarWindow> window(Map<String, String> query) async => data;

  @override
  Future<CalendarStats> stats(Map<String, String> query) async => CalendarStats.fromWire({
    'lessonFilter': false,
    'teaching': {'lessons': 40, 'bookedMinutes': 1800, 'heldMinutes': 600},
    'capacity': {'shiftMinutes': 5760, 'inShiftBookedMinutes': 1500, 'inShiftLeaveMinutes': 240, 'emptyMinutes': 4000, 'utilization': 0.27},
    'teachers': [
      for (final t in data.teachers)
        {
          'id': t.id,
          'name': t.name,
          'category': t.category.wire,
          'totals': {'shiftMinutes': 480, 'bookedMinutes': 180, 'emptyMinutes': 300, 'outsideMinutes': t.id == 't4' ? 45 : 0, 'inShiftLeaveMinutes': t.id == 't1' ? 240 : 0},
          'utilization': 0.375,
        },
    ],
  });

  @override
  Future<FindFreeResult> findFree(Map<String, String> query) async => FindFreeResult.fromWire({
    'start': query['start'],
    'minutes': int.parse(query['minutes'] ?? '30'),
    'weeks': 4,
    'weekdays': [6, 7],
    'occurrences': {'6': ['2026-12-05'], '7': ['2026-12-06']},
    'teachers': [
      {'id': 't0', 'name': data.teachers[0].name, 'category': 'full_shift', 'freeAll': true, 'freeCount': 8, 'total': 8, 'freeWeekdays': [6, 7], 'busyDates': [], 'leaveDates': []},
      {'id': 't5', 'name': data.teachers[5].name, 'category': 'hourly', 'freeAll': false, 'freeCount': 5, 'total': 8, 'freeWeekdays': [7], 'busyDates': ['2026-12-05'], 'leaveDates': ['2026-12-12']},
    ],
  });
}

final _nav = GlobalKey<NavigatorState>();

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(
    ProviderScope(
      overrides: [scheduleRepositoryProvider.overrideWithValue(_Repo()), scheduleViewsRepositoryProvider.overrideWithValue(const NoScheduleViewsRepository())],
      child: MaterialApp(
        navigatorKey: _nav,
        debugShowCheckedModeBanner: false,
        locale: Locale(_arabic ? 'ar' : 'en'),
        themeMode: _dark ? ThemeMode.dark : ThemeMode.light,
        theme: JawwidTheme.light(isArabic: _arabic),
        darkTheme: JawwidTheme.dark(isArabic: _arabic),
        builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(textScaler:  TextScaler.linear(_scalePercent / 100)), child: child!),
        localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        supportedLocales: L10n.supportedLocales,
        home: const ScheduleScreen(initialDate: day),
      ),
    ),
  );
  unawaited(_walk());
}

Element? _find(Key key) {
  Element? found;
  void visit(Element e) {
    if (found != null) return;
    if (e.widget.key == key) {
      found = e;
      return;
    }
    e.visitChildren(visit);
  }

  WidgetsBinding.instance.rootElement!.visitChildren(visit);
  return found;
}

void _press(String key) {
  final w = _find(ValueKey(key))?.widget;
  if (w is ActionChip) w.onPressed?.call();
  if (w is IconButton) w.onPressed?.call();
  if (w is InkWell) w.onTap?.call();
  if (w is TextButton) w.onPressed?.call();
}

Future<void> _shot(String name) async {
  await Future<void>.delayed(const Duration(milliseconds: 1800));
  // ignore: avoid_print
  print('SHOT $name');
  await Future<void>.delayed(const Duration(milliseconds: 1500));
}

Future<void> _walk() async {
  await Future<void>.delayed(const Duration(seconds: 5));
  await _shot('board');
  _press('attention-unfold');
  await _shot('attention');
  _press('attention-fold');
  await Future<void>.delayed(const Duration(milliseconds: 500));
  _press('schedule-summary');
  await _shot('summary');
  _nav.currentState!.pop();
  await Future<void>.delayed(const Duration(milliseconds: 800));
  _press('schedule-legend');
  await _shot('legend');
  _nav.currentState!.pop();
  await Future<void>.delayed(const Duration(milliseconds: 800));
  _press('schedule-by-teacher');
  await _shot('by-teacher');
  _nav.currentState!.pop();
  await Future<void>.delayed(const Duration(milliseconds: 800));
  _press('schedule-find-free');
  await _shot('find-free');
  _nav.currentState!.pop();
  await Future<void>.delayed(const Duration(milliseconds: 800));
  final search = _find(const ValueKey('schedule-search'))?.widget;
  if (search is TextField) {
    search.focusNode?.requestFocus();
    search.controller?.text = _arabic ? 'م' : 'M';
  }
  await _shot('search');
  search is TextField ? search.controller?.clear() : null;
  (search as TextField).focusNode?.unfocus();
  await Future<void>.delayed(const Duration(milliseconds: 500));
  _press('schedule-header-toggle');
  await _shot('header-folded');
  // ignore: avoid_print
  print('SHOT done');
}
