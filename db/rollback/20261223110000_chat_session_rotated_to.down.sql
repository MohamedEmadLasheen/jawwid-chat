-- Roll back 20261223110000_chat_session_rotated_to.
--
--   psql -v ON_ERROR_STOP=1 -1 "$DATABASE_URL" -f db/rollback/20261223110000_chat_session_rotated_to.down.sql
--
-- Roll the API code of this release back FIRST (it writes this column).
-- What is lost: which session each rotated session led to. After the rollback a
-- replay of the previous refresh token reads as theft again (the old behaviour).

set local lock_timeout = '5s';

alter table chat.session drop column if exists rotated_to_session_id;
