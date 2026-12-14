-- PD-72 (2026-12-14): "Delete account completely" -- the Admin Web removes a TEST account
-- and everything linked to it, so the same person can be added again with another role.
--
-- This is NOT the store-compliance erasure (chat.erase_account, which anonymises and keeps
-- financial records). It is a hard delete, for accounts made while testing: the account, the
-- family and its children, packages, lessons, sheets, invoices and instalments, group seats,
-- messages, push tokens and sessions all go, and the e-mail / phone are free again.
--
-- HOW IT FINDS "EVERYTHING LINKED". The schema's own foreign keys are the map.
--   * A row that points at a row being deleted is deleted too ("owned"), except:
--       - a nullable column that only records WHO did something (a staff member's created_by,
--         a lesson's teacher on a learner row, ...): that column is set to NULL ("detached");
--       - a NOT NULL reference to a STAFF member that the schema does not say is theirs: the
--         purge refuses (a BLOCKER) and names the table, because deleting it would delete a
--         record that belongs to somebody else.
--   * Columns with no foreign key that hold a person's id (a message's author, a conversation
--     seat, a push token, ...) are listed in chat._purge_polymorphic(); a test fails when a new
--     such column is added and nobody classified it.
--   * The family of a parent is deleted with them only when they are its sole parent.
--
-- WHAT IT KEEPS. The audit log (never rewritten; it gains one line: who deleted whom, when),
-- other people's rows that merely mention the person (their id stays, the name is gone).
--
-- WHAT STOPS IT. A real online card payment (a Stripe charge not proven to be test mode),
-- a person who still holds work only a manager can hand over (a department they run, children or
-- teachers they supervise, families they own as Sales, a live backup link), a parent who shares
-- the family with another parent, the super admin, and the person doing the deleting.
-- Manual invoices and instalments, marked paid by hand, never block.
--
-- HOW IT DELETES. The guards on these tables ("never deleted", "append only") exist to protect
-- real records; for this one deliberate act they are switched off, table by table, INSIDE the
-- transaction (ALTER TABLE ... DISABLE TRIGGER USER is transactional and needs no superuser),
-- and switched on again before it ends. Foreign keys stay enforced: if anything still points at
-- a row that is going, the whole transaction rolls back and says which table.
--
-- chat.account_purge_preview runs the SAME code and then rolls it back, so the preview is the
-- true outcome, blockers included. Both are server-only.
--
-- Rollback: db/rollback/20261214100000_chat_account_purge.down.sql (the functions only; a
-- purge already done is not undone).

-- ===========================================================================
-- 1. The map
-- ===========================================================================

-- Columns that hold a person's id (contact, teacher or staff) with NO foreign key, whose rows
-- belong to that person and go with them.
create function chat._purge_polymorphic_personal()
returns table (child regclass, col name)
language sql immutable set search_path = pg_catalog, pg_temp
as $$
  select ('chat.' || t)::regclass, c::name from (values
    ('actor_time_zone', 'actor_id'), ('call_participant', 'actor_id'), ('call_ring_report', 'actor_id'),
    ('conversation_member', 'actor_id'), ('conversation_participant_state', 'actor_id'),
    ('device_token', 'actor_id'), ('message_hidden_for', 'actor_id'), ('message_reaction', 'actor_id'),
    ('message_receipt', 'actor_id'), ('message_star', 'actor_id'), ('notification', 'recipient_id'),
    ('notification_item', 'recipient_id'), ('notification_preference', 'actor_id'),
    ('notification_settings', 'actor_id'), ('quiet_hours', 'actor_id'), ('story_cta_click', 'actor_id'),
    ('story_recipient', 'actor_id'), ('story_view', 'actor_id'), ('actor_block', 'blocked_id'),
    ('actor_block', 'blocker_id'), ('content_report', 'reporter_id'), ('message', 'author_id'),
    ('message_mention', 'target_actor_id')
  ) v (t, c)
$$;

-- Columns with no foreign key that point at a row of ANOTHER table, owned with it.
create function chat._purge_polymorphic_children()
returns table (child regclass, col name, parent regclass)
language sql immutable set search_path = pg_catalog, pg_temp
as $$
  select ('chat.' || t)::regclass, c::name, ('chat.' || p)::regclass from (values
    ('lesson_change_unannounced', 'lesson_id', 'lesson'),
    ('lesson_change_unannounced', 'teacher_id', 'teacher'),
    ('notification_item_message', 'message_id', 'message'),
    ('whiteboard_access_log', 'board_id', 'whiteboard'),
    ('whiteboard_access_log', 'teacher_id', 'teacher')
  ) v (t, c, p)
$$;

-- Every uuid column with no foreign key that is deliberately NOT followed: who did something
-- (the id stays, dangling, as it does in the audit log), opaque keys, and ids of other kinds.
-- (One column of the family's location is a person's id too; PD-45 forbids any other migration to name those
-- columns, so the test knows it as an exception.) The test pd072-account-purge.spec lists the uuid columns without a foreign key and fails when
-- one is in neither this list nor the two above: a new column must be decided here.
create function chat._purge_polymorphic_ignored()
returns table (child text, col text)
language sql immutable set search_path = pg_catalog, pg_temp
as $$
  select * from (values
    ('appreciation_certificate', 'request_key'), ('audit_log', 'actor_id'), ('audit_log', 'entity_id'),
    ('audit_log', 'impersonation_id'), ('call', 'initiator_id'), ('config', 'updated_by'),
    ('content_report', 'subject_id'), ('conversation_seat', 'source_id'), ('event_log', 'actor_id'),
    ('family_instalment', 'plan_id'),
    ('learner_access', 'overdue_instalment_id'), ('learner_access_event', 'overdue_instalment_id'),
    ('learner_reward_event', 'client_event_id'), ('learner_subscription', 'payment_id'),
    ('learner_subscription', 'plan_ref'), ('learner_subscription', 'request_id'),
    ('legal_document_version', 'created_by'), ('lesson', 'created_by'), ('lesson', 'outcome_by'),
    ('lesson_report', 'entered_by'), ('lesson_report_revision', 'by_id'), ('lesson_ruling', 'opened_by'),
    ('material_open', 'opened_by'), ('memorization_mark', 'by_id'), ('message', 'deleted_by'),
    ('message_approval', 'requested_by'), ('message_mention', 'mentioned_by'),
    ('message_mention', 'resolved_by'), ('message_pin', 'pinned_by'), ('message_revision', 'edited_by'),
    ('notification_item', 'owner_id'), ('package_event', 'subscription_id'),
    ('principal_revocation', 'account_id'), ('principal_revocation', 'principal_id'),
    ('principal_revocation', 'requested_by'), ('push_attempt', 'call_id'), ('quick_reply', 'created_by'),
    ('quick_reply', 'updated_by'), ('report_correction_request', 'resolved_by'),
    ('schedule_change_request', 'requested_by'), ('scheduled_call', 'cancelled_by'),
    ('scheduled_call', 'created_by'), ('story_audience', 'ref_id'), ('supervision_case', 'subject_id'),
    ('supervisor_cover_line', 'message_id'), ('teacher_leave_request', 'ended_by'),
    ('apology_request', 'requested_by'), ('whiteboard_access_log', 'viewer_id'),
    ('whiteboard_asset', 'claim_token'), ('work_task', 'closed_by'), ('work_task', 'source_id'),
    ('work_task_event', 'actor_id'), ('work_task_event', 'from_assignee'), ('work_task_event', 'to_assignee'),
    ('work_task_package_episode', 'subscription_id')
  ) v (child, col)
$$;

-- Every foreign key of the schema, and what the purge does with it:
--   own     the child row is deleted with the parent row
--   detach  the child row stays; its nullable column(s) become NULL
-- Plus the columns with no foreign key (above), as 'own' edges to the contact / teacher / staff
-- / account that may hold the id.
create function chat._purge_edges()
returns table (child regclass, parent regclass, child_cols name[], parent_cols name[], action text, del_type "char")
language sql stable set search_path = pg_catalog, pg_temp
as $$
  with fk as (
    select k.conrelid::regclass as child, k.confrelid::regclass as parent, k.confdeltype as d,
           (select array_agg(a.attname order by u.ord)
              from unnest(k.conkey) with ordinality u (attnum, ord)
              join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.attnum) as ccols,
           (select array_agg(a.attname order by u.ord)
              from unnest(k.confkey) with ordinality u (attnum, ord)
              join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.attnum) as pcols,
           (select bool_and(a.attnotnull)
              from unnest(k.conkey) u (attnum)
              join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.attnum) as all_not_null
      from pg_constraint k
     where k.contype = 'f' and k.connamespace = 'chat'::regnamespace
  )
  select fk.child, fk.parent, fk.ccols, fk.pcols,
         case
           -- A staff member's own rows are what the schema says cascade, plus the few listed here.
           -- Anything else that names a staff member records who did it: detached, or a blocker.
           when fk.parent = 'chat.staff'::regclass then
             case when fk.d = 'c'
                    or (fk.child::text, fk.ccols[1]) in (
                         ('chat.conversation_seat', 'staff_id'), ('chat.department_account', 'staff_id'),
                         ('chat.staff_access_role', 'staff_id'), ('chat.staff_permission_deny', 'staff_id'))
                  then 'own' else 'detach' end
           -- A teacher's rows: a NOT NULL reference means the row is theirs; a nullable one records them.
           -- (A teacher's supervision chat is about them: its column is nullable only because other chats lack it.)
           when fk.parent = 'chat.teacher'::regclass then
             case when fk.all_not_null or (fk.child::text, fk.ccols[1]) = ('chat.conversation', 'supervised_teacher_id')
                  then 'own' else 'detach' end
           when fk.d = 'n' then 'detach'
           else 'own'
         end,
         fk.d
    from fk
  union all
  select p.child, e.parent, array[p.col], array['id'::name], 'own', ' '::"char"
    from chat._purge_polymorphic_personal() p
   cross join (values ('chat.contact'::regclass), ('chat.teacher'::regclass), ('chat.staff'::regclass)) e (parent)
  union all
  select c.child, c.parent, array[c.col], array['id'::name], 'own', ' '::"char"
    from chat._purge_polymorphic_children() c
$$;

-- ===========================================================================
-- 2. The engine
-- ===========================================================================

-- Fills _purge_row (made by the caller) with the account and everything linked to it, by address (ctid).
-- Returns the blockers found on the way (a family shared with another parent).
create function chat._purge_discover(p_account uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  e          record;
  v_gen      integer := 0;
  v_family   uuid;
  v_cond     text;
  v_sel      text;
  v_blockers jsonb := '[]'::jsonb;
begin
  truncate _purge_row;
  insert into _purge_row select 'chat.account'::regclass, a.ctid, 0 from chat.account a where a.id = p_account;

  loop
    -- Parents first: the family of a parent goes with them only when they are its sole parent.
    for v_family in
      select distinct c.family_id from chat.contact c join _purge_row r on r.tbl = 'chat.contact'::regclass and r.rid = c.ctid
    loop
      if exists (select 1 from chat.contact c2 where c2.family_id = v_family
                  and not exists (select 1 from _purge_row r where r.tbl = 'chat.contact'::regclass and r.rid = c2.ctid)) then
        if not exists (select 1 from jsonb_array_elements(v_blockers) b where b->>'code' = 'family_shared' and b->>'family' = v_family::text) then
          v_blockers := v_blockers || jsonb_build_object('code', 'family_shared', 'family', v_family);
        end if;
      else
        insert into _purge_row select 'chat.family'::regclass, f.ctid, v_gen + 1 from chat.family f where f.id = v_family
        on conflict do nothing;
      end if;
    end loop;

    for e in select * from _purge_edge where action = 'own' loop
      if not exists (select 1 from _purge_row r where r.tbl = e.parent and r.gen >= v_gen) then continue; end if;
      select string_agg(format('c.%I', cc), ', ' order by o), string_agg(format('p.%I', pc), ', ' order by o)
        into v_cond, v_sel
        from unnest(e.child_cols, e.parent_cols) with ordinality u (cc, pc, o);
      execute format(
        'insert into _purge_row select %L::regclass, c.ctid, %s from %s c where (%s) in ('
        '  select %s from %s p join _purge_row r on r.tbl = %L::regclass and r.gen >= %s and r.rid = p.ctid) '
        'on conflict do nothing',
        e.child, v_gen + 1, e.child, v_cond, v_sel, e.parent, e.parent, v_gen);
    end loop;
    exit when not exists (select 1 from _purge_row r where r.gen = v_gen + 1);
    v_gen := v_gen + 1;
    exit when v_gen > 40;
  end loop;
  return v_blockers;
end;
$$;

create function chat._account_purge_core(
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

-- The preview is the real thing, rolled back.
create function chat.account_purge_preview(p_account uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_out jsonb;
begin
  begin
    v_out := chat._account_purge_core(p_account, p_actor, 'preview', true);
    -- Always undone: raise a private signal carrying the answer.
    raise exception using errcode = 'P0A72', message = v_out::text;
  exception
    when sqlstate 'P0A72' then
      get stacked diagnostics v_out = message_text;
      v_out := v_out || jsonb_build_object('deleted', false);
    when foreign_key_violation then
      v_out := jsonb_build_object('deleted', false, 'tables', '{}'::jsonb, 'warnings', '[]'::jsonb, 'objectKeys', '[]'::jsonb,
                                  'blockers', jsonb_build_array(jsonb_build_object('code', 'still_referenced', 'detail', sqlerrm)));
  end;
  return v_out;
end;
$$;

create function chat.account_purge(p_account uuid, p_actor uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  return chat._account_purge_core(p_account, p_actor, p_reason, false);
end;
$$;

revoke all on function chat._purge_polymorphic_personal() from public;
revoke all on function chat._purge_polymorphic_children() from public;
revoke all on function chat._purge_polymorphic_ignored() from public;
revoke all on function chat._purge_edges() from public;
revoke all on function chat._purge_discover(uuid) from public, anon, authenticated, chat_app;
revoke all on function chat._account_purge_core(uuid, uuid, text, boolean) from public, anon, authenticated, chat_app;
revoke all on function chat.account_purge_preview(uuid, uuid) from public, anon, authenticated, chat_app;
revoke all on function chat.account_purge(uuid, uuid, text) from public, anon, authenticated, chat_app;
grant execute on function chat.account_purge_preview(uuid, uuid) to service_role;
grant execute on function chat.account_purge(uuid, uuid, text) to service_role;

comment on function chat.account_purge(uuid, uuid, text) is
  'PD-72. Deletes a (test) account and everything linked to it; refuses on a real card payment, held work, '
  'a shared family. One audit line. Server-side only.';
comment on function chat.account_purge_preview(uuid, uuid) is
  'PD-72. What account_purge would delete or refuse: the same code, rolled back.';
