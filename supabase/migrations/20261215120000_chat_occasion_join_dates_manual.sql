-- PD-74 amendment (owner, 2026-12-15): the join date to Jawwid is entered by a person (the child's supervisor on the student page,
-- an administrator in Occasions), never derived. Anniversary greetings use only that date; an empty date means no anniversary
-- greeting, not the account's creation day.
--   * The join days 20261215100000 copied from created_at were not real join dates: they are cleared.
--   * A teacher's join day recorded in the Teacher File (chat.teacher_file.joined_on) IS a typed date: it stays, marked 'admin'.
-- Idempotent. Forward-only; the cleared created_at copies are not restored by the rollback (they were never join dates).
do $pre$
begin
  if to_regclass('chat.person_occasion') is null then
    raise exception 'join dates precondition failed: chat.person_occasion missing (20261215100000)';
  end if;
end
$pre$;

update chat.person_occasion o
   set joined_on = tf.joined_on, joined_source = 'admin', updated_at = now()
  from chat.teacher_file tf
 where tf.teacher_id = o.teacher_id and tf.joined_on is not null and o.joined_source = 'backfill';

update chat.person_occasion
   set joined_on = null, updated_at = now()
 where joined_source = 'backfill' and joined_on is not null;

do $assert$
begin
  if exists (select 1 from chat.person_occasion where joined_source = 'backfill' and joined_on is not null) then
    raise exception 'a backfilled join day was left behind';
  end if;
end
$assert$;
