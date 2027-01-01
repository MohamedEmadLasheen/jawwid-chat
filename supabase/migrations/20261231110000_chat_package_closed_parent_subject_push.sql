-- PD-97: the parent's push when a package ends names the subject, for a student who has several subjects.
-- Two new push templates (a student with one subject keeps 'package_closed_parent', unchanged). The wording is the same as the
-- parent's in-chat notice (apps/api/src/platform/package-lock-notice.ts, packageEndedParentNotice). Idempotent; no data is changed.
insert into chat.notification_template (key, locale, version, title, body)
select v.key, v.locale, 1, v.title, v.body
  from (values
    ('package_closed_parent_subject', 'ar', 'Jawwid', 'انتهت باقة {subject}. تواصل مع المشرفة للتجديد أو لتفعيل حصص مرة أخرى.'),
    ('package_closed_parent_subject', 'en', 'Jawwid', 'Your {subject} package has ended. Contact the supervisor to renew or to activate more lessons.')
  ) as v(key, locale, title, body)
 where not exists (select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale);

do $assert$
begin
  if (select count(*) from chat.notification_template where key = 'package_closed_parent_subject') < 2 then
    raise exception 'package_closed_parent_subject templates were not seeded';
  end if;
end
$assert$;
