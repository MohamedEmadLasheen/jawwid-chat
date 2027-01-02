import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../chat_info/data/chat_info_repository.dart';
import '../../chat_info/domain/chat_info_models.dart' show TeacherCandidate;
import '../../chat_info/presentation/info_common.dart';
import '../data/students_mgmt_repository.dart';
import 'subject_times_editor.dart';

/// The write sheets of the management student page. Each one sends what the Admin Web's dialog sends, shows the
/// server's refusal in its own words, and pops `true` when the server accepted. Whether a sheet is OFFERED at all is the
/// server's flag, decided by the caller; nothing here is a role check.

/// A sheet frame: title, optional hint, the fields, the server's refusal, and one action button.
class _Frame extends StatelessWidget {
  const _Frame({required this.title, this.hint, required this.children, required this.error, required this.busy, required this.actionKey, required this.actionLabel, required this.onAction});

  final String title;
  final String? hint;
  final List<Widget> children;
  final String? error;
  final bool busy;
  final Key actionKey;
  final String actionLabel;
  final VoidCallback onAction;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(title, style: Theme.of(context).textTheme.titleLarge),
        if (hint != null) InfoNote(hint!),
        ...children,
        if (error != null) InfoNote(error!, error: true),
        const SizedBox(height: Spacing.spacing3),
        FilledButton(key: actionKey, onPressed: busy ? null : onAction, child: Text(busy ? l10n.smSaving : actionLabel)),
      ]),
    );
  }
}

/// Runs a write; pops true on success, else shows the refusal.
mixin _Writes<T extends StatefulWidget> on State<T> {
  bool busy = false;
  String? error;

  Future<void> run(Future<void> Function() write) async {
    final l10n = L10n.of(context);
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await write();
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) {
        setState(() {
          busy = false;
          error = refusalText(e, l10n);
        });
      }
    }
  }
}

/// A reason is required: void a subscription, revoke an exception, correct the carried-over package.
class ReasonSheet extends StatefulWidget {
  const ReasonSheet({super.key, required this.title, this.hint, required this.actionLabel, required this.onSubmit});
  final String title;
  final String? hint;
  final String actionLabel;
  final Future<void> Function(String reason) onSubmit;

  @override
  State<ReasonSheet> createState() => _ReasonSheetState();
}

class _ReasonSheetState extends State<ReasonSheet> with _Writes<ReasonSheet> {
  final _reason = TextEditingController();
  bool _tried = false;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _Frame(
      title: widget.title,
      hint: widget.hint,
      error: error,
      busy: busy,
      actionKey: const ValueKey('sm-reason-save'),
      actionLabel: widget.actionLabel,
      onAction: () {
        setState(() => _tried = true);
        if (_reason.text.trim().isEmpty) return;
        run(() => widget.onSubmit(_reason.text.trim()));
      },
      children: [
        TextField(key: const ValueKey('sm-reason-field'), controller: _reason, maxLength: 500, minLines: 2, maxLines: 4, decoration: InputDecoration(labelText: l10n.smReason, errorText: _tried && _reason.text.trim().isEmpty ? l10n.smRequired : null)),
      ],
    );
  }
}

/// Lessons and a reason: exceptional lessons for a student or for one of its subjects.
class ExtraLessonsSheet extends StatefulWidget {
  const ExtraLessonsSheet({super.key, required this.title, required this.onSubmit});
  final String title;
  final Future<void> Function(int lessons, String reason) onSubmit;

  @override
  State<ExtraLessonsSheet> createState() => _ExtraLessonsSheetState();
}

class _ExtraLessonsSheetState extends State<ExtraLessonsSheet> with _Writes<ExtraLessonsSheet> {
  final _lessons = TextEditingController(text: '1');
  final _reason = TextEditingController();
  bool _tried = false;

  @override
  void dispose() {
    _lessons.dispose();
    _reason.dispose();
    super.dispose();
  }

  int? get _n {
    final n = int.tryParse(_lessons.text.trim());
    return n != null && n >= 1 && n <= 100 ? n : null;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _Frame(
      title: widget.title,
      error: error,
      busy: busy,
      actionKey: const ValueKey('sm-extra-save'),
      actionLabel: l10n.smExtraLessons,
      onAction: () {
        setState(() => _tried = true);
        if (_n == null || _reason.text.trim().isEmpty) return;
        run(() => widget.onSubmit(_n!, _reason.text.trim()));
      },
      children: [
        TextField(key: const ValueKey('sm-extra-lessons'), controller: _lessons, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.smLessons, errorText: _tried && _n == null ? l10n.smExtraLessonsInvalid : null)),
        TextField(key: const ValueKey('sm-extra-reason'), controller: _reason, maxLength: 500, minLines: 2, maxLines: 4, decoration: InputDecoration(labelText: l10n.smReason, errorText: _tried && _reason.text.trim().isEmpty ? l10n.smRequired : null)),
      ],
    );
  }
}

/// Add a subscription (`POST /learners/:id/subscriptions`): lessons, a plan length, a start day, a reason.
class AddSubscriptionSheet extends StatefulWidget {
  const AddSubscriptionSheet({super.key, required this.learnerId, required this.repository});
  final String learnerId;
  final StudentsMgmtRepository repository;

  @override
  State<AddSubscriptionSheet> createState() => _AddSubscriptionSheetState();
}

class _AddSubscriptionSheetState extends State<AddSubscriptionSheet> with _Writes<AddSubscriptionSheet> {
  final _lessons = TextEditingController();
  final _reason = TextEditingController();
  int? _plan;
  DateTime? _starts;
  bool _tried = false;

  @override
  void dispose() {
    _lessons.dispose();
    _reason.dispose();
    super.dispose();
  }

  int? get _n {
    final n = int.tryParse(_lessons.text.trim());
    return n != null && n >= 1 && n <= 1000 ? n : null;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _Frame(
      title: l10n.smAddSubscription,
      hint: l10n.smAddSubscriptionHint,
      error: error,
      busy: busy,
      actionKey: const ValueKey('sm-add-sub-save'),
      actionLabel: l10n.smSave,
      onAction: () {
        setState(() => _tried = true);
        if (_n == null || _reason.text.trim().isEmpty) return;
        run(() => widget.repository.addSubscription(widget.learnerId, lessons: _n!, reason: _reason.text, planMonths: _plan, startsOn: _starts == null ? null : calendarDay(_starts!)));
      },
      children: [
        TextField(key: const ValueKey('sm-add-sub-lessons'), controller: _lessons, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.smLessons, errorText: _tried && _n == null ? l10n.smInvalidLessons : null)),
        ListTile(
          key: const ValueKey('sm-add-sub-plan'),
          contentPadding: EdgeInsets.zero,
          title: Text(l10n.smPlanMonths),
          subtitle: Text(_plan == null ? '—' : l10n.smPlanOf(_plan!)),
          trailing: const Icon(Icons.arrow_drop_down),
          onTap: () async {
            final p = await showSearchablePicker<int?>(context, title: l10n.smPlanMonths, selected: _plan, options: [const PickerOption(value: null, label: '—'), for (final m in [1, 3, 6, 12]) PickerOption(value: m, label: l10n.smPlanOf(m))]);
            if (p != null) setState(() => _plan = p.value);
          },
        ),
        ListTile(
          key: const ValueKey('sm-add-sub-starts'),
          contentPadding: EdgeInsets.zero,
          title: Text(l10n.smStartsOnField),
          subtitle: Text(_starts == null ? '—' : dayLabel(context, calendarDay(_starts!))),
          trailing: const Icon(Icons.event_outlined),
          onTap: () async {
            final now = DateTime.now();
            final d = await showDatePicker(context: context, initialDate: _starts ?? now, firstDate: now.subtract(const Duration(days: 7)), lastDate: now.add(const Duration(days: 30)));
            if (d != null) setState(() => _starts = d);
          },
        ),
        TextField(key: const ValueKey('sm-add-sub-reason'), controller: _reason, maxLength: 500, minLines: 2, maxLines: 4, decoration: InputDecoration(labelText: l10n.smReason, errorText: _tried && _reason.text.trim().isEmpty ? l10n.smRequired : null)),
      ],
    );
  }
}

/// Grant an exception (`POST /learners/:id/subscription-exceptions`).
class GrantExceptionSheet extends StatefulWidget {
  const GrantExceptionSheet({super.key, required this.learnerId, required this.repository});
  final String learnerId;
  final StudentsMgmtRepository repository;

  @override
  State<GrantExceptionSheet> createState() => _GrantExceptionSheetState();
}

class _GrantExceptionSheetState extends State<GrantExceptionSheet> with _Writes<GrantExceptionSheet> {
  String _kind = 'balance';
  DateTime? _until;
  final _reason = TextEditingController();
  bool _tried = false;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    String kindName(String k) => switch (k) { 'overdue' => l10n.smKindOverdue, 'both' => l10n.smKindBoth, _ => l10n.smKindBalance };
    return _Frame(
      title: l10n.smGrantException,
      error: error,
      busy: busy,
      actionKey: const ValueKey('sm-grant-save'),
      actionLabel: l10n.smGrantException,
      onAction: () {
        setState(() => _tried = true);
        if (_reason.text.trim().isEmpty || _until == null) return;
        run(() => widget.repository.grantException(widget.learnerId, kind: _kind, reason: _reason.text, validUntil: calendarDay(_until!)));
      },
      children: [
        ListTile(
          key: const ValueKey('sm-grant-kind'),
          contentPadding: EdgeInsets.zero,
          title: Text(l10n.smKindLabel),
          subtitle: Text(kindName(_kind)),
          trailing: const Icon(Icons.arrow_drop_down),
          onTap: () async {
            final p = await showSearchablePicker<String>(context, title: l10n.smKindLabel, selected: _kind, options: [for (final k in ['balance', 'overdue', 'both']) PickerOption(value: k, label: kindName(k))]);
            if (p != null) setState(() => _kind = p.value);
          },
        ),
        TextField(key: const ValueKey('sm-grant-reason'), controller: _reason, maxLength: 500, minLines: 2, maxLines: 4, decoration: InputDecoration(labelText: l10n.smReason, errorText: _tried && _reason.text.trim().isEmpty ? l10n.smRequired : null)),
        ListTile(
          key: const ValueKey('sm-grant-until'),
          contentPadding: EdgeInsets.zero,
          title: Text(l10n.smValidUntil),
          subtitle: Text(_until == null ? (_tried ? l10n.smRequired : '—') : dayLabel(context, calendarDay(_until!))),
          trailing: const Icon(Icons.event_outlined),
          onTap: () async {
            final now = DateTime.now();
            final d = await showDatePicker(context: context, initialDate: _until ?? now.add(const Duration(days: 7)), firstDate: now, lastDate: now.add(const Duration(days: 730)));
            if (d != null) setState(() => _until = d);
          },
        ),
      ],
    );
  }
}

/// Edit the birth and joining dates (`POST /learners/:id/enrollment`); only changed fields are sent; a future day is
/// refused here as on the web, and the server's own refusal is shown as it words it.
class DatesSheet extends StatefulWidget {
  const DatesSheet({super.key, required this.learnerId, required this.birth, required this.joined, required this.repository});
  final String learnerId;
  final String? birth;
  final String? joined;
  final StudentsMgmtRepository repository;

  @override
  State<DatesSheet> createState() => _DatesSheetState();
}

class _DatesSheetState extends State<DatesSheet> with _Writes<DatesSheet> {
  late String? _birth = widget.birth;
  late String? _joined = widget.joined;
  String? _problem;

  Future<void> _pick(bool birth) async {
    final current = parseDay(birth ? _birth : _joined) ?? DateTime.now();
    final d = await showDatePicker(context: context, initialDate: current.isAfter(DateTime.now()) ? DateTime.now() : current, firstDate: DateTime(1900), lastDate: DateTime.now().add(const Duration(days: 1)));
    if (d != null) setState(() => birth ? _birth = calendarDay(d) : _joined = calendarDay(d));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final today = calendarDay(DateTime.now());
    Widget row(bool birth, String label, String? value) => ListTile(
          key: ValueKey(birth ? 'sm-dates-birth' : 'sm-dates-joined'),
          contentPadding: EdgeInsets.zero,
          title: Text(label),
          subtitle: Text(value == null ? '—' : dayLabel(context, value)),
          trailing: value == null ? const Icon(Icons.event_outlined) : TextButton(key: ValueKey(birth ? 'sm-dates-birth-clear' : 'sm-dates-joined-clear'), onPressed: () => setState(() => birth ? _birth = null : _joined = null), child: Text(l10n.smClear)),
          onTap: () => _pick(birth),
        );
    return _Frame(
      title: l10n.smEditDates,
      error: _problem ?? error,
      busy: busy,
      actionKey: const ValueKey('sm-dates-save'),
      actionLabel: l10n.smSave,
      onAction: () {
        if (_joined != null && _joined!.compareTo(today) > 0) return setState(() => _problem = l10n.smJoinedFuture);
        if (_birth != null && _birth!.compareTo(today) > 0) return setState(() => _problem = l10n.smBirthFuture);
        setState(() => _problem = null);
        final birthChanged = _birth != widget.birth, joinedChanged = _joined != widget.joined;
        if (!birthChanged && !joinedChanged) return Navigator.of(context).pop(false);
        run(() => widget.repository.setDates(widget.learnerId, setBirth: birthChanged, birth: _birth, setJoined: joinedChanged, joinedOn: _joined));
      },
      children: [row(false, l10n.smJoinedOn, _joined), row(true, l10n.smBirthDate, _birth)],
    );
  }
}

/// Return now: ends the student's active pause today (`POST /suspensions/:id/end`).
class ReturnNowSheet extends StatefulWidget {
  const ReturnNowSheet({super.key, required this.pauseId, required this.name, required this.repository});
  final String pauseId;
  final String name;
  final ChatInfoRepository repository;

  @override
  State<ReturnNowSheet> createState() => _ReturnNowSheetState();
}

class _ReturnNowSheetState extends State<ReturnNowSheet> with _Writes<ReturnNowSheet> {
  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return _Frame(
      title: l10n.smReturnTitle(widget.name),
      hint: l10n.smReturnHint,
      error: error,
      busy: busy,
      actionKey: const ValueKey('sm-return-save'),
      actionLabel: l10n.smReturnNow,
      onAction: () => run(() => widget.repository.endPause(widget.pauseId)),
      children: const [],
    );
  }
}

/// Enter the package carried over from Core (`POST /learners/:id/carried-over`). Completed above the total needs the
/// confirmation the web asks for; the server decides who may confirm and says so if not.
class EnterPackageSheet extends StatefulWidget {
  const EnterPackageSheet({super.key, required this.learnerId, required this.repository});
  final String learnerId;
  final StudentsMgmtRepository repository;

  @override
  State<EnterPackageSheet> createState() => _EnterPackageSheetState();
}

class _EnterPackageSheetState extends State<EnterPackageSheet> with _Writes<EnterPackageSheet> {
  final _total = TextEditingController();
  final _done = TextEditingController();
  final _plan = TextEditingController();
  bool _confirm = false;
  bool _tried = false;

  @override
  void dispose() {
    for (final c in [_total, _done, _plan]) {
      c.dispose();
    }
    super.dispose();
  }

  int? _i(String v) => RegExp(r'^\d+$').hasMatch(v.trim()) ? int.parse(v.trim()) : null;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final t = _i(_total.text), c = _i(_done.text);
    final months = _plan.text.trim().isEmpty ? null : _i(_plan.text);
    final planBad = _plan.text.trim().isNotEmpty && (months == null || months < 1 || months > 24);
    final ok = t != null && t >= 1 && c != null && !planBad;
    final over = t != null && c != null && c > t;
    return _Frame(
      title: l10n.smEnterPackage,
      error: error,
      busy: busy,
      actionKey: const ValueKey('sm-carry-save'),
      actionLabel: l10n.smSave,
      onAction: () {
        setState(() => _tried = true);
        if (!ok || (over && !_confirm)) return;
        run(() => widget.repository.carryOver(widget.learnerId, total: t, completed: c, planMonths: months, confirmOver: over));
      },
      children: [
        TextField(key: const ValueKey('sm-carry-total'), controller: _total, onChanged: (_) => setState(() {}), keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.smCarriedTotal, errorText: _tried && (t == null || t < 1) ? l10n.smRequired : null)),
        TextField(key: const ValueKey('sm-carry-done'), controller: _done, onChanged: (_) => setState(() {}), keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.smCarriedCompleted, errorText: _tried && c == null ? l10n.smRequired : null)),
        TextField(key: const ValueKey('sm-carry-plan'), controller: _plan, onChanged: (_) => setState(() {}), keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.smPlanMonths, errorText: _tried && planBad ? l10n.smRequired : null)),
        if (over) CheckboxListTile(key: const ValueKey('sm-carry-over'), contentPadding: EdgeInsets.zero, value: _confirm, onChanged: (v) => setState(() => _confirm = v ?? false), title: Text(l10n.smOverConfirm)),
      ],
    );
  }
}

/// Add a package to a subject (`POST /learner-subjects/:id/packages`) and, with it, set its weekly times (PD-102): the
/// subject's current times come filled in and can be changed; with none they are asked for, and a package is not saved
/// without at least one. Clashes with the student's other subjects are caught here, as on the web.
class SubjectPackageSheet extends StatefulWidget {
  const SubjectPackageSheet({super.key, required this.subject, required this.repository, this.subjects = const []});
  final StudentSubjectRow subject;
  final StudentsMgmtRepository repository;

  /// All the student's subjects, for the clash check.
  final List<StudentSubjectRow> subjects;

  @override
  State<SubjectPackageSheet> createState() => _SubjectPackageSheetState();
}

class _SubjectPackageSheetState extends State<SubjectPackageSheet> with _Writes<SubjectPackageSheet> {
  final _lessons = TextEditingController();
  final _note = TextEditingController();
  late final SubjectTimesDraft _times = SubjectTimesDraft(times: widget.subject.times, duration: widget.subject.durationMinutes);
  int? _plan;
  DateTime? _starts;
  bool _tried = false;

  @override
  void dispose() {
    _lessons.dispose();
    _note.dispose();
    _times.dispose();
    super.dispose();
  }

  int? get _n {
    final n = int.tryParse(_lessons.text.trim());
    return n != null && n >= 1 && n <= 1000 ? n : null;
  }

  bool get _clash => clashWithOthers(_times.times, _times.durationBad ? 30 : _times.minutes, widget.subjects, widget.subject.id) != null;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final hasTimes = widget.subject.times.isNotEmpty;
    final name = widget.subject.courseName ?? l10n.smNoCourse;
    return _Frame(
      title: '${hasTimes ? l10n.smAddPackage : l10n.smSetTimes}: $name',
      hint: hasTimes ? null : l10n.smSubjectNoTimesYet,
      error: error,
      busy: busy,
      actionKey: const ValueKey('sm-subj-pkg-save'),
      actionLabel: l10n.smSave,
      onAction: () {
        setState(() => _tried = true);
        if (_n == null || !_times.ok || _clash) return;
        run(() => widget.repository.addSubjectPackage(widget.subject.id, lessons: _n!, planMonths: _plan, startsOn: _starts == null ? null : calendarDay(_starts!), note: _note.text, times: _times.times, durationMinutes: _times.minutes));
      },
      children: [
        TextField(key: const ValueKey('sm-subj-pkg-lessons'), controller: _lessons, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.smLessons, errorText: _tried && _n == null ? l10n.smInvalidLessons : null)),
        _PlanAndStart(plan: _plan, starts: _starts, onPlan: (v) => setState(() => _plan = v), onStarts: (v) => setState(() => _starts = v)),
        SubjectTimesFields(draft: _times, tried: _tried, otherSubjects: widget.subjects, ownId: widget.subject.id, title: name, onChanged: () => setState(() {})),
        TextField(controller: _note, maxLength: 500, minLines: 1, maxLines: 3, decoration: InputDecoration(labelText: l10n.ciNote)),
      ],
    );
  }
}

/// The plan length and the start day of a package: two rows that open the searchable picker and the date picker.
class _PlanAndStart extends StatelessWidget {
  const _PlanAndStart({required this.plan, required this.starts, required this.onPlan, required this.onStarts});
  final int? plan;
  final DateTime? starts;
  final ValueChanged<int?> onPlan;
  final ValueChanged<DateTime> onStarts;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return Column(children: [
      ListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(l10n.smPlanMonths),
        subtitle: Text(plan == null ? '—' : l10n.smPlanOf(plan!)),
        trailing: const Icon(Icons.arrow_drop_down),
        onTap: () async {
          final p = await showSearchablePicker<int?>(context, title: l10n.smPlanMonths, selected: plan, options: [const PickerOption(value: null, label: '—'), for (final m in [1, 3, 6, 12]) PickerOption(value: m, label: l10n.smPlanOf(m))]);
          if (p != null) onPlan(p.value);
        },
      ),
      ListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(l10n.smStartsOnField),
        subtitle: Text(starts == null ? '—' : dayLabel(context, calendarDay(starts!))),
        trailing: const Icon(Icons.event_outlined),
        onTap: () async {
          final now = DateTime.now();
          final d = await showDatePicker(context: context, initialDate: starts ?? now, firstDate: now.subtract(const Duration(days: 7)), lastDate: now.add(const Duration(days: 365)));
          if (d != null) onStarts(d);
        },
      ),
    ]);
  }
}

/// Add a subject (PD-97): the course, the teacher, another supervisor if wanted, its first package and its weekly times,
/// saved together by `POST /learners/:id/subjects`. No commission is made on an added subject (the server's rule). "Same
/// chat" is offered only when the chosen teacher is the student's own and the student's main subject has a chat.
class AddSubjectSheet extends StatefulWidget {
  const AddSubjectSheet({super.key, required this.learnerId, required this.studentTeacherId, required this.subjects, required this.repository, required this.info});
  final String learnerId;
  final String? studentTeacherId;
  final List<StudentSubjectRow> subjects;
  final StudentsMgmtRepository repository;
  final ChatInfoRepository info;

  @override
  State<AddSubjectSheet> createState() => _AddSubjectSheetState();
}

class _AddSubjectSheetState extends State<AddSubjectSheet> with _Writes<AddSubjectSheet> {
  late final Future<List<Object>> _options = Future.wait<Object>([widget.repository.courses(), widget.info.teacherCandidates(), widget.repository.list(const StudentQuery())]);
  final _lessons = TextEditingController();
  final _note = TextEditingController();
  final SubjectTimesDraft _times = SubjectTimesDraft();
  String? _course;
  String? _courseName;
  String? _teacher;
  String? _supervisor;
  bool _sameChat = false;
  int? _plan;
  DateTime? _starts;
  bool _tried = false;

  @override
  void dispose() {
    _lessons.dispose();
    _note.dispose();
    _times.dispose();
    super.dispose();
  }

  int? get _n {
    final n = int.tryParse(_lessons.text.trim());
    return n != null && n >= 1 && n <= 1000 ? n : null;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return FutureBuilder<List<Object>>(
      future: _options,
      builder: (context, snap) {
        if (snap.hasError) return Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: InfoNote(refusalText(snap.error!, l10n), error: true));
        if (!snap.hasData) return const Padding(padding: EdgeInsets.all(Spacing.spacing6), child: Center(child: CircularProgressIndicator()));
        final courses = snap.data![0] as List<NamedRef>;
        final teachers = (snap.data![1] as List<TeacherCandidate>).where((t) => t.pickable).toList();
        final supervisors = (snap.data![2] as StudentList).supervisors;
        final teacherName = teachers.where((t) => t.id == _teacher).map((t) => t.name).firstOrNull;
        final supervisorName = supervisors.where((x) => x.id == _supervisor).map((x) => x.name).firstOrNull;
        final canShareChat = _teacher != null && _teacher == widget.studentTeacherId && widget.subjects.any((s) => s.isPrimary && s.hasChat);
        final clash = clashWithOthers(_times.times, _times.durationBad ? 30 : _times.minutes, widget.subjects, null) != null;
        String? need(bool missing) => _tried && missing ? l10n.smRequired : null;
        return _Frame(
          title: l10n.smAddSubject,
          hint: l10n.smAddSubjectHint,
          error: error,
          busy: busy,
          actionKey: const ValueKey('sm-add-subject-save'),
          actionLabel: l10n.smSave,
          onAction: () {
            setState(() => _tried = true);
            if (_course == null || _teacher == null || _n == null || !_times.ok || clash) return;
            run(() => widget.repository.addSubject(
                  widget.learnerId,
                  NewSubject(
                    courseId: _course!,
                    teacherId: _teacher!,
                    supervisorId: _supervisor,
                    sameChat: canShareChat && _sameChat,
                    lessons: _n!,
                    planMonths: _plan,
                    startsOn: _starts == null ? null : calendarDay(_starts!),
                    note: _note.text,
                    times: _times.times,
                    durationMinutes: _times.minutes,
                  ),
                ));
          },
          children: [
            ListTile(
              key: const ValueKey('sm-add-subject-course'),
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.smSubjectCourse),
              subtitle: Text(_courseName ?? l10n.smChoose, style: need(_course == null) == null ? null : TextStyle(color: Theme.of(context).colorScheme.error)),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: () async {
                final p = await showSearchablePicker<String>(context, title: l10n.smSubjectCourse, selected: _course, options: [for (final c in courses) PickerOption(value: c.id, label: c.name)]);
                if (p != null) {
                  setState(() {
                    _course = p.value;
                    _courseName = courses.firstWhere((c) => c.id == p.value).name;
                  });
                }
              },
            ),
            ListTile(
              key: const ValueKey('sm-add-subject-teacher'),
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.smSubjectTeacher),
              subtitle: Text(teacherName ?? l10n.smChoose, style: need(_teacher == null) == null ? null : TextStyle(color: Theme.of(context).colorScheme.error)),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: () async {
                final p = await showSearchablePicker<String>(context, title: l10n.smSubjectTeacher, selected: _teacher, options: [for (final t in teachers) PickerOption(value: t.id, label: t.name)]);
                if (p != null) {
                  setState(() {
                    _teacher = p.value;
                    if (p.value != widget.studentTeacherId) _sameChat = false;
                  });
                }
              },
            ),
            ListTile(
              key: const ValueKey('sm-add-subject-supervisor'),
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.smSupervisorFilter),
              subtitle: Text(supervisorName ?? l10n.smNoSupervisor),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: () async {
                final p = await showSearchablePicker<String?>(context, title: l10n.smSupervisorFilter, selected: _supervisor, options: [PickerOption(value: null, label: l10n.smNoSupervisor), for (final s in supervisors) PickerOption(value: s.id, label: s.name)]);
                if (p != null) setState(() => _supervisor = p.value);
              },
            ),
            if (canShareChat)
              CheckboxListTile(
                key: const ValueKey('sm-add-subject-samechat'),
                contentPadding: EdgeInsets.zero,
                value: _sameChat,
                onChanged: (v) => setState(() => _sameChat = v ?? false),
                title: Text(l10n.smSubjectSameChat),
                subtitle: Text(l10n.smSubjectSameChatHint),
              ),
            TextField(key: const ValueKey('sm-add-subject-lessons'), controller: _lessons, keyboardType: TextInputType.number, textDirection: TextDirection.ltr, decoration: InputDecoration(labelText: l10n.smLessons, errorText: _tried && _n == null ? l10n.smInvalidLessons : null)),
            _PlanAndStart(plan: _plan, starts: _starts, onPlan: (v) => setState(() => _plan = v), onStarts: (v) => setState(() => _starts = v)),
            SubjectTimesFields(draft: _times, tried: _tried, otherSubjects: widget.subjects, ownId: null, title: _courseName ?? l10n.smSubjectCourse, onChanged: () => setState(() {})),
            TextField(controller: _note, maxLength: 500, minLines: 1, maxLines: 3, decoration: InputDecoration(labelText: l10n.ciNote)),
          ],
        );
      },
    );
  }
}

/// Change a subject's teacher and/or supervisor (`PATCH /learner-subjects/:id`), only what changed.
class ChangeSubjectSheet extends ConsumerStatefulWidget {
  const ChangeSubjectSheet({super.key, required this.subject, required this.repository, required this.info});
  final StudentSubjectRow subject;
  final StudentsMgmtRepository repository;
  final ChatInfoRepository info;

  @override
  ConsumerState<ChangeSubjectSheet> createState() => _ChangeSubjectSheetState();
}

class _ChangeSubjectSheetState extends ConsumerState<ChangeSubjectSheet> with _Writes<ChangeSubjectSheet> {
  late String? _teacher = widget.subject.teacherId;
  late String? _supervisor = widget.subject.supervisorId;
  late final Future<List<TeacherCandidate>> _teachers = widget.info.teacherCandidates();
  late final Future<StudentList> _facets = widget.repository.list(const StudentQuery());

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return FutureBuilder<List<Object>>(
      future: Future.wait<Object>([_teachers, _facets]),
      builder: (context, snap) {
        if (snap.hasError) return Padding(padding: const EdgeInsets.all(Spacing.spacing4), child: InfoNote(refusalText(snap.error!, l10n), error: true));
        if (!snap.hasData) return const Padding(padding: EdgeInsets.all(Spacing.spacing6), child: Center(child: CircularProgressIndicator()));
        final teachers = (snap.data![0] as List<TeacherCandidate>).where((t) => t.pickable).toList();
        final supervisors = (snap.data![1] as StudentList).supervisors;
        String nameOf<T>(Iterable<T> xs, String? id, String Function(T) idOf, String Function(T) nameFn, String fallback) => xs.where((x) => idOf(x) == id).map(nameFn).firstOrNull ?? fallback;
        final teacherChanged = _teacher != widget.subject.teacherId;
        final supervisorChanged = _supervisor != widget.subject.supervisorId;
        return _Frame(
          title: '${l10n.smSubjectChange}: ${widget.subject.courseName ?? l10n.smNoCourse}',
          error: error,
          busy: busy,
          actionKey: const ValueKey('sm-subj-change-save'),
          actionLabel: l10n.smSave,
          onAction: () {
            if (!teacherChanged && !supervisorChanged) return Navigator.of(context).pop(false);
            run(() => widget.repository.updateSubject(widget.subject.id, teacherId: teacherChanged ? _teacher : null, setSupervisor: supervisorChanged, supervisorId: _supervisor));
          },
          children: [
            ListTile(
              key: const ValueKey('sm-subj-teacher'),
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.smSubjectTeacher),
              subtitle: Text(nameOf<TeacherCandidate>(teachers, _teacher, (t) => t.id, (t) => t.name, widget.subject.teacherName)),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: () async {
                final p = await showSearchablePicker<String>(context, title: l10n.smSubjectTeacher, selected: _teacher, options: [for (final t in teachers) PickerOption(value: t.id, label: t.name)]);
                if (p != null) setState(() => _teacher = p.value);
              },
            ),
            ListTile(
              key: const ValueKey('sm-subj-supervisor'),
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.smSupervisorFilter),
              subtitle: Text(_supervisor == null ? l10n.smNoSupervisor : nameOf<NamedRef>(supervisors, _supervisor, (s) => s.id, (s) => s.name, widget.subject.supervisorName ?? l10n.smNoSupervisor)),
              trailing: const Icon(Icons.arrow_drop_down),
              onTap: () async {
                final p = await showSearchablePicker<String?>(context, title: l10n.smSupervisorFilter, selected: _supervisor, options: [PickerOption(value: null, label: l10n.smNoSupervisor), for (final s in supervisors) PickerOption(value: s.id, label: s.name)]);
                if (p != null) setState(() => _supervisor = p.value);
              },
            ),
          ],
        );
      },
    );
  }
}
