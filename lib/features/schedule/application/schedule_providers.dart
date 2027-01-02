import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../app/providers.dart';
import '../../../core/network/error_mapper.dart';
import '../../../shared/utils/cairo_time.dart';
import '../../schedule_views/data/schedule_views_repository.dart';
import '../../schedule_views/domain/saved_schedule_view.dart';
import '../data/schedule_repository.dart';
import '../domain/calendar_models.dart';
import '../domain/display_zones.dart';
import '../domain/schedule_view_state.dart';

/// Defaults to "none" so a build with no session (a widget test) needs no wiring; bootstrap supplies the HTTP one.
final scheduleRepositoryProvider = Provider<ScheduleRepository>((ref) => const NoScheduleRepository());

/// Whether the signed-in account may open the Teachers' schedules desk, where a student's teacher is changed: the super
/// admin, or an account the server gave the lesson-manager area (web `deskAccess`). False when nobody is signed in (a widget
/// test with no session).
final scheduleDeskAccessProvider = Provider<bool>((ref) {
  try {
    final user = ref.watch(authControllerProvider).user;
    return user != null && (user.isSuperAdmin || user.access.lessonManager);
  } catch (_) {
    return false;
  }
});

final scheduleViewsRepositoryProvider = Provider<ScheduleViewsRepository>((ref) => const NoScheduleViewsRepository());

/// The filter panel's choices, the legend's supervisors and who the viewer is (the server's `scope`).
final calendarOptionsProvider = FutureProvider<CalendarOptions>((ref) async {
  try {
    return await ref.watch(scheduleRepositoryProvider).options();
  } catch (e) {
    throw ErrorMapper.map(e);
  }
});

/// A read's query as one comparable key: the family needs value equality.
class ScheduleQuery {
  ScheduleQuery(Map<String, String> q)
    : entries = (q.entries.toList()..sort((a, b) => a.key.compareTo(b.key))).map((e) => '${e.key}=${e.value}').join('&'),
      map = Map.unmodifiable(q);
  final String entries;
  final Map<String, String> map;

  @override
  bool operator ==(Object other) => other is ScheduleQuery && other.entries == entries;

  @override
  int get hashCode => entries.hashCode;
}

final calendarWindowProvider = FutureProvider.autoDispose.family<CalendarWindow, ScheduleQuery>((ref, q) async {
  try {
    return await ref.watch(scheduleRepositoryProvider).window(q.map);
  } catch (e) {
    throw ErrorMapper.map(e);
  }
});

final calendarSummaryProvider = FutureProvider.autoDispose.family<CalendarSummary, ScheduleQuery>((ref, q) async {
  try {
    return await ref.watch(scheduleRepositoryProvider).summary(q.map);
  } catch (e) {
    throw ErrorMapper.map(e);
  }
});

/// The figures bar and the by-teacher table: the same filters as the calendar, so the two always agree.
final calendarStatsProvider = FutureProvider.autoDispose.family<CalendarStats, ScheduleQuery>((ref, q) async {
  try {
    return await ref.watch(scheduleRepositoryProvider).stats(q.map);
  } catch (e) {
    throw ErrorMapper.map(e);
  }
});

/// The day board's own choices, kept on this phone (the web keeps them in the browser): zoom, hiding empty teachers,
/// the clock's zone (display only), the day the week starts on, and whether the header's tools are folded away to give the
/// grid the room. Never sent anywhere.
class ScheduleSettings {
  const ScheduleSettings({this.detailed = true, this.hideEmpty = false, this.zone = CairoTime.zoneName, this.weekStart = scheduleWeekStart, this.headerFolded = false});
  final bool detailed;
  final bool hideEmpty;
  final String zone;
  final int weekStart;
  final bool headerFolded;

  ScheduleSettings copyWith({bool? detailed, bool? hideEmpty, String? zone, int? weekStart, bool? headerFolded}) => ScheduleSettings(
    detailed: detailed ?? this.detailed,
    hideEmpty: hideEmpty ?? this.hideEmpty,
    zone: zone ?? this.zone,
    weekStart: weekStart ?? this.weekStart,
    headerFolded: headerFolded ?? this.headerFolded,
  );
}

class ScheduleSettingsController extends Notifier<ScheduleSettings> {
  static const _detailed = 'jawwid.schedule.board-detailed';
  static const _hide = 'jawwid.schedule.board-hide-empty';
  static const _zone = 'jawwid.schedule.zone';
  static const _week = 'jawwid.schedule.week-start';
  static const _header = 'jawwid.schedule.header-folded';

  @override
  ScheduleSettings build() {
    _load();
    return const ScheduleSettings();
  }

  Future<void> _load() async {
    try {
      final p = await SharedPreferences.getInstance();
      final zone = p.getString(_zone);
      final week = p.getInt(_week);
      state = ScheduleSettings(
        detailed: p.getBool(_detailed) ?? true,
        hideEmpty: p.getBool(_hide) ?? false,
        zone: isDisplayZone(zone) ? zone! : CairoTime.zoneName,
        weekStart: week != null && scheduleWeekStarts.contains(week) ? week : scheduleWeekStart,
        headerFolded: p.getBool(_header) ?? false,
      );
    } catch (_) {
      // Storage unavailable: the defaults hold for this visit.
    }
  }

  Future<void> _write(Future<bool> Function(SharedPreferences p) w) async {
    try {
      await w(await SharedPreferences.getInstance());
    } catch (_) {}
  }

  void setDetailed(bool v) {
    state = state.copyWith(detailed: v);
    _write((p) => p.setBool(_detailed, v));
  }

  void setHideEmpty(bool v) {
    state = state.copyWith(hideEmpty: v);
    _write((p) => p.setBool(_hide, v));
  }

  void setZone(String zone) {
    if (!isDisplayZone(zone)) return;
    state = state.copyWith(zone: zone);
    _write((p) => p.setString(_zone, zone));
  }

  void setHeaderFolded(bool v) {
    state = state.copyWith(headerFolded: v);
    _write((p) => p.setBool(_header, v));
  }

  void setWeekStart(int day) {
    if (!scheduleWeekStarts.contains(day)) return;
    state = state.copyWith(weekStart: day);
    _write((p) => p.setInt(_week, day));
  }
}

final scheduleSettingsProvider = NotifierProvider<ScheduleSettingsController, ScheduleSettings>(ScheduleSettingsController.new);

/// The person's saved schedule filters, on the SERVER (PR #920): the same list as the Admin Web. Every change goes to the
/// server first and is shown when the server has taken it.
class SavedViewsController extends AsyncNotifier<List<SavedScheduleView>> with SessionScoped<List<SavedScheduleView>> {
  @override
  List<SavedScheduleView> get sessionEmptyValue => const [];

  @override
  Future<List<SavedScheduleView>> build() async {
    bindToSession();
    try {
      return await ref.read(scheduleViewsRepositoryProvider).list();
    } catch (e) {
      throw ErrorMapper.map(e);
    }
  }

  /// Saves [view] under its name; throws the mapped error (`COMM.SCHEDULE_VIEW_LIMIT` at 50, `..._INVALID`).
  Future<SavedScheduleView> save(SavedScheduleView view) async {
    try {
      final made = await ref.read(scheduleViewsRepositoryProvider).create(view);
      state = AsyncData([...state.value ?? const <SavedScheduleView>[], made]);
      return made;
    } catch (e) {
      throw ErrorMapper.map(e);
    }
  }

  Future<void> rename(String id, String name) async {
    try {
      final made = await ref.read(scheduleViewsRepositoryProvider).rename(id, name);
      state = AsyncData([for (final v in state.value ?? const <SavedScheduleView>[]) v.id == id ? made : v]);
    } catch (e) {
      throw ErrorMapper.map(e);
    }
  }

  Future<void> remove(String id) async {
    try {
      await ref.read(scheduleViewsRepositoryProvider).remove(id);
      state = AsyncData([for (final v in state.value ?? const <SavedScheduleView>[]) if (v.id != id) v]);
    } catch (e) {
      throw ErrorMapper.map(e);
    }
  }
}

final savedViewsProvider = AsyncNotifierProvider<SavedViewsController, List<SavedScheduleView>>(SavedViewsController.new);
