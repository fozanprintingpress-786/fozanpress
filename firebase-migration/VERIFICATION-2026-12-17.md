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


## Exact Salary Advance reconciliation and V2.8.340 operation inventory — 2026-12-17

### Expense exclusion evidence

A read-only query identified exactly two salary-advance expense rows:

| Source ID | Branch | Amount (PKR) | Exclusion evidence |
|---|---:|---:|---|
| `mw2d43hdrho5rf` | 1 | 1,000 | Description: Advance Salary |
| `mwi162n0gprjr4` | 1 | 200 | `taken_by` contains the structured `FOZAN_STAFF:…:advance` reference |

The first row also carries the staff advance marker, so the two rows overlap across the two detection rules; they are two unique records, not three. Both are excluded. All other 239 expense rows remain in scope. The full raw export backup retains both excluded rows; only the Firestore candidate omits them.

The four ordinary employee documents remain in scope. The Firestore candidate retains `id`, `branch_id`, `name`, `designation`, and `created_at`, while excluding payroll-related fields `monthly_salary`, `leave_by_month`, `paid_by_month`, `advance_by_month`, and `custom_fields`. No employee rows are dropped.

### Shared Records verification

All 240 rows have non-empty, unique IDs. Breakdown:

- customers: 108 (94 branch 1, 14 branch 2)
- deleted_customers: 6 (branch 1)
- deleted_sales: 10 (1 branch 1, 9 branch 2)
- invoice_drafts: 3 (2 branch 1, 1 branch 2)
- invoices: 102 (91 branch 1, 11 branch 2)
- purchases: 3 (branch 1)
- quotes: 3 (branch 1)
- suppliers: 5 (branch 1)

All shared-record branches are 1 or 2. Original payloads are retained as raw source fields by the migration runner.

### Existing V2.8.340 backend operations discovered

The nine existing source chunks remain Supabase-backed. The application calls Supabase Auth methods `signInWithPassword`, `signOut`, `resetPasswordForEmail`, `updateUser`, `getSession`, and `onAuthStateChange`; uses PostgREST selects, pagination, upserts, deletes, filters, and single-row verification; and subscribes to realtime changes for sales, expenses, items, and shared records, with a 12-second polling fallback. It also calls the Supabase Edge Function `fozan-branch-account-setup` to provision branch credentials.

The current additive Firebase adapter is not a drop-in replacement: it does not yet implement the legacy shared-record envelope/tombstone semantics, all Auth recovery/password-update flows, the server-side branch-account setup replacement, or a verified realtime/offline synchronization equivalent. These are explicit application-integration blockers, not PASS items.

### Current execution state

- The open Cloud Shell tab is authenticated as the project operator and targets Firebase project `fozan-printing-press`; the Firestore Native database exists in `asia-south1`.
- The available browser connector can read the Cloud Shell tab but cannot type into the terminal or execute commands. No source export, backup, dry run, or Firestore write has been executed in that terminal during this run.
- The migration runner has been hardened to create timestamped JSON/CSV backups with SHA-256 manifests, record exact exclusion IDs/reasons, sanitize payroll fields from staff documents, and compare fields before treating an existing Firestore document as an idempotent match.
- The app remains Supabase-backed; no Firebase application cutover has occurred.


## Final staging verification — 2026-12-17

- Latest static-check workflow run: `50121654288`, conclusion **success**. It passed Node syntax checks for the Cloud Shell runner, offline transformer, validator, and modular Firebase adapter, plus JSON parsing for the migration map.
- Latest Vercel staging preview: **READY**, deployment `dpl_46WM5wTgQAHoxxrFbXGCsFG8cyMi`, commit `39a0c01577fb5391ccbeb93529bb9cf21ad8d7e9`, URL https://fozanpress-keo9on5r4-fozan-printing-press.vercel.app.
- GitHub staging branch was 35 commits ahead of `main`, 0 commits behind at this verification point. No merge or write to `main` was performed. No merge or write to `main` was performed.
- Read-only ID/branch audit: every source table has zero missing IDs, zero duplicate IDs, and zero invalid branch IDs. Verified counts: sales 1,351; expenses 241; staff 4; items 89; shared records 240.
- Expected in-scope Firestore documents: sales 1,351; expenses 239; staff 4 (basic fields only); items 89; shared records 240; total 1,923.
- The two excluded expense IDs are `mw2d43hdrho5rf` and `mwi162n0gprjr4`; both are branch 1. The raw backup must retain them, while the Firestore candidate excludes them.
- The Cloud Shell tab is signed into the Firebase project and the Firestore Native database exists in `asia-south1`. The connected browser interface is read-only for that tab; it cannot enter terminal commands. Therefore the row export, CSV/JSON backup creation, schema dump, dry-run, and Firestore apply have **not** been executed.
- No Firestore business records, Firebase Auth users/profiles, Supabase data/policies, or Vercel production settings were changed.


## Subsequent staging script alignment — 2026-12-17

- The offline transformer and validator now enforce the same two exact excluded expense IDs, exact 1,923 target collection counts, and staff payroll-field exclusions as the Cloud Shell runner.
- Latest observed static-check run `50121513567` passed syntax checks and migration-map JSON parsing after those changes.
- Latest observed preview deployment for that code commit was READY: `dpl_DUZg4aAUHwnhh1MfPWJS6KcAtheL`.

- The offline transformer and validator were aligned with the Cloud Shell runner; the final CI run passed after those changes.
- Final staging comparison at this point: 37 commits ahead of `main`, 0 behind. The production branch remains untouched.
