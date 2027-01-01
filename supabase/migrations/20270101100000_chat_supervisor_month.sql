-- PD-103: the supervisor month ("حصيلة المشرفات"). A payment keeps the supervisor who is credited with it, written when the payment is
-- recorded, so a later move of the student never changes an old month.
--
--   * chat.payment.credited_supervisor_id / credit_basis: set by the insert trigger, for every way a payment is recorded (they all end in
--     PaymentLedger.record, one insert).  basis: 'trial' (a new student: the person who recorded the trial as "subscribed"),
--     'supervision' (the student's supervisor at that moment; a group payment: the group's supervisor), 'audit' (worked out later from the
--     audit log of supervisor changes). Null = nobody can be named with certainty: the page lists it under "needs a decision".
--   * chat.payment_credit_backfill(from): fills payments recorded before this shipped, from 2027-01-01 on, only where it is certain.
-- Nothing here touches payroll, commission, lessons or the lock. The payment row stays append-only for everything but these two columns.

alter table chat.payment
  add column if not exists credited_supervisor_id uuid references chat.staff (id),
  add column if not exists credit_basis text check (credit_basis in ('trial', 'supervision', 'audit')),
  add constraint payment_credit_both check ((credited_supervisor_id is null) = (credit_basis is null));

create index if not exists payment_org_paid_on_idx on chat.payment (organization_id, paid_on);
create index if not exists payment_credited_idx on chat.payment (credited_supervisor_id, paid_on) where credited_supervisor_id is not null;

-- The person who did a trial: whoever made its result "subscribed". That is recorded_by when "subscribed" was recorded at first, or the
-- person whose correction turned it into "subscribed" (recorded_by is never changed by a correction). A later correction that leaves it
-- "subscribed" does not move the credit; a flip to another result and back credits whoever flipped it back.
create or replace function chat.trial_supervisor(p_lesson uuid) returns uuid
language sql stable
set search_path = chat, pg_temp
as $$
  select coalesce(
           (select r.corrected_by from chat.trial_outcome_revision r
             where r.lesson_id = o.lesson_id and r.result = 'subscribed' and r.previous_result <> 'subscribed'
             order by r.corrected_at desc, r.id desc limit 1),
           o.recorded_by)
    from chat.trial_outcome o where o.lesson_id = p_lesson and o.result = 'subscribed'
$$;

-- The student's supervisor at an instant: the current one when it was assigned by then; otherwise the one the audit log of supervisor
-- changes says was in charge. Null when neither can say.
create or replace function chat.learner_supervisor_at(p_learner uuid, p_at timestamptz)
returns table (supervisor_id uuid, basis text)
language plpgsql stable
set search_path = chat, pg_temp
as $$
declare
  v_cur uuid; v_since timestamptz; v_x text;
begin
  select ls.supervisor_id, ls.assigned_at into v_cur, v_since from chat.learner_supervision ls where ls.learner_id = p_learner;
  if v_cur is null then return; end if;
  if v_since <= p_at then
    return query select v_cur, 'supervision'::text;
    return;
  end if;
  select a.after ->> 'supervisorId' into v_x
    from chat.audit_log a
   where a.entity = 'learner' and a.entity_id = p_learner
     and a.action in ('learner.supervisor_assigned', 'learner.supervisor_reassigned') and a.at <= p_at
   order by a.at desc, a.id desc limit 1;
  if v_x ~ '^[0-9a-fA-F-]{36}$' then
    return query select v_x::uuid, 'audit'::text;
  end if;
end
$$;

-- Who is credited with a payment. p_at: the instant the payment is judged at (now() when it is recorded).
create or replace function chat.payment_credit_supervisor(
  p_family uuid, p_learner uuid, p_trial uuid, p_request uuid, p_instalment uuid, p_exclude uuid, p_at timestamptz)
returns table (supervisor_id uuid, basis text)
language plpgsql stable
set search_path = chat, pg_temp
as $$
declare
  v_learner uuid := p_learner;
  v_rq chat.payment_request%rowtype;
  v_plan uuid; v_sup uuid; v_basis text; v_trial uuid;
begin
  if p_request is not null then select * into v_rq from chat.payment_request where id = p_request; end if;
  if v_learner is null then v_learner := v_rq.learner_id; end if;
  if v_learner is null and p_instalment is not null then
    select i.learner_id into v_learner from chat.family_instalment i where i.id = p_instalment;
  end if;
  if v_learner is null and p_family is not null then
    select l.id into v_learner from chat.learner l where l.family_id = p_family
      and (select count(*) from chat.learner x where x.family_id = p_family) = 1;
  end if;

  -- A place in a lesson group: the group's one supervisor.
  if v_rq.lesson_group_member_id is not null then
    select g.supervisor_id into v_sup
      from chat.lesson_group_member m join chat.lesson_group g on g.id = m.group_id where m.id = v_rq.lesson_group_member_id;
    if v_sup is not null then return query select v_sup, 'supervision'::text; end if;
    return;
  end if;

  -- The next instalments of a plan follow the plan's first payment: one package, one supervisor.
  if p_instalment is not null then
    select i.plan_id into v_plan from chat.family_instalment i where i.id = p_instalment;
    if v_plan is not null then
      select p.credited_supervisor_id, p.credit_basis into v_sup, v_basis
        from chat.payment p join chat.family_instalment i on i.id = p.instalment_id
       where i.plan_id = v_plan and p.id is distinct from p_exclude and p.voided_at is null and p.credited_supervisor_id is not null
       order by p.paid_on, p.recorded_at, p.id limit 1;
      if v_sup is not null then return query select v_sup, v_basis; return; end if;
    end if;
  end if;

  -- A trial's payment before the family exists: the person who did the trial.
  if v_learner is null then
    if p_trial is not null then
      v_sup := chat.trial_supervisor(p_trial);
      if v_sup is not null then return query select v_sup, 'trial'::text; end if;
    end if;
    return;
  end if;

  -- A new student (a trial's student, paying for the first time, the main subject): the person who did the trial.
  if v_rq.subject_id is null
     and not exists (select 1 from chat.payment x
                      where x.voided_at is null and x.id is distinct from p_exclude
                        and (x.learner_id = v_learner or (x.learner_id is null and x.family_id is not null and x.family_id = p_family))) then
    select e.lesson_id into v_trial from chat.student_enrolment e
     where v_learner = any (e.learner_ids) and e.lesson_id is not null order by e.assigned_at, e.id limit 1;
    if v_trial is not null then
      v_sup := chat.trial_supervisor(v_trial);
      if v_sup is not null then return query select v_sup, 'trial'::text; return; end if;
    end if;
  end if;

  -- An added subject may have a supervisor of its own.
  if v_rq.subject_id is not null then
    select s.supervisor_id into v_sup from chat.learner_subject s where s.id = v_rq.subject_id;
    if v_sup is not null then return query select v_sup, 'supervision'::text; return; end if;
  end if;

  return query select * from chat.learner_supervisor_at(v_learner, p_at);
end
$$;

-- One trigger function per table: the money-in department tag and the credited supervisor.
create or replace function chat.payment_set_department() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  r record;
begin
  if new.department is null then
    new.department := chat.money_in_default_department(new.family_id, new.id);
  end if;
  if new.credited_supervisor_id is null then
    select * into r from chat.payment_credit_supervisor(new.family_id, new.learner_id, new.trial_lesson_id, new.request_id, new.instalment_id, new.id, now());
    if r.supervisor_id is not null then
      new.credited_supervisor_id := r.supervisor_id;
      new.credit_basis := r.basis;
    end if;
  end if;
  return new;
end
$$;

-- Payments recorded before this shipped, from p_from on: filled only where the answer is certain. The rest stays null.
create or replace function chat.payment_credit_backfill(p_from date default date '2027-01-01') returns integer
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  r record; c record; n integer := 0;
begin
  for r in
    select p.* from chat.payment p
     where p.paid_on >= p_from and p.credited_supervisor_id is null and p.voided_at is null
     order by p.recorded_at, p.id
  loop
    select * into c from chat.payment_credit_supervisor(r.family_id, r.learner_id, r.trial_lesson_id, r.request_id, r.instalment_id, r.id, r.recorded_at);
    if c.supervisor_id is not null then
      update chat.payment set credited_supervisor_id = c.supervisor_id, credit_basis = c.basis where id = r.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end
$$;

select chat.payment_credit_backfill(date '2027-01-01');
