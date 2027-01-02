// Schedule scroll benchmark (fake data only). Not part of the shipped app.
//
//   flutter run --profile -d macos -t tool/perf/schedule_perf_main.dart --dart-define=TEACHERS=120
//
// Mounts the management ScheduleScreen on a synthetic academy (TEACHERS teachers, 8 lessons each on one day), then drives
// both scroll axes a fixed distance every frame for FRAMES frames and prints the engine's own FrameTiming (build = UI thread
// work, raster = GPU thread work). Profile mode on a desktop CPU is a proxy for a phone, NOT a phone measurement.
import 'dart:async';
import 'dart:io';
import 'dart:math' as math;
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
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

const _teachers = int.fromEnvironment('TEACHERS', defaultValue: 120);
const _frames = int.fromEnvironment('FRAMES', defaultValue: 600);
const _arabic = bool.fromEnvironment('ARABIC', defaultValue: true);

class _Repo extends NoScheduleRepository {
  _Repo() : data = _build();
  final CalendarWindow data;

  static CalendarWindow _build() {
    const keys = ['sky', 'green', 'purple', 'teal', 'amber', 'indigo', 'olive', 'slate'];
    final teachers = [for (var i = 0; i < _teachers; i++) teacher('t$i', 'Teacher $i', i % 3 == 0 ? 'full_shift' : i % 3 == 1 ? 'part_shift' : 'hourly')];
    final lessons = [
      for (var i = 0; i < _teachers; i++)
        for (var h = 13; h < 21; h++) lesson('t$i', '$h:00', '$h:45', colorKey: keys[(i + h) % keys.length], kind: h % 5 == 0 ? 'makeup' : 'regular'),
    ];
    return windowOf(teachers: teachers, days: [for (var i = 0; i < _teachers; i++) dayOf('t$i')], lessons: lessons, to: '2026-11-29');
  }

  @override
  Future<CalendarOptions> options() async => CalendarOptions.fromWire({
    'zone': 'Africa/Cairo',
    'viewer': {'staffId': 's', 'scope': 'academy'},
    'teachers': [],
    'supervisors': [],
    'learners': [],
  });

  @override
  Future<CalendarWindow> window(Map<String, String> query) async => data;

  @override
  Future<CalendarStats> stats(Map<String, String> query) async => CalendarStats.fromWire({
    'lessonFilter': false,
    'teaching': {'lessons': 0, 'bookedMinutes': 0, 'heldMinutes': 0},
    'capacity': {},
    'teachers': [],
  });
}

void main() {
  final timings = <FrameTiming>[];
  WidgetsFlutterBinding.ensureInitialized();
  SchedulerBinding.instance.addTimingsCallback((t) => timings.addAll(t));
  runApp(
    ProviderScope(
      overrides: [scheduleRepositoryProvider.overrideWithValue(_Repo()), scheduleViewsRepositoryProvider.overrideWithValue(const NoScheduleViewsRepository())],
      child: MaterialApp(
        debugShowCheckedModeBanner: false,
        locale: Locale(_arabic ? 'ar' : 'en'),
        theme: JawwidTheme.light(isArabic: _arabic),
        localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        supportedLocales: L10n.supportedLocales,
        home: const Align(alignment: AlignmentDirectional.topStart, child: SizedBox(width: 390, height: 600, child: ScheduleScreen(initialDate: day))),
      ),
    ),
  );
  unawaited(_drive(timings));
}

Future<void> _drive(List<FrameTiming> timings) async {
  await Future<void>.delayed(const Duration(seconds: 6));
  final stopwatch = Stopwatch()..start();
  timings.clear();
  var n = 0;
  final positions = <ScrollPosition>[];
  void find(Element e) {
    if (e.widget is Scrollable) {
      final s = (e as StatefulElement).state as ScrollableState;
      positions.add(s.position);
    }
    e.visitChildren(find);
  }

  WidgetsBinding.instance.rootElement!.visitChildren(find);
  final vertical = positions.where((p) => p.axis == Axis.vertical && p.maxScrollExtent > 100).toList();
  final horizontal = positions.where((p) => p.axis == Axis.horizontal && p.maxScrollExtent > 100).toList();
  // ignore: avoid_print
  print('PERFDRV scrollables: vertical ${vertical.length} horizontal ${horizontal.length}');
  final done = Completer<void>();
  void tick(Duration _) {
    n++;
    final v = (math.sin(n / 40) + 1) / 2;
    final h = (math.sin(n / 25) + 1) / 2;
    for (final p in vertical) {
      p.jumpTo(p.maxScrollExtent * v);
    }
    for (final p in horizontal) {
      p.jumpTo(p.maxScrollExtent * h);
    }
    if (n >= _frames) {
      done.complete();
    } else {
      SchedulerBinding.instance.scheduleFrameCallback(tick);
    }
  }

  SchedulerBinding.instance.scheduleFrameCallback(tick);
  await done.future;
  await Future<void>.delayed(const Duration(seconds: 1));
  _report('scroll', timings);

  // Phase 2: the screen rebuilds with nothing new (what a search keystroke, a panel fold or a sheet closing does).
  timings.clear();
  late Element screen;
  void findScreen(Element e) {
    if (e.widget is ScheduleScreen) screen = e;
    e.visitChildren(findScreen);
  }

  WidgetsBinding.instance.rootElement!.visitChildren(findScreen);
  var k = 0;
  final churn = Completer<void>();
  void rebuild(Duration _) {
    k++;
    screen.markNeedsBuild();
    if (k >= 120) {
      churn.complete();
    } else {
      SchedulerBinding.instance.scheduleFrameCallback(rebuild);
    }
  }

  SchedulerBinding.instance.scheduleFrameCallback(rebuild);
  await churn.future;
  await Future<void>.delayed(const Duration(seconds: 1));
  _report('rebuild', timings);
  exit(0);
}

void _report(String phase, List<FrameTiming> timings) {
  double ms(Duration d) => d.inMicroseconds / 1000;
  List<double> sorted(Iterable<double> x) => x.toList()..sort();
  final build = sorted(timings.map((t) => ms(t.buildDuration)));
  final raster = sorted(timings.map((t) => ms(t.rasterDuration)));
  final total = sorted(timings.map((t) => ms(t.totalSpan)));
  double pct(List<double> s, double p) => s.isEmpty ? 0 : s[math.min(s.length - 1, (s.length * p).floor())];
  final jank = build.where((b) => b > 16.7).length;
  // ignore: avoid_print
  print('PERFRESULT phase=$phase teachers=$_teachers frames=${timings.length} mode=${const bool.fromEnvironment("dart.vm.product") ? "release" : const bool.fromEnvironment("dart.vm.profile") ? "profile" : "debug"} '
      'build p50=${pct(build, .5).toStringAsFixed(1)} p90=${pct(build, .9).toStringAsFixed(1)} p99=${pct(build, .99).toStringAsFixed(1)} max=${build.last.toStringAsFixed(1)} | '
      'raster p50=${pct(raster, .5).toStringAsFixed(1)} p90=${pct(raster, .9).toStringAsFixed(1)} p99=${pct(raster, .99).toStringAsFixed(1)} max=${raster.last.toStringAsFixed(1)} | '
      'total p50=${pct(total, .5).toStringAsFixed(1)} p99=${pct(total, .99).toStringAsFixed(1)} | buildOver16.7ms=$jank');
}
