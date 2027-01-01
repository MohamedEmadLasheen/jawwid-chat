---
pd: PD-93
kind: amendment
subject: Flexible student count for the teachers' tiers: per-subject counts, a lasting button per subject, hand add/remove by the Teachers department, days stop at a closed package
branch: feat/payroll-flexible-count
pr: 903
state: IN PROGRESS
---
Owner request, 2026-12-31. Design and decisions agreed in the owner's channel (decision 1: a counted subject's hours are paid at the tier rate; decision 2: a student with 15+ days who stops late stays counted that month with a notice and leaves the next month by himself; decision 3: the subject button lasts every month until changed, a hand add/remove is for one month). Foundation (تأسيس) and Noorani rule alone no longer count by themselves.

## What it does (as built)

- **Per subject.** A teacher's count shows how many students they have in each subject, the counted total and the tier it gives. A student with two subjects with the same teacher is one student; the days of their counted subjects are joined.
- **The subject button.** Quran and Arabic foundation count by themselves (course categories `quran` and `arabic_foundation`, exactly as before this amendment: nothing that counts today stops counting). Arabic (`arabic_other`), and any course with category `other` or none (for example تأسيس لغة عربية or قاعدة نورانية taken alone, if staff gave them `other`) are OFF until a person switches them on for that teacher (`chat.payroll_teacher_course`; lasts every month until switched off; written to `chat.payroll_event`). The total and tier show before saving (`GET /payroll-engine/student-count?courses=`); `PUT /payroll-engine/student-count/subject` saves.
- **Hours follow the lesson's own subject** (an added subject's lesson is its own course, not the student's main one). A student added by hand has all their hours with that teacher paid at the tier rate for the month. Non-Arab students stay out as before.
- **By hand.** Add or remove one student for one month, with a written reason (as before), now also for the Teachers department's members who enter the teachers' pay. The 15-day number and the tier prices stay with the owner and the Teachers manager.
- **Automatic.** Days stop on the day a student is paused or stopped, and on the day the subject's package closed (ended, not renewed: its group locked), and start again on renewal. Read from `chat.package_event` (`closed` ... next `reopened`, per student and per subject; an append-only history with its own time). With the configured number of days (15) before that, the student stays counted that month and is out the next month by himself.
- **Notices** beside the name: paused since, package ended and not renewed / group locked since (with the subject), and the last held lesson.

## Known limits

- Package closed dates before 2026-12-24 were recorded when the lock was stored (a backfill), not the day the package really ended. This does not matter for the tiers (they start with 2027-01).
- **Families who pay outside Chat (Core).** Chat's balance cannot see a Core renewal, so a package can look ended while the student continues. A closed package is treated as *unsure* (days NOT dropped, notice only, "check") when the family has a live subscription Core told us about (`chat.subscription` with a `core_subscription_id`, status trialing/active/past_due/grace/unknown) or a matched Stripe subscription charge (`billing_reason` `subscription_*`, not fully refunded) from 45 days before the close on. A closed package of a family with no such sign, or whose Core subscription is cancelled/expired/paused, is a known stop: its days stop. Where Core's subscription feed was never ingested (the handler is not built), a cancelled Core subscriber also stays "notice only" until staff remove him by hand: one kind of case ends in "notice only" (a closed package of a family with outside-billing evidence).
- Which category each course has is set by staff in Admin (no migration assigns it), so the list for قرآن وتأسيس / قرآن وقاعدة نورانية / قرآن ولغة عربية / تأسيس لغة عربية / قاعدة نورانية cannot be read from the code; tests cover each category.
- "Package ended and not renewed" and "group locked" are one event in the data (the lock), so they are one notice.
