-- An hourly teacher with shift hours set: the shift bounds her bookable hours (owner, 2026-12-08).
-- Without shift hours she stays bookable every day, all day (students abroad take 3 am slots). With them, only those
-- hours; with availability windows too, the overlap. Every consumer reads chat.teacher_bookable_windows, so free
-- times, weekly options, isFree and the set-up checklist agree. The window guard stops refusing windows on an hourly
-- pattern. No table, column or data changes. Rollback: db/rollback/20261207150100_chat_hourly_shift_bounds.down.sql.

CREATE OR REPLACE FUNCTION chat.guard_teacher_work_window()
 RETURNS trigger
 LANGUAGE plpgsql
AS $$
declare
  v_pattern chat.teacher_work_pattern%rowtype;
begin
  if tg_op = 'DELETE' and not exists (select 1 from chat.teacher_work_pattern p where p.id = old.pattern_id) then
    return old;  -- its pattern's cascade
  end if;
  if tg_op <> 'INSERT' then
    raise exception 'a shift window is written with its pattern, never edited' using errcode = 'check_violation';
  end if;
  select * into v_pattern from chat.teacher_work_pattern where id = new.pattern_id;
  if v_pattern.organization_id is distinct from new.organization_id then
    raise exception 'a shift window belongs to its pattern''s organization' using errcode = 'insufficient_privilege';
  end if;
  -- An hourly pattern may carry shift hours too: they bound her bookable hours (chat.teacher_bookable_windows).
  -- now() is the transaction's start: only the transaction that wrote the
  -- pattern may give it windows.
  if v_pattern.created_at <> now() then
    raise exception 'a shift window is written with its pattern' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create or replace function chat.teacher_bookable_windows(p_teacher uuid)
returns table (weekday smallint, start_minute integer, end_minute integer, timezone text, source text)
language sql
stable
set search_path = chat, pg_temp
as $$
  with own as (
    select a.weekday, a.start_minute, a.end_minute, a.timezone
      from chat.teacher_availability a
     where a.teacher_id = p_teacher
  ),
  inforce as (
    select p.id, p.category, p.timezone
      from chat.teacher_work_pattern p
     where p.teacher_id = p_teacher
       and p.valid_from <= chat.academy_today()
       and (p.valid_to is null or p.valid_to > chat.academy_today())
  ),
  shift as (
    select w.weekday, w.start_minute, w.end_minute, p.timezone, p.category
      from inforce p
      join chat.teacher_work_window w on w.pattern_id = p.id
  )
  -- 1. availability windows; an hourly teacher's shift hours, when she has them, bound them (the overlap,
  --    in the one zone both are written in; a window in another zone offers nothing).
  select o.weekday, o.start_minute, o.end_minute, o.timezone, 'availability'::text
    from own o
   where not exists (select 1 from shift h where h.category = 'hourly')
  union all
  select o.weekday,
         greatest(o.start_minute, h.start_minute)::integer,
         least(o.end_minute, h.end_minute)::integer,
         o.timezone, 'availability'::text
    from own o
    join shift h on h.category = 'hourly' and h.weekday = o.weekday and h.timezone = o.timezone
   where greatest(o.start_minute, h.start_minute) < least(o.end_minute, h.end_minute)
  union all
  -- 2. a shift teacher's shift windows; an hourly teacher's shift hours
  select h.weekday, h.start_minute, h.end_minute, h.timezone, 'shift'::text
    from shift h
   where not exists (select 1 from own)
  union all
  -- 3. an hourly teacher with no shift hours: every day, all day, in the pattern's zone
  select d::smallint, 0, 1440, p.timezone, 'open'::text
    from inforce p
   cross join generate_series(1, 7) d
   where p.category = 'hourly'
     and not exists (select 1 from own)
     and not exists (select 1 from shift);
$$;
