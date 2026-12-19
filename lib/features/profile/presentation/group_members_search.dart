import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/search_fold.dart';
import '../../conversations/presentation/chat_search_field.dart';
import '../domain/profile_view.dart';

/// A group's members with a name search above them, as in WhatsApp's group info.
///
/// The field appears once the roster has more than [minForSearch] people; a short list needs none.
/// It only filters the members the server already listed for this viewer (so nothing a viewer may
/// not see can appear), matching Arabic names folded (harakat, alef and yaa variants) the same way
/// the chat search does. Rows are built by the caller, so each keeps its own message / report / block
/// actions.
class GroupMembersSearch extends StatefulWidget {
  const GroupMembersSearch({super.key, required this.members, required this.itemBuilder, this.minForSearch = 5});

  final List<ProfilePerson> members;
  final Widget Function(ProfilePerson member) itemBuilder;
  final int minForSearch;

  @override
  State<GroupMembersSearch> createState() => _GroupMembersSearchState();
}

class _GroupMembersSearchState extends State<GroupMembersSearch> {
  final _controller = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final searchable = widget.members.length > widget.minForSearch;
    final term = _query.trim();
    final shown = !searchable || term.isEmpty
        ? widget.members
        : [for (final m in widget.members) if (searchMatchRanges(m.displayName, term).isNotEmpty) m];

    return Column(
      children: [
        if (searchable)
          ChatSearchField(
            controller: _controller,
            hintText: l10n.membersSearchHint,
            onChanged: (value) => setState(() => _query = value),
            onClear: () {
              _controller.clear();
              setState(() => _query = '');
            },
          ),
        for (final member in shown) widget.itemBuilder(member),
        if (searchable && term.isNotEmpty && shown.isEmpty)
          Padding(
            padding: const EdgeInsets.all(Spacing.spacing5),
            child: Text(l10n.membersSearchNone, key: const ValueKey('members-search-none')),
          ),
      ],
    );
  }
}
