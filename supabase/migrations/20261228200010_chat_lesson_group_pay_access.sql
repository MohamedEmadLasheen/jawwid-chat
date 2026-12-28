-- PD-93 (group lessons, teacher pay): the application's role reaches chat.lesson_group_pay.
-- Written and read only by the teacher-file finance gate (Teachers department manager and super admin; checked in the API,
-- key teacher_files.finance) and by the payroll engine. Append-only: no update, no delete. Scoped to the organization.
drop policy if exists lesson_group_pay_organization_isolation on chat.lesson_group_pay;
create policy lesson_group_pay_organization_isolation on chat.lesson_group_pay as restrictive for all
  using (organization_id = chat.current_organization_id()) with check (organization_id = chat.current_organization_id());
drop policy if exists lesson_group_pay_finance on chat.lesson_group_pay;
create policy lesson_group_pay_finance on chat.lesson_group_pay for all to authenticated
  using (organization_id = chat.current_organization_id()) with check (organization_id = chat.current_organization_id());
grant select, insert on chat.lesson_group_pay to chat_app;
