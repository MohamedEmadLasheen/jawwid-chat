import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app/app.dart';
import 'app/bootstrap.dart';
import 'app/providers.dart';
import 'app/retry_policy.dart';
import 'core/crash/crash_reporting.dart';
import 'core/orientation/orientation_policy.dart';
import 'core/push/push_registration.dart';
import 'core/time/time_zone_controller.dart';
import 'features/notifications/application/push_open_coordinator.dart';
import 'shared/utils/western_digits.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // LR-39: portrait on every screen; only the full-screen board may turn (PD-55 rev2).
  await lockAppOrientation();
  // DD-09 / RQA-F3: Western digits everywhere, dates and times included.
  useWesternDigits();

  // IBM Plex Sans Arabic ships under the SIL OFL 1.1, which asks that the licence
  // travel with the fonts wherever they are redistributed -- an app binary included.
  // The callback is lazy: Flutter only drains it if someone opens the licence page,
  // so this costs nothing at startup.
  LicenseRegistry.addLicense(() async* {
    yield LicenseEntryWithLineBreaks(
      const ['IBM Plex Sans Arabic'],
      await rootBundle.loadString('assets/fonts/OFL.txt'),
    );
  });
  // PD-39: Amiri Quran (the verses on a board), SIL OFL 1.1 as well.
  LicenseRegistry.addLicense(() async* {
    yield LicenseEntryWithLineBreaks(
      const ['Amiri Quran'],
      await rootBundle.loadString('assets/fonts/OFL-Amiri.txt'),
    );
  });

  // PD-90: the six sticker fonts, SIL OFL 1.1 each.
  LicenseRegistry.addLicense(() async* {
    for (final (name, file) in const [
      ('Tajawal', 'tajawal'),
      ('Amiri', 'amiri'),
      ('Aref Ruqaa', 'arefruqaa'),
      ('Rakkas', 'rakkas'),
      ('Katibeh', 'katibeh'),
      ('Harmattan', 'harmattan'),
    ]) {
      yield LicenseEntryWithLineBreaks(
        [name],
        await rootBundle.loadString('assets/fonts/sticker/OFL-$file.txt'),
      );
    }
  });

  final overrides = await bootstrap();

  // Own the container so the stored session can be read before the first frame's
  // navigation decision. Without this the app stays in AuthUnknown forever and the router
  // holds it on the splash screen: `restore()` existed but nothing ever called it.
  final container = ProviderContainer(
    overrides: overrides,
    // Retry transient failures only; a policy refusal is never re-attempted (§3).
    retry: JawwidRetryPolicy.policy,
  );

  // Not awaited: the router renders the splash while this resolves, which is the state it
  // was designed for.
  unawaited(container.read(authControllerProvider.notifier).restore());

  // W8-W1. Push registration follows the signed-in account for as long as the app runs:
  // a session that arrives registers this device's tokens, one that ends retires them.
  // Started HERE rather than from a widget because push must not depend on which screen
  // happens to be mounted -- and because `app.dart` and `router.dart` belong to a closed
  // workstream. It must be listened, not read: see `startPushRegistration`.
  //
  // PD-28: not in a browser. The web portal has no push channel (APNs / FCM tokens come from
  // the phone's native code), so there is nothing to register; it is told about new messages
  // over the realtime connection while the tab is open, as the app is while it is in front.
  if (!kIsWeb) startPushRegistration(container);

  // PD-32 amendment: a tap on a push notification opens what it is about -- also the tap
  // that launched a closed app, held natively until this listens.
  if (!kIsWeb) startPushOpens(container);

  // PD-22. The account's time zone follows the phone (or the zone picked in Settings) for as
  // long as the app runs; started here for the same reasons as push registration.
  startTimeZoneSync(container);

  // PD-56 (S-07): crash reports name the person only by a hash of their actor id, and only
  // in a release build with SENTRY_DSN set (lib/core/crash/crash_reporting.dart).
  container.listen(principalIdProvider, (_, id) => setCrashReportingActor(id), fireImmediately: true);

  await runWithCrashReporting(
    () => runApp(
      UncontrolledProviderScope(
        container: container,
        child: const JawwidApp(),
      ),
    ),
  );
}
