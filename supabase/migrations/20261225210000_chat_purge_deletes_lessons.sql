-- PD-73 amendment 2 (owner, 2026-12-20): "Delete account completely" deletes the child's and family's LESSONS too.
--
-- The 2026-12-15 amendment kept every lesson that had an outcome or had begun, with its report, rulings and corrections,
-- as a record about the teacher; the family became an empty shell and its kept lessons stayed on the schedule
-- (production: 3 deleted families, 32 lessons). The owner has decided that a permanently deleted account takes ALL its
-- lessons with it, taught or not, with what hangs on them (report, report revisions, count decisions, rulings, corrections,
-- report-correction and apology requests) and its weekly times. Everything on the system is test data.
--
-- What still stays, as before: the records about a teacher that are not lessons (supervision entries, parent feedback, and
-- a violation that has no lesson: an absence or an upheld complaint), on empty shells of the child, the family and the
-- parent. A violation OF a lesson (lateness, a teacher's apology or absence) is a fact of that lesson and goes with it.
--
-- Only the keep step changes: it no longer keeps lessons or their children, and no longer pulls a lesson (or the child)
-- back in because a kept lesson needs it. The rest of the purge deletes them as it deletes every other row the child owns.
-- (chat.calendar_lessons also hides a closed account's lessons -- 20261225200000 -- as a safety net.)
-- Rollback: db/rollback/20261225210000_chat_purge_deletes_lessons.down.sql (the previous keep step).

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
  foreach t in array array['chat.teacher_supervision_entry', 'chat.parent_feedback'] loop
    execute format('insert into _purge_keep select %L::regclass, x.ctid, false from %s x join _purge_row r on r.tbl = %L::regclass and r.rid = x.ctid', t, t, t);
  end loop;
  -- A violation that has no lesson (an absence, an upheld complaint). One about a lesson (lateness, a teacher's apology or
  -- absence) is a fact OF that lesson (teacher_violation_lesson_shape needs it) and goes with it.
  insert into _purge_keep
    select 'chat.teacher_violation'::regclass, x.ctid, false from chat.teacher_violation x
      join _purge_row r on r.tbl = 'chat.teacher_violation'::regclass and r.rid = x.ctid
     where x.lesson_id is null;
  -- The rows a kept row cannot do without: its required references (a NOT NULL column),
  -- again and again up the tree. They stay as shells.
  loop
    v_more := 0;
    for e in
      select ed.* from _purge_edge ed
       where ed.child in (select distinct tbl from _purge_keep)
         and exists (select 1 from _purge_row r where r.tbl = ed.parent)
         and (select bool_and(a.attnotnull) from unnest(ed.child_cols) cc join pg_attribute a on a.attrelid = ed.child and a.attname = cc)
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

-- ===========================================================================
-- The one-off for accounts deleted BEFORE this change: their empty shells still hold the lessons the old purge kept.
-- chat.purge_closed_account_lessons(false) counts what would go; (true) deletes it, in one transaction:
--   * every lesson of a deleted child (learner.purged_at) or of a child of a deleted family, with what hangs on it
--     (the report, its revisions, count decisions, rulings, corrections, report-correction and apology requests, ...);
--   * their weekly times (chat.learner_schedule_slot).
-- A record about a teacher that is not a lesson (supervision entry, parent feedback, a violation without a lesson) stays; a
-- violation of a lesson that goes is deleted with it. The shells themselves stay (they hold no personal data). The guards on the touched tables
-- (lessons are "never deleted") are switched off inside the transaction and on again before it ends, as the purge does.
-- Server-side only; run by `npm run schedule:closed-accounts -- --apply`.
-- ===========================================================================
create or replace function chat.purge_closed_account_lessons(p_apply boolean)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  e          record;
  t          record;
  v_n        bigint;
  v_more     bigint;
  v_cond     text;
  v_sel      text;
  v_set      text;
  v_disabled text[] := '{}';
  v_trg      text;
  v_remain   regclass[];
  v_failed   regclass[];
  v_progress boolean;
  v_detail   text;
  v_t        regclass;
  v_counts   jsonb;
begin
  perform set_config('lock_timeout', '8s', true);
  create temp table _cl_edge on commit drop as select * from chat._purge_edges();
  create temp table _cl_row (tbl regclass not null, rid tid not null, primary key (tbl, rid)) on commit drop;

  -- Teacher records that are not lessons keep standing: their nullable references are released, never followed.
  update _cl_edge set action = 'detach'
   where child in ('chat.teacher_supervision_entry'::regclass, 'chat.parent_feedback'::regclass)
     and action = 'own'
     and not (select bool_or(a.attnotnull) from unnest(child_cols) cc join pg_attribute a on a.attrelid = child and a.attname = cc);

  insert into _cl_row
    select 'chat.lesson'::regclass, l.ctid from chat.lesson l
      join chat.learner n on n.id = l.learner_id left join chat.family f on f.id = n.family_id
     where n.purged_at is not null or f.purged_at is not null;
  insert into _cl_row
    select 'chat.learner_schedule_slot'::regclass, s.ctid from chat.learner_schedule_slot s
      join chat.learner n on n.id = s.learner_id left join chat.family f on f.id = n.family_id
     where n.purged_at is not null or f.purged_at is not null;

  -- Everything that hangs on them, again and again down the tree.
  loop
    v_more := 0;
    for e in select ed.* from _cl_edge ed where ed.action = 'own' and exists (select 1 from _cl_row r where r.tbl = ed.parent) loop
      select string_agg(format('c.%I', cc), ', ' order by o), string_agg(format('p.%I', pc), ', ' order by o)
        into v_cond, v_sel from unnest(e.child_cols, e.parent_cols) with ordinality u (cc, pc, o);
      execute format(
        'insert into _cl_row select %L::regclass, c.ctid from %s c where (%s) in (select %s from %s p join _cl_row r on r.tbl = %L::regclass and r.rid = p.ctid) on conflict do nothing',
        e.child, e.child, v_cond, v_sel, e.parent, e.parent);
      get diagnostics v_n = row_count;
      v_more := v_more + v_n;
    end loop;
    exit when v_more = 0;
  end loop;

  select coalesce(jsonb_object_agg(replace(tbl::text, 'chat.', ''), n), '{}'::jsonb) into v_counts
    from (select tbl, count(*) n from _cl_row group by tbl) q;
  if not exists (select 1 from _cl_row) then
    return jsonb_build_object('applied', p_apply, 'rows', 0, 'tables', '{}'::jsonb);
  end if;
  if not p_apply then
    return jsonb_build_object('applied', false, 'rows', (select count(*) from _cl_row), 'tables', v_counts);
  end if;

  -- The guards off, for the tables this touches (transaction-local).
  for t in
    select g.tgrelid::regclass as tbl, g.tgname, g.tgenabled
      from pg_trigger g
     where not g.tgisinternal and g.tgenabled <> 'D'
       and g.tgrelid in (select tbl from _cl_row union select ed.child from _cl_edge ed where ed.action = 'detach' and ed.parent in (select tbl from _cl_row))
  loop
    execute format('alter table %s disable trigger %I', t.tbl, t.tgname);
    v_disabled := v_disabled || (t.tbl::text || '|' || t.tgname || '|' || t.tgenabled::text);
  end loop;

  -- Release what only points at a row that goes (a make-up's lesson, a supervision entry's lesson, ...).
  for e in select * from _cl_edge where action = 'detach' loop
    if not exists (select 1 from _cl_row r where r.tbl = e.parent) then continue; end if;
    select string_agg(format('%I = null', cc), ', ') into v_set
      from unnest(e.child_cols) cc join pg_attribute a on a.attrelid = e.child and a.attname = cc and not a.attnotnull;
    continue when v_set is null;
    select string_agg(format('c.%I', cc), ', ' order by o), string_agg(format('p.%I', pc), ', ' order by o)
      into v_cond, v_sel from unnest(e.child_cols, e.parent_cols) with ordinality u (cc, pc, o);
    execute format(
      'update %s c set %s where (%s) in (select %s from %s p join _cl_row r on r.tbl = %L::regclass and r.rid = p.ctid) '
      'and not exists (select 1 from _cl_row r2 where r2.tbl = %L::regclass and r2.rid = c.ctid)',
      e.child, v_set, v_cond, v_sel, e.parent, e.parent, e.child);
  end loop;
  -- A row that goes holding an ON DELETE SET NULL reference to another that goes would be rewritten mid-deletion and lose
  -- its address: release those first, then find the rows again at their new addresses.
  for e in select * from _cl_edge where del_type = 'n' loop
    if not exists (select 1 from _cl_row r where r.tbl = e.parent) or not exists (select 1 from _cl_row r where r.tbl = e.child) then continue; end if;
    select string_agg(format('%I = null', cc), ', ') into v_set
      from unnest(e.child_cols) cc join pg_attribute a on a.attrelid = e.child and a.attname = cc and not a.attnotnull;
    continue when v_set is null;
    select string_agg(format('c.%I', cc), ', ' order by o), string_agg(format('p.%I', pc), ', ' order by o)
      into v_cond, v_sel from unnest(e.child_cols, e.parent_cols) with ordinality u (cc, pc, o);
    execute format(
      'update %s c set %s where c.ctid = any (array(select rid from _cl_row where tbl = %L::regclass)) '
      'and (%s) in (select %s from %s p join _cl_row r on r.tbl = %L::regclass and r.rid = p.ctid)',
      e.child, v_set, e.child, v_cond, v_sel, e.parent, e.parent);
  end loop;
  truncate _cl_row;
  insert into _cl_row
    select 'chat.lesson'::regclass, l.ctid from chat.lesson l
      join chat.learner n on n.id = l.learner_id left join chat.family f on f.id = n.family_id
     where n.purged_at is not null or f.purged_at is not null;
  insert into _cl_row
    select 'chat.learner_schedule_slot'::regclass, s.ctid from chat.learner_schedule_slot s
      join chat.learner n on n.id = s.learner_id left join chat.family f on f.id = n.family_id
     where n.purged_at is not null or f.purged_at is not null;
  loop
    v_more := 0;
    for e in select ed.* from _cl_edge ed where ed.action = 'own' and exists (select 1 from _cl_row r where r.tbl = ed.parent) loop
      select string_agg(format('c.%I', cc), ', ' order by o), string_agg(format('p.%I', pc), ', ' order by o)
        into v_cond, v_sel from unnest(e.child_cols, e.parent_cols) with ordinality u (cc, pc, o);
      execute format(
        'insert into _cl_row select %L::regclass, c.ctid from %s c where (%s) in (select %s from %s p join _cl_row r on r.tbl = %L::regclass and r.rid = p.ctid) on conflict do nothing',
        e.child, e.child, v_cond, v_sel, e.parent, e.parent);
      get diagnostics v_n = row_count;
      v_more := v_more + v_n;
    end loop;
    exit when v_more = 0;
  end loop;
  select coalesce(jsonb_object_agg(replace(tbl::text, 'chat.', ''), n), '{}'::jsonb) into v_counts
    from (select tbl, count(*) n from _cl_row group by tbl) q;

  -- Delete, in whatever order the foreign keys allow.
  select array_agg(distinct tbl) into v_remain from _cl_row;
  loop
    v_progress := false;
    v_failed := '{}';
    foreach v_t in array v_remain loop
      begin
        execute format('delete from %s where ctid = any (array(select rid from _cl_row where tbl = %L::regclass))', v_t, v_t);
        v_progress := true;
      exception when foreign_key_violation then
        get stacked diagnostics v_detail = pg_exception_detail;
        v_detail := sqlerrm || ' ' || coalesce(v_detail, '');
        v_failed := v_failed || v_t;
      end;
    end loop;
    v_remain := v_failed;
    exit when cardinality(v_remain) = 0;
    if not v_progress then
      raise exception 'CLOSED_ACCOUNT_LESSONS_BLOCKED: %', coalesce(v_detail, array_to_string(v_remain, ',')) using errcode = 'foreign_key_violation';
    end if;
  end loop;

  -- Every guard back exactly as it was ('O' origin, 'A' always, 'R' replica).
  foreach v_trg in array v_disabled loop
    execute format('alter table %s %s trigger %I', split_part(v_trg, '|', 1),
                   case split_part(v_trg, '|', 3) when 'A' then 'enable always' when 'R' then 'enable replica' else 'enable' end,
                   split_part(v_trg, '|', 2));
  end loop;
  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (null, 'lessons.closed_accounts_purged', 'lesson', null, null,
          jsonb_build_object('tables', v_counts), 'owner decision 2026-12-20: lessons of deleted accounts are deleted');
  return jsonb_build_object('applied', true, 'rows', (select sum(value::bigint) from jsonb_each_text(v_counts)), 'tables', v_counts);
end;
$$;

revoke all on function chat.purge_closed_account_lessons(boolean) from public, anon, authenticated, chat_app;
grant execute on function chat.purge_closed_account_lessons(boolean) to service_role;
comment on function chat.purge_closed_account_lessons(boolean) is
  'Owner 2026-12-20. Deletes every lesson (and weekly time) of an already deleted child or family, with what hangs on it; false = only count. Server-side only.';
