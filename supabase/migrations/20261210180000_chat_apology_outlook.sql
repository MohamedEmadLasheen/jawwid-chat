-- PD-68 (lesson management, stage 7): what an apology filed NOW for a lesson would be.
--
-- chat.apology_position (20261210120000) answers "which apology of the month was this one" for an apology already filed. A person
-- about to file one needs the question before it: how many has the child already used this month, out of how many, and will this
-- one count (be taken from the package, with no make-up). The answer is the same rule the trigger applies when the apology is
-- filed (chat.lesson_sets_absence_basis: apologies of the child in the lesson's academy month, the lesson itself aside; within the
-- allowance while fewer than the allowance), read, never a second copy of the number: it reads the allowance from
-- chat.config `lessons.apology_allowance_per_month` and the month from chat.academy_month.
--
-- WHAT THIS ADDS: chat.apology_outlook(lesson) only. No table, column or data. Rollback:
-- db/rollback/20261210180000_chat_apology_outlook.down.sql.

set local lock_timeout = '5s';

create or replace function chat.apology_outlook(p_lesson uuid)
returns table (used integer, allowance integer, month date, will_count boolean)
language sql
stable
set search_path = chat, pg_temp
as $$
  select u.used,
         a.allowance,
         chat.academy_month(l.starts_at),
         u.used >= a.allowance
    from chat.lesson l
   cross join lateral (select chat.config_num('lessons.apology_allowance_per_month')::integer as allowance) a
   cross join lateral (
     select count(*)::integer as used
       from chat.lesson o
      where o.learner_id = l.learner_id and o.id <> l.id and o.kind <> 'trial'
        and o.absence_basis in ('apology_within_allowance', 'apology_over_allowance')
        and chat.academy_month(o.starts_at) = chat.academy_month(l.starts_at)) u
   where l.id = p_lesson and l.learner_id is not null and l.kind in ('regular', 'makeup');
$$;
revoke all on function chat.apology_outlook(uuid) from public;
grant execute on function chat.apology_outlook(uuid) to chat_app;
comment on function chat.apology_outlook(uuid) is
  'PD-68: how many apologies the lesson''s child has used in the lesson''s month, the allowance, and whether an apology filed now would count (be taken from the package, no make-up). The same rule as chat.lesson_sets_absence_basis.';
