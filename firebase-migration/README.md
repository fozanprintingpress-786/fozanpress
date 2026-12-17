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

## Current status

This commit is an audit/plan only. It does not change application behavior, does not migrate data, does not change Supabase, and does not deploy anything.


---

## Guarded Firestore staging import runner

The branch now also contains `firebase-migration/migrate.mjs` and its `package.json`. The runner was authored against the currently verified source schema and row counts above.

- It reads only the five audited source tables.
- It writes JSON snapshots locally before any Firestore write.
- It refuses to continue if a source table count differs from the audited baseline.
- It stages documents only under `fozan_migration_v1/{table}/records/{id}`; it does not touch application collections.
- It never overwrites an existing Firestore document. An identical document is skipped; a conflicting document stops the run.
- It strips salary, salary payment, leave and salary-advance fields from staff rows.
- It does not create or modify Firebase Auth users, Security Rules, Hosting, Vercel, or Supabase.

### Cloud Shell execution

Set these environment variables in Cloud Shell (use the existing public Supabase anon key; never commit it):

```bash
export SUPABASE_URL='https://ervxidorfqwocxotlpgq.supabase.co'
export SUPABASE_ANON_KEY='YOUR_EXISTING_PUBLIC_ANON_KEY'
export FIREBASE_PROJECT_ID='fozan-printing-press'
```

Then run from the `firebase-migration` directory:

```bash
npm install
gcloud auth application-default login
gcloud config set project fozan-printing-press
npm run migrate:dry
```

Review the generated `backup-before-firestore-import/*.json` files and the exact counts. Only then run `npm run migrate:apply`.

**Important:** This creates a data-only staging snapshot. It does not complete Firebase app integration or production cutover. The Firebase Auth role mapping, trusted branch authorization, repository adapters, offline/realtime behavior, and full invoice/payment workflow tests remain mandatory before switching the live app.
