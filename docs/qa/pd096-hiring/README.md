# PD-96 staff hiring: QA record

Run locally against synthetic data only (no real people, nothing sent).

## What ran and passed
- API integration `pd096-staff-hiring.spec.ts` (21 tests: jobs page, applying, permissions 403s, whole circle, rejection, teacher circle) and `pd092-teacher-applications.spec.ts` (19, teacher circle regression).
- API unit (legal coverage, seeds, privacy), admin-web vitest (HiringApply 11, Hiring 8, teacher-apply/applicants), both `tsc --noEmit` clean, guards, migration apply, rollback, re-apply on Postgres 17.
- Real browser (Chromium, Pixel 7 profile, fake microphone): jobs list, closed job message, full form, REQUIRED voice blocks Next, voice recorded in the browser and uploaded, submit, tracking page shows all 7 stages. No console errors.
- Staff (Chromium, iPhone 14 profile and embedded `?embedded=1` desktop): owner opens the hiring tab, list, applicant page with voice, move button. No 5xx.
- Screenshots in `shots/`.

## Not tried
- Real iPhone Safari and real Android Chrome devices (WebKit in this Mac's Playwright would not launch). Voice recording on mobile Safari is NOT verified; the recorder prefers audio/mp4 and has an upload fallback.
- Real emails and WhatsApp (nothing sent by design).

## Known deviations
- Staff hiring UI is Arabic only; move dialog has a message override box but no live preview.
- Hiring tab sits in the Teachers area; managers of departments that cannot open that area are handled by the owner for now.
- Public URLs are `/apply/jobs` and `/apply/jobs/:slug`.

## Owner decisions
- Open or close jobs from the hiring settings (defaults: 3 supervision jobs open, rest closed). Nothing is opened by the migration beyond those defaults.
