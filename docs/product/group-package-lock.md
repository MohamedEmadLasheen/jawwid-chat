# Group lock when the package ends (owner, 2026-12-20)

**Why the earlier lock never fired.** PD-63 stage 4 computed "closed" from the balance on every read, and applied it only with
`SUBSCRIPTION_LOCK_ENFORCED` on. Production runs with it **off** (`deploy-production.yml`, PD-30), so a finished package changed
nothing there. It also never touched the teacher, and had no way to grant extra lessons.

**Now.**
- The lock is a stored fact (`chat.package_lock`). It is set by the report of the last counted lesson (attended, or an absence that
  costs a lesson), cleared by a renewal, or by exceptional lessons, and set again after the last extra lesson's report.
  A lesson that does not count (an apology with a make-up owed) does not use the package up.
- Independent of the payment lock: on unless `PACKAGE_LOCK_ENFORCED=false` (kill switch).
- Parent: no history, previews, search hits, media or live messages in the group; cannot write; sees only the server notice; one push
  (`package_closed_parent`). Teacher: group locked, cannot write; push `{student} متوقف لحين التجديد`
  (`package_stopped_teacher`); the student's coming lessons carry `packageStopped` and their reminders are cancelled (and made again on reopen).
  The materializer is held.
- Exceptional lessons: `POST /learners/:id/extra-lessons {lessons, reason}`; the child's supervisor, her standing backup, the
  department manager and the super admin (`chat.can_grant_extra_lessons`, checked again inside `chat.grant_extra_lessons`).
  They count in the balance, so booking works without payment.
- Groups already finished before this ships: `npm run package-lock:backfill` (dry run; `--apply` locks). Only children whose paid
  lessons are all reported and have no extras running. **Not run on production by this change.**

**Assumptions.** Unused extras are absorbed by a renewal. Staff can still write in a locked group. A teacher's push respects the
"hide names on the lock screen" setting (generic push then). Migration slot 20261224200000 is unconfirmed by the lead.
