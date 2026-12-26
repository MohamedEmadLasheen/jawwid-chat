/// WHAT THIS PHONE CAN DO ABOUT A CALL (PD-64).
///
/// The server records "sent" when the push provider accepts a message; it cannot see whether the phone showed a ring. So the
/// phone tells it: at registration and on every app start (the registrar), and the app reads the same values to warn the
/// person when their own settings would keep a call from ringing (the banner).
///
/// iOS reports only the notification permission (no per-app call channel to mute; the system call screen is not ours to hide).
/// Where a platform has nothing to report the source answers null and nothing here applies.
library;

/// A setting of the phone that would keep a call from ringing, worth telling the person about.
enum PushIssue {
  /// The phone does not let this app show notifications at all (Android 13+ permission, or switched off in Settings).
  notificationsOff,

  /// The calls channel was switched off: a call arrives and nothing shows.
  callChannelMuted,

  /// The calls channel's importance was lowered: a call shows quietly, with no ring or heads-up.
  callChannelLowered,
}

class DevicePushState {
  const DevicePushState({
    this.appVersion,
    this.buildSha,
    this.notificationsEnabled,
    this.callChannelImportance,
    this.callChannelSound,
    this.ringerMode,
    this.dndFilter,
    this.fullScreenOk,
  });

  /// The platform's own map (see `DeviceStateProbe.kt`). Unknown shapes are read as "not reported", never as a fault.
  factory DevicePushState.fromMap(Map<Object?, Object?> map) {
    T? only<T>(String key) {
      final v = map[key];
      return v is T ? v : null;
    }

    return DevicePushState(
      appVersion: only<String>('appVersion'),
      buildSha: only<String>('buildSha'),
      notificationsEnabled: only<bool>('notificationsEnabled'),
      callChannelImportance: only<String>('callChannelImportance'),
      callChannelSound: only<bool>('callChannelSound'),
      ringerMode: only<String>('ringerMode'),
      dndFilter: only<String>('dndFilter'),
      fullScreenOk: only<bool>('fullScreenOk'),
    );
  }

  final String? appVersion;

  /// The commit this build is from. The version number is the same for every build of 0.1.0+1; this is what says whether a
  /// phone has a given fix.
  final String? buildSha;
  final bool? notificationsEnabled;

  /// none | min | low | default | high | unknown
  final String? callChannelImportance;
  final bool? callChannelSound;

  /// normal | vibrate | silent | unknown
  final String? ringerMode;

  /// all | priority | alarms | none | unknown
  final String? dndFilter;
  final bool? fullScreenOk;

  /// The most serious thing wrong, or null when nothing the person controls is in the way. An unreported or unknown value
  /// is never an issue: a banner that cries wolf on a phone it cannot read is worse than none.
  PushIssue? get issue {
    if (notificationsEnabled == false) return PushIssue.notificationsOff;
    switch (callChannelImportance) {
      case 'none':
        return PushIssue.callChannelMuted;
      case 'min':
      case 'low':
      case 'default':
        return PushIssue.callChannelLowered;
    }
    return null;
  }

  /// The body of the `state` field of `POST /notifications/devices`. Only what was reported.
  Map<String, Object?> toJson() => {
        'appVersion': ?appVersion,
        'buildSha': ?buildSha,
        'notificationsEnabled': ?notificationsEnabled,
        'callChannelImportance': ?callChannelImportance,
        'callChannelSound': ?callChannelSound,
        'ringerMode': ?ringerMode,
        'dndFilter': ?dndFilter,
        'fullScreenOk': ?fullScreenOk,
      };

  @override
  bool operator ==(Object other) =>
      other is DevicePushState && _sameJson(other.toJson(), toJson());

  @override
  int get hashCode => Object.hashAll(toJson().entries.map((e) => Object.hash(e.key, e.value)));

  static bool _sameJson(Map<String, Object?> a, Map<String, Object?> b) {
    if (a.length != b.length) return false;
    for (final e in a.entries) {
      if (b[e.key] != e.value) return false;
    }
    return true;
  }
}

/// One ring report from the native side: the call's ring was posted, or could not be and why (`RingReport.kt`).
class NativeRingReport {
  const NativeRingReport({
    required this.callId,
    required this.token,
    required this.outcome,
    this.reason,
    this.at,
  });

  final String callId;

  /// The push token the ring came to: the server accepts a report only from a token it has registered to this account.
  final String token;

  /// posted | not_posted
  final String outcome;
  final String? reason;
  final DateTime? at;

  /// A malformed report is dropped, not guessed at.
  static NativeRingReport? fromMap(Object? raw) {
    if (raw is! Map) return null;
    final callId = raw['callId'];
    final token = raw['token'];
    final outcome = raw['outcome'];
    if (callId is! String || callId.isEmpty) return null;
    if (token is! String || token.isEmpty) return null;
    if (outcome != 'posted' && outcome != 'not_posted') return null;
    final reason = raw['reason'];
    final at = raw['at'];
    return NativeRingReport(
      callId: callId,
      token: token,
      outcome: outcome as String,
      reason: reason is String && reason.isNotEmpty ? reason : null,
      at: at is int ? DateTime.fromMillisecondsSinceEpoch(at, isUtc: true) : null,
    );
  }
}
