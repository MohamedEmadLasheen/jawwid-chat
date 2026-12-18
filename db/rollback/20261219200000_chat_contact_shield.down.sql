-- Rollback of 20261219200000_chat_contact_shield. Run it only after the API of this change is rolled back.
-- Held messages (moderation = 'pending' with a shield_hold_id) are released first so none is lost.
update chat.message set moderation = 'published' where shield_hold_id is not null and moderation = 'pending';
alter table chat.message drop column if exists shield_hold_id;
alter table chat.conversation drop column if exists lesson_link_override;
drop table if exists chat.shield_detection;
drop table if exists chat.shield_hold;
drop table if exists chat.org_setting;
-- chat.forbid_message_rewrite(): restore the definition of 20261207120000_chat_group_substitution.sql.
