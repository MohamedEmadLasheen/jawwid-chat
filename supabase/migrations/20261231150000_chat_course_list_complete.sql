-- PD-102: the academy's course list, completed.
--   * Quran and its combinations stay; Arabic, foundation, Noorani rule and English are each a subject of their own;
--     Islamic education, chemistry, physics, biology, history, geography, national education, mathematics and science are added.
--   * "قرآن وانجليزي" and a second spelling of "قرآن" are RETIRED (is_active = false): offered no more, yet every student, lesson,
--     package and history that names them keeps it. No student record is read or written here.
--   * A live "عربي" becomes "لغة عربية" (a rename of the course row only) when the academy has no "لغة عربية" yet.
--   * Names are matched by their Arabic-normalised form (ة=ه, أإآ=ا, ى=ي, no diacritics, spaces or leading ال), so the spellings
--     Operations typed ("قرآن ولغه عربيه") are recognised and never duplicated.
--   * A new course has NO category (read as "other"): which course the student-count pay tier counts is Operations' call (PD-93).
-- Every change is written to chat.course_list_change so the rollback undoes exactly this and nothing else.

create table if not exists chat.course_list_change (
  id          bigserial primary key,
  course_id   uuid not null references chat.course (id) on delete cascade,
  action      text not null check (action in ('created', 'retired', 'renamed')),
  old_name    text,
  created_at  timestamptz not null default now()
);
comment on table chat.course_list_change is 'PD-102: what the course-list migration changed, so its rollback can undo exactly that.';
revoke all on table chat.course_list_change from public;

create or replace function chat.course_name_key(p_name text) returns text
language sql immutable as $$
  select regexp_replace(
           regexp_replace(translate(lower(btrim(coalesce(p_name, ''))), 'ةأإآىـ', 'هاااي'), '[\u064B-\u065F\u0670\s]', '', 'g'),
           '^ال', '');
$$;

do $$
declare
  org record;
  actor uuid;
  want text;
  target text[] := array[
    'قرآن', 'قرآن وتأسيس', 'قرآن وقاعدة نورانية', 'قرآن ولغة عربية',
    'لغة عربية', 'تأسيس لغة عربية', 'قاعدة نورانية', 'إنجليزي',
    'تربية إسلامية', 'كيمياء', 'فيزياء', 'أحياء', 'تاريخ', 'جغرافيا', 'تربية وطنية', 'رياضيات', 'علوم'];
  keep uuid;
  r record;
begin
  for org in select id from chat.organization loop
    select s.id into actor from chat.staff s where s.organization_id = org.id order by s.is_active desc, s.created_at limit 1;
    if actor is null then continue; end if;   -- an academy with no staff has no list to complete

    -- "عربي" is today's Arabic subject: it becomes "لغة عربية" (only when that does not exist yet)
    if not exists (select 1 from chat.course c where c.organization_id = org.id and chat.course_name_key(c.name) = chat.course_name_key('لغة عربية')) then
      for r in select c.id, c.name from chat.course c
                where c.organization_id = org.id and chat.course_name_key(c.name) = chat.course_name_key('عربي')
                order by c.is_active desc, c.created_at limit 1 loop
        update chat.course set name = 'لغة عربية', is_active = true where id = r.id;
        insert into chat.course_list_change (course_id, action, old_name) values (r.id, 'renamed', r.name);
      end loop;
    end if;

    foreach want in array target loop
      select c.id into keep from chat.course c
       where c.organization_id = org.id and chat.course_name_key(c.name) = chat.course_name_key(want)
       order by (c.name = want) desc, c.is_active desc, c.created_at, c.id limit 1;
      if keep is null then
        insert into chat.course (organization_id, name, is_active, created_by) values (org.id, want, true, actor) returning id into keep;
        insert into chat.course_list_change (course_id, action) values (keep, 'created');
      else
        -- a retired one the list wants is offered again; a second spelling of the same course is retired
        if exists (select 1 from chat.course where id = keep and not is_active) then
          update chat.course set is_active = true where id = keep;
          insert into chat.course_list_change (course_id, action, old_name) values (keep, 'renamed', '(was retired)');
        end if;
        for r in select c.id from chat.course c
                  where c.organization_id = org.id and c.id <> keep and c.is_active
                    and chat.course_name_key(c.name) = chat.course_name_key(want) loop
          update chat.course set is_active = false where id = r.id;
          insert into chat.course_list_change (course_id, action) values (r.id, 'retired');
        end loop;
      end if;
    end loop;

    -- no "Quran and English": retired from new choices, kept on whoever has it
    for r in select c.id from chat.course c
              where c.organization_id = org.id and c.is_active and chat.course_name_key(c.name) = chat.course_name_key('قرآن وانجليزي') loop
      update chat.course set is_active = false where id = r.id;
      insert into chat.course_list_change (course_id, action) values (r.id, 'retired');
    end loop;
  end loop;
end
$$;
