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
node firebase-migration/scripts/cloud-shell-migrate.mjs
```

Each run creates a new private folder named `fozan-backup-<timestamp>/` (directory mode 0700; files mode 0600). It contains one JSON and one CSV export for each of the five source tables, `SHA256-MANIFEST.json` with byte lengths and SHA-256 hashes, and `fozan-migration-report.json`. Files are created with exclusive-create semantics; existing backups are not overwritten. Keep this folder outside Git and do not upload it to the repository. The report lists the exact excluded expense IDs and reasons. The raw JSON/CSV backup still contains the full source snapshot, including excluded rows, so the original data is preserved in the backup.

Expected baseline source counts from the latest read-only audit were:
- sales 1,351
- expenses 241
- staff 4
- items 89
- shared records 240
- total 1,925

The audited exclusion IDs are `mw2d43hdrho5rf` (description identifies Advance Salary) and `mwi162n0gprjr4` (the `taken_by` value carries the explicit `FOZAN_STAFF:…:advance` marker). The runner now requires exactly these two IDs; a changed exclusion set is a hard stop. Expected migration counts are 1,351 sales, 239 expenses, 4 basic employee records, 89 items, and 240 shared records = 1,923 documents. All four staff documents are retained, but payroll fields `monthly_salary`, `leave_by_month`, `paid_by_month`, `advance_by_month`, and `custom_fields` are omitted from the Firestore candidate because Salary Payments/Salary Advance are out of scope. If counts differ, an ID is missing, or validation reports any error, stop. Do not use `--apply` until the backup files, checksums, exclusions, and dry-run report have been reviewed.

## 3A. Back up the database schema and policies

The JSON/CSV REST export is a row backup; it is not a schema-only dump. Before declaring the backup complete, use the Supabase dashboard's database connection details in Cloud Shell. Keep the database password out of command history and remove the temporary password file immediately afterward.

```bash
command -v pg_dump
read -p "Supabase DB host: " PGHOST
read -p "Supabase DB port [5432]: " PGPORT
PGPORT=${PGPORT:-5432}
read -p "Supabase DB name [postgres]: " PGDATABASE
PGDATABASE=${PGDATABASE:-postgres}
read -p "Supabase DB user: " PGUSER
read -s -p "Supabase DB password: " PGPASSWORD
echo
PGPASSFILE="$(mktemp)"
chmod 600 "$PGPASSFILE"
escape_pgpass() {
  local value="$1"
  value="${value//\\\\/\\\\\\\\}"
  value="${value//:/\\:}"
  printf '%s' "$value"
}
printf '%s:%s:%s:%s:%s\\n' "$PGHOST" "$PGPORT" "$PGDATABASE" "$PGUSER" "$(escape_pgpass "$PGPASSWORD")" > "$PGPASSFILE"
unset PGPASSWORD
export PGPASSFILE
SCHEMA_DIR="fozan-schema-backup-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -m 700 "$SCHEMA_DIR"
pg_dump --schema-only --no-owner --no-privileges --host="$PGHOST" --port="$PGPORT" --username="$PGUSER" --dbname="$PGDATABASE" > "$SCHEMA_DIR/schema.sql"
sha256sum "$SCHEMA_DIR/schema.sql" > "$SCHEMA_DIR/schema.sql.sha256"
rm -f "$PGPASSFILE"
unset PGPASSFILE
```

If `pg_dump` is unavailable, authentication fails, or the dump is empty, stop and resolve that separately. Never report the complete database backup as PASS without this schema/policy snapshot and the verified JSON/CSV files.

## 4. Apply only after reviewing the dry-run report

The following command writes only missing Firestore documents. Existing documents are skipped only when their migration marker proves they came from the same Supabase source table and ID. Any unrelated ID collision stops the run without overwriting that record.

```bash
node firebase-migration/scripts/cloud-shell-migrate.mjs --apply
```

The runner resumes safely after an interrupted run: previously migrated matching documents are skipped, and remaining missing documents are created. Successful earlier batches remain if a later batch fails.

## 5. Verify before application cutover

- Confirm Firestore collections `sales` (1,351), `expenses` (239), `staff` (4), `items` (89), and `shared_records` (240) contain the expected counts.
- Verify every JSON/CSV backup against `SHA256-MANIFEST.json`; retain the backup securely outside the repository.
- Obtain a separate schema-only database dump (including RLS policies) through the authorized Supabase Postgres connection before calling the overall backup complete; the REST export alone is not a schema backup.
- Compare each branch's records and sample invoices, payments/receipts, expenses, staff, items, quotations, and shared records against Supabase.
- Confirm `user_profiles` and Firebase Auth users are unchanged.
- Test Admin, Head Office (branch 1), and Bahria Enclave (branch 2) access with real signed-in accounts.
- Test create/update/delete, PDF/printing, reports, offline behavior, and multi-device sync on a separate Firebase-connected staging build.
- Keep Supabase and the existing Vercel production deployment untouched until all tests pass and the owner separately authorizes cutover.

## Current status

This runbook and runner are committed to the staging branch. No Firestore business records have been written by this work, and no production cutover has occurred.
