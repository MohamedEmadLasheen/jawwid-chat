-- Rollback of 20261210100000_chat_lesson_count_decision.sql.
--
-- Puts the counting rule back where it was (held and student_no_show, hard-coded in the balance, and the statistics
-- without `counted`), and KEEPS every decision that was made: the table is renamed, never dropped, so who decided what
-- and why survives. After it, a lesson a supervisor had set to "not counted" counts again by its outcome, and every
-- child's stored subscription state is recomputed.
--
-- Roll the API back first (it reads `counted` and writes decisions), then:
--   psql -v ON_ERROR_STOP=1 -1 "$DATABASE_URL" -f db/rollback/20261210100000_chat_lesson_count_decision.down.sql
drop trigger lesson_count_decision_refreshes_access on chat.lesson_count_decision;
drop trigger lesson_count_decision_is_coherent on chat.lesson_count_decision;
drop function chat.lesson_count_decision_refreshes_access();
drop function chat.guard_lesson_count_decision();

-- As 20261026140000.
create or replace function chat.learner_lessons_used(p_learner uuid, p_from date)
returns integer
language sql
stable
set search_path = chat, pg_temp
as $$
  select count(*)::integer from chat.lesson l
   where l.learner_id = p_learner
     and l.kind in ('regular', 'makeup')
     and l.outcome in ('held', 'student_no_show')
     and (l.starts_at at time zone chat.pd030_zone())::date >= p_from;
$$;

-- As 20261021120000.
drop function chat.teacher_lesson_stats(uuid, timestamptz, timestamptz);
create function chat.teacher_lesson_stats(p_org uuid, p_from timestamptz, p_to timestamptz)
returns table (
  teacher_id uuid,
  category text,
  kind text,
  duration_minutes integer,
  lessons integer,
  minutes integer
)
language sql
stable
as $$
  select l.teacher_id,
         chat.lesson_category(l.outcome, l.starts_at) as category,
         l.kind,
         (extract(epoch from (l.ends_at - l.starts_at)) / 60)::integer as duration_minutes,
         count(*)::integer as lessons,
         sum(extract(epoch from (l.ends_at - l.starts_at)) / 60)::integer as minutes
    from chat.lesson l
   where l.organization_id = p_org
     and l.starts_at >= p_from and l.starts_at < p_to
     and l.outcome is distinct from 'voided'
   group by 1, 2, 3, 4;
$$;
revoke all on function chat.teacher_lesson_stats(uuid, timestamptz, timestamptz) from public;

drop function chat.lesson_counts(chat.lesson);
drop function chat.lesson_counts_default(text, text);

-- Kept, not deleted. The 'lesson_count_changed' card kind also stays, so cards already posted in groups remain valid.
alter table chat.lesson_count_decision rename to lesson_count_decision_rolled_back;
-- Its index names move with it, so the migration can be applied again later without a collision.
alter index chat.lesson_count_decision_pkey rename to lesson_count_decision_rolled_back_pkey;
alter index chat.lesson_count_decision_lesson_idx rename to lesson_count_decision_rolled_back_lesson_idx;

select chat.refresh_learner_access(l.id) from chat.learner l;

delete from chat.schema_migrations where version = '20261210100000_chat_lesson_count_decision';
