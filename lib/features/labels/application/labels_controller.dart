import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/network/error_mapper.dart';
import '../data/labels_repository.dart';
import '../domain/chat_label.dart';

/// The staff labels. Defaults to "none" so a build with no session (a widget test) needs no wiring; bootstrap supplies
/// the HTTP one.
final labelsRepositoryProvider = Provider<LabelsRepository>(
  (ref) => const NoLabelsRepository(),
);

/// The labels the viewer may see and use (`GET /me/labels`), with the edits the labels sheet makes. Every change goes to
/// the server first and is shown when the server has taken it: a label's name is never shown as saved when it was not.
class LabelsController extends AsyncNotifier<List<ChatLabel>>
    with SessionScoped<List<ChatLabel>> {
  @override
  List<ChatLabel> get sessionEmptyValue => const [];

  @override
  Future<List<ChatLabel>> build() {
    bindToSession();
    return _load();
  }

  Future<List<ChatLabel>> _load() async {
    try {
      return await ref.read(labelsRepositoryProvider).list();
    } catch (error) {
      throw ErrorMapper.map(error);
    }
  }

  Future<void> refresh() async {
    final next = await AsyncValue.guard(_load);
    if (next.hasError && state.hasValue) return;
    state = next;
  }

  /// Makes a label (for [ownerId]'s supervisor when the viewer covers her) and returns it. Throws the mapped error.
  Future<ChatLabel> create({
    required String name,
    required String color,
    String? ownerId,
  }) async {
    try {
      final made = await ref
          .read(labelsRepositoryProvider)
          .create(name: name.trim(), color: color, ownerId: ownerId);
      state = AsyncData([
        for (final l in state.value ?? const <ChatLabel>[])
          if (l.id != made.id) l,
        made,
      ]);
      return made;
    } catch (error) {
      throw ErrorMapper.map(error);
    }
  }

  Future<void> rename(String labelId, String name) =>
      _edit(labelId, name: name.trim());

  Future<void> recolor(String labelId, String color) =>
      _edit(labelId, color: color);

  Future<void> _edit(String labelId, {String? name, String? color}) async {
    try {
      await ref
          .read(labelsRepositoryProvider)
          .update(labelId, name: name, color: color);
    } catch (error) {
      throw ErrorMapper.map(error);
    }
    state = AsyncData([
      for (final l in state.value ?? const <ChatLabel>[])
        l.id == labelId ? l.copyWith(name: name, color: color) : l,
    ]);
  }

  Future<void> remove(String labelId) async {
    try {
      await ref.read(labelsRepositoryProvider).delete(labelId);
    } catch (error) {
      throw ErrorMapper.map(error);
    }
    state = AsyncData([
      for (final l in state.value ?? const <ChatLabel>[])
        if (l.id != labelId) l,
    ]);
  }
}

final labelsControllerProvider =
    AsyncNotifierProvider<LabelsController, List<ChatLabel>>(
      LabelsController.new,
    );
