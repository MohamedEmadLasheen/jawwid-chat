-- Rollback of 20261207150100_chat_hourly_shift_bounds. Hourly patterns that carry shift windows keep them (unread).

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
    -- The pattern in force on the academy's today (the exclusion constraint keeps it to one), as the
    -- set-up checklist's `shift` item reads it.
    select p.id, p.category, p.timezone
      from chat.teacher_work_pattern p
     where p.teacher_id = p_teacher
       and p.valid_from <= chat.academy_today()
       and (p.valid_to is null or p.valid_to > chat.academy_today())
  )
  select o.weekday, o.start_minute, o.end_minute, o.timezone, 'availability'::text
    from own o
  union all
  select w.weekday, w.start_minute, w.end_minute, p.timezone, 'shift'::text
    from inforce p
    join chat.teacher_work_window w on w.pattern_id = p.id
   where p.category <> 'hourly'
     and not exists (select 1 from own)
  union all
  select d::smallint, 0, 1440, p.timezone, 'open'::text
    from inforce p
   cross join generate_series(1, 7) d
   where p.category = 'hourly'
     and not exists (select 1 from own);
$$;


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
  if v_pattern.category = 'hourly' then
    raise exception 'an hourly teacher''s working hours are their availability' using errcode = 'check_violation';
  end if;
  -- now() is the transaction's start: only the transaction that wrote the
  -- pattern may give it windows.
  if v_pattern.created_at <> now() then
    raise exception 'a shift window is written with its pattern' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
