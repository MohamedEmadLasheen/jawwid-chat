import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/app_clock.dart';

export '../../chat_info/presentation/info_common.dart' show refusalText;

/// The app's translated name of a stage; an unknown key falls back to the wording the server sent.
String stageName(String stage, L10n l10n, {String? fallback}) => switch (stage) {
  'received' => l10n.apStageReceived,
  'practical_task' => l10n.apStagePracticalTask,
  'first_interview' => l10n.apStageFirstInterview,
  'second_interview' => l10n.apStageSecondInterview,
  'training' => l10n.apStageTraining,
  'management_meeting' => l10n.apStageManagementMeeting,
  'probation' => l10n.apStageProbation,
  'contract' => l10n.apStageContract,
  'rejected' => l10n.apStageRejected,
  _ => fallback ?? stage,
};

/// The zones an interview may be set in (the web offers the same six first).
const applicantZones = <String>['Africa/Cairo', 'Asia/Riyadh', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Qatar', 'Europe/London'];

String zoneLabel(String zone, L10n l10n) => switch (zone) {
  'Africa/Cairo' => l10n.apZoneCairo,
  'Asia/Riyadh' => l10n.apZoneRiyadh,
  'Asia/Dubai' => l10n.apZoneDubai,
  'Asia/Kuwait' => l10n.apZoneKuwait,
  'Asia/Qatar' => l10n.apZoneDoha,
  'Europe/London' => l10n.apZoneLondon,
  _ => zone,
};

tz.Location _location(String zone) {
  AppClock.ensureInitialized();
  try {
    return tz.getLocation(zone);
  } catch (_) {
    return tz.getLocation('Africa/Cairo');
  }
}

/// A wall-clock time typed in [zone], as the instant it names (so the server stores the same moment the web would).
DateTime zonedWallToUtc(String zone, int year, int month, int day, int hour, int minute) =>
    tz.TZDateTime(_location(zone), year, month, day, hour, minute).toUtc();

/// [instant] as the wall clock of [zone], for a short line on a list row ("Sun 3 Jan, 5:00 PM").
String interviewShort(DateTime instant, String zone, BuildContext context) {
  final locale = Localizations.localeOf(context).toString();
  final local = tz.TZDateTime.from(instant, _location(zone));
  return DateFormat.MMMEd(locale).add_jm().format(DateTime(local.year, local.month, local.day, local.hour, local.minute));
}

String dateShort(DateTime d, BuildContext context) =>
    DateFormat.yMMMd(Localizations.localeOf(context).toString()).format(d.toLocal());

String dateTimeShort(DateTime d, BuildContext context) =>
    DateFormat.yMMMd(Localizations.localeOf(context).toString()).add_jm().format(d.toLocal());
