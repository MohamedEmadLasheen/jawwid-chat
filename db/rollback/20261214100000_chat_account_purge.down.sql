-- Rollback of 20261214100000_chat_account_purge.sql: drops the functions only.
-- An account already deleted is not brought back.
drop function if exists chat.account_purge(uuid, uuid, text);
drop function if exists chat.account_purge_preview(uuid, uuid);
drop function if exists chat._account_purge_core(uuid, uuid, text, boolean);
drop function if exists chat._purge_discover(uuid);
drop function if exists chat._purge_edges();
drop function if exists chat._purge_polymorphic_ignored();
drop function if exists chat._purge_polymorphic_children();
drop function if exists chat._purge_polymorphic_personal();
