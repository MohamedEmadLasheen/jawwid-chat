-- Rollback of 20261224200000_chat_group_package_lock.sql. Run ONLY after the API of this change is rolled back.
-- Groups locked by this change reopen (stage 4's balance rule answers again). Extra-lesson grants are lost.
drop function if exists chat.package_extras_left(uuid);
drop function if exists chat.grant_extra_lessons(uuid, uuid, integer, text);
drop function if exists chat.can_grant_extra_lessons(uuid, uuid);
-- Restore, by re-running their create-or-replace: chat.pd030_lesson_refreshes_access (20261026140000), chat.refresh_learner_access
-- (20261210150000) and chat.learner_package_closed (20261210160000). Then:
drop function if exists chat.refresh_package_lock(uuid, boolean);
drop table if exists chat.package_extra_grant;
drop table if exists chat.package_lock;
delete from chat.notification_template where key in ('package_closed_parent', 'package_stopped_teacher');
