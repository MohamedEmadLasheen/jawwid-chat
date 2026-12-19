-- PD-72 phase 5: four automatic notices -- a lesson cancelled by staff (parents + teacher), a teacher on leave (parents of the
-- children with a lesson that day), a student absent (parents), and a trial lesson 30 minutes before (the salesperson who owns it,
-- else the Sales manager). For each: the Center text (inbox.*), the lock-screen text for someone who turned names on (*_named)
-- and the generic lock-screen text (no name, day or time). Arabic and English. The academy's Arabic name is written exactly
-- "جَوِّد". One rule: trial_owner_t30m. It is exempt from quiet hours: a reminder deferred past the trial's start is useless.
-- Forward-only. Rollback: db/rollback/20261215170000_chat_auto_triggers.down.sql.
do $pre$
begin
  if to_regclass('chat.notification_template') is null or to_regclass('chat.notification_rule') is null then
    raise exception 'auto triggers precondition failed: notification_template or notification_rule missing';
  end if;
end
$pre$;

insert into chat.notification_template (key, locale, version, title, body)
select v.key, v.locale, 1, v.title, v.body
  from (values
    ('inbox.lesson_cancelled_parent', 'ar', 'جَوِّد', 'تم إلغاء حصة {child} يوم {day} الساعة {time}. للاستفسار تواصل مع المشرفة.'),
    ('inbox.lesson_cancelled_parent', 'en', 'Jawwid', '{child}''s lesson on {day} at {time} was cancelled. Contact the supervisor for details.'),
    ('lesson_cancelled_parent_named', 'ar', 'جَوِّد', 'تم إلغاء حصة {child} يوم {day} الساعة {time}. للاستفسار تواصل مع المشرفة.'),
    ('lesson_cancelled_parent_named', 'en', 'Jawwid', '{child}''s lesson on {day} at {time} was cancelled. Contact the supervisor for details.'),
    ('lesson_cancelled_parent', 'ar', 'جَوِّد', 'تم إلغاء إحدى حصص أبنائك. للاستفسار تواصل مع المشرفة.'),
    ('lesson_cancelled_parent', 'en', 'Jawwid', 'One of your children''s lessons was cancelled. Contact the supervisor for details.'),
    ('inbox.lesson_cancelled_teacher', 'ar', 'جَوِّد', 'تم إلغاء حصتك مع {child} يوم {day} الساعة {time}.'),
    ('inbox.lesson_cancelled_teacher', 'en', 'Jawwid', 'Your lesson with {child} on {day} at {time} was cancelled.'),
    ('lesson_cancelled_teacher_named', 'ar', 'جَوِّد', 'تم إلغاء حصتك مع {child} يوم {day} الساعة {time}.'),
    ('lesson_cancelled_teacher_named', 'en', 'Jawwid', 'Your lesson with {child} on {day} at {time} was cancelled.'),
    ('lesson_cancelled_teacher', 'ar', 'جَوِّد', 'تم إلغاء إحدى حصصك.'),
    ('lesson_cancelled_teacher', 'en', 'Jawwid', 'One of your lessons was cancelled.'),
    ('inbox.teacher_leave_parent', 'ar', 'جَوِّد', 'معلم {child} في إجازة يوم {date}، والمشرفة هتتواصل معاك لترتيب الحصة.'),
    ('inbox.teacher_leave_parent', 'en', 'Jawwid', '{child}''s teacher is on leave on {date}. The supervisor will contact you to arrange the lesson.'),
    ('teacher_leave_parent_named', 'ar', 'جَوِّد', 'معلم {child} في إجازة يوم {date}، والمشرفة هتتواصل معاك لترتيب الحصة.'),
    ('teacher_leave_parent_named', 'en', 'Jawwid', '{child}''s teacher is on leave on {date}. The supervisor will contact you to arrange the lesson.'),
    ('teacher_leave_parent', 'ar', 'جَوِّد', 'معلم أحد أبنائك في إجازة. المشرفة هتتواصل معاك لترتيب الحصة.'),
    ('teacher_leave_parent', 'en', 'Jawwid', 'One of your children''s teachers is on leave. The supervisor will contact you to arrange the lesson.'),
    ('inbox.lesson_absent_parent', 'ar', 'جَوِّد', '{child} ما حضرش حصة النهارده مع جَوِّد. لو فيه ظرف بلّغ المشرفة.'),
    ('inbox.lesson_absent_parent', 'en', 'Jawwid', '{child} was absent from today''s Jawwid lesson. If there is a reason, please tell the supervisor.'),
    ('lesson_absent_parent_named', 'ar', 'جَوِّد', '{child} ما حضرش حصة النهارده مع جَوِّد. لو فيه ظرف بلّغ المشرفة.'),
    ('lesson_absent_parent_named', 'en', 'Jawwid', '{child} was absent from today''s Jawwid lesson. If there is a reason, please tell the supervisor.'),
    ('lesson_absent_parent', 'ar', 'جَوِّد', 'أحد أبنائك ما حضرش حصة النهارده مع جَوِّد. لو فيه ظرف بلّغ المشرفة.'),
    ('lesson_absent_parent', 'en', 'Jawwid', 'One of your children was absent from today''s Jawwid lesson. If there is a reason, please tell the supervisor.'),
    ('inbox.trial_reminder_owner', 'ar', 'جَوِّد', 'حصة تجربة {child} الساعة {time} بعد 30 دقيقة. تابع مع ولي الأمر.'),
    ('inbox.trial_reminder_owner', 'en', 'Jawwid', '{child}''s trial lesson is at {time}, in 30 minutes. Follow up with the parent.'),
    ('trial_reminder_owner_named', 'ar', 'جَوِّد', 'حصة تجربة {child} الساعة {time} بعد 30 دقيقة. تابع مع ولي الأمر.'),
    ('trial_reminder_owner_named', 'en', 'Jawwid', '{child}''s trial lesson is at {time}, in 30 minutes. Follow up with the parent.'),
    ('trial_reminder_owner', 'ar', 'جَوِّد', 'حصة تجربة بعد 30 دقيقة. تابع مع ولي الأمر.'),
    ('trial_reminder_owner', 'en', 'Jawwid', 'A trial lesson starts in 30 minutes. Follow up with the parent.')
  ) as v(key, locale, title, body)
 where not exists (select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale);

insert into chat.notification_rule (key, event_type, offset_seconds, template_key, recipient_role, channel, priority, respect_quiet_hours, enabled)
values ('trial_owner_t30m', 'trial_scheduled', -1800, 'trial_reminder_owner', 'sales_owner', 'push', 'normal', false, true)
on conflict (key) do nothing;

do $assert$
begin
  if (select count(*) from chat.notification_template where key in ('inbox.lesson_cancelled_parent', 'lesson_cancelled_parent_named', 'lesson_cancelled_parent', 'inbox.lesson_cancelled_teacher', 'lesson_cancelled_teacher_named', 'lesson_cancelled_teacher', 'inbox.teacher_leave_parent', 'teacher_leave_parent_named', 'teacher_leave_parent', 'inbox.lesson_absent_parent', 'lesson_absent_parent_named', 'lesson_absent_parent', 'inbox.trial_reminder_owner', 'trial_reminder_owner_named', 'trial_reminder_owner')) < 30 then
    raise exception 'auto-trigger templates were not seeded';
  end if;
  if exists (select 1 from chat.notification_template where key in ('inbox.lesson_cancelled_parent', 'lesson_cancelled_parent_named', 'lesson_cancelled_parent', 'inbox.lesson_cancelled_teacher', 'lesson_cancelled_teacher_named', 'lesson_cancelled_teacher', 'inbox.teacher_leave_parent', 'teacher_leave_parent_named', 'teacher_leave_parent', 'inbox.lesson_absent_parent', 'lesson_absent_parent_named', 'lesson_absent_parent', 'inbox.trial_reminder_owner', 'trial_reminder_owner_named', 'trial_reminder_owner')
              and (title like '%جويد%' or body like '%جويد%')) then
    raise exception 'an auto-trigger template misspells the academy name';
  end if;
  if not exists (select 1 from chat.notification_rule where key = 'trial_owner_t30m' and enabled) then
    raise exception 'trial_owner_t30m rule missing';
  end if;
end
$assert$;
