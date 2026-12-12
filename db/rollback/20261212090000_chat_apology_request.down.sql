-- Rollback of 20261212090000_chat_apology_request: the outlook returns to 20261210180000's definition (filed apologies only),
-- the table is kept under a new name (a request is a record of what a family or a teacher asked), the card kinds stay (cards
-- that name them still exist).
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

drop trigger if exists apology_request_is_kept on chat.apology_request;
alter table if exists chat.apology_request rename to apology_request_retired;
