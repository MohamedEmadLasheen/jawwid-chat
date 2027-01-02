/// Whether management accounts get the per-role tab sets ([Shells.roleTabsFor]) instead of the current
/// Chats / Calls / Schedule / Management tabs. OFF: nothing half-finished reaches users, because several
/// of the new tabs are still Admin Web pages or placeholders. `--dart-define=JAWWID_ROLE_TABS=true` turns it on.
const bool kRoleTabs = bool.fromEnvironment('JAWWID_ROLE_TABS');
