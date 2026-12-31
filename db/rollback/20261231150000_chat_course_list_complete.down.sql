-- Rolls back PD-102's course list: what the migration did, and only that.
--   created -> retired (a course is never deleted, so a student who picked one meanwhile keeps it)
--   retired -> offered again
--   renamed -> its earlier name (a "(was retired)" marker means it had been retired before and is retired again)
-- No student, lesson or package is touched.
do $$
declare r record;
begin
  if to_regclass('chat.course_list_change') is null then return; end if;
  for r in select * from chat.course_list_change order by id desc loop
    if r.action = 'created' then
      update chat.course set is_active = false where id = r.course_id;
    elsif r.action = 'retired' then
      update chat.course set is_active = true where id = r.course_id;
    elsif r.action = 'renamed' then
      if r.old_name = '(was retired)' then
        update chat.course set is_active = false where id = r.course_id;
      else
        update chat.course set name = r.old_name where id = r.course_id
          and not exists (select 1 from chat.course x where x.organization_id = chat.course.organization_id and lower(btrim(x.name)) = lower(btrim(r.old_name)));
      end if;
    end if;
  end loop;
end
$$;
drop table if exists chat.course_list_change;
drop function if exists chat.course_name_key(text);
