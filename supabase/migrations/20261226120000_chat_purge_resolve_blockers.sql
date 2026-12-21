-- PD-73 amendment 3 (owner, 2026-12-21): "Delete account completely" lets the owner resolve every blocker himself.
--
-- Before: a person who still held work, a trial chat, a payroll record or a birthday could not be deleted, and the Admin Web
-- showed the database's English text (`cannot_detach on conversation.trial_teacher_id`, ...), and a label with "undefined"
-- (the refusal answered without the person's name).
--
-- Now, for the person being deleted:
--   * OPEN WORK (work_task.assignee_staff_id / assignee_teacher_id): one blocker per task (`work_task`). The owner hands each
--     one to a staff member or teacher, or closes it with a written note (chat.account_purge_resolve_task). Finished work
--     assigned to the person is only about them and goes with them.
--   * A teacher's LIVE TRIAL CHAT (conversation.trial_teacher_id): one blocker (`trial_conversation`). The owner moves it to
--     another teacher, or closes (archives) it with a written note (chat.account_purge_resolve_trial). A closed trial chat
--     stays as history with no teacher: its shape check now allows that, for an archived trial group only.
--   * BIRTHDAYS and JOIN ANNIVERSARIES (person_occasion): never a blocker; they go with the account.
--   * PAYROLL (payroll_payee): never a blocker. Drafts (lines, month inputs, item counts, returns) go with the account. A payee
--     that has slips, advances or slip history STAYS, as a shell with the person's name written down (person_name,
--     purged_at): approved slips are still paid at month end, paid history stays. A payee with none of those goes.
--   * A task the person CREATED for somebody else stays; its creator is shown as a deleted account (work_task.creator_erased).
--   * A certificate written ABOUT a teacher, and the certificate events a person made, go with the person.
--   * Anything else that cannot let go of the person is still named, structured: `cannot_detach` with the table, the columns
--     and how many rows (the Admin Web names it in Arabic).
--   * chat.account_purge_preview keeps the person's name and kind when the purge refuses mid-way, and passes the purge's own
--     list of blockers on instead of one raw text.
--
-- Rollback: db/rollback/20261226120000_chat_purge_resolve_blockers.down.sql (the functions and constraints; kept shells stay).

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
alter table chat.payroll_payee add column person_name text;
alter table chat.payroll_payee add column purged_at timestamptz;
comment on column chat.payroll_payee.person_name is
  'PD-73: the name of the teacher or staff member as it was when their account was deleted completely and the payee stayed for its slips.';
comment on column chat.payroll_payee.purged_at is
  'PD-73: set when the person was deleted completely but their payee stays (slips, advances). teacher_id and staff_id are then empty.';
alter table chat.payroll_payee drop constraint payroll_payee_check;
alter table chat.payroll_payee drop constraint payroll_payee_check1;
alter table chat.payroll_payee drop constraint payroll_payee_check2;
alter table chat.payroll_payee add constraint payroll_payee_one_person
  check ((teacher_id is not null) <> (staff_id is not null)
         or (purged_at is not null and person_name is not null and teacher_id is null and staff_id is null));
alter table chat.payroll_payee add constraint payroll_payee_teaching_is_teacher
  check ((teacher_id is not null) = (dept = 'teaching') or purged_at is not null);
alter table chat.payroll_payee add constraint payroll_payee_staff_has_base
  check (teacher_id is not null or (currency is not null and base_minor is not null) or purged_at is not null);

alter table chat.work_task add column creator_erased boolean not null default false;
comment on column chat.work_task.creator_erased is
  'PD-73: the staff member who set this manual task was deleted completely; created_by is gone and the creator is shown as a deleted account.';
alter table chat.work_task drop constraint work_task_manual_shape;
alter table chat.work_task add constraint work_task_manual_shape
  check (kind <> 'manual' or (title is not null and (created_by is not null or creator_erased) and source_key is null));

alter table chat.conversation drop constraint conversation_trial_group_shape;
alter table chat.conversation add constraint conversation_trial_group_shape
  check ((((type = 'trial_group') = (trial_teacher_id is not null))
          -- a CLOSED trial chat may outlive its teacher (PD-73): archived, and no teacher any more
          or (type = 'trial_group' and trial_teacher_id is null and archived_at is not null))
     and (type <> 'trial_group' or (family_id is null and learner_id is null and direct_key is null)));

-- A trial group belongs to one teacher for good; only the owner's "move it to another teacher" (below) changes that.
create or replace function chat.guard_trial_group_conversation()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and new.trial_teacher_id is distinct from old.trial_teacher_id
     and coalesce(current_setting('chat.trial_group_move', true), '') <> 'on' then
    raise exception 'a trial group belongs to one teacher, for good' using errcode = 'check_violation';
  end if;
  if new.trial_teacher_id is not null and not exists (
    select 1 from chat.teacher t
     where t.id = new.trial_teacher_id and t.organization_id = new.organization_id
  ) then
    raise exception 'a trial group belongs to its teacher''s organization' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- The map: three more cases that are only about the person
-- ---------------------------------------------------------------------------
create or replace function chat._purge_edges()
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
           -- PD-73 amendment 3: rows that are only about the person go with the person.
           --   * birthdays and join anniversaries;
           --   * work assigned to them (open work is a blocker the owner resolves first, so only finished work reaches here);
           --   * a certificate written about a teacher, and the certificate events that person made;
           --   * their payroll payee (the keep step moves the ones that have slips or advances out again, as shells).
           when fk.child = 'chat.person_occasion'::regclass then 'own'
           when fk.child = 'chat.work_task'::regclass and fk.ccols[1] in ('assignee_staff_id', 'assignee_teacher_id') then 'own'
           when fk.child = 'chat.appreciation_certificate'::regclass and fk.ccols[1] = 'recipient_teacher_id' then 'own'
           when fk.child = 'chat.appreciation_certificate_event'::regclass and fk.ccols[1] in ('actor_staff_id', 'actor_teacher_id') then 'own'
           when fk.child = 'chat.payroll_payee'::regclass and fk.ccols[1] in ('teacher_id', 'staff_id') then 'own'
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


-- ---------------------------------------------------------------------------
-- The payroll keep step: a payee with slips or advances stays (its drafts go)
-- ---------------------------------------------------------------------------
create or replace function chat._purge_keep_payroll()
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  t text;
begin
  insert into _purge_keep
    select 'chat.payroll_payee'::regclass, p.ctid, false
      from chat.payroll_payee p join _purge_row r on r.tbl = 'chat.payroll_payee'::regclass and r.rid = p.ctid
     where exists (select 1 from chat.payroll_slip x where x.payee_id = p.id)
        or exists (select 1 from chat.payroll_advance x where x.payee_id = p.id)
        or exists (select 1 from chat.payroll_slip_history x where x.payee_id = p.id)
        or exists (select 1 from chat.payroll_slip_send x where x.payee_id = p.id)
    on conflict do nothing;
  -- What the kept payee keeps: the slips and their history, advances, events and base changes. Its drafts go.
  foreach t in array array['payroll_slip', 'payroll_slip_history', 'payroll_slip_send', 'payroll_advance', 'payroll_event', 'payroll_base_change'] loop
    execute format(
      'insert into _purge_keep select %L::regclass, x.ctid, false from chat.%I x join _purge_row r on r.tbl = %L::regclass and r.rid = x.ctid '
      'where x.payee_id in (select p.id from chat.payroll_payee p join _purge_keep k on k.tbl = %L::regclass and k.rid = p.ctid) on conflict do nothing',
      'chat.' || t, t, 'chat.' || t, 'chat.payroll_payee');
  end loop;
  insert into _purge_keep
    select 'chat.payroll_advance_deduction'::regclass, x.ctid, false
      from chat.payroll_advance_deduction x join _purge_row r on r.tbl = 'chat.payroll_advance_deduction'::regclass and r.rid = x.ctid
     where x.slip_id in (select s.id from chat.payroll_slip s join _purge_keep k on k.tbl = 'chat.payroll_slip'::regclass and k.rid = s.ctid)
        or x.advance_id in (select a.id from chat.payroll_advance a join _purge_keep k on k.tbl = 'chat.payroll_advance'::regclass and k.rid = a.ctid)
    on conflict do nothing;
  delete from _purge_row r using _purge_keep k where r.tbl = k.tbl and r.rid = k.rid;
end;
$$;
revoke all on function chat._purge_keep_payroll() from public, anon, authenticated, chat_app;

-- ---------------------------------------------------------------------------
-- The purge itself (the 2026-12-15 body, with the changes listed at the top) and its preview
-- ---------------------------------------------------------------------------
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
  v_kept     jsonb := '{}'::jsonb;
  v_a_learner uuid[] := '{}';
  v_a_family  uuid[] := '{}';
  v_a_contact uuid[] := '{}';
  c_deleted  constant text := 'حساب محذوف';
  v_j        jsonb;
  v_cnt      bigint;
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
  -- PD-73 amendment: what the purge KEEPS. A record about a teacher or a lesson is not the family's personal data:
  -- it stays, and the rows it cannot do without (the child, the family, the parent) stay as empty shells.
  create temp table if not exists _purge_keep (tbl regclass not null, rid tid not null, anchor boolean not null, primary key (tbl, rid)) on commit drop;
  truncate _purge_keep;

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

  -- ---- work and trial chats the owner resolves himself (PD-73 amendment 3) ----------------------------------------
  -- Open work held by this person: one blocker per task, each with its own actions (hand it on, or close it with a note).
  select coalesce(jsonb_agg(jsonb_build_object(
           'code', 'work_task', 'taskId', w.id,
           'title', coalesce(nullif(btrim(w.title), ''), nullif(btrim(left(w.body, 120)), '')),
           'sourceType', w.source_type, 'taskKind', w.kind, 'state', w.state, 'dueAt', w.due_at,
           'holder', case when w.assignee_teacher_id is not null then 'teacher' else 'staff' end) order by w.created_at, w.id), '[]'::jsonb)
    into v_j
    from chat.work_task w
   where w.state in ('open', 'awaiting_decision')
     and (w.assignee_staff_id = any (v_ids) or w.assignee_teacher_id = any (v_ids));
  v_blockers := v_blockers || v_j;
  -- A teacher's live trial chat: handed to another teacher, or closed with a note.
  select coalesce(jsonb_agg(jsonb_build_object(
           'code', 'trial_conversation', 'conversationId', c.id, 'title', c.title, 'createdAt', c.created_at,
           'messages', (select count(*) from chat.message m where m.conversation_id = c.id)) order by c.created_at, c.id), '[]'::jsonb)
    into v_j
    from chat.conversation c
   where c.type = 'trial_group' and c.archived_at is null and c.trial_teacher_id = any (v_ids);
  v_blockers := v_blockers || v_j;

  -- ---- the seed, then everything linked --------------------------------------------------------------
  v_blockers := v_blockers || chat._purge_discover(v_account.id);
  if v_kind <> 'teacher' then perform chat._purge_keep_select(); end if;
  perform chat._purge_keep_payroll();

  -- ---- facts for the preview: what will go ----------------------------------------------------------------
  select coalesce(jsonb_object_agg(replace(tbl::text, 'chat.', ''), n), '{}'::jsonb) into v_tables
    from (select tbl, count(*) n from _purge_row group by tbl) q;
  -- Teacher records that stay (the shells they hang on are not counted: they hold no personal data).
  select coalesce(jsonb_object_agg(replace(tbl::text, 'chat.', ''), n), '{}'::jsonb) into v_kept
    from (select tbl, count(*) n from _purge_keep where not anchor group by tbl) q;
  v_tables := v_tables || jsonb_build_object('_kept', v_kept);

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

  -- A shell keeps no photo: its file goes with the rest.
  v_keys := v_keys
    || coalesce((select jsonb_agg(x.avatar_object_key) from chat.learner x join _purge_keep k on k.tbl = 'chat.learner'::regclass and k.rid = x.ctid
                  where k.anchor and x.avatar_object_key is not null), '[]'::jsonb)
    || coalesce((select jsonb_agg(x.avatar_object_key) from chat.contact x join _purge_keep k on k.tbl = 'chat.contact'::regclass and k.rid = x.ctid
                  where k.anchor and x.avatar_object_key is not null), '[]'::jsonb);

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
           select tbl from _purge_keep
           union
           select e2.child from _purge_edge e2 where e2.action = 'detach' and e2.parent in (select tbl from _purge_row)
         ) x)
  loop
    execute format('alter table %s disable trigger %I', t.tbl, t.tgname);
    v_disabled := v_disabled || (t.tbl::text || '|' || t.tgname || '|' || t.tgenabled::text);
  end loop;

  -- A staff member's entry about a teacher stays; its author is shown as a deleted account.
  if v_kind = 'staff' then
    update chat.teacher_supervision_entry set author_erased = true where created_by = any (v_ids) and not author_erased;
    -- A task this person set for somebody else stays with its assignee; its creator is shown as a deleted account.
    update chat.work_task set creator_erased = true where created_by = any (v_ids) and not creator_erased;
  end if;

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
      execute format(
        'select count(*) from %s c where (%s) in (select %s from %s p join _purge_row r on r.tbl = %L::regclass and r.rid = p.ctid) '
        'and not exists (select 1 from _purge_row r2 where r2.tbl = %L::regclass and r2.rid = c.ctid)',
        e.child, v_cond, v_sel, e.parent, e.parent, e.child) into v_cnt;
      v_blockers := v_blockers || jsonb_build_object('code', 'cannot_detach', 'table', replace(e.child::text, 'chat.', ''),
                                                      'columns', to_jsonb(e.child_cols), 'count', v_cnt);
    end;
  end loop;
  if jsonb_array_length(v_blockers) > 0 then
    raise exception 'ACCOUNT_PURGE_BLOCKED: %', v_blockers::text using errcode = 'foreign_key_violation';
  end if;

  -- A payroll payee that stays (it has slips or advances) keeps the person's name as it was.
  update chat.payroll_payee p
     set person_name = coalesce((select tc.name from chat.teacher tc where tc.id = p.teacher_id),
                                (select s.name from chat.staff s where s.id = p.staff_id), p.person_name),
         purged_at = now()
   where p.ctid = any (array(select rid from _purge_keep where tbl = 'chat.payroll_payee'::regclass));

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
  if v_kind <> 'teacher' then perform chat._purge_keep_select(); end if;
  perform chat._purge_keep_payroll();

  -- ---- keep: release what the kept rows point at, empty the shells ----------------------------------------------------------
  if exists (select 1 from _purge_keep) then
    select coalesce(array_agg(x.id), '{}') into v_a_learner from chat.learner x join _purge_keep k on k.tbl = 'chat.learner'::regclass and k.rid = x.ctid and k.anchor;
    select coalesce(array_agg(x.id), '{}') into v_a_family  from chat.family  x join _purge_keep k on k.tbl = 'chat.family'::regclass  and k.rid = x.ctid and k.anchor;
    select coalesce(array_agg(x.id), '{}') into v_a_contact from chat.contact x join _purge_keep k on k.tbl = 'chat.contact'::regclass and k.rid = x.ctid and k.anchor;
    for t in select distinct tbl from _purge_keep loop
      v_set := null;
      for e in select ed.* from _purge_edge ed where ed.child = t.tbl and exists (select 1 from _purge_row r where r.tbl = ed.parent) loop
        -- Only a reference that may be empty is released; a required one was kept (a shell) by _purge_keep_select.
        continue when exists (select 1 from unnest(e.child_cols) cc join pg_attribute a on a.attrelid = e.child and a.attname = cc where a.attnotnull);
        select string_agg(format('c.%I', cc), ', ' order by o), string_agg(format('p.%I', pc), ', ' order by o)
          into v_cond, v_sel from unnest(e.child_cols, e.parent_cols) with ordinality u (cc, pc, o);
        select concat_ws(', ', v_set, string_agg(format(
                 '%I = case when exists (select 1 from %s p join _purge_row r on r.tbl = %L::regclass and r.rid = p.ctid where (%s) = (%s)) then null else c.%I end',
                 cc, e.parent, e.parent, v_sel, v_cond, cc), ', '))
          into v_set from unnest(e.child_cols) cc;
      end loop;
      continue when v_set is null;
      begin
        execute format('update %s c set %s where c.ctid = any (array(select rid from _purge_keep where tbl = %L::regclass))', t.tbl, v_set, t.tbl);
      exception when check_violation or not_null_violation then
        raise exception 'ACCOUNT_PURGE_BLOCKED: %', jsonb_build_array(jsonb_build_object(
          'code', 'cannot_keep', 'table', replace(t.tbl::text, 'chat.', '')))::text using errcode = 'foreign_key_violation';
      end;
    end loop;
    update chat.learner set name = c_deleted, level = null, schedule_ref = null, next_class_at = null, last_attended_at = null,
           core_child_id = null, avatar_object_key = null, teacher_id = null, purged_at = now()
     where id = any (v_a_learner);
    update chat.contact set name = c_deleted, relationship = null, avatar_object_key = null, account_id = null, is_active = false,
           can_message = false, can_view_progress = false, can_manage_schedule = false, can_manage_billing = false,
           can_manage_contacts = false, can_cancel = false, purged_at = now()
     where id = any (v_a_contact);
    update chat.family set display_name = c_deleted, primary_contact_id = null, state = 'churned', state_reason = null, tier = 'standard',
           tier_reason = null, manual_flag = null, manual_flag_reason = null, core_parent_id = null,
           subscription_plan_months = null, segment_source = null, segment_updated_at = null, purged_at = now()
     where id = any (v_a_family);
  end if;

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
          jsonb_build_object('rows', (select count(*) from _purge_row), 'tables', v_tables - '_money' - '_kept', 'kept', v_kept),
          v_reason);

  return jsonb_build_object('accountId', v_account.id, 'kind', v_kind, 'name', v_name, 'tables', v_tables,
                            'blockers', '[]'::jsonb, 'warnings', v_warn, 'objectKeys', v_keys, 'deleted', true,
                            'principalIds', to_jsonb(v_ids));
end;
$$;
create or replace function chat._purge_person(p_account uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select jsonb_build_object(
    'accountId', a.id, 'kind', a.kind,
    'name', coalesce((select s.name from chat.staff s where s.account_id = a.id limit 1),
                     (select tc.name from chat.teacher tc where tc.account_id = a.id limit 1),
                     (select c.name from chat.contact c where c.account_id = a.id limit 1), ''))
  from chat.account a where a.id = p_account
$$;
revoke all on function chat._purge_person(uuid) from public, anon, authenticated, chat_app;

create or replace function chat.account_purge_preview(p_account uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_out  jsonb;
  v_msg  text;
  v_list jsonb;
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
      v_msg := sqlerrm;
      -- The purge named what stops it: say that, in the same shape as every other refusal (and never lose the person's name).
      begin
        v_list := nullif(substr(v_msg, length('ACCOUNT_PURGE_BLOCKED: ') + 1), '')::jsonb;
        if jsonb_typeof(v_list) is distinct from 'array' or v_msg not like 'ACCOUNT_PURGE_BLOCKED: [%' then v_list := null; end if;
      exception when others then
        v_list := null;
      end;
      v_out := chat._purge_person(p_account)
            || jsonb_build_object('deleted', false, 'tables', '{}'::jsonb, 'warnings', '[]'::jsonb, 'objectKeys', '[]'::jsonb,
                                  'blockers', coalesce(v_list, jsonb_build_array(jsonb_build_object('code', 'still_referenced', 'detail', v_msg))));
  end;
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------
-- The two resolve actions the Admin Web offers inside the dialog. The caller (the API) has already checked that the staff
-- member may delete this account; each one checks again that the work really is this person's. Server-side only.
-- ---------------------------------------------------------------------------
create or replace function chat._purge_resolve_context(p_account uuid, p_actor uuid)
returns table (org uuid, actor uuid, ids uuid[])
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor   chat.staff%rowtype;
  v_account chat.account%rowtype;
begin
  select * into v_actor from chat.staff where id = p_actor;
  if v_actor.id is null or not v_actor.is_active or v_actor.left_at is not null then
    raise exception 'only live staff resolve this' using errcode = 'insufficient_privilege';
  end if;
  select * into v_account from chat.account where id = p_account;
  if v_account.id is null or v_account.organization_id is distinct from v_actor.organization_id then
    raise exception 'no such account' using errcode = 'no_data_found';
  end if;
  org := v_actor.organization_id;
  actor := v_actor.id;
  select array_agg(i) into ids from (
    select v_account.id as i
    union all select s.id from chat.staff s where s.account_id = v_account.id
    union all select tc.id from chat.teacher tc where tc.account_id = v_account.id
    union all select c.id from chat.contact c where c.account_id = v_account.id) q;
  return next;
end;
$$;
revoke all on function chat._purge_resolve_context(uuid, uuid) from public, anon, authenticated, chat_app;

-- A pending task of this person: handed to a live staff member or teacher ('reassign'), or closed with a note ('close').
create or replace function chat.account_purge_resolve_task(
  p_account uuid, p_actor uuid, p_task uuid, p_action text, p_to_kind text, p_to_id uuid, p_note text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  c      record;
  v_task chat.work_task%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  select * into c from chat._purge_resolve_context(p_account, p_actor);
  select * into v_task from chat.work_task where id = p_task and organization_id = c.org for update;
  if v_task.id is null or not (coalesce(v_task.assignee_staff_id, v_task.assignee_teacher_id) = any (c.ids)) then
    raise exception 'PURGE_RESOLVE: task_not_held' using errcode = 'no_data_found';
  end if;
  if v_task.state not in ('open', 'awaiting_decision') then
    raise exception 'PURGE_RESOLVE: task_not_pending' using errcode = 'check_violation';
  end if;
  if length(v_note) > 2000 then
    raise exception 'PURGE_RESOLVE: note_too_long' using errcode = 'check_violation';
  end if;
  perform set_config('chat.task_actor', c.actor::text, true);
  perform set_config('chat.task_note', v_note, true);

  if p_action = 'close' then
    if v_note = '' then raise exception 'PURGE_RESOLVE: note_required' using errcode = 'check_violation'; end if;
    update chat.work_task set state = 'removed' where id = v_task.id;
  elsif p_action = 'reassign' then
    if p_to_kind not in ('staff', 'teacher') or p_to_id is null or p_to_id = any (c.ids)
       or chat.task_principal_kind(p_to_id, c.org) is distinct from p_to_kind then
      raise exception 'PURGE_RESOLVE: target_not_live' using errcode = 'check_violation';
    end if;
    -- A task that follows its source (a lesson's teacher, a case's owner) is handed on by this act too: it is the owner's
    -- decision, taken because the person is going away. The source's own sweep may move it again to its new owner.
    perform set_config('chat.task_system', 'on', true);
    update chat.work_task
       set assignee_staff_id = case when p_to_kind = 'staff' then p_to_id end,
           assignee_teacher_id = case when p_to_kind = 'teacher' then p_to_id end,
           state = 'open'
     where id = v_task.id;
    perform set_config('chat.task_system', '', true);
  else
    raise exception 'PURGE_RESOLVE: bad_action' using errcode = 'check_violation';
  end if;
  perform set_config('chat.task_actor', '', true);
  perform set_config('chat.task_note', '', true);

  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (c.actor, 'account.purge_task_resolved', 'work_task', v_task.id,
          jsonb_build_object('account', p_account, 'assignee', coalesce(v_task.assignee_staff_id, v_task.assignee_teacher_id), 'state', v_task.state),
          jsonb_build_object('action', p_action, 'toKind', p_to_kind, 'toId', p_to_id),
          coalesce(nullif(v_note, ''), 'handed on before deleting the account'));
  return jsonb_build_object('ok', true, 'taskId', v_task.id, 'action', p_action);
end;
$$;

-- A live trial chat of this teacher: moved to another teacher ('move'), or closed with a note ('close').
create or replace function chat.account_purge_resolve_trial(
  p_account uuid, p_actor uuid, p_conversation uuid, p_action text, p_to_teacher uuid, p_note text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  c      record;
  v_conv chat.conversation%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
  v_name text;
begin
  select * into c from chat._purge_resolve_context(p_account, p_actor);
  select * into v_conv from chat.conversation
   where id = p_conversation and organization_id = c.org and type = 'trial_group' for update;
  if v_conv.id is null or v_conv.trial_teacher_id is null or not (v_conv.trial_teacher_id = any (c.ids)) then
    raise exception 'PURGE_RESOLVE: trial_not_held' using errcode = 'no_data_found';
  end if;
  if v_conv.archived_at is not null then
    raise exception 'PURGE_RESOLVE: trial_not_live' using errcode = 'check_violation';
  end if;
  if length(v_note) > 2000 then
    raise exception 'PURGE_RESOLVE: note_too_long' using errcode = 'check_violation';
  end if;

  if p_action = 'close' then
    if v_note = '' then raise exception 'PURGE_RESOLVE: note_required' using errcode = 'check_violation'; end if;
    update chat.conversation set archived_at = now() where id = v_conv.id;
  elsif p_action = 'move' then
    select t.name into v_name from chat.teacher t
     where t.id = p_to_teacher and t.organization_id = c.org and t.is_active and t.left_at is null;
    if v_name is null or p_to_teacher = any (c.ids) then
      raise exception 'PURGE_RESOLVE: target_not_live' using errcode = 'check_violation';
    end if;
    perform pg_advisory_xact_lock(hashtext('trial_group:' || p_to_teacher::text));
    if exists (select 1 from chat.conversation x
                where x.type = 'trial_group' and x.trial_teacher_id = p_to_teacher and x.archived_at is null) then
      raise exception 'PURGE_RESOLVE: target_has_trial_chat' using errcode = 'check_violation';
    end if;
    perform set_config('chat.trial_group_move', 'on', true);
    update chat.conversation set trial_teacher_id = p_to_teacher, title = v_name where id = v_conv.id;
    perform set_config('chat.trial_group_move', '', true);
    -- The old teacher's seat ends; the new teacher is seated (the staff of the chat stay as they are).
    update chat.conversation_member set left_at = now()
     where conversation_id = v_conv.id and actor_id = v_conv.trial_teacher_id and left_at is null;
    insert into chat.conversation_member (conversation_id, actor_kind, actor_id, member_role, added_by)
    values (v_conv.id, 'teacher', p_to_teacher, 'teacher', c.actor)
    on conflict do nothing;
  else
    raise exception 'PURGE_RESOLVE: bad_action' using errcode = 'check_violation';
  end if;

  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (c.actor, 'account.purge_trial_resolved', 'conversation', v_conv.id,
          jsonb_build_object('account', p_account, 'trialTeacherId', v_conv.trial_teacher_id),
          jsonb_build_object('action', p_action, 'toTeacherId', p_to_teacher),
          coalesce(nullif(v_note, ''), 'moved before deleting the account'));
  return jsonb_build_object('ok', true, 'conversationId', v_conv.id, 'action', p_action);
end;
$$;

revoke all on function chat.account_purge_resolve_task(uuid, uuid, uuid, text, text, uuid, text) from public, anon, authenticated, chat_app;
revoke all on function chat.account_purge_resolve_trial(uuid, uuid, uuid, text, uuid, text) from public, anon, authenticated, chat_app;
grant execute on function chat.account_purge_resolve_task(uuid, uuid, uuid, text, text, uuid, text) to service_role;
grant execute on function chat.account_purge_resolve_trial(uuid, uuid, uuid, text, uuid, text) to service_role;
comment on function chat.account_purge_resolve_task(uuid, uuid, uuid, text, text, uuid, text) is
  'PD-73 amendment 3. Hands a pending task of an account about to be deleted to a live person, or closes it with a note. Server-side only.';
comment on function chat.account_purge_resolve_trial(uuid, uuid, uuid, text, uuid, text) is
  'PD-73 amendment 3. Moves a live trial chat of a teacher about to be deleted to another teacher, or closes it with a note. Server-side only.';
