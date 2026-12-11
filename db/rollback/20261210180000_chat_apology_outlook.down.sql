-- Rollback of 20261210180000_chat_apology_outlook: the function goes; nothing else changed.
set local lock_timeout = '5s';
drop function if exists chat.apology_outlook(uuid);
