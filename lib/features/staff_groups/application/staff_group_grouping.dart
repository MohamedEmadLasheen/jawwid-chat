import '../../../design/widgets/searchable_picker.dart';
import '../data/staff_group_repository.dart';

/// Turns the candidate list into picker options grouped by department: staff by their department (people with none
/// under [otherStaffLabel]), teachers last under [teachersLabel]. A person already chosen (or already a member) is
/// left out. A parent can never appear: [StaffGroupPerson.fromJson] drops anything that is not staff or a teacher, and
/// this re-checks the kind so a hand-built list cannot sneak one in either.
List<PickerOption<StaffGroupPerson>> groupedPickerOptions(
  List<StaffGroupPerson> people, {
  required Set<String> excludeIds,
  required String teachersLabel,
  required String otherStaffLabel,
}) {
  String heading(StaffGroupPerson p) =>
      p.isTeacher ? teachersLabel : (p.department ?? otherStaffLabel);
  int rank(StaffGroupPerson p) => p.isTeacher ? 2 : (p.department == null ? 1 : 0);

  final eligible = [
    for (final p in people)
      if ((p.actorKind == 'staff' || p.actorKind == 'teacher') && !excludeIds.contains(p.actorId)) p,
  ]..sort((a, b) {
      final byRank = rank(a).compareTo(rank(b));
      if (byRank != 0) return byRank;
      final byHeading = heading(a).compareTo(heading(b));
      return byHeading != 0 ? byHeading : a.name.compareTo(b.name);
    });

  return [
    for (final p in eligible)
      PickerOption(
        value: p,
        label: p.name,
        hint: [heading(p), if (p.roleLabel != null) p.roleLabel!].join(' · '),
      ),
  ];
}
