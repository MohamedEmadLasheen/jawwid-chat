-- =============================================================================
-- Stay signed in (owner rule 2026-12) · a rotated session remembers its successor
--
--   chat.session.rotated_to_session_id  the session a refresh rotation minted
--                                       from this one. NULL on every row from
--                                       before this migration and on sessions
--                                       that were never rotated.
--
-- Why: the refresh reply can be lost (a tunnel, a lift, a killed app). The phone
-- then still holds the retired token, and presenting it used to read as theft
-- and revoked EVERY session of the account. The API now answers a replay of the
-- IMMEDIATELY previous token, within a short grace window after the rotation,
-- by continuing the chain from the successor this column names. A replay after
-- the window is still theft. See AuthService.refresh.
--
-- Plain nullable column, no default, no backfill, no lock beyond the catalog
-- change. ON DELETE SET NULL keeps an account erasure (sessions cascade) valid.
-- Idempotent (G-19).
-- =============================================================================

alter table chat.session
  add column if not exists rotated_to_session_id uuid references chat.session (id) on delete set null;

comment on column chat.session.rotated_to_session_id is
  'The session a refresh rotation minted from this one. Lets the API answer a replay of the previous refresh token inside the grace window (lost reply) instead of treating it as theft.';
