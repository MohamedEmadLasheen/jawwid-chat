import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/storage/secure_token_store.dart';
import 'package:jawwid_chat/features/auth/application/auth_controller.dart';
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/features/auth/presentation/account_recovery_screen.dart';
import 'package:jawwid_chat/features/auth/presentation/parent_signup_screen.dart';
import 'package:jawwid_chat/features/auth/presentation/sign_in_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/legal.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// The way in is obvious: under "Sign in" there are exactly two plain doors.
///   * "Forgot your password?"            -> the recovery screen that already exists.
///   * "First time? Set up your account"  -> the one existing form (e-mail, 6-digit code, new
///     password), which signs the person in. A parent's code is tried as a parent's; when the
///     server does not take it as one, the very same details are tried as a supervisor's
///     set-up code (a teacher's). The person is never asked which they are.
/// The server's answers are stubbed; what is held here is where each door leads, what is sent,
/// and that a parent and a teacher each end up signed in.

class _SignedOut extends AuthController {
  _SignedOut(this.signIns)
      : super(
          repository: FakeAuthRepository(backend: FakeBackend(role: UserRole.teacher), tokens: InMemoryTokenStore()),
          tokens: InMemoryTokenStore(),
          clearLocalData: () async {},
        );

  final List<String> signIns;

  @override
  AuthState build() => const AuthSignedOut();

  @override
  Future<void> signIn({required String username, required String password, bool remember = false}) async {
    signIns.add('$username $password');
  }
}

class _Signup implements ParentSignupRepository {
  _Signup({this.refuse, this.legal});

  /// Set: `verify` refuses with this code (a code that is not a parent's).
  final String? refuse;
  final List<LegalDocument>? legal;
  final verified = <String>[];

  @override
  Future<void> requestCode(String email) async {}

  @override
  Future<List<LegalDocument>?> signupLegal() async => legal;

  @override
  Future<void> verify({
    required String email,
    required String code,
    required String password,
    int? lessonAudioNotice,
    List<LegalDocument>? acceptLegal,
    String? client,
    String? locale,
  }) async {
    verified.add('$email $code $password');
    if (refuse != null) throw AppError(AppErrorKind.unauthenticated, code: refuse);
  }
}

class _Reset implements PasswordResetRepository {
  _Reset({this.accepts = true});

  final bool accepts;
  final completed = <String>[];

  @override
  Future<void> complete({required String username, required String code, required String password}) async {
    completed.add('$username $code $password');
    if (!accepts) throw const AppError(AppErrorKind.unauthenticated, code: 'AUTH.RESET_CODE_INVALID');
  }
}

class _Recovery implements AccountRecoveryRepository {
  @override
  Future<RecoveryOptions> options() async => const RecoveryOptions(email: true, whatsapp: false, codeMinutes: 10);

  @override
  Future<void> requestPasswordCode(String email) async {}

  @override
  Future<void> requestEmailCode(String phone) async {}

  @override
  Future<List<String>> verifyEmailCode({required String phone, required String code}) async => const [];
}

const _terms = LegalDocument(
  documentKey: 'terms_family',
  version: '2026-12-01',
  urlAr: 'https://legal.example.test/ar/terms',
  urlEn: 'https://legal.example.test/en/terms',
);
const _conduct = LegalDocument(
  documentKey: 'code_of_conduct',
  version: '2026-12-01',
  urlAr: 'https://legal.example.test/ar/conduct',
  urlEn: 'https://legal.example.test/en/conduct',
);

Widget _app(List<Override> overrides, {Locale locale = const Locale('en')}) => ProviderScope(
      overrides: overrides,
      child: MaterialApp(
        locale: locale,
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        home: const SignInScreen(),
      ),
    );

void main() {
  late List<String> signIns;
  setUp(() => signIns = []);

  List<Override> overrides({_Signup? signup, _Reset? reset}) => [
        authControllerProvider.overrideWith(() => _SignedOut(signIns)),
        tokenStoreProvider.overrideWithValue(InMemoryTokenStore()),
        parentSignupRepositoryProvider.overrideWithValue(signup ?? _Signup()),
        passwordResetRepositoryProvider.overrideWithValue(reset ?? _Reset()),
        accountRecoveryRepositoryProvider.overrideWithValue(_Recovery()),
      ];

  void phone(WidgetTester tester) {
    tester.view.physicalSize = const Size(1170, 2532);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
  }

  Future<void> fillAndSubmit(WidgetTester tester, {required String email, required String code, required String password}) async {
    await tester.enterText(find.byKey(const ValueKey('signup-email')), email);
    await tester.enterText(find.byKey(const ValueKey('signup-code')), code);
    await tester.enterText(find.byKey(const ValueKey('signup-password')), password);
    await tester.enterText(find.byKey(const ValueKey('signup-confirm')), password);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const ValueKey('signup-submit')));
    await tester.tap(find.byKey(const ValueKey('signup-submit')));
    await tester.pumpAndSettle();
  }

  for (final locale in const [Locale('en'), Locale('ar')]) {
    testWidgets('both doors are under Sign in, and the two old controls are gone (${locale.languageCode})', (tester) async {
      phone(tester);
      await tester.pumpWidget(_app(overrides(), locale: locale));
      await tester.pump();
      final l10n = await L10n.delegate.load(locale);
      if (locale.languageCode == 'en') {
        expect(l10n.recoveryOpen, 'Forgot your password?');
        expect(l10n.signupOpen, 'First time? Set up your account');
      }
      expect(find.text(l10n.recoveryOpen), findsOneWidget);
      expect(find.text(l10n.signupOpen), findsOneWidget);
      expect(find.text('Parents: trouble signing in?'), findsNothing);
      // 2026-12-19: nothing else under the Sign in button -- no privacy / terms / help / contact line.
      for (final k in const ['legal-privacy', 'legal-terms', 'legal-support-help', 'legal-support-email']) {
        expect(find.byKey(ValueKey(k)), findsNothing, reason: k);
      }
      expect(find.text('New parent? Create your account'), findsNothing);
      // Below the Sign in button, forgot first.
      final signInY = tester.getTopLeft(find.text(l10n.signInAction).first).dy;
      final forgotY = tester.getTopLeft(find.text(l10n.recoveryOpen)).dy;
      final firstY = tester.getTopLeft(find.text(l10n.signupOpen)).dy;
      expect(forgotY, greaterThan(signInY));
      expect(firstY, greaterThan(forgotY));
      // The two buttons say what they are: no hint paragraph under them.
      expect(find.byKey(const ValueKey('staff-reset-hint')), findsNothing);
    });
  }

  testWidgets('"Forgot your password?" goes straight to "Get back into your account", with its options', (tester) async {
    phone(tester);
    await tester.pumpWidget(_app(overrides()));
    await tester.tap(find.byKey(const ValueKey('account-recovery-open')));
    await tester.pumpAndSettle();
    expect(find.byType(AccountRecoveryScreen), findsOneWidget);
    expect(find.text('Get back into your account'), findsOneWidget);
    expect(find.byKey(const ValueKey('recovery-forgot-password')), findsOneWidget);
    expect(find.byKey(const ValueKey('recovery-forgot-email')), findsNothing, reason: 'WhatsApp is off in this stub');
    expect(find.byKey(const ValueKey('recovery-have-code')), findsOneWidget);
    // Nothing is promised to a teacher: the parent-only e-mail is said to be the parents'.
    expect(find.text('Parents: we\'ll e-mail a code to the address you sign in with.'), findsOneWidget);
  });

  testWidgets('a parent: "First time?" opens the one form; a parent\'s code is a parent\'s sign-up and signs in', (tester) async {
    phone(tester);
    final signup = _Signup();
    final reset = _Reset();
    await tester.pumpWidget(_app(overrides(signup: signup, reset: reset)));
    await tester.tap(find.byKey(const ValueKey('parent-signup-open')));
    await tester.pumpAndSettle();
    expect(find.byType(ParentSignupScreen), findsOneWidget);
    expect(find.text('Set up your account'), findsOneWidget);
    for (final key in ['signup-email', 'signup-code', 'signup-password', 'signup-confirm', 'signup-submit']) {
      expect(find.byKey(ValueKey(key)), findsOneWidget, reason: key);
    }

    await fillAndSubmit(tester, email: 'parent@example.test', code: '482913', password: 'long-password-1');
    expect(signup.verified, ['parent@example.test 482913 long-password-1']);
    expect(reset.completed, isEmpty, reason: 'accepted as a parent\'s code: nothing else is tried');
    expect(signIns, ['parent@example.test long-password-1']);
    expect(find.byType(ParentSignupScreen), findsNothing);
    expect(find.byType(SignInScreen), findsOneWidget);
  });

  testWidgets('a teacher: the same door; a code that is not a parent\'s is tried as the supervisor\'s set-up code and signs in', (tester) async {
    phone(tester);
    final signup = _Signup(refuse: 'AUTH.SIGNUP_CODE_INVALID');
    final reset = _Reset();
    await tester.pumpWidget(_app(overrides(signup: signup, reset: reset)));
    await tester.tap(find.byKey(const ValueKey('parent-signup-open')));
    await tester.pumpAndSettle();
    expect(find.byType(ParentSignupScreen), findsOneWidget);

    await fillAndSubmit(tester, email: 'teacher@example.test', code: '735201', password: 'teacher-pass');
    expect(reset.completed, ['teacher@example.test 735201 teacher-pass']);
    expect(signIns, ['teacher@example.test teacher-pass']);
    expect(find.byType(SignInScreen), findsOneWidget);
  });

  testWidgets('a teacher is not made to tick the family documents: unticked, only the supervisor\'s code is tried', (tester) async {
    phone(tester);
    final signup = _Signup(legal: const [_terms, _conduct]);
    final reset = _Reset();
    await tester.pumpWidget(_app(overrides(signup: signup, reset: reset)));
    await tester.tap(find.byKey(const ValueKey('parent-signup-open')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('signup-ticks-hint')), findsNothing, reason: 'no instruction line above the boxes');
    expect(find.byKey(const ValueKey('signup-legal-terms_family')), findsOneWidget);
    expect(find.byKey(const ValueKey('signup-legal-code_of_conduct')), findsOneWidget);

    await fillAndSubmit(tester, email: 'teacher@example.test', code: '735201', password: 'teacher-pass');
    expect(signup.verified, isEmpty, reason: 'no parent sign-up without the parent\'s ticks');
    expect(reset.completed, ['teacher@example.test 735201 teacher-pass']);
    expect(signIns, ['teacher@example.test teacher-pass']);
  });

  testWidgets('one document listed: one box and its label, with no instruction line above it', (tester) async {
    phone(tester);
    await tester.pumpWidget(_app(overrides(signup: _Signup(legal: const [_terms]))));
    await tester.tap(find.byKey(const ValueKey('parent-signup-open')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('signup-ticks-hint')), findsNothing);
    expect(find.byKey(const ValueKey('signup-legal-terms_family')), findsOneWidget);
    expect(find.byKey(const ValueKey('signup-legal-code_of_conduct')), findsNothing);
  });

  testWidgets('a parent who forgot the boxes: nothing signs in and the form stays', (tester) async {
    phone(tester);
    final signup = _Signup(legal: const [_terms, _conduct]);
    final reset = _Reset(accepts: false);
    await tester.pumpWidget(_app(overrides(signup: signup, reset: reset)));
    await tester.tap(find.byKey(const ValueKey('parent-signup-open')));
    await tester.pumpAndSettle();
    await fillAndSubmit(tester, email: 'parent@example.test', code: '482913', password: 'long-password-1');
    expect(signup.verified, isEmpty);
    expect(signIns, isEmpty);
    expect(find.byType(ParentSignupScreen), findsOneWidget);
  });

  testWidgets('a wrong code that is nobody\'s: nothing signs in and the parent\'s own refusal is shown', (tester) async {
    phone(tester);
    final refusing = _Signup(refuse: 'AUTH.SIGNUP_CODE_INVALID');
    await tester.pumpWidget(_app(overrides(signup: refusing, reset: _Reset(accepts: false))));
    await tester.tap(find.byKey(const ValueKey('parent-signup-open')));
    await tester.pumpAndSettle();
    await fillAndSubmit(tester, email: 'parent@example.test', code: '000000', password: 'long-password-1');
    expect(signIns, isEmpty);
    expect(find.text('The e-mail and the code do not match. Check that the e-mail is typed correctly and that you are using the code you were sent.'), findsOneWidget);
  });
}
