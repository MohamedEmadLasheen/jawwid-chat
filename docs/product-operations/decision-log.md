# Decision Log

**Owner:** AI #8 · **Date opened:** 2026-09-05

Records decisions that have been **made**. Decisions still open live in
`open-decisions.md`; when one closes, it moves here with its rationale and date.

| # | Date | Decision | Made by | Rationale | Consequences |
|---|---|---|---|---|---|
| DEC-01 | 2026-09-05 | Jawwid Chat is an independent product; Second School is not an authority on any dimension | product owner | stated in every agent's role assignment | `~/Documents/second-school*` and `ss-*` are not precedent |
| DEC-02 | 2026-09-05 | The mobile parent + teacher app is in MVP scope even though it does not appear in the PDF brief | product owner | recorded in project memory and in `docs/qa/authoritative-scope.md` §3 | AI #3's work is in scope; the brief is not the whole product |
| DEC-03 | 2026-09-05 | Teacher↔Parent direct 1:1 messaging **and calling** are forbidden; the official Student Group is the only channel | product owner | BR-1, `authoritative-scope.md` §3 | must be enforced server-side; a UI restriction is not an implementation. **SUPERSEDED IN PART 2026-09-23 by DEC-17 / PD-6:** the prohibition now applies to *unauthorized* pairs only and still stands for them; direct communication between an **authorized** teacher and parent is permitted. The Student Group remains the official shared channel. Decision text above is retained as the historical record |
| DEC-04 | 2026-09-05 | Permanent Ownership + Shift Coverage + Workload Monitoring. **Not** a shared queue | product owner (brief §1, carried forward) | *"decided — do not re-litigate"* | no queue table, no routing, no auto-distribution, no workload-driven reassignment |
| DEC-05 | 2026-09-05 | Coverage and handoff never change Primary Ownership | product owner | brief §0/§12 | `owner_id` changes only via `transfer_ownership()` |
| DEC-06 | 2026-09-05 | Attention is rule-based in MVP; AI scoring is Phase 2 | product owner | `authoritative-scope.md` §3 | no text reading, no classification, no drafting in MVP |
| DEC-07 | 2026-09-05 | Approvals in MVP are approve · reject · rejection reason. Escalation, expiry and coverage-aware approval are Phase 2 | product owner | `authoritative-scope.md` §3 | building more is a scope defect |
| DEC-08 | 2026-09-05 | Voice calling (1:1 and group) is MVP; video is Phase 2 | product owner | `authoritative-scope.md` §3 | |
| DEC-09 | 2026-09-05 | Phone numbers never appear in any product surface | product owner | `authoritative-scope.md` §3 | enforced by construction in `Actor`/`Contact`; must extend to call signalling |
| DEC-10 | 2026-09-05 | Every number in the brief is a `config` default and an initial hypothesis, recalibrated from `event_log` after 60–90 days | product owner | brief §12 | no business constant may be hardcoded — currently breached by `AppConfigService` |
| DEC-11 | 2026-09-05 | Jawwid Chat is completely standalone and does **not** share Second School / Jawwid Core's database | product owner | stated as a locked decision | migration headers and comments placing `chat` inside Core's Supabase database are now incorrect and must be corrected |
| DEC-12 | 2026-09-05 | Jawwid Chat owns its own PostgreSQL database | product owner | locked decision | `docker-compose.yml`, `.env.example` and deployment docs must reflect one Chat-owned database |
| DEC-13 | 2026-09-05 | There is exactly **one** authoritative migration system, and it is the **SQL migrations** (`supabase/migrations/*.sql`) | product owner | locked decision | Prisma may generate a client but must never define a table that `chat.*` owns; no `prisma migrate` in CI (DB-M1, DB-M3) |
| DEC-14 | 2026-09-05 | Jawwid Core integration happens through an integration / API / webhook boundary, never direct DB coupling | product owner | locked decision | every Core-mirrored entity needs a named producer through that boundary; closes OD-02 |
| DEC-15 | 2026-09-05 | AMB-9 / OD-03 ("required admin presence" in a Student Group) remains unresolved and **must not be guessed** | product owner | locked instruction | AI #8's prior recommendation is withdrawn; the permitted BR-1 path stays unspecified until the PRD answers it |
| DEC-16 | 2026-09-05 | AI #8 operates in AUDIT / CONFORMANCE mode; AI #10 owns final reconciliation | product owner | locked instruction | AI #8 introduces no new business rules and performs no branch reconciliation |
| DEC-17 | 2026-09-23 | **PD-6 — Teacher–Parent direct communication is permitted while the relationship is authorized.** A teacher may directly message and directly call a parent contact when the teacher is assigned to ≥1 learner in that contact's family, the teacher is active with `left_at IS NULL`, the contact is active with `can_message`, and all three share an `organization_id`. One qualifying learner suffices. Unauthorized pairs remain forbidden | product owner | recorded in full in `product/JAWUID-CHAT-PRODUCT-BOUNDARY.md` §4 PD-6; BR-1 re-versioned in PRD v0.2 | **supersedes DEC-03 in part** (retained above). Resolves **OD-03** and **OD-04**. Authorization is evaluated per action and revoked immediately when the relationship ends; history is never deleted. Communication authorization grants **no** learner-data access. No grant table, no time-bounded grants, no admin-presence requirement. The Student Group is unchanged. Implementation is staged; no BR-1 backstop or security test may be weakened before its stage |
| DEC-18 | 2026-10-14 | **PD-7 — supersedes DEC-17/PD-6. Teacher–Parent direct chat and calls are forbidden again, whatever the relationship.** Teacher–Parent communication only in the Student Group with a live admin (C-4); PD-6-era direct conversations are kept as read-only history. Also: staff scope (admins read only conversations in their charge; managers their organization). | product owner | BR-1, `../product/JAWUID-CHAT-PRODUCT-BOUNDARY.md` §4 PD-7 | `20261014120000_chat_pd007_restore_br1_direct.sql`; `AuthorizationService`; `docs/communication/realtime-chat-three-accounts.md` |
| DEC-19 | 2026-10-15 | **PD-8 — organization structure and strict conversation visibility.** Departments (Operations, Teachers, Sales) under the super admin; per-CHILD supervisor assignment by the Operations Manager; primary + backup supervisors, backups dormant until activated; supervisors create family groups; staff read only on a PD-8 basis (supervisor / live member who still reaches the family / active backup / department manager / super admin). Super admin gets full read AND write (reverses the 2026-10-14 read-only rule). Synthetic QA names. | product owner | Product request 2026-10-15; strict server- and database-side privacy | `../architecture/ORG-SCOPE-PD8.md`; `20261015120000_chat_pd008_org_structure.sql`; supersedes BR-4 (for scope), the PD-3 interim on-duty rule and the DEC-18 staff-scope clause |
| DEC-20 | 2026-12-08 | **Staff-to-staff and staff-to-teacher private chats are open to any staff member** (supersedes the MVP rule `STAFF_STAFF_DISABLED` "use internal notes", and the PD-61 first pass that opened them only to an active substitute). Such a chat is private to its two members: a parent, a supervisor who does not own it, a department manager, the super admin and a substitute holding handovers cannot read or write it, and nobody writes into it as an "internal note". | product owner (approved in the 2026-12-08 chat session) | a substitute must reach colleagues and teachers from her own account like any staff member, not through a handover; one rule for every staff member | reverses an earlier safeguard (BR: staff-to-staff DMs not in MVP). `ConversationService.staffDirectOpen`; tests `private-substitute.spec.ts`, `private-write.spec.ts`; one function to narrow it |
| DEC-21 | 2026-12-08 | **The super admin may create and end a shift handover**, alongside the operations manager (over his supervisors) and a supervisor (for her own chats only). Nobody else: not a backup, not the substitute. (A shift handover has no dates; the substitute holds all of the primary's groups and parent chats until the primary takes them back or a manager or the super admin ends it: PD-61, migration `20261208150000`.) | product owner (approved in the 2026-12-08 chat session) | the super admin reaches every supervisor and must be able to cover any of them | reverses the first 2026-12-08 rule ("nobody else, not even the super admin"). `ShiftHandoverService.mayManage`; the Admin Web button is offered to the super admin |
| DEC-22 | 2026-12-09 | **A substitute is masked from the parent only, in groups and in private chats.** The parent sees the primary supervisor's name on every message (reverses the 2026-12-08 rule that a substitute writes under her own name in a private parent chat). Everyone inside -- the primary, the operations manager, the super admin and the teacher of the chat -- sees the real sender, labelled "<substitute>, covering for <primary>" (`MessageDto.sentBy`, now sent to every non-parent viewer). Reactions and pins follow the same split. | product owner (approved in the 2026-12-09 chat session) | tell a message written by the primary from one written by the substitute, internally, without the family noticing a change of voice | `chat.active_substitution` = `chat.handover_primary` (migration 20261209100000); the Flutter teacher label needs a new mobile build |

---

## Pending closure

These are proposed in `open-decisions.md` and are **not yet decided**. They are listed here
so that a future reader can tell at a glance what this log is still missing:

OD-01 conversation model · OD-03 admin presence in Student Groups (**must not be guessed**) ·
OD-04 teacher assignment authority · OD-05 `adminDirect` for parents · OD-11 approver when
the owner is off duty · OD-13 class-schedule signal.

*(OD-02 closed as DEC-11 … DEC-14.)*

Non-blocking and awaiting a decision: OD-06 Super Admin / CRITICAL · OD-07 workload staleness ·
OD-08 shift-boundary inclusivity · OD-09 follow-up ownership · OD-10 overdue follow-ups
during coverage · OD-12 complaint escalation without severity · OD-14 at-risk definition ·
OD-15 response clock while Unattended.

**Convention:** when a decision is made, add a row above with the date and the person who
made it, and strike it from `open-decisions.md`. A decision that is not written here did not
happen — this is the artifact whose absence produced the current divergence.
