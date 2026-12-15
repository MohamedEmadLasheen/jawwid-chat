-- Rollback of 20261215190000_chat_purge_keeps_teacher_records.
-- Restores the PD-73 purge exactly as 20261214110000 made it (it deletes records about teachers again).
-- The two columns' data is lost: once a purge has kept records, `author_erased` entries (created_by null) would break the old
-- constraint -- the statement below then fails, and those rows must be dealt with by hand first. Shells (purged_at) stay as rows.
begin;

create or replace function chat._account_purge_core(
  p_account uuid,
  p_actor   uuid,
  p_reason  text,
  p_preview boolean
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor    chat.staff%rowtype;
  v_account  chat.account%rowtype;
  v_name     text;
  v_kind     text;
  v_reason   text := btrim(coalesce(p_reason, ''));
  v_blockers jsonb := '[]'::jsonb;
  v_warn     jsonb := '[]'::jsonb;
  e          record;
  t          record;
  v_gen      integer := 0;
  v_cond     text;
  v_sel      text;
  v_set      text;
  v_remain   regclass[];
  v_failed   regclass[];
  v_progress boolean;
  v_detail   text;
  v_disabled text[] := '{}';
  v_trg      text;
  v_tables   jsonb;
  v_keys     jsonb := '[]'::jsonb;
  v_n        bigint;
  v_family   uuid;
  v_ids      uuid[];
  v_t        regclass;
begin
  if length(v_reason) not between 1 and 500 then
    raise exception 'deleting an account requires a reason' using errcode = 'check_violation';
  end if;
  select * into v_actor from chat.staff where id = p_actor;
  if v_actor.id is null or not v_actor.is_active or v_actor.left_at is not null then
    raise exception 'only live staff delete an account' using errcode = 'insufficient_privilege';
  end if;
  select * into v_account from chat.account where id = p_account for update;
  if v_account.id is null or v_account.organization_id is distinct from v_actor.organization_id then
    raise exception 'no such account' using errcode = 'no_data_found';
  end if;
  if v_actor.account_id = v_account.id then
    raise exception 'nobody deletes their own account this way' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from chat.staff s where s.account_id = v_account.id and s.role = 'super_admin') then
    raise exception 'the super admin''s account is never deleted' using errcode = 'insufficient_privilege';
  end if;
  v_kind := v_account.kind;

  perform set_config('lock_timeout', '8s', true);

  -- ---- the scratch tables (dropped when the transaction ends) ---------------------------------
  create temp table if not exists _purge_edge (
    child regclass, parent regclass, child_cols name[], parent_cols name[], action text, del_type "char"
  ) on commit drop;
  truncate _purge_edge;
  insert into _purge_edge select * from chat._purge_edges();
  create temp table if not exists _purge_row (tbl regclass not null, rid tid not null, gen integer not null, primary key (tbl, rid)) on commit drop;
  truncate _purge_row;

  -- ---- lock every table the purge can touch, so row addresses stay put ------------------------
  declare
    v_lock regclass[];
  begin
    with recursive reach (tbl) as (
      select 'chat.account'::regclass union select 'chat.family'::regclass
      union
      select e2.child from _purge_edge e2 join reach r on r.tbl = e2.parent where e2.action = 'own'
    )
    select array_agg(x order by x::oid) into v_lock from (
      select tbl as x from reach
      union
      select e3.child from _purge_edge e3 where e3.parent in (select tbl from reach)
    ) q;
    foreach v_t in array v_lock loop
      execute format('lock table %s in share row exclusive mode', v_t);
    end loop;
  end;

  -- ---- who they are -----------------------------------------------------------------------------
  v_name := coalesce(
    (select s.name from chat.staff s where s.account_id = v_account.id limit 1),
    (select tc.name from chat.teacher tc where tc.account_id = v_account.id limit 1),
    (select c.name from chat.contact c where c.account_id = v_account.id limit 1), '');
  select array_agg(i) into v_ids from (
    select v_account.id as i
    union all select s.id from chat.staff s where s.account_id = v_account.id
    union all select tc.id from chat.teacher tc where tc.account_id = v_account.id
    union all select c.id from chat.contact c where c.account_id = v_account.id) q;

  -- ---- who may not be deleted yet: work only a manager can hand over -------------------------------
  if exists (select 1 from chat.staff s where s.account_id = v_account.id) then
    declare v_sid uuid := (select s.id from chat.staff s where s.account_id = v_account.id);
    begin
      if exists (select 1 from chat.department d where d.manager_id = v_sid) then
        v_blockers := v_blockers || jsonb_build_object('code', 'department_manager');
      end if;
      if exists (select 1 from chat.learner_supervision ls where ls.supervisor_id = v_sid) then
        v_blockers := v_blockers || jsonb_build_object('code', 'supervised_children');
      end if;
      if exists (select 1 from chat.teacher_supervisor_assignment a where a.supervisor_id = v_sid) then
        v_blockers := v_blockers || jsonb_build_object('code', 'supervised_teachers');
      end if;
      if exists (select 1 from chat.family_sales_owner o where o.staff_id = v_sid) then
        v_blockers := v_blockers || jsonb_build_object('code', 'sales_owned_families');
      end if;
      if exists (select 1 from chat.supervisor_backup b
                  where b.ended_at is null and (b.primary_id = v_sid or b.backup_id = v_sid)) then
        v_blockers := v_blockers || jsonb_build_object('code', 'backup_links');
      end if;
    end;
  end if;

  -- ---- the seed, then everything linked --------------------------------------------------------------
  v_blockers := v_blockers || chat._purge_discover(v_account.id);

  -- ---- facts for the preview: what will go ----------------------------------------------------------------
  select coalesce(jsonb_object_agg(replace(tbl::text, 'chat.', ''), n), '{}'::jsonb) into v_tables
    from (select tbl, count(*) n from _purge_row group by tbl) q;

  -- A real online card payment is never deleted: a Stripe charge not proven to be test mode.
  select coalesce(jsonb_agg(jsonb_build_object(
           'code', 'live_card_payment', 'paymentId', p.id, 'amountMinor', p.amount_minor, 'currency', p.currency,
           'paidOn', p.paid_on, 'cardLast4', p.card_last4, 'stripePaymentIntent', p.stripe_payment_intent_id)), '[]'::jsonb)
    into v_detail
    from chat.payment p join _purge_row r on r.tbl = 'chat.payment'::regclass and r.rid = p.ctid
   where p.method = 'card'
     and not (exists (select 1 from chat.stripe_event se
                       where se.payment_intent_id = p.stripe_payment_intent_id and se.livemode = false)
              and not exists (select 1 from chat.stripe_event se
                               where se.payment_intent_id = p.stripe_payment_intent_id and se.livemode = true));
  v_blockers := v_blockers || v_detail::jsonb;

  -- Warnings (not blockers): other people's records touched.
  select count(*) into v_n from chat.learner l
   where l.teacher_id in (select tc.id from chat.teacher tc join _purge_row r on r.tbl = 'chat.teacher'::regclass and r.rid = tc.ctid)
     and not exists (select 1 from _purge_row r where r.tbl = 'chat.learner'::regclass and r.rid = l.ctid);
  if v_n > 0 then v_warn := v_warn || jsonb_build_object('code', 'students_left_without_teacher', 'count', v_n); end if;
  select count(*) into v_n from chat.lesson l join _purge_row r on r.tbl = 'chat.lesson'::regclass and r.rid = l.ctid
   where l.learner_id is not null
     and not exists (select 1 from chat.learner ln join _purge_row r2 on r2.tbl = 'chat.learner'::regclass and r2.rid = ln.ctid
                      where ln.id = l.learner_id);
  if v_n > 0 then v_warn := v_warn || jsonb_build_object('code', 'lessons_of_other_students', 'count', v_n); end if;

  -- Invoices and instalments, with their totals, by currency.
  declare v_money jsonb;
  begin
    select jsonb_build_object(
      'invoices', coalesce((select jsonb_agg(jsonb_build_object('currency', cur, 'count', n, 'totalMinor', tot))
         from (select p.currency cur, count(*) n, sum(p.amount_minor) tot
                 from chat.invoice i join _purge_row r on r.tbl = 'chat.invoice'::regclass and r.rid = i.ctid
                 join chat.payment p on p.id = i.payment_id group by p.currency) q), '[]'::jsonb),
      'instalments', coalesce((select jsonb_agg(jsonb_build_object('currency', cur, 'count', n, 'totalMinor', tot, 'paid', paid))
         from (select fi.currency cur, count(*) n, sum(fi.amount_minor) tot, count(*) filter (where fi.paid_on is not null) paid
                 from chat.family_instalment fi join _purge_row r on r.tbl = 'chat.family_instalment'::regclass and r.rid = fi.ctid
                 group by fi.currency) q), '[]'::jsonb),
      'payments', coalesce((select jsonb_agg(jsonb_build_object('currency', cur, 'method', m, 'count', n, 'totalMinor', tot))
         from (select p.currency cur, p.method m, count(*) n, sum(p.amount_minor) tot
                 from chat.payment p join _purge_row r on r.tbl = 'chat.payment'::regclass and r.rid = p.ctid
                 group by p.currency, p.method) q), '[]'::jsonb))
      into v_money;
    v_tables := v_tables || jsonb_build_object('_money', v_money);
  end;

  -- Files in object storage the caller removes after the commit: every *object_key of a deleted row.
  for t in
    select c.table_name, c.column_name from information_schema.columns c
     where c.table_schema = 'chat' and c.column_name ~ 'object_key$' and c.data_type = 'text'
  loop
    if exists (select 1 from _purge_row r where r.tbl = format('chat.%I', t.table_name)::regclass) then
      execute format('select coalesce(jsonb_agg(distinct x.%I), ''[]''::jsonb) from chat.%I x join _purge_row r on r.tbl = %L::regclass and r.rid = x.ctid where x.%I is not null',
                     t.column_name, t.table_name, format('chat.%I', t.table_name), t.column_name) into v_detail;
      v_keys := v_keys || v_detail::jsonb;
    end if;
  end loop;

  if jsonb_array_length(v_blockers) > 0 then
    -- The preview reports what stops it; the real thing refuses, before anything is written.
    if p_preview then
      return jsonb_build_object('accountId', v_account.id, 'kind', v_kind, 'name', v_name, 'tables', v_tables,
                                'blockers', v_blockers, 'warnings', v_warn, 'objectKeys', v_keys, 'deleted', false);
    end if;
    raise exception 'ACCOUNT_PURGE_BLOCKED: %', v_blockers::text using errcode = 'foreign_key_violation';
  end if;

  -- ---- the guards off, for the tables this touches (transaction-local) --------------------------------------
  for t in
    select g.tgrelid::regclass as tbl, g.tgname, g.tgenabled
      from pg_trigger g
     where not g.tgisinternal and g.tgenabled <> 'D'
       and g.tgrelid in (
         select x.tbl from (
           select tbl from _purge_row
           union
           select e2.child from _purge_edge e2 where e2.action = 'detach' and e2.parent in (select tbl from _purge_row)
         ) x)
  loop
    execute format('alter table %s disable trigger %I', t.tbl, t.tgname);
    v_disabled := v_disabled || (t.tbl::text || '|' || t.tgname || '|' || t.tgenabled::text);
  end loop;

  -- ---- detach: what only recorded the person, loses the id -------------------------------------------------
  for e in select * from _purge_edge where action = 'detach' loop
    if not exists (select 1 from _purge_row r where r.tbl = e.parent) then continue; end if;
    select string_agg(format('%I = null', cc), ', ') into v_set
      from unnest(e.child_cols) cc
      join pg_attribute a on a.attrelid = e.child and a.attname = cc and not a.attnotnull;
    continue when v_set is null;
    select string_agg(format('c.%I', cc), ', ' order by o), string_agg(format('p.%I', pc), ', ' order by o)
      into v_cond, v_sel from unnest(e.child_cols, e.parent_cols) with ordinality u (cc, pc, o);
    begin
      execute format(
        'update %s c set %s where (%s) in (select %s from %s p join _purge_row r on r.tbl = %L::regclass and r.rid = p.ctid) '
        'and not exists (select 1 from _purge_row r2 where r2.tbl = %L::regclass and r2.rid = c.ctid)',
        e.child, v_set, v_cond, v_sel, e.parent, e.parent, e.child);
    exception when check_violation or not_null_violation then
      v_blockers := v_blockers || jsonb_build_object('code', 'cannot_detach', 'table', replace(e.child::text, 'chat.', ''),
                                                      'columns', to_jsonb(e.child_cols));
    end;
  end loop;
  if jsonb_array_length(v_blockers) > 0 then
    raise exception 'ACCOUNT_PURGE_BLOCKED: %', v_blockers::text using errcode = 'foreign_key_violation';
  end if;

  -- A row that goes, but holds an ON DELETE SET NULL reference to another row that goes, would be rewritten
  -- by the database in the middle of the deletion and lose its address. Release those references now, then
  -- find everything again at the new addresses.
  for e in select * from _purge_edge where del_type = 'n' loop
    if not exists (select 1 from _purge_row r where r.tbl = e.parent) or not exists (select 1 from _purge_row r where r.tbl = e.child) then continue; end if;
    select string_agg(format('%I = null', cc), ', ') into v_set
      from unnest(e.child_cols) cc join pg_attribute a on a.attrelid = e.child and a.attname = cc and not a.attnotnull;
    continue when v_set is null;
    select string_agg(format('c.%I', cc), ', ' order by o), string_agg(format('p.%I', pc), ', ' order by o)
      into v_cond, v_sel from unnest(e.child_cols, e.parent_cols) with ordinality u (cc, pc, o);
    execute format(
      'update %s c set %s where c.ctid = any (array(select rid from _purge_row where tbl = %L::regclass)) '
      'and (%s) in (select %s from %s p join _purge_row r on r.tbl = %L::regclass and r.rid = p.ctid)',
      e.child, v_set, e.child, v_cond, v_sel, e.parent, e.parent);
  end loop;
  perform chat._purge_discover(v_account.id);

  -- ---- delete, in whatever order the foreign keys allow -----------------------------------------------------------
  select array_agg(distinct tbl) into v_remain from _purge_row;
  loop
    v_progress := false;
    v_failed := '{}';
    foreach v_t in array v_remain loop
      begin
        execute format('delete from %s where ctid = any (array(select rid from _purge_row where tbl = %L::regclass))', v_t, v_t);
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
      raise exception 'ACCOUNT_PURGE_BLOCKED: %', coalesce(v_detail, array_to_string(v_remain, ','))
        using errcode = 'foreign_key_violation';
    end if;
  end loop;

  -- Every guard back exactly as it was ('O' origin, 'A' always, 'R' replica).
  foreach v_trg in array v_disabled loop
    execute format('alter table %s %s trigger %I', split_part(v_trg, '|', 1),
                   case split_part(v_trg, '|', 3) when 'A' then 'enable always' when 'R' then 'enable replica' else 'enable' end,
                   split_part(v_trg, '|', 2));
  end loop;

  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (v_actor.id, 'account.purged', 'account', v_account.id,
          jsonb_build_object('kind', v_kind, 'name', v_name, 'status', v_account.status),
          jsonb_build_object('rows', (select count(*) from _purge_row), 'tables', v_tables - '_money'),
          v_reason);

  return jsonb_build_object('accountId', v_account.id, 'kind', v_kind, 'name', v_name, 'tables', v_tables,
                            'blockers', '[]'::jsonb, 'warnings', v_warn, 'objectKeys', v_keys, 'deleted', true,
                            'principalIds', to_jsonb(v_ids));
end;
$$;


drop function if exists chat._purge_keep_select();

alter table chat.teacher_supervision_entry drop constraint teacher_supervision_entry_parent_app_shape;
alter table chat.teacher_supervision_entry add constraint teacher_supervision_entry_parent_app_shape check (
  (coalesce(complaint_source, '') = 'parent_app') = (parent_feedback_id is not null)
  and (created_by is null) = (parent_feedback_id is not null));
alter table chat.teacher_supervision_entry drop column author_erased;
alter table chat.family  drop column purged_at;
alter table chat.learner drop column purged_at;
alter table chat.contact drop column purged_at;

comment on function chat.account_purge(uuid, uuid, text) is
  'PD-73. Deletes a (test) account and everything linked to it; refuses on a real card payment, held work, '
  'a shared family. One audit line. Server-side only.';

commit;
