# Announcements (Notifications center, phase 1): API contract

Base: Admin Web API, same auth as `/stories`. Super admin only in phase 1 (403 otherwise, `ANNOUNCEMENT_FORBIDDEN`).
All bodies JSON. The client never sends an actor id.

## Audience object (`audience`)
```
{ who: 'families' | 'teachers' | 'everyone',
  planMonths: (1|3|6|12)[], children: (1|2|3|4)[], countries: string[] /* ISO alpha-2 */ }
```
Exactly the Stories `StorySegmentFilter` (validated by `parseSegmentFilter`; plan/children/country narrow `families` only).
`families` = active family contacts with `can_message`; `teachers` = active, not left; `everyone` = both. Staff are not targets in phase 1.

## GET /announcements/audience/facts
Same shape as `GET /stories/audience/facts` (countries, plans, child counts available) so the builder can offer real values.

## POST /announcements/audience/estimate
Body: `{ audience }` -> 200
```
{ matched: number,            // people the filter selects
  reachable: number,          // of matched: have >= 1 active device token
  optedIn: number,            // of reachable: announcement push not switched off
  willReceive: number,        // reachable AND optedIn (what a send reaches by push)
  inboxOnly: number,          // matched - willReceive: they still get the in-app entry
  excluded: { noDevice: number, optedOut: number, unknownCountry?: number, unknownPlan?: number },
  families: number }
```
Counts only, no names or ids. Invalid audience -> 400 `ANNOUNCEMENT_AUDIENCE_INVALID`.

## POST /announcements/test
Body: `{ message }` -> 200 `{ sent: true, deliveries: number }`. Sends ONLY to the caller (the super admin's own account), in the
caller's locale, category announcement, dedupe key per (campaign-less) test id. Audited. Never touches the audience.

## POST /announcements
Body: `{ audience, message, idempotencyKey }` -> 201 `Campaign`. Creates the campaign, resolves the audience at this moment,
emits one announcement notification item (+ push where reachable and not opted out, quiet hours respected) per recipient.
A repeated `idempotencyKey` returns the same campaign, never sends twice. Empty audience -> 400 `ANNOUNCEMENT_AUDIENCE_EMPTY`.
Audited (`announcement.sent`).

## GET /announcements  and  GET /announcements/:id
`Campaign[]` newest first (paged: `?limit=&cursor=`), or one. 

## Message object (`message`)
```
{ title: { ar?: string, en?: string },   // up to 80 chars each
  body:  { ar?: string, en?: string },   // up to 300 chars each
  // Arabic only, English only, or both. A language is written whole (title AND body) or left out; at least one is written.
  // One language: everyone gets it. Both: each person gets their app language (Arabic when unknown).
  link?: { kind: 'none' | 'open_payments' | 'view_lesson' | 'open_stories' | 'open_calls' } }  // typed screen kind, NEVER a URL
```
A stored campaign returns both keys, with '' for a language left out. Test send follows the same rule. `link.kind` maps to an existing
`ActionKind`; `none` is a plain announcement. Unknown kind -> 400 `ANNOUNCEMENT_MESSAGE_INVALID`.

## Campaign
```
{ id, createdAt, createdBy: { id, name }, audience, message, linkKind,
  status: 'sending' | 'sent',
  counts: { targeted, pushScheduled, pushSent, pushDelivered /* provider accepted */, pushFailed, inboxCreated, read } }
```
`pushSent/pushDelivered/pushFailed` are derived from `chat.notification` delivery rows linked to the campaign's items.
"Delivered" means the push provider accepted it; opened/tapped are phase 6.
