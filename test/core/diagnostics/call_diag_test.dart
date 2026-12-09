import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/diagnostics/call_diag.dart';

void main() {
  test('CALLDIAG is OFF unless the app is launched with CALL_DIAG=1 (a normal launch logs nothing)', () {
    expect(kCallDiag, isFalse);
  });
}
