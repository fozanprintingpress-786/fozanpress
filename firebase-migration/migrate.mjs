import { createClient } from "@supabase/supabase-js";
import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import fs from "node:fs/promises";
import path from "node:path";

const TABLES = [
  { name: "fozan_sales", expected: 1351 },
  { name: "fozan_expenses", expected: 241 },
  { name: "fozan_staff", expected: 4, sanitize: row => ({
      id: row.id, branch_id: row.branch_id, name: row.name,
      designation: row.designation, created_at: row.created_at
    }) },
  { name: "fozan_items", expected: 89 },
  { name: "fozan_shared_records", expected: 240 }
];
const projectId = process.env.FIREBASE_PROJECT_ID || "fozan-printing-press";
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_ANON_KEY;
const apply = process.argv.includes("--apply");

if (!supabaseUrl || !supabaseKey) {
  throw new Error("Set SUPABASE_URL and SUPABASE_ANON_KEY in this Cloud Shell session.");
}
if (!projectId) throw new Error("FIREBASE_PROJECT_ID is required.");

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const app = initializeApp({ credential: applicationDefault(), projectId });
const db = getFirestore(app);
const backupDir = path.resolve("backup-before-firestore-import");
await fs.mkdir(backupDir, { recursive: true });

async function fetchAll(table) {
  const rows = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from(table).select("*").order("id").range(from, from + pageSize - 1);
    if (error) throw new Error(`Supabase read failed for ${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

const snapshot = {};
for (const spec of TABLES) {
  const rows = await fetchAll(spec.name);
  if (rows.length !== spec.expected) {
    throw new Error(`Safety stop: ${spec.name} expected ${spec.expected} rows, read ${rows.length}. No Firebase writes performed.`);
  }
  snapshot[spec.name] = spec.sanitize ? rows.map(spec.sanitize) : rows;
  await fs.writeFile(path.join(backupDir, `${spec.name}.json`), JSON.stringify(snapshot[spec.name], null, 2));
  console.log(`BACKUP ${spec.name}: ${rows.length}`);
}

const sharedTypes = [...new Set(snapshot.fozan_shared_records.map(r => r.record_type))].sort();
console.log("Shared record types:", sharedTypes.join(", "));
console.log("TOTAL RECORDS:", TABLES.reduce((n, t) => n + snapshot[t.name].length, 0));
console.log("LOCAL BACKUP:", backupDir);

if (!apply) {
  console.log("DRY RUN ONLY. No Firestore documents were written.");
  console.log("After reviewing the backup and counts, rerun with --apply.");
  process.exit(0);
}

const root = db.collection("fozan_migration_v1");
let created = 0;
let unchanged = 0;
for (const spec of TABLES) {
  const collection = root.doc(spec.name).collection("records");
  for (const row of snapshot[spec.name]) {
    if (!row.id) throw new Error(`Safety stop: missing id in ${spec.name}; no later writes will be attempted.`);
    const ref = collection.doc(String(row.id));
    const existing = await ref.get();
    if (existing.exists) {
      const oldData = existing.data();
      if (JSON.stringify(oldData) !== JSON.stringify(row)) {
        throw new Error(`Conflict at ${spec.name}/${row.id}. Existing Firestore data was not overwritten.`);
      }
      unchanged++;
    } else {
      await ref.create(row);
      created++;
    }
  }
  console.log(`STAGED ${spec.name}: ${snapshot[spec.name].length}`);
}
console.log(JSON.stringify({ projectId, namespace: "fozan_migration_v1", created, unchanged, total: created + unchanged }, null, 2));
console.log("Supabase production was read only. No Auth users, salary/payment advances, or production hosting were changed.");
