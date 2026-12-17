# Cloud Shell migration runbook (staging only)

This runbook is for the owner/operator. The ChatGPT browser connection can inspect the signed-in Firebase Console tab but cannot type into or execute commands in the user's Cloud Shell. Do not treat the migration as completed until the commands below have been run and their reports reviewed.

## Guardrails

- Work from `firebase-migration-staging`; do not merge this branch to `main`.
- Do not change Vercel production settings or the existing Supabase project.
- The migration runner is dry-run by default. It does not write to Firestore unless `--apply` is explicitly supplied.
- The runner uses deterministic source IDs and Firestore create-only preconditions. It never overwrites existing Firestore documents.
- Firebase Auth users and `user_profiles` are not changed. Salary payment/advance module records are excluded.
- The Supabase service-role key is a secret. Enter it only in the temporary Cloud Shell session; never commit it, put it in a file, or paste it into chat.

## 1. Prepare Cloud Shell

Open Cloud Shell in Firebase project `fozan-printing-press`, then run:

```bash
git clone --branch firebase-migration-staging https://github.com/fozanprintingpress-786/fozanpress.git
cd fozanpress
gcloud config set project fozan-printing-press
gcloud auth print-access-token >/dev/null
```

If the repository is already cloned, use `git fetch origin && git checkout firebase-migration-staging && git pull` instead of cloning again.

## 2. Add the Supabase secret to this temporary shell session

Get the service-role secret from the existing Supabase project `ervxidorfqwocxotlpgq` API settings. Do not use the publishable key for this migration runner.

```bash
read -s -p "Supabase service-role key: " SUPABASE_SERVICE_ROLE_KEY
echo
export SUPABASE_SERVICE_ROLE_KEY
export SUPABASE_URL="https://ervxidorfqwocxotlpgq.supabase.co"
```

The secret is held only in the current shell environment. Do not run `echo $SUPABASE_SERVICE_ROLE_KEY`.

## 3. Export and dry-run (no Firestore writes)

```bash
node firebase-migration/scripts/cloud-shell-migrate.mjs --export-only
node firebase-migration/scripts/cloud-shell-migrate.mjs
```

The script writes local, permission-restricted files:
- `fozan-supabase-export.local.json` — private source export; do not upload or commit.
- `fozan-migration-report.local.json` — counts, excluded rows, and validation errors.

Expected baseline source counts from the latest read-only audit were:
- sales 1,351
- expenses 241
- staff 4
- items 89
- shared records 240
- total 1,925

If the counts differ, stop and reconcile the new source counts. If there are validation errors, stop and resolve them. Do not use `--apply` until the dry-run report is clean and expected counts have been reconciled.

## 4. Apply only after reviewing the dry-run report

The following command writes only missing Firestore documents. Existing documents are skipped only when their migration marker proves they came from the same Supabase source table and ID. Any unrelated ID collision stops the run without overwriting that record.

```bash
node firebase-migration/scripts/cloud-shell-migrate.mjs --apply
```

The runner resumes safely after an interrupted run: previously migrated matching documents are skipped, and remaining missing documents are created. Successful earlier batches remain if a later batch fails.

## 5. Verify before application cutover

- Confirm Firestore collections `sales`, `expenses`, `staff`, `items`, and `shared_records` contain the expected counts.
- Compare each branch's records and sample invoices, payments/receipts, expenses, staff, items, quotations, and shared records against Supabase.
- Confirm `user_profiles` and Firebase Auth users are unchanged.
- Test Admin, Head Office (branch 1), and Bahria Enclave (branch 2) access with real signed-in accounts.
- Test create/update/delete, PDF/printing, reports, offline behavior, and multi-device sync on a separate Firebase-connected staging build.
- Keep Supabase and the existing Vercel production deployment untouched until all tests pass and the owner separately authorizes cutover.

## Current status

This runbook and runner are committed to the staging branch. No Firestore business records have been written by this work, and no production cutover has occurred.
