# Fozan Printing Press — Firebase Migration Audit

Date: 2026-12-15
Target branch: `firebase-migration-staging`
Production branch: `main` (must remain unchanged until acceptance)

## Confirmed repository facts

- The deployed entry loader is `index.html`; it loads nine text chunks from `v2_8_340/part_001.txt` through `part_009.txt`.
- The loader identifies the application as V2.8.340 and validates the assembled HTML before opening it.
- `index.html.html` is a separate 2.26 MB monolithic HTML snapshot. It includes the Supabase JS v2 CDN script and is not the entry loader currently referenced by `index.html`.
- The V2.8.340 application source contains Supabase URL/client initialization, Supabase Auth sign-in and password reset, cloud data loading/saving, realtime/polling sync, and branch-based access logic.
- The configured Supabase project in the source is `ervxidorfqwocxotlpgq`. This is the current source project referenced by the application code. Do not modify or delete it.
- The application's data layer explicitly fetches these five cloud tables: `fozan_sales`, `fozan_expenses`, `fozan_staff`, `fozan_items`, and `fozan_shared_records`.
- Login roles in the source are Admin (branch `all`), Head Office (branch `1`), and Bahria Enclave (branch `2`). The source maps login roles to email aliases ending in `+admin`, `+head`, and `+bahria`; these must be checked against the actual Firebase Auth users before any cutover.
- The source contains a reference to a `fozan_user_access` authorization table for Supabase login approval. Its Firebase equivalent must use trusted server-side claims/rules, not a client-controlled role field.
- Salary Payments / Salary Advance are explicitly out of scope for this migration.

## Firebase project configuration observed from user-provided screenshot

- Firebase project ID: `fozan-printing-press`
- Web app ID: `1:1075580791764:web:c304dc017bd1d46a2a0441`
- Auth domain: `fozan-printing-press.firebaseapp.com`
- Firestore region previously confirmed: `asia-south1` (Mumbai)
- Firebase web configuration is public client configuration, not an Admin SDK credential. No private key or service-account JSON is stored in this repository.

## Safety requirements

1. Keep Supabase read-only as the historical source during migration; no destructive SQL, deletes, project shutdown, or table truncation.
2. Do not deploy this branch to production or change the Vercel production target until the Firebase build passes testing and the owner explicitly approves cutover.
3. Never place Firebase Admin private keys, service-account JSON, or other secrets in source files, commits, issue comments, or chat.
4. Enforce branch access in Firestore Security Rules and/or trusted custom claims. Admin may read/write both branches; Head Office is limited to branch `1`; Bahria is limited to branch `2`.
5. Migrate with deterministic document IDs and idempotent upserts. Preserve original IDs, branch IDs, timestamps, invoice/payment relationships, and source metadata.
6. Verify per-collection counts and sampled record equality before enabling Firebase writes. Keep a rollback path to the untouched Supabase-backed production version.
7. Do not include salary-related records or features in the migration scope unless the owner later requests them.

## Work still required before a safe code migration

- Inspect the complete current chunk set and map every Supabase query, Auth call, Realtime subscription, SQL table, and access check.
- Confirm the actual Firebase Auth UIDs and role/branch assignments for all three users. Never infer roles from email aliases alone.
- Inspect existing Firestore rules and indexes; do not weaken rules to public read/write.
- Implement Firebase Auth login/reset, Firestore repositories, branch-scoped security, realtime listeners, offline behavior, and data migration tooling.
- Run tests on the staging branch and compare source/target record counts before any production switch.

## Current status — 2026-12-17

The staging branch contains the audit, guarded Cloud Shell migration runner, offline transformer/validator, modular Firebase adapter candidate, operator runbook, and static-check workflow. The staging branch has a READY Vercel preview and the static-check workflow passes.

The source audit verified 1,925 rows. Exactly two Salary Advance expense rows are excluded, producing an expected 1,923-document Firestore candidate. All four basic employee records are retained with payroll-related fields omitted.

**Not complete:** the Cloud Shell row export/backup/schema dump/dry-run/apply have not been executed; the Firebase adapter is not wired into the existing nine-part V2.8.340 application; Firestore rules and full application workflows have not passed Emulator/end-to-end tests. Production `main`, Supabase, and Vercel production remain unchanged.



## Current operator instructions

Use `CLOUD_SHELL_RUNBOOK.md` and the audited runner at `scripts/cloud-shell-migrate.mjs`. Do not use a public anon key for the bulk export; the runner requires the Supabase service-role secret entered only into the temporary Cloud Shell environment. The runner is dry-run by default and does not write to Firestore unless `--apply` is explicitly supplied.

The repository also contains the offline transform/validator and the Firebase adapter candidate. The application is still Supabase-backed; no Firebase integration or production cutover is complete.
