-- PD-93: group lessons at the database. Everything runs in one transaction that is rolled back.
\set ON_ERROR_STOP on
begin;
set constraints all deferred;
set local chat.syncing_assignment = 'on';

create temp table _t (name text primary key, ok boolean not null, note text);
create or replace function pg_temp.expect_fail(p_name text, p_sql text, p_state text default null) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
    insert into _t values (p_name, false, 'no error');
  exception when others then
    if p_state is not null and sqlstate <> p_state then
      insert into _t values (p_name, false, 'wrong state ' || sqlstate || ': ' || sqlerrm);
    else
      insert into _t values (p_name, true, sqlerrm);
    end if;
  end;
end $$;

do $$
declare
  v_org uuid := chat.default_organization_id();
  v_staff uuid; v_teacher uuid; v_other uuid; v_family uuid; v_l1 uuid; v_l2 uuid; v_l3 uuid;
  v_group uuid; v_slot uuid; v_lesson uuid; v_m1 uuid; v_n int; v_priv uuid; v_out uuid;
begin
  insert into chat.staff (name, role) values ('Sup', 'admin') returning id into v_staff;
  insert into chat.teacher (name) values ('T1') returning id into v_teacher;
  insert into chat.teacher (name) values ('T2') returning id into v_other;
  insert into chat.family (display_name, owner_id) values ('F', v_staff) returning id into v_family;
  insert into chat.learner (family_id, name, teacher_id) values (v_family, 'A', v_teacher) returning id into v_l1;
  insert into chat.learner (family_id, name, teacher_id) values (v_family, 'B', v_other) returning id into v_l2;
  insert into chat.learner (family_id, name, teacher_id) values (v_family, 'C', v_other) returning id into v_l3;

  insert into chat.lesson_group (kind, name, subject, teacher_id, supervisor_id, max_students, price_minor, created_by)
    values ('monthly', 'فقه', 'fiqh', v_teacher, v_staff, 2, 50000, v_staff) returning id into v_group;
  insert into chat.lesson_group_member (group_id, learner_id, price_minor, joined_on, added_by)
    values (v_group, v_l1, 50000, current_date, v_staff) returning id into v_m1;
  insert into chat.lesson_group_member (group_id, learner_id, price_minor, price_kind, joined_on, added_by)
    values (v_group, v_l2, 0, 'grant', current_date, v_staff);
  perform pg_temp.expect_fail('the group is full at its maximum',
    format('insert into chat.lesson_group_member (group_id, learner_id, price_minor, joined_on, added_by) values (%L, %L, 1, current_date, %L)', v_group, v_l3, v_staff), '23514');
  update chat.lesson_group set max_students = null where id = v_group;
  insert into chat.lesson_group_member (group_id, learner_id, price_minor, joined_on, added_by) values (v_group, v_l3, 50000, current_date, v_staff);
  insert into _t values ('max size is editable and has no system limit', true, null);

  -- A group lesson: one row, no single student, the group's teacher.
  insert into chat.lesson (learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by, group_id)
    values (null, v_teacher, 'regular', now() - interval '2 hours', now() - interval '1 hour', 'staff', v_staff, v_group) returning id into v_lesson;
  insert into _t values ('a group lesson is one row with no single student', true, null);
  perform pg_temp.expect_fail('a group lesson taught by another teacher is refused',
    format('insert into chat.lesson (learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by, group_id) values (null, %L, ''regular'', now() + interval ''1 day'', now() + interval ''1 day 1 hour'', ''staff'', %L, %L)', v_other, v_staff, v_group), '23514');
  perform pg_temp.expect_fail('the teacher is not double-booked by a second group lesson at the same time',
    format('insert into chat.lesson (learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by, group_id) select null, teacher_id, ''regular'', starts_at, ends_at, ''staff'', %L, group_id from chat.lesson where id = %L', v_staff, v_lesson));
  perform pg_temp.expect_fail('a one-student lesson with no learner and no group is refused',
    format('insert into chat.lesson (learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by) values (null, %L, ''regular'', now() + interval ''3 day'', now() + interval ''3 day 1 hour'', ''staff'', %L)', v_teacher, v_staff));

  -- A student's absence is a line of the attendance, never the lesson's outcome.
  perform pg_temp.expect_fail('student_no_show cannot be the outcome of a group lesson',
    format('update chat.lesson set outcome = ''student_no_show'', outcome_by_kind = ''staff'', outcome_by = %L where id = %L', v_staff, v_lesson), '23514');
  insert into chat.learner (family_id, name) values (v_family, 'Outsider') returning id into v_out;
  perform pg_temp.expect_fail('attendance of a non-member is refused',
    format('insert into chat.lesson_attendance (lesson_id, learner_id, organization_id, recorded_by) values (%L, %L, %L, %L)', v_lesson, v_out, v_org, v_staff), '23514');
  insert into chat.lesson_attendance (lesson_id, learner_id, organization_id, present, recorded_by) values
    (v_lesson, v_l1, v_org, true, v_staff), (v_lesson, v_l2, v_org, false, v_staff), (v_lesson, v_l3, v_org, true, v_staff);
  insert into _t values ('attendance: present by default, one absent', (select count(*) from chat.lesson_attendance where lesson_id = v_lesson and present) = 2, null);
  insert into _t values ('an absent student''s lesson is counted', (select counted from chat.lesson_attendance where lesson_id = v_lesson and learner_id = v_l2), null);
  perform pg_temp.expect_fail('attendance is never deleted', format('delete from chat.lesson_attendance where lesson_id = %L', v_lesson), '23514');

  -- Held needs ONE report, and a group lesson owes no make-up.
  update chat.lesson set outcome = 'held', outcome_by_kind = 'teacher', outcome_by = v_teacher where id = v_lesson;
  insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, homework) values (v_lesson, v_org, v_teacher, 'x', 'y');
  insert into _t values ('a held group lesson has one report', (select count(*) from chat.lesson_report where lesson_id = v_lesson) = 1, null);
  perform pg_temp.expect_fail('a second report for the same group lesson is refused',
    format('insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, homework) values (%L, %L, %L, ''z'', ''z'')', v_lesson, v_org, v_teacher));
  insert into _t values ('a held group lesson is not a one-student package lesson',
    (select learner_id is null and group_id is not null from chat.lesson where id = v_lesson), null);

  -- A teacher absence: the lesson is for the whole group; no make-up is owed to anyone.
  insert into chat.lesson (learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by, group_id)
    values (null, v_teacher, 'regular', now() + interval '5 days', now() + interval '5 days 1 hour', 'staff', v_staff, v_group) returning id into v_priv;
  update chat.lesson set outcome = 'teacher_apology', outcome_by_kind = 'staff', outcome_by = v_staff where id = v_priv;
  insert into _t values ('a teacher absence on a group lesson owes no make-up', not chat.lesson_owes_makeup(v_priv, array['teacher_apology', 'teacher_no_show']), null);

  -- A substitute teacher only by a recorded substitution.
  insert into chat.lesson (learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by, group_id)
    values (null, v_teacher, 'regular', now() + interval '6 days', now() + interval '6 days 1 hour', 'staff', v_staff, v_group) returning id into v_lesson;
  perform pg_temp.expect_fail('a group lesson moves to another teacher only by a recorded substitution',
    format('update chat.lesson set teacher_id = %L where id = %L', v_other, v_lesson), '23514');
  insert into chat.lesson_substitute (organization_id, lesson_id, original_teacher_id, substitute_teacher_id, set_by) values (v_org, v_lesson, v_teacher, v_other, v_staff);
  update chat.lesson set teacher_id = v_other where id = v_lesson;
  insert into _t values ('a recorded substitution moves the lesson to the substitute', (select teacher_id = v_other from chat.lesson where id = v_lesson), null);

  -- Clashes: a member's private lesson overlapping the group's time is found.
  insert into chat.lesson (learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by)
    values (v_l2, v_other, 'regular', now() + interval '10 days', now() + interval '10 days 30 minutes', 'staff', v_staff);
  select count(*) into v_n from chat.lesson_group_clashes(v_group, now() + interval '10 days', now() + interval '10 days 1 hour');
  insert into _t values ('a student''s private lesson clashes with the group time', v_n = 1, null);
  select count(*) into v_n from chat.lesson_group_clashes(v_group, now() + interval '20 days', now() + interval '20 days 1 hour');
  insert into _t values ('no clash when nobody is busy', v_n = 0, null);

  -- Balance: credits minus counted held lessons (the held lesson above counts for the student).
  insert into chat.lesson_group_credit (organization_id, member_id, lessons_included, price_minor, starts_on, source, created_by)
    values (v_org, v_m1, 8, 50000, current_date, 'staff', v_staff);
  insert into _t values ('lessons left = credited minus counted', chat.lesson_group_lessons_left(v_m1) = 7, chat.lesson_group_lessons_left(v_m1)::text);

  -- Weekly times: one lesson per occurrence; asking twice creates nothing new.
  insert into chat.lesson_group_slot (organization_id, group_id, weekday, start_minute, duration_minutes, timezone, valid_from, created_by)
    values (v_org, v_group, extract(isodow from current_date + 30)::int, 600, 60, 'UTC', current_date, v_staff) returning id into v_slot;
  select chat.materialize_group_lessons((current_date + 30)::timestamptz, (current_date + 31)::timestamptz) into v_n;
  insert into _t values ('the weekly time becomes one lesson for the group', v_n = 1, v_n::text);
  select chat.materialize_group_lessons((current_date + 30)::timestamptz, (current_date + 31)::timestamptz) into v_n;
  insert into _t values ('materializing twice creates nothing new', v_n = 0, v_n::text);

  -- A course has exactly its number of lessons.
  insert into chat.lesson_group (kind, name, subject, teacher_id, supervisor_id, price_minor, starts_on, ends_on, lessons_total, created_by)
    values ('course', 'سيرة', 'seerah', v_other, v_staff, 90000, current_date + 100, current_date + 160, 2, v_staff) returning id into v_group;
  insert into chat.lesson_group_slot (organization_id, group_id, weekday, start_minute, duration_minutes, timezone, valid_from, created_by)
    values (v_org, v_group, extract(isodow from current_date + 100)::int, 900, 60, 'UTC', current_date + 100, v_staff);
  perform chat.materialize_group_lessons((current_date + 100)::timestamptz, (current_date + 160)::timestamptz);
  select count(*) into v_n from chat.lesson where group_id = v_group;
  insert into _t values ('a course of 2 lessons gets exactly 2', v_n = 2, v_n::text);
end $$;

select name, case when ok then 'pass' else 'FAIL' end as result, coalesce(note, '') from _t order by ok, name;
do $$ begin
  if exists (select 1 from _t where not ok) then raise exception 'PD-93 group lesson tests FAILED'; end if;
  raise notice 'ALL PD-93 GROUP LESSON DB TESTS PASSED';
end $$;
rollback;
