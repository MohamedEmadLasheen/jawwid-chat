-- PD-96 (2026-12-29): an optional English text for what a public applicant reads. Additive and nullable: empty = show the Arabic.
alter table chat.teacher_application_question add column if not exists label_en text check (label_en is null or length(label_en) <= 300);
alter table chat.teacher_application_question add column if not exists help_en text;
alter table chat.hiring_job add column if not exists title_en text check (title_en is null or length(title_en) <= 120);
alter table chat.hiring_department add column if not exists label_en text;
