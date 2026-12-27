# 1.0.5 PR 1 device evidence

Real app, Arabic, phone size, local stack seeded with the repo's own `org-chat-seed`.
iPhone 17 Pro simulator (iOS 26.5) and Android emulator (Pixel, API 35).

| Account | Tabs |
|---|---|
| owner (super admin) | Chats, Calls, Schedule, Management, Payments, Settings |
| sales.manager | Chats, Calls, Schedule, Management, Payments, Settings |
| ops.manager, teachers.manager, sup.noura (primary), backup.amira (backup) | Chats, Calls, Schedule, Management, Settings |
| parent, teacher | unchanged (4 tabs, no Management) |

`*-schedule.png` is the real Admin Web schedule inside the app: true teachers x hours grid.
The web login screen shown first inside the page is the web's own sign-in (second sign-in).
`web-embedded-teachers.manager-schedule.png` is the same page in a phone-size browser with `?embedded=1`
(the teachers.manager in-app run hit a test-harness timing problem, so the web page was checked directly).
The "reconnecting" banner is only because the local stack has no realtime URL.
