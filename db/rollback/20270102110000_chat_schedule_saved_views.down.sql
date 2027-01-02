-- Rolls back PD-38 saved schedule filters: the server copy goes; browsers keep nothing of it (their own localStorage copy is cleared only after a confirmed move-up, so rolling back loses the views moved up since).
drop table if exists chat.schedule_saved_view;
drop function if exists chat.guard_schedule_saved_view();
