# Firebase migration staging candidate

This directory is an additive, offline preparation candidate for `firebase-migration-staging`. It does not change the production loader, Vercel configuration, Supabase, or Firestore migration data.

## Verified Firebase state (2026-12-16)

- Project: `fozan-printing-press` (`1075580791764`), Firestore Native database in `asia-south1`.
- Auth: three enabled email/password users. All three now have an active `user_profiles/{uid}` document with matching UID, email, and role/branch assignment.
- The legacy login form expects plus-alias addresses (`+admin`, `+head`, `+bahria`), while the three current Firebase Auth accounts use different email addresses. The Firebase login conversion must authenticate by the signed-in account and then derive role/branch from `user_profiles/{uid}`; it must not preserve a client-selected role as authorization.
- Existing collections: only `user_profiles`; four documents after the approved Branch 2 create-only correction. The original mismatched Branch 2 profile is preserved unchanged.
- Rules: existing ruleset remains authoritative. Branch reads/writes are scoped to the profile's own branch for sales, expenses, and shared records; staff writes and item writes are Admin-only. Salary payments is explicitly present in the rules. Salary advance falls through to deny-all.
- A pre-correction export and rules snapshot with SHA-256 verification is kept outside the repository in the local backup folder. It contains no bulk business records because none were present in Firestore at backup time.

## Source-to-target mapping

| Supabase source | Firestore candidate collection | Branch handling |
| --- | --- | --- |
| `fozan_sales` | `sales` | Preserve source `id`; `branch_id` required as string `1` or `2` |
| `fozan_expenses` | `expenses` | Preserve source `id`; `branch_id` required as string `1` or `2` |
| `fozan_staff` | `staff` | Preserve `id`, `branch_id`, `name`, `designation`, `created_at`; omit payroll fields |
| `fozan_items` | `items` | Preserve source `id`; shared collection; Admin-only writes |
| `fozan_shared_records` | `shared_records` | Preserve source `id`; `branch_id` required as string `1` or `2` |
| `fozan_user_access` | No client collection | Authorization is derived from Firebase Auth UID and trusted profile/rules; never trust client-supplied roles |

Firebase Auth users and profiles are not part of business-data conversion. The candidate does not create users or profile documents. Salary Payments and Salary Advance are excluded; no salary collections are accepted by the adapter or converter. All four ordinary staff records remain in scope, but `monthly_salary`, `leave_by_month`, `paid_by_month`, `advance_by_month`, and `custom_fields` are excluded from the Firestore staff documents. Two expense rows are explicitly excluded: `mw2d43hdrho5rf` (Advance Salary description) and `mwi162n0gprjr4` (staff advance marker in `taken_by`).

## Candidate tools

- `transform-supabase-export.mjs` converts a local JSON snapshot into Firestore REST document payloads. It performs no network calls and writes its output with create-new semantics (`wx`).
- `validate-candidate.mjs` checks exact expected collection counts, duplicate IDs, supported collections, branch IDs, and excluded salary module markers.
- `firebase-data-adapter.js` is an additive modular-Web-SDK adapter for staging integration. The app must inject its pinned Firebase SDK functions. It gates access on the signed-in UID profile, applies role-aware branch filtering and write checks, and uses a transaction to reject duplicate IDs on new-record creation; Firestore rules remain the security boundary.
- No candidate payload, source data, secrets, or Firebase config values are committed.

The adapter and offline scripts received local smoke tests against synthetic fixtures. These are unit-level checks only; they do not certify full legacy-app behavior or exercise the deployed Firestore rules in an Emulator.

## Validation sequence before any migration write

1. Export the five source tables read-only from Supabase; preserve the untouched Supabase project as archive/rollback source.
2. Produce a table/branch count manifest and inspect all schema columns, foreign keys, nested JSON, and salary-module markers.
3. Run the offline transform and validator; resolve every missing branch, duplicate ID, invalid value, and oversized document.
4. Exercise the adapter against a Firebase Emulator with tests for Admin, branch 1, branch 2, inactive/missing profiles, cross-branch reads/writes, and excluded modules.
5. Build and manually test a separate staging application candidate through every existing feature except Salary Payments and Salary Advance. Verify invoices, linked receipts/payments, expenses, staff, items, shared records, reports, printing/PDF, password reset, and multi-device sync.
6. Compare source/target counts and sampled records per collection and branch. Run a dry-run duplicate/conflict report before a later, separately approved create-only bulk operation.
7. Only after test evidence is reviewed and explicit approval is granted may anyone plan data writes or production cutover. Production `main`, Vercel deployment, and Supabase remain unchanged until that approval.

## Current blockers

- A read-only count/branch audit has now verified 1,925 source rows and the eight Shared Records types. A full row export, CSV/JSON backup, SHA-256 verification, schema-only dump, and field-level comparison have not yet been executed in Cloud Shell.
- The legacy app directly uses Supabase Auth, PostgREST upserts/deletes, realtime/polling, local persistence, and server-side account provisioning. The adapter is not yet wired into the nine-part monolithic app; full feature conversion requires the source table schema, review of each operation and its side effects, and an Emulator-backed behavior test pass.
- Current Firestore has only the four user profile documents, so application data/functionality cannot yet be validated against migrated business records.
