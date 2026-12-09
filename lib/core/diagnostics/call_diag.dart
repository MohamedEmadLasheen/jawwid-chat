import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';

/// CALLDIAG -- TEMPORARY. One switch for the call-path diagnostics, to find out which path presents an incoming call and
/// what identity it carried. OFF unless the app is launched with the environment variable CALL_DIAG=1 (the same variable
/// the native side reads), so a normal launch logs nothing.
///
/// TO REMOVE: delete this file and every line marked `CALLDIAG` (`git grep -n CALLDIAG`).
final bool kCallDiag = !kIsWeb && (Platform.environment['CALL_DIAG'] == '1');

/// The commit this binary was built from (`--dart-define=CALL_DIAG_BUILD=<sha>`), so a log proves which build ran.
const String kCallDiagBuild = String.fromEnvironment('CALL_DIAG_BUILD', defaultValue: 'unknown');

void callDiag(
  String path, {
  String? callId,
  String? name,
  String? role,
  bool? academy,
  bool? group,
  String? note,
}) {
  if (!kCallDiag) return;
  debugPrint(
    '[CALLDIAG] path=$path callId=${callId ?? '-'} name=${name ?? '-'} role=${role ?? '-'} '
    'academy=${academy ?? '-'} group=${group ?? '-'}${note == null ? '' : ' note=$note'}',
  );
}
