import 'package:dio/dio.dart';

import '../../shared/models/legal.dart';
import '../data/repositories.dart';
import '../errors/app_error.dart';
import '../logging/redacting_logger.dart';
import '../storage/secure_token_store.dart';
import 'api_client.dart';
import 'api_config.dart';
import 'error_mapper.dart';

/// Bridges the token store to [ApiClient], and routes a terminal auth failure back to
/// whoever owns the session.
///
/// ## THE SINGLE-TOKEN-AUTHORITY RULE
///
/// **There is exactly one of these per session, and every authenticated consumer shares it.**
/// The HTTP client shares it today; realtime and push registration must share it when they
/// arrive. Do not give any consumer its own token provider, its own refresh call, or its own
/// copy of the refresh token.
///
/// This is not a style preference. `POST /auth/refresh` ROTATES: the presented refresh token
/// is retired as it is used, and presenting an already-rotated one is read as theft —
/// `AuthService.handleRefreshReuse` then revokes **every live session on the account**, not
/// just the offending one. Two independent refreshers on one device are therefore not a race
/// that costs a retry; they are a race that signs the user out of every device they own.
///
/// The refresh is single-flighted HERE, in the one object every consumer shares. [ApiClient]
/// also single-flights its own 401s, but that only ever covered HTTP: the realtime socket
/// renews a refused handshake by calling [refresh] on this same instance, and an app resuming
/// after its access token expired does both at once -- the socket reconnects and a screen
/// reloads. Two exchanges of one refresh token is the reuse above, and before this the second
/// one revoked every session on the account.
class StoredTokenProvider implements TokenProvider, RenewalReporting {
  StoredTokenProvider({
    required TokenStore store,
    required AuthRepository auth,
    required Future<void> Function(AppError) onEnded,
    Future<Renewal> Function(Future<Renewal> Function() exchange)? exclusive,
    void Function(LegalStatus legal)? onLegal,
    List<Duration> retryDelays = const [Duration(seconds: 1), Duration(seconds: 3)],
  })  : _store = store,
        _retryDelays = retryDelays,
        _auth = auth,
        _onEnded = onEnded,
        _exclusive = exclusive,
        _onLegal = onLegal;

  final TokenStore _store;

  /// Pauses before each retry of an ambiguous refresh failure (so: attempts = delays + 1).
  final List<Duration> _retryDelays;
  final AuthRepository _auth;
  final Future<void> Function(AppError) _onEnded;

  /// PD-28: runs one whole exchange -- read the refresh token, present it, store the next --
  /// so that no other holder of the same token can interleave. Only the browser store needs
  /// it (its tabs may share a token); null runs the exchange directly.
  final Future<Renewal> Function(Future<Renewal> Function() exchange)? _exclusive;

  /// PD-58: a refreshed token pair's `legal` block, handed on when the server sent one, so a
  /// version published while the app is open reaches the gate at the next renewal.
  final void Function(LegalStatus legal)? _onLegal;

  /// Empty means none: the PD-28 browser store keeps the access token in memory only, so after
  /// a reload it has a refresh token and no access token. No header is sent, the API answers
  /// 401, and the session is renewed the ordinary way.
  @override
  Future<String?> accessToken() async {
    final token = (await _store.read())?.accessToken;
    return token == null || token.isEmpty ? null : token;
  }

  Future<Renewal>? _inFlight;

  @override
  Future<String?> refresh() async => (await renew()).token;

  @override
  Future<Renewal> renew() {
    final existing = _inFlight;
    if (existing != null) return existing;

    final exclusive = _exclusive;
    final flight = (exclusive == null ? _exchange() : exclusive(_exchange))
        .whenComplete(() => _inFlight = null);
    _inFlight = flight;
    return flight;
  }

  Future<Renewal> _exchange() async {
    final session = await _store.read();
    if (session == null) return const Renewal.ended();

    // STAY SIGNED IN. A session ends here only on a DEFINITIVE refusal from the server (the
    // refresh token is unknown or revoked, the account is disabled or locked). Anything
    // ambiguous -- a read timeout, a dropped connection, a 5xx -- keeps the session and is
    // retried with the SAME refresh token: the server answers a replay of the previous token
    // within a grace window by continuing the chain (it never reads it as theft), so a lost
    // reply costs a retry, not a sign-out.
    AppError? last;
    for (var attempt = 0; attempt <= _retryDelays.length; attempt++) {
      if (attempt > 0) await Future<void>.delayed(_retryDelays[attempt - 1]);
      try {
        final renewed = await _auth.refresh(session.refreshToken);
        await _store.write(renewed);
        final legal = renewed.legal;
        if (legal != null) _onLegal?.call(legal);
        return Renewal.renewed(renewed.accessToken);
      } on AppError catch (error) {
        if (error.terminatesSession) return const Renewal.ended();
        // Provably never arrived (no connection, or turned away unprocessed): nothing was
        // rotated, so there is nothing to retry now; the session is intact for next time.
        if (error.neverReachedServer) return Renewal.unreachable(error);
        last = error;
      } catch (error) {
        // Not an AppError (a reply that did not decode, a keystore write that failed after
        // the server rotated): ambiguous, so the session is kept and the same token retried.
        last = AppError(AppErrorKind.unknown, debugDetail: error.runtimeType.toString());
      }
    }
    // Still ambiguous after the retries (a long outage): keep the session, fail the request
    // as "no network"; the next request renews again.
    return Renewal.unreachable(last!);
  }

  @override
  Future<void> onSessionEnded(AppError error) => _onEnded(error);
}

/// The transport for the **public** half of the auth plane: `POST /auth/login` and
/// `POST /auth/refresh`.
///
/// ## Why this exists rather than reusing [ApiClient]
///
/// [ApiClient] answers a 401 by refreshing and replaying. That is right for a protected
/// route and catastrophic for `/auth/refresh` itself:
///
/// ```
/// AuthRepository.refresh()  ->  ApiClient  ->  401
///                           ->  ApiClient._refreshOnce()   (already in flight)
///                           ->  returns the very future that is awaiting this request
/// ```
///
/// The chain then awaits itself and never completes. Fixing the error vocabulary removes
/// today's trigger, but the *shape* would still be there for the next person to hit. So the
/// two routes that must never provoke a refresh are given a transport that has no refresh
/// interceptor to provoke: the recursion is impossible by construction, not by care.
///
/// It is also the honest boundary. These are exactly the routes the backend marks
/// `@Public()` — the only two in the whole application — so "unauthenticated transport" and
/// "public route" are the same line drawn in two places.
///
/// It owns no tokens and coordinates nothing. The single refresh authority remains
/// [StoredTokenProvider]; this only carries the bytes.
class AuthTransport {
  AuthTransport({required Dio dio}) : _dio = dio;

  final Dio _dio;

  /// [headers] exists for exactly one caller: the bounded logout retry, which must present
  /// a credential explicitly BECAUSE this transport has no interceptor to attach one. That
  /// is the whole point — a retry sent here cannot provoke a second refresh, so the sign-out
  /// flow is bounded by construction rather than by a counter somebody has to maintain.
  Future<Response<T>> post<T>(
    String path, {
    Object? data,
    Map<String, String>? headers,
  }) async {
    try {
      return await _dio.post<T>(
        path,
        data: data,
        options: headers == null ? null : Options(headers: headers),
      );
    } catch (error) {
      throw ErrorMapper.map(error);
    }
  }

  /// PD-25: the one public read, `GET /auth/recovery/options`.
  Future<Response<T>> get<T>(String path) async {
    try {
      return await _dio.get<T>(path);
    } catch (error) {
      throw ErrorMapper.map(error);
    }
  }
}

/// Builds the public-route transport. Same base options as [buildApiClient], deliberately
/// **without** the token and refresh interceptors.
AuthTransport buildAuthTransport({
  required ApiConfig config,
  HttpClientAdapter? adapter,
}) {
  final dio = Dio(_baseOptions(config));
  if (adapter != null) dio.httpClientAdapter = adapter;
  return AuthTransport(dio: dio);
}

BaseOptions _baseOptions(ApiConfig config) => BaseOptions(
      baseUrl: config.baseUrl,
      connectTimeout: config.connectTimeout,
      receiveTimeout: config.receiveTimeout,
      sendTimeout: config.sendTimeout,
      contentType: Headers.jsonContentType,
      responseType: ResponseType.json,
      // Let every status through to the error mapper, which owns the taxonomy. Dio's own
      // 2xx-only default would classify a 403 as a transport failure.
      validateStatus: (status) => status != null && status >= 200 && status < 300,
    );

/// Builds the configured, authenticated HTTP client.
///
/// **`Authorization: Bearer` is the only credential this client sends**, and [TokenProvider]
/// is the only thing that can produce one. There is deliberately no way to pass an identity
/// in alongside it: the backend derives the actor exclusively from the verified token
/// (AUTH-INV-1), so a second identity channel could only ever be a client asserting something
/// the server does not read. Do not add one back.
ApiClient buildApiClient({
  required ApiConfig config,
  required TokenProvider tokens,
  RedactingLogger logger = const RedactingLogger(),
  HttpClientAdapter? adapter,
  void Function(AppError error)? onTermsNotAccepted,
}) {
  final dio = Dio(_baseOptions(config));

  if (adapter != null) dio.httpClientAdapter = adapter;

  return ApiClient(dio: dio, tokens: tokens, logger: logger, onTermsNotAccepted: onTermsNotAccepted);
}
