# Verification update — 2026-12-17

## Actions completed in this session

- Created a Vercel preview deployment from `firebase-migration-staging`.
- Deployment ID: `dpl_F54oMMBgdwmHmxbtXypEGuZ8VyDa`.
- Preview URL: https://fozanpress-kkjj6glm4-fozan-printing-press.vercel.app
- Vercel build state: `READY`.
- Preview root request returned HTTP 200.
- Compared all nine deployed `v2_8_340/part_001.txt` … `part_009.txt` files with the corresponding files on GitHub `main`; all nine returned HTTP 200 and were byte-for-byte/text-for-text identical by the available fetch results.
- This proves the preview serves the existing V2.8.340 loader and its exact nine source chunks. It does not prove that browser JavaScript executes correctly, that users can log in, or that data operations pass.

## Current Supabase source snapshot (read-only)

Project: `ervxidorfqwocxotlpgq` (ACTIVE_HEALTHY)

| Source table | Rows | Branch 1 | Branch 2 |
| --- | ---: | ---: | ---: |
| `fozan_sales` | 1,351 | 1,084 | 267 |
| `fozan_expenses` | 241 | 211 | 30 |
| `fozan_staff` | 4 | 2 | 2 |
| `fozan_items` | 89 | shared | shared |
| `fozan_shared_records` | 240 | 205 | 35 |
| **Total** | **1,925** | | |

The prior candidate audit excluded two salary-advance expense rows, yielding 1,923 in-scope candidate rows. Confirm their exact module markers and branch assignment in the source export before any migration.

A read-only information_schema query found no declared foreign-key constraints among the `fozan_%` tables. The application still has logical relationships and nested payloads that must be inspected at application level.

## Security blocker

The current Supabase policy audit found broad `anon` and/or `authenticated` policies permitting unrestricted operations on sales, expenses, shared records, and staff. Do not assume the current production database is protected by branch isolation at the database policy layer. Do not weaken Firebase rules to mimic these policies. Before cutover, Firebase rules must enforce authenticated UID profile lookup, active status, Admin access, branch 1/2 restrictions, and Admin-only staff/item writes.

This report intentionally does not include policy expressions or account identifiers.

## Firebase migration status

- The Firebase project has a Firestore database and three enabled email/password accounts; the staging audit records four profile documents, including the approved branch correction.
- No bulk business records have been written to Firestore by this work.
- The Cloud Shell migration runner and owner runbook are present in this branch.
- The current application code remains Supabase-backed. The Firebase adapter is a separate candidate and has not been wired into the nine-part monolithic V2.8.340 application.
- The Cloud Shell command execution and browser-based end-to-end testing are not available through the current connected tools.

## Protected boundaries

- No changes to GitHub `main`.
- No changes to Supabase production data, Auth users, or policies.
- No Firebase business-data import.
- No Vercel production alias promotion or cutover.
- No claims of completed Firebase migration or live business operation.

## Next required technical work

1. Run the guarded Cloud Shell export and dry-run; inspect exact exported row counts, excluded salary records, all fields, JSON payloads, and branch assignments.
2. Complete a call-by-call map of every Supabase Auth, PostgREST, realtime/polling, and account-provisioning operation in V2.8.340.
3. Wire the Firebase adapter into an isolated app build only after its API covers all existing app operations, including the `fozan_shared_records.payload` envelope and delete/update semantics.
4. Exercise rules and app behavior in the Firebase Emulator and staging deployment.
5. Import only after a verified backup, clean dry run, conflict report, and separately reviewed authorization.
6. Keep Supabase and Vercel production untouched until the owner authorizes a tested cutover.


## Follow-up hardening — 2026-12-17

- Added a source-count safety gate to the Cloud Shell runner: it stops before Firestore writes unless all five source table counts still match the audited baseline (1,925 raw rows).
- Corrected salary-module marker matching and added the audited exclusion for the two salary-advance expense rows (identified by the source fields; no row contents or identifiers are reproduced here). Expected in-scope candidate total: 1,923.
- The runner remains dry-run by default; Firestore writes require an explicit `--apply` after export and report review.
- Removed a duplicate, less-safe runner so the documented service-role-key runner is the single source of truth.
- Updated the README to point to `CLOUD_SHELL_RUNBOOK.md` and `scripts/cloud-shell-migrate.mjs`.
- Latest Vercel preview for `firebase-migration-staging` is READY at https://fozanpress-d2zh4gzjn-fozan-printing-press.vercel.app (commit `f8e56367`). This preview still serves the existing Supabase-backed V2.8.340 application; it is not Firebase integration evidence.

**Still not executed:** Cloud Shell export/dry-run/apply, Firebase app adapter wiring, emulator authorization tests, full app workflow tests, and production cutover. No Supabase production data/policies, Firebase business collections, or Vercel production settings were changed.
