-- Rollback of 20261225210000_chat_purge_deletes_lessons.sql: the purge keeps lessons that have an outcome or have begun again.
create or replace function chat._purge_keep_select()
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  e      record;
  t      text;
  v_cond text;
  v_sel  text;
  v_n    bigint;
  v_more bigint;
begin
  truncate _purge_keep;

  -- The records about a teacher.
  foreach t in array array['chat.teacher_supervision_entry', 'chat.teacher_violation', 'chat.parent_feedback'] loop
    execute format('insert into _purge_keep select %L::regclass, x.ctid, false from %s x join _purge_row r on r.tbl = %L::regclass and r.rid = x.ctid', t, t, t);
  end loop;
  -- The lessons: what happened, or has begun. A future lesson with no outcome is the family's booking.
  insert into _purge_keep
    select 'chat.lesson'::regclass, x.ctid, false from chat.lesson x
      join _purge_row r on r.tbl = 'chat.lesson'::regclass and r.rid = x.ctid
     where x.outcome is not null or x.starts_at <= now();
  -- What hangs on a kept lesson.
  for e in select * from (values
      ('chat.lesson_report', 'lesson_id', 'chat.lesson', 'id'),
      ('chat.lesson_ruling', 'lesson_id', 'chat.lesson', 'id'),
      ('chat.lesson_correction', 'lesson_id', 'chat.lesson', 'id'),
      ('chat.lesson_count_decision', 'lesson_id', 'chat.lesson', 'id'),
      ('chat.report_correction_request', 'lesson_id', 'chat.lesson', 'id'),
      ('chat.apology_request', 'lesson_id', 'chat.lesson', 'id'),
      ('chat.lesson_report_revision', 'lesson_id', 'chat.lesson_report', 'lesson_id')) v (child, col, parent, pcol)
  loop
    execute format(
      'insert into _purge_keep select %L::regclass, x.ctid, false from %s x join _purge_row r on r.tbl = %L::regclass and r.rid = x.ctid '
      'where x.%I in (select p.%I from %s p join _purge_keep k on k.tbl = %L::regclass and k.rid = p.ctid) on conflict do nothing',
      e.child, e.child, e.child, e.col, e.pcol, e.parent, e.parent);
  end loop;

  -- The rows a kept row cannot do without: its required references (a NOT NULL column, or a lesson's child),
  -- again and again up the tree. They stay as shells.
  loop
    v_more := 0;
    for e in
      select ed.* from _purge_edge ed
       where ed.child in (select distinct tbl from _purge_keep)
         and exists (select 1 from _purge_row r where r.tbl = ed.parent)
         and ((select bool_and(a.attnotnull) from unnest(ed.child_cols) cc join pg_attribute a on a.attrelid = ed.child and a.attname = cc)
              or (ed.child = 'chat.lesson'::regclass and ed.child_cols = array['learner_id']::name[]))
    loop
      select string_agg(format('c.%I', cc), ', ' order by o), string_agg(format('p.%I', pc), ', ' order by o)
        into v_cond, v_sel from unnest(e.child_cols, e.parent_cols) with ordinality u (cc, pc, o);
      execute format(
        'insert into _purge_keep select %L::regclass, p.ctid, true from %s p join _purge_row r on r.tbl = %L::regclass and r.rid = p.ctid '
        'where (%s) in (select %s from %s c join _purge_keep k on k.tbl = %L::regclass and k.rid = c.ctid) on conflict do nothing',
        e.parent, e.parent, e.parent, v_sel, v_cond, e.child, e.child);
      get diagnostics v_n = row_count;
      v_more := v_more + v_n;
    end loop;
    exit when v_more = 0;
  end loop;

  delete from _purge_row r using _purge_keep k where r.tbl = k.tbl and r.rid = k.rid;
end;
$$;

revoke all on function chat._purge_keep_select() from public, anon, authenticated, chat_app;
drop function if exists chat.purge_closed_account_lessons(boolean);
