import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../../app/providers.dart';
import '../../../core/network/api_config.dart';
import '../domain/management_home.dart';
import 'admin_web_config.dart';

/// Admin Web's own storage keys (apps/admin-web/src/core/auth/tokens.ts). The Management tabs show the real
/// Admin Web pages, signed in with the web's OWN session: sharing the app's refresh token would make the two
/// rotate each other out (token-reuse protection signs both out), so the page signs in once on its own.
const adminWebTabKey = 'jawwid.admin.refresh';
const adminWebDeviceKey = 'jawwid.admin.refresh.persistent';

/// The JavaScript that ends the web's server-side session from inside the page, best effort, then reports done.
/// Pure so a test can hold it: it must carry no secret of its own (the token is read from the page's storage).
String adminWebLogoutScript(String apiBaseUrl) {
  final api = jsonEncode(apiBaseUrl.replaceAll(RegExp(r'/+$'), ''));
  return '''
(async () => {
  try {
    const api = $api;
    const r = sessionStorage.getItem('$adminWebTabKey') || localStorage.getItem('$adminWebDeviceKey');
    if (r) {
      const t = await fetch(api + '/auth/refresh', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({refreshToken: r}), credentials: 'omit'}).then((x) => x.json());
      if (t && t.accessToken) await fetch(api + '/auth/logout', {method: 'POST', headers: {Authorization: 'Bearer ' + t.accessToken}, credentials: 'omit'});
    }
  } catch (e) {}
  AppDone.postMessage('done');
})();
''';
}

/// Holds the live Admin Web views, and takes everything they stored away when the app account signs out.
class AdminWebSession {
  AdminWebSession(this._config);

  final AdminWebConfig? _config;
  final _controllers = <Object, WebViewController>{};
  final _done = StreamController<void>.broadcast();

  AdminWebConfig? get config => _config;

  WebViewController controllerFor(ManageArea area) => _controllers.putIfAbsent(
    area,
    () => _create(_config!.page(area.webPath)),
  );

  /// A temporary stand-in page of a home row (fixed list, with its filter in the query).
  WebViewController controllerForPage(ManageWebPage page) =>
      _controllers.putIfAbsent(
        page,
        () => _create(_config!.page(page.path, query: page.query)),
      );

  /// A temporary stand-in page of a department tab. The caller has already checked [path] against its fixed list.
  WebViewController controllerForPath(String path, Map<String, String> query) =>
      _controllers.putIfAbsent(
        '$path?${Uri(queryParameters: query.isEmpty ? null : query).query}',
        () => _create(_config!.page(path, query: query)),
      );

  WebViewController _create(Uri start) {
    final config = _config!;
    return WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..addJavaScriptChannel(
        'AppDone',
        onMessageReceived: (_) => _done.add(null),
      )
      ..setNavigationDelegate(
        NavigationDelegate(
          // Admin Web stays on its own origin; any other address is not this screen's business.
          onNavigationRequest: (request) {
            if (!request.isMainFrame) return NavigationDecision.navigate;
            final uri = Uri.tryParse(request.url);
            return uri != null &&
                    (config.owns(uri) || request.url == 'about:blank')
                ? NavigationDecision.navigate
                : NavigationDecision.prevent;
          },
        ),
      )
      ..loadRequest(start);
  }

  /// Signing out of the app signs out of the pages it hosts: end the web session server-side (best effort,
  /// four seconds at most), then wipe what the pages stored, then leave them blank.
  Future<void> endAll() async {
    final controllers = _controllers.values.toList();
    _controllers.clear();
    for (final c in controllers) {
      try {
        final finished = _done.stream.first.timeout(
          const Duration(seconds: 4),
          onTimeout: () {},
        );
        await c.runJavaScript(
          adminWebLogoutScript(ApiConfig.configuredBaseUrl),
        );
        await finished;
      } catch (_) {
        // The page may not be loaded: the wipe below is the part that must happen.
      }
      try {
        await c.clearLocalStorage();
        await c.clearCache();
        await c.loadRequest(Uri.parse('about:blank'));
      } catch (_) {}
    }
    await WebViewCookieManager().clearCookies();
  }
}

final adminWebSessionProvider = Provider<AdminWebSession>((ref) {
  final config = AdminWebConfig.fromEnvironment(
    apiBaseUrl: ApiConfig.isConfigured ? ApiConfig.configuredBaseUrl : null,
  );
  final session = AdminWebSession(config);
  // The account goes away -> so does everything its pages held.
  ref.listen(authControllerProvider.select((s) => s.user), (previous, next) {
    if (previous != null && (next == null || next.id != previous.id))
      unawaited(session.endAll());
  });
  return session;
});
