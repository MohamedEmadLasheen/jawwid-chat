-- A stopped family's lessons that carry an apology are not on the schedule either (owner, 2026-12-21).
--
-- 20261225220000 hid the lessons still to be taught of a stopped family (no outcome). Production, the day after: a family
-- stopped on 2026-12-20 still showed its Thursday lessons, because each already had a student apology recorded in advance
-- (outcome student_apology): a lesson that will not be taught but is not "taken" either. While the hold is open, a lesson from
-- the stop on is off the calendar when it has no outcome OR an apology; lessons that really happened (held, no-show,
-- cancelled...) stay on their days. Same body as 20261225220000 otherwise (one inlinable SQL select).
--
-- chat.delete_untaken_lessons (a new subscription) now deletes the same coming lessons: no outcome, or an apology that has not
-- started yet, with what hangs on them -- otherwise they would reappear on their old days when the hold is released.
-- Rollback: db/rollback/20261226100000_chat_stop_hides_apologised_lessons.down.sql

create or replace function chat.calendar_lessons(p_org uuid, p_teachers uuid[], p_from timestamptz, p_to timestamptz)
returns setof chat.lesson
language sql
stable
as $$
  select l.*
    from chat.lesson l
   where l.organization_id = p_org
     and (p_teachers is null or l.teacher_id = any (p_teachers))
     -- A lesson lasts at most 4 hours (lesson_has_a_duration): the index bounds the scan.
     and l.starts_at >= p_from - interval '4 hours' and l.starts_at < p_to
     and l.ends_at > p_from
     and chat.calendar_status(l.kind, l.outcome) <> 'void'
     -- CASE, not AND: with a NULL outcome `NOT (NULL AND EXISTS ...)` still
     -- runs the subquery, once per lesson of the window (17 s for a month of
     -- 100 teachers). Only a system hold ever asks.
     and case when l.outcome = 'suspended' and l.outcome_by_kind = 'system' and l.schedule_slot_id is not null
              then not exists (select 1 from chat.lesson x
                                where x.schedule_slot_id = l.schedule_slot_id and x.starts_at = l.starts_at
                                  and x.id <> l.id and (x.outcome is null or x.outcome <> 'suspended'))
              else true end
     -- A closed account has nothing on the schedule. A trial (no learner yet) has no account to close.
     and case when l.learner_id is null then true
              else not exists (select 1 from chat.learner n
                                 left join chat.family f on f.id = n.family_id
                                where n.id = l.learner_id and (n.purged_at is not null or f.purged_at is not null))
               and not exists (select 1 from chat.learner_suspension s
                                where s.learner_id = l.learner_id and s.kind = 'permanent' and s.status = 'active'
                                  and s.starts_on <= (l.starts_at at time zone 'Africa/Cairo')::date)
               and not exists (select 1 from chat.package_lock p
                                where p.learner_id = l.learner_id and p.state = 'locked'
                                  and l.outcome is null and l.kind <> 'trial' and l.starts_at >= p.locked_at)
               -- A family whose account was stopped has an open hold (chat.family_schedule_hold): its lessons still to be
               -- taught (no outcome) from the stop on are off, and stay off after a reactivation until the hold is released.
               and not (l.kind <> 'trial' and (l.outcome is null or l.outcome in ('student_apology', 'teacher_apology'))
                        and exists (select 1 from chat.learner n
                                      join chat.family_schedule_hold h on h.family_id = n.family_id and h.released_at is null
                                     where n.id = l.learner_id and l.starts_at >= h.hidden_from))
         end;
$$;

revoke all on function chat.calendar_lessons(uuid, uuid[], timestamptz, timestamptz) from public;

create or replace function chat.delete_untaken_lessons(p_hold uuid, p_apply boolean)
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
      join chat.learner n on n.id = l.learner_id
      join chat.family_schedule_hold h on h.id = p_hold
     where n.family_id = h.family_id and l.kind <> 'trial' and l.starts_at >= h.hidden_from
       and (l.outcome is null or (l.outcome in ('student_apology', 'teacher_apology') and l.starts_at > now()));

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
      join chat.learner n on n.id = l.learner_id
      join chat.family_schedule_hold h on h.id = p_hold
     where n.family_id = h.family_id and l.kind <> 'trial' and l.starts_at >= h.hidden_from
       and (l.outcome is null or (l.outcome in ('student_apology', 'teacher_apology') and l.starts_at > now()));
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
      raise exception 'UNTAKEN_LESSONS_BLOCKED: %', coalesce(v_detail, array_to_string(v_remain, ',')) using errcode = 'foreign_key_violation';
    end if;
  end loop;

  -- Every guard back exactly as it was ('O' origin, 'A' always, 'R' replica).
  foreach v_trg in array v_disabled loop
    execute format('alter table %s %s trigger %I', split_part(v_trg, '|', 1),
                   case split_part(v_trg, '|', 3) when 'A' then 'enable always' when 'R' then 'enable replica' else 'enable' end,
                   split_part(v_trg, '|', 2));
  end loop;
  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  select null, 'lessons.untaken_deleted', 'family', h.family_id, null, jsonb_build_object('tables', v_counts, 'hold', h.id),
         'new subscription after a reactivation: the lessons not taken are deleted (owner, 2026-12-20)'
    from chat.family_schedule_hold h where h.id = p_hold;
  return jsonb_build_object('applied', true, 'rows', (select sum(value::bigint) from jsonb_each_text(v_counts)), 'tables', v_counts);
end;
$$;

revoke all on function chat.delete_untaken_lessons(uuid, boolean) from public, anon, authenticated, chat_app;
grant execute on function chat.delete_untaken_lessons(uuid, boolean) to service_role;
