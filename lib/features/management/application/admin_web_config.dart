/// Where the signed-in Admin Web lives, for the Management tabs that show its real pages.
///
/// `--dart-define=JAWWID_ADMIN_WEB_URL=https://admin.example.com` sets it. When it is not set it is derived
/// from the API address by the convention the deploy uses (`https://api.<domain>/api/v1` -> `https://admin.<domain>`).
/// When neither works there is no address, and the tabs say so instead of guessing a host.
class AdminWebConfig {
  const AdminWebConfig._(this.origin);

  /// `scheme://host[:port]`, no path; always https for a real host.
  final Uri origin;

  static const _key = 'JAWWID_ADMIN_WEB_URL';

  static AdminWebConfig? fromEnvironment({String? apiBaseUrl}) => resolve(
    explicit: const String.fromEnvironment(_key),
    apiBaseUrl: apiBaseUrl,
  );

  /// Pure, for tests: [explicit] wins; else the API host with a leading `api.` swapped for `admin.`.
  static AdminWebConfig? resolve({String? explicit, String? apiBaseUrl}) {
    final fromDefine = _origin(explicit);
    if (fromDefine != null) return AdminWebConfig._(fromDefine);
    final api = apiBaseUrl == null ? null : Uri.tryParse(apiBaseUrl);
    if (api == null || !api.hasAuthority || !api.host.startsWith('api.'))
      return null;
    final derived = _origin(
      api
          .replace(host: 'admin.${api.host.substring(4)}', path: '', query: '')
          .toString(),
    );
    return derived == null ? null : AdminWebConfig._(derived);
  }

  static Uri? _origin(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    final uri = Uri.tryParse(raw);
    if (uri == null || !uri.hasAuthority || uri.host.isEmpty) return null;
    // Plain http only for a developer's own machine.
    final local =
        uri.host == 'localhost' ||
        uri.host == '127.0.0.1' ||
        uri.host == '10.0.2.2';
    if (uri.scheme != 'https' && !(local && uri.scheme == 'http')) return null;
    return Uri(
      scheme: uri.scheme,
      host: uri.host,
      port: uri.hasPort ? uri.port : null,
    );
  }

  /// A page of Admin Web, e.g. `/schedule`, in embedded mode: the app has its own bottom bar, so the web leaves
  /// out its tab bar (Admin Web `core/embedded.ts`).
  Uri page(String path, {Map<String, String> query = const {}}) =>
      origin.replace(path: path, queryParameters: {...query, 'embedded': '1'});

  /// Whether the WebView may stay on [uri]: this origin only. Everything else opens outside the app.
  bool owns(Uri uri) =>
      uri.scheme == origin.scheme &&
      uri.host == origin.host &&
      (uri.hasPort ? uri.port : null) == (origin.hasPort ? origin.port : null);
}

/// The Admin Web pages a Management tab may show. A fixed list: a route parameter never becomes a path.
enum ManageArea {
  schedule('/schedule'),
  home('/today'),
  // Role tabs (flag off by default): Admin Web's own pages stand in until a native screen exists.
  payroll('/payroll'),
  sales('/trials'),
  teachers('/teachers'),
  students('/students'),
<<<<<<< HEAD
  payments('/payments');
=======
  payments('/payments'),
  // Notification deep links (2027-01-02): the web's own applicant pages stand in until native screens exist.
  applicants('/teachers/applicants'),
  hiring('/hiring'),
  // الأكاديمية > الناس والأقسام (AcademyRoutes.people, TEMPORARY): the web's organization page stands in.
  organization('/organization');
>>>>>>> origin/feat/mgmt-academy

  const ManageArea(this.webPath);
  final String webPath;

  static ManageArea? tryParse(String? name) {
    for (final area in values) {
      if (area.name == name) return area;
    }
    return null;
  }
}
