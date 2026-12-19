-- Rollback of 20261214130000_chat_announcement_segment_template.sql.
-- Drops the saved segments and templates (they hold only a filter or a text, never a recipient). Run it ONLY after the
-- API of this change is rolled back too. Past campaigns keep their stored audience (a campaign's audience may carry
-- payType; an older API ignores nothing it cannot parse, so roll the API back first).
drop table if exists chat.announcement_template;
drop table if exists chat.announcement_segment;
