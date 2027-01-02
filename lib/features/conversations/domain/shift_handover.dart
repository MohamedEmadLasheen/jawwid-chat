/// Shift handover (owner, 2026-12-08): a primary supervisor's chats held by a substitute until the primary takes them
/// back or her manager ends it. No dates. Who may start or end one is the server's decision.
class ShiftHandover {
  const ShiftHandover({
    required this.id,
    required this.primaryStaffId,
    required this.primaryName,
    required this.substituteStaffId,
    required this.substituteName,
  });

  final String id;
  final String primaryStaffId;
  final String primaryName;
  final String substituteStaffId;
  final String substituteName;

  static ShiftHandover? fromWire(Object? raw) {
    if (raw is! Map) return null;
    String? s(String key) =>
        raw[key] is String && (raw[key] as String).isNotEmpty
        ? raw[key] as String
        : null;
    final id = s('id');
    final primary = s('primaryStaffId');
    final substitute = s('substituteStaffId');
    if (id == null || primary == null || substitute == null) return null;
    return ShiftHandover(
      id: id,
      primaryStaffId: primary,
      primaryName: s('primaryName') ?? '',
      substituteStaffId: substitute,
      substituteName: s('substituteName') ?? '',
    );
  }
}

class StaffPick {
  const StaffPick({required this.id, required this.name});

  final String id;
  final String name;
}

/// `GET /org/shift-handovers/candidates`: whose chats the viewer may hand over, and to whom. Empty primaries means the
/// viewer has nothing to hand over (the server's answer, not a role name).
class HandoverCandidates {
  const HandoverCandidates({
    this.primaries = const [],
    this.substitutes = const [],
  });

  final List<StaffPick> primaries;
  final List<StaffPick> substitutes;

  static HandoverCandidates fromWire(Object? raw) {
    List<StaffPick> picks(Object? list) => [
      if (list is List)
        for (final p in list)
          if (p is Map && p['id'] is String && p['name'] is String)
            StaffPick(id: p['id'] as String, name: p['name'] as String),
    ];
    if (raw is! Map) return const HandoverCandidates();
    return HandoverCandidates(
      primaries: picks(raw['primaries']),
      substitutes: picks(raw['substitutes']),
    );
  }
}

/// One cover (`GET /me/cover`): [canExtend] and [canEnd] are the server's answers for THIS viewer.
class CoverInfo {
  const CoverInfo({
    required this.id,
    required this.supervisorName,
    required this.backupName,
    required this.status,
    this.canExtend = false,
    this.canEnd = false,
  });

  final String id;
  final String supervisorName;
  final String backupName;

  /// `scheduled | active | ended`.
  final String status;
  final bool canExtend;
  final bool canEnd;

  static CoverInfo? fromWire(Object? raw) {
    if (raw is! Map || raw['id'] is! String) return null;
    String name(Object? who) =>
        who is Map && who['name'] is String ? who['name'] as String : '';
    return CoverInfo(
      id: raw['id'] as String,
      supervisorName: name(raw['supervisor']),
      backupName: name(raw['backup']),
      status: raw['status'] is String ? raw['status'] as String : 'active',
      canExtend: raw['canExtend'] == true,
      canEnd: raw['canEnd'] == true,
    );
  }
}

/// `GET /me/cover`: the cover the viewer is away under ([away]) and the covers she works ([covering]).
class MyCover {
  const MyCover({this.away, this.covering = const []});

  final CoverInfo? away;
  final List<CoverInfo> covering;

  static MyCover fromWire(Object? raw) {
    if (raw is! Map) return const MyCover();
    return MyCover(
      away: CoverInfo.fromWire(raw['away']),
      covering: [
        if (raw['covering'] is List)
          for (final c in raw['covering'] as List) ?CoverInfo.fromWire(c),
      ],
    );
  }
}
