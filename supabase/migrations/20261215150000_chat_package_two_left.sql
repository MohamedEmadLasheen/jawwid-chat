-- PD-72: one renewal reminder to the parent when a child's package has exactly 2 lessons left, once per package.
--   * chat.package_event: kind 'two_left' (new), lessons_left (new; 2 for the live trigger, 1 or 0 for the one-off catch-up below),
--     and a unique index so a package gets one such notice whatever happens to the balance afterwards. A renewal is a new
--     standing package (a new subscription), so it fires again at its own 2 lessons left.
--   * chat.refresh_package_events writes the event when the balance is 2 (it runs after every lesson outcome, as for 'last_lesson').
--   * Templates (ar, en): the owner's text for the Center and for the lock screen of someone who turned names on; a generic push
--     text that names no child; and the same three for a package already at 1 or 0 lessons (catch-up only: "2 lessons left" would be false).
--   * Rules: the date-step renewal rules (14, 7, 1 days, on the day) are switched off (nothing ever emitted them). The new
--     notice goes out through the pipeline by event type (like the occasion greetings), quiet hours respected.
--   * Catch-up: every package that is ALREADY at 2 or fewer lessons gets one notice, delivered by the worker after this deploy
--     (quiet hours defer it, never drop it). Owner decision 2026-12-15.
-- Forward-only. Rollback: db/rollback/20261215150000_chat_package_two_left.down.sql.
do $pre$
begin
  if to_regclass('chat.package_event') is null or to_regclass('chat.notification_template') is null or to_regclass('chat.notification_rule') is null then
    raise exception 'two-left precondition failed: package_event, notification_template or notification_rule missing';
  end if;
end
$pre$;

alter table chat.package_event add column if not exists lessons_left integer;
alter table chat.package_event drop constraint if exists package_event_kind_check;
alter table chat.package_event add constraint package_event_kind_check check (kind in ('closed', 'reopened', 'last_lesson', 'two_left'));
create unique index if not exists package_event_two_left_once on chat.package_event (learner_id, subscription_id) where kind = 'two_left';

create or replace function chat.refresh_package_events(p_learner uuid)
returns void
language plpgsql
volatile
security definer
set search_path = chat, pg_temp
as $$
declare
  v_learner  chat.learner%rowtype;
  v_key      uuid;
  v_included integer;
  v_left     integer;
  v_closed   boolean;
  v_last     text;
  v_renew    date;
begin
  select * into v_learner from chat.learner where id = p_learner;
  if v_learner.id is null then
    return;
  end if;
  select s.id into v_key from chat.learner_subscription s
   where s.learner_id = p_learner and s.voided_at is null
   order by s.created_at desc, s.id desc limit 1;
  if v_key is null then
    return;
  end if;
  select a.balance into v_left from chat.compute_learner_access(p_learner) a;
  select sum(s.lessons_included)::integer into v_included from chat.learner_subscription s
   where s.learner_id = p_learner and s.voided_at is null;
  v_closed := chat.learner_package_closed(p_learner);

  select e.kind into v_last from chat.package_event e
   where e.learner_id = p_learner and e.kind in ('closed', 'reopened')
   order by e.at desc, e.id desc limit 1;
  if v_closed and v_last is distinct from 'closed' then
    insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included)
    values (v_learner.organization_id, p_learner, v_learner.family_id, v_key, 'closed', v_included);
  elsif not v_closed and v_last = 'closed' then
    insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included)
    values (v_learner.organization_id, p_learner, v_learner.family_id, v_key, 'reopened', v_included);
  end if;

  if v_left = 1 then
    select coalesce(
             (select (l.starts_at at time zone chat.pd030_zone())::date from chat.lesson l
               where l.learner_id = p_learner and l.kind in ('regular', 'makeup') and l.outcome is null
                 and l.starts_at > now()
               order by l.starts_at limit 1),
             (select (s.starts_on + make_interval(months => coalesce(s.plan_months, 1)))::date - 1
                from chat.learner_subscription s where s.id = v_key))
      into v_renew;
    insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included, renew_by)
    values (v_learner.organization_id, p_learner, v_learner.family_id, v_key, 'last_lesson', v_included, v_renew)
    on conflict do nothing;
  end if;

  -- PD-72 renewal reminder: exactly two lessons left -> one notice per package (the unique index makes "once" a database fact).
  -- A package that STARTS at 2 lessons (included <= 2) never came down to it: no reminder at creation.
  if v_left = 2 and v_included > 2 then
    insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included, lessons_left)
    values (v_learner.organization_id, p_learner, v_learner.family_id, v_key, 'two_left', v_included, 2)
    on conflict do nothing;
  end if;
end;
$$;

insert into chat.notification_template (key, locale, version, title, body)
select v.key, v.locale, 1, v.title, v.body
  from (values
    ('inbox.renewal_two_left', 'ar', 'جَوِّد', 'باقي حصتين في باقة {child} مع جَوِّد. تواصل مع المشرفة لتجديد الباقة.'),
    ('inbox.renewal_two_left', 'en', 'Jawwid', '{child} has 2 lessons left in their Jawwid package. Contact the supervisor to renew.'),
    ('renewal_two_left_named', 'ar', 'جَوِّد', 'باقي حصتين في باقة {child} مع جَوِّد. تواصل مع المشرفة لتجديد الباقة.'),
    ('renewal_two_left_named', 'en', 'Jawwid', '{child} has 2 lessons left in their Jawwid package. Contact the supervisor to renew.'),
    ('renewal_two_left', 'ar', 'جَوِّد', 'باقي حصتين في إحدى باقات أبنائك مع جَوِّد. تواصل مع المشرفة لتجديد الباقة.'),
    ('renewal_two_left', 'en', 'Jawwid', '2 lessons are left in one of your children''s Jawwid packages. Contact the supervisor to renew.'),
    ('inbox.renewal_low', 'ar', 'جَوِّد', 'باقة {child} مع جَوِّد شارفت على الانتهاء. تواصل مع المشرفة لتجديد الباقة.'),
    ('inbox.renewal_low', 'en', 'Jawwid', '{child}''s Jawwid package is almost used up. Contact the supervisor to renew.'),
    ('renewal_low_named', 'ar', 'جَوِّد', 'باقة {child} مع جَوِّد شارفت على الانتهاء. تواصل مع المشرفة لتجديد الباقة.'),
    ('renewal_low_named', 'en', 'Jawwid', '{child}''s Jawwid package is almost used up. Contact the supervisor to renew.'),
    ('renewal_low', 'ar', 'جَوِّد', 'إحدى باقات أبنائك مع جَوِّد شارفت على الانتهاء. تواصل مع المشرفة لتجديد الباقة.'),
    ('renewal_low', 'en', 'Jawwid', 'One of your children''s Jawwid packages is almost used up. Contact the supervisor to renew.')
  ) as v(key, locale, title, body)
 where not exists (select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale);

update chat.notification_rule set enabled = false, updated_at = now() where key in ('renewal_d14', 'renewal_d7', 'renewal_d1', 'renewal_d0');

-- Catch-up (owner: send once to every package already at 2 or fewer lessons). The newest standing package of each child with a
-- standing package and an active parent; the worker delivers the rows and marks them applied.
insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included, lessons_left)
select l.organization_id, l.id, l.family_id,
       (select s.id from chat.learner_subscription s where s.learner_id = l.id and s.voided_at is null order by s.created_at desc, s.id desc limit 1),
       'two_left',
       (select sum(s.lessons_included)::integer from chat.learner_subscription s where s.learner_id = l.id and s.voided_at is null),
       a.balance
  from chat.learner l
  cross join lateral chat.compute_learner_access(l.id) a
 where exists (select 1 from chat.learner_subscription s where s.learner_id = l.id and s.voided_at is null)
   and a.balance is not null and a.balance <= 2
   and exists (select 1 from chat.contact c where c.family_id = l.family_id and c.is_active)
on conflict do nothing;

do $assert$
begin
  if (select count(*) from chat.notification_template where key in ('inbox.renewal_two_left','renewal_two_left_named','renewal_two_left','inbox.renewal_low','renewal_low_named','renewal_low')) < 12 then
    raise exception 'renewal templates were not seeded';
  end if;
  if exists (select 1 from chat.notification_template where key like '%renewal_%' and (title like '%جويد%' or body like '%جويد%')) then
    raise exception 'a renewal template misspells the academy name';
  end if;
  if exists (select 1 from chat.notification_rule where key in ('renewal_d14','renewal_d7','renewal_d1','renewal_d0') and enabled) then
    raise exception 'the date-step renewal rules must be off';
  end if;
end
$assert$;
