# Saved schedule filters ("saved views"), on the server (PD-38)

One list per person, shared by the Admin Web and the management app. Staff only. A view is a name, a view kind and the
filters; never a date (it opens on today). Code: `apps/api/src/schedule-views/`. Migration slot 20270102110000 (forward only,
never applied to production by an agent). Rollback: `db/rollback/20270102110000_chat_schedule_saved_views.down.sql`.

All routes: bearer token, base `/api/v1`, error envelope `{ error: { code, message } }`. Only an active staff caller has views:
a parent, a teacher or an inactive account gets 404 `COMM.SCHEDULE_VIEW_NOT_FOUND`, exactly as for another person's id.

## Limits
- name: 1 to 40 characters after trimming (the web's `maxLength`); at most **50 views per person**.
- `view`: `day` | `week` | `month`.
- `lists` (object, only these keys, each an array of at most 200 strings of 1 to 64 characters): `teacherIds`, `categories`,
  `supervisorIds`, `learnerIds`, `statuses`, `kinds`, `weekdays`, `utilization`. A missing key filters nothing.
- `scalars` (object, only these keys, string values of at most 32 characters): `timeFrom`, `timeTo`, `emptyMinutesGte`, `onlyMatching`.
- `clientKey` (optional string, 1 to 64 characters): the caller's own id for the view; the same key twice is one view.
- An unknown field anywhere is a 400.

## View object
```json
{ "id": "uuid", "name": "Hourly only", "view": "day",
  "lists": { "categories": ["hourly"] }, "scalars": { "timeFrom": "09:00" },
  "clientKey": "v-abc" | null, "createdAt": "ISO", "updatedAt": "ISO" }
```
Order is creation order (oldest first).

## Routes
| Route | Body | Answer |
|---|---|---|
| `GET /me/schedule-views` | | `200 { views: View[], limits: { maxViews: 50, maxNameLength: 40 } }` |
| `POST /me/schedule-views` | `{ name, view, lists?, scalars?, clientKey? }` | `201 { view }` new; `200 { view }` (the existing one, nothing added) if `clientKey` was already saved |
| `PATCH /me/schedule-views/:id` | `{ name }` (only the name) | `200 { view }` |
| `DELETE /me/schedule-views/:id` | | `204` |
| `POST /me/schedule-views/import` | `{ views: [{ clientKey (required), name, view, lists?, scalars? }] }` (at most 50) | `200 { imported: string[], existing: string[], skipped: [{ clientKey, reason: "limit" | "invalid" }], views: View[] }` |

`import` is the move-up of views kept elsewhere (a browser's localStorage). It is idempotent and partial: an entry whose
`clientKey` is already saved, or whose name, kind and filters equal a saved view, is `existing` (nothing added); a bad entry is
`invalid` (can never be stored) and never stops the others; once the person holds 50, the rest are `limit` (the caller keeps them).
A client deletes its own copy only for keys in `imported`, `existing` or `invalid`.

## Refusals
| Code | Status | When |
|---|---|---|
| `COMM.SCHEDULE_VIEW_INVALID` | 400 | malformed body, name length, unknown view kind or filter name, sizes, nothing to rename |
| `COMM.SCHEDULE_VIEW_NOT_FOUND` | 404 | another person's id, an unknown or malformed id, a non-staff or inactive caller |
| `COMM.SCHEDULE_VIEW_LIMIT` | 409 | `POST` when the person already has 50 |

## Who may read
Only the owner. Every statement is keyed on the caller's staff id in the service (the API's owner connection is the only way
to the table: row-level security on, no policy, no grant to any request role). Another person's id is a 404, never a 403.

## Clients
- Admin Web: `apps/admin-web/src/features/schedule/SavedViews.tsx` + `savedViewsSync.ts`. Moves a browser's old list up once
  (key = the old view id), clears it only after the server confirmed, keeps it and shows it while the server is unreachable.
- Flutter data layer: `lib/features/schedule_views/` (`ScheduleViewsRepository`, `HttpScheduleViewsRepository`). No screen yet.
