# 1.0.5 PR 2: People & Organization, Finance, Payroll

## What this PR does
No new screens and no new API. People & Organization, Finance (Accounts) and Payroll are pages of the existing
Admin Web. The **Management** tab (added in PR 1) opens the web home inside the app; its menu lists exactly the pages
the web shows that account, because the web builds the menu from the same server answers
(`/lessons/access`, `/payroll-tabs/access`, `/money-in/access`, ...). Nothing in web or server permissions changed.
This PR adds the verification and the permission report below.

## Menu per role (web menu, phone, embedded mode, local stack)
| Account | People / Organization | Finance (Accounts, payroll tabs) | Payments | Teacher files / pay |
|---|---|---|---|---|
| owner (super admin) | Teams, Teachers, Parents, Students | yes, all 4 pay tabs + other, can approve | yes | yes |
| ops.manager | Organization, Parents | yes: operations + other tab, cannot approve | yes | files, no pay |
| sales.manager | Organization, Parents | yes: sales tab only, cannot approve | yes | files, no pay |
| teachers.manager | Teachers, Students, Organization | yes: supervision tab only, cannot approve | no | yes |
| tsup.ola (teachers supervisor member) | Teachers, Students | yes (teachers' pay), no department tab | no | yes |
| sup.noura (primary supervisor) | Parents | none | yes (see note 1) | files |
| backup.amira (backup supervisor) | Parents | none | yes (see note 1) | files |

## Server-side checks (curl, local stack)
- `/payroll-tabs/access`: owner all tabs with approve; ops `operations`+`other`; sales `sales`; teachers manager `supervision`; supervisors none.
- A manager asking for another department's tab gets 404 (ops asking sales/supervision/marketing: 404).
- `canApprove` is false for every manager: only the owner approves, and never their own pay.
- Rules in `apps/api/src/payroll-tabs/payroll-tabs-rules.ts`: a manager never records their own or another manager's salary; manager pay is never shown to a manager.

## Differences from the owner's list (reported, nothing changed)
1. Primary and backup supervisors see the web **Payments** entry (receipts of their families' payments). The list says no finance for them.
   They see no payroll, no Accounts and no money pages.
2. A Teachers Supervision department member (not manager) reaches Finance for the teachers' wages; the department manager's tab is `supervision`.
   This matches "teachers' wages" for the Teachers department.
3. Money in / Expenses / Month result are switched off by their feature flag on the local stack, so they show nothing here.

## Device pass
iPhone simulator and Android emulator, Arabic, phone size. `*-20-_organization/_finance/_admin_teams.png` are the People and
Finance pages opened inside the Management tab. `*-teachers.manager-schedule.png` completes the PR 1 gap: the Teachers
manager's real schedule grid inside the app on both platforms (the earlier failure was a bug in the local test script, not the app).
