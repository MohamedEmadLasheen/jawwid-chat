/// Tolerant JSON readers for the Academy wire models: an unexpected or missing field never throws, it reads as
/// "absent" (the server decides what exists; the client only draws what it is told).
Map<String, Object?> asMap(Object? v) => v is Map ? Map<String, Object?>.from(v) : const {};

List<Map<String, Object?>> asMapList(Object? v) => v is List ? [for (final e in v) if (e is Map) Map<String, Object?>.from(e)] : const [];

String? asStr(Object? v) => v is String ? v : null;

int asInt(Object? v, [int fallback = 0]) => v is num ? v.toInt() : fallback;

int? asIntOrNull(Object? v) => v is num ? v.toInt() : null;

bool asBool(Object? v) => v == true;
