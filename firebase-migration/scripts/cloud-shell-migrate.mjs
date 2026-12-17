#!/usr/bin/env node
/**
 * Fozan Press Cloud Shell migration runner.
 * Default is a read-only dry run. Add --apply only after reviewing the report.
 * Requires: Node 20+, gcloud CLI, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 * Firebase auth: gcloud auth login && gcloud config set project fozan-printing-press
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const PROJECT = 'fozan-printing-press';
const SOURCE_PROJECT = 'ervxidorfqwocxotlpgq';
const PAGE_SIZE = 1000;
const CHUNK_SIZE = 400;
const EXPECTED_SOURCE_ROWS = { fozan_sales: 1351, fozan_expenses: 241, fozan_staff: 4, fozan_items: 89, fozan_shared_records: 240 };
const EXPECTED_TARGET_COUNTS = { sales: 1351, expenses: 239, staff: 4, items: 89, shared_records: 240 };
const APPLY = process.argv.includes('--apply');
const EXPORT_ONLY = process.argv.includes('--export-only');
const tables = {
  fozan_sales: { collection: 'sales', branchScoped: true },
  fozan_expenses: { collection: 'expenses', branchScoped: true },
  fozan_staff: { collection: 'staff', branchScoped: true },
  fozan_items: { collection: 'items', branchScoped: false },
  fozan_shared_records: { collection: 'shared_records', branchScoped: true },
};
const excluded = /salary[\s_-]*(payments?|advances?)/i;
const projectUrl = process.env.SUPABASE_URL || `https://${SOURCE_PROJECT}.supabase.co`;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!serviceKey) throw new Error('Set SUPABASE_SERVICE_ROLE_KEY in this Cloud Shell session. Never paste it into GitHub or chat.');
if (!projectUrl.startsWith('https://')) throw new Error('SUPABASE_URL must be HTTPS.');

async function exportTable(table) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const url = new URL(`/rest/v1/${table}`, projectUrl);
    url.searchParams.set('select', '*');
    const response = await fetch(url, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Range: `${from}-${from + PAGE_SIZE - 1}`,
        'Range-Unit': 'items',
        Prefer: 'count=exact',
      },
    });
    if (!response.ok) throw new Error(`Supabase export ${table} failed (${response.status}): ${(await response.text()).slice(0, 500)}`);
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error(`Supabase returned a non-array for ${table}`);
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

const encode = value => {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Non-finite numeric value');
    return Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER
      ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (typeof value === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k,v]) => [k, encode(v)])) } };
  throw new Error(`Unsupported Firestore value: ${typeof value}`);
};
const docIdOk = id => id && id !== '.' && id !== '..' && !id.includes('/') && !/^__.*__$/.test(id);
const markerText = row => [row.record_type,row.module,row.kind,row.category,row.type].filter(Boolean).join(' ').replace(/[_-]+/g,' ');
const exclusionReason = (table, row) => {
  if (excluded.test(markerText(row))) return 'salary-module-marker';
  if (table === 'fozan_expenses' && /salary/i.test(String(row.description ?? ''))) return 'salary-advance-description';
  const staffMarker = String(row.taken_by ?? '').toLowerCase();
  if (table === 'fozan_expenses' && staffMarker.includes('[[fozan_staff:') && staffMarker.includes(':advance]]')) return 'staff-salary-advance-reference';
  return null;
};

const exported = {};
for (const table of Object.keys(tables)) {
  exported[table] = await exportTable(table);
  console.log(`Exported ${table}: ${exported[table].length}`);
  if (exported[table].length !== EXPECTED_SOURCE_ROWS[table]) {
    throw new Error(`Safety stop: ${table} expected ${EXPECTED_SOURCE_ROWS[table]} rows from the audited snapshot, received ${exported[table].length}. No Firestore writes were attempted.`);
  }
}
const backupDir = 'fozan-backup-' + new Date().toISOString().replace(/[:.]/g, '-');
await mkdir(backupDir, { recursive: false, mode: 0o700 });
const backupFiles = [];
const sha256 = value => createHash('sha256').update(value).digest('hex');
const csvCell = value => {
  const text = value === null || value === undefined ? '' : (typeof value === 'object' ? JSON.stringify(value) : String(value));
  return '"' + text.replace(/"/g, '""') + '"';
};
for (const [table, rows] of Object.entries(exported)) {
  const json = JSON.stringify(rows, null, 2) + '\n';
  const jsonName = table + '.json';
  await writeFile(backupDir + '/' + jsonName, json, { flag: 'wx', mode: 0o600 });
  const columns = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const csv = [columns.map(csvCell).join(','), ...rows.map(row => columns.map(column => csvCell(row[column])).join(','))].join('\n') + '\n';
  const csvName = table + '.csv';
  await writeFile(backupDir + '/' + csvName, csv, { flag: 'wx', mode: 0o600 });
  for (const name of [jsonName, csvName]) {
    const bytes = await readFile(backupDir + '/' + name);
    backupFiles.push({ file: name, bytes: bytes.length, sha256: sha256(bytes) });
  }
}
const backupManifest = { createdAt: new Date().toISOString(), sourceProject: SOURCE_PROJECT, rowCounts: Object.fromEntries(Object.entries(exported).map(([k,v])=>[k,v.length])), files: backupFiles };
await writeFile(backupDir + '/SHA256-MANIFEST.json', JSON.stringify(backupManifest, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
const docs = [];
const counts = {};
const skipped = {};
const excludedRecords = [];
const errors = [];
const expectedExcludedExpenseIds = new Set(['mw2d43hdrho5rf', 'mwi162n0gprjr4']);
for (const [table, spec] of Object.entries(tables)) {
  counts[spec.collection] = 0;
  skipped[table] = 0;
  const seenIds = new Set();
  for (const row of exported[table]) {
    const reason = exclusionReason(table, row);
    if (reason) { skipped[table]++; excludedRecords.push({ table, id: String(row.id ?? ''), reason }); continue; }
    const id = String(row.id ?? '');
    if (!docIdOk(id)) { errors.push(`${table}: missing/invalid id ${id}`); continue; }
    if (seenIds.has(id)) { errors.push(`${table}/${id}: duplicate source document ID`); continue; }
    seenIds.add(id);
    const data = table === 'fozan_staff'
      ? { id: row.id, branch_id: row.branch_id, name: row.name, designation: row.designation, created_at: row.created_at }
      : structuredClone(row);
    if (data.branch_id !== undefined && data.branch_id !== null) data.branch_id = String(data.branch_id);
    if (spec.branchScoped && !['1','2'].includes(String(data.branch_id ?? ''))) {
      errors.push(`${table}/${id}: branch_id must be "1" or "2"`); continue;
    }
    data._migration = { source_project: SOURCE_PROJECT, source_table: table, source_id: id };
    try {
      const fields = Object.fromEntries(Object.entries(data).map(([k,v]) => [k, encode(v)]));
      if (Buffer.byteLength(JSON.stringify(fields)) > 1_000_000) throw new Error('Firestore document exceeds 1 MB');
      docs.push({ collection: spec.collection, sourceTable: table, id, fields });
      counts[spec.collection]++;
    } catch (e) { errors.push(`${table}/${id}: ${e.message}`); }
  }
}
const actualExcludedIds = new Set(excludedRecords.filter(item => item.table === 'fozan_expenses').map(item => item.id));
if (actualExcludedIds.size !== expectedExcludedExpenseIds.size || [...expectedExcludedExpenseIds].some(id => !actualExcludedIds.has(id))) {
  errors.push('Salary Advance exclusion IDs do not match the audited two-record baseline; stop and reconcile before migration.');
}
if (excludedRecords.length !== 2) errors.push('Exactly two audited Salary Advance expense rows must be excluded; found ' + excludedRecords.length + '.');
for (const [collection, expected] of Object.entries(EXPECTED_TARGET_COUNTS)) {
  if (counts[collection] !== expected) errors.push(collection + ': expected ' + expected + ' migrated documents, found ' + counts[collection] + '.');
}
const report = { mode: APPLY ? 'apply-requested' : 'dry-run', sourceProject: SOURCE_PROJECT, targetProject: PROJECT, backupDir, backupManifest, exportedRows: Object.fromEntries(Object.entries(exported).map(([k,v])=>[k,v.length])), targetCounts: counts, excludedRows: skipped, excludedRecords, excludedStaffFields: ['monthly_salary','leave_by_month','paid_by_month','advance_by_month','custom_fields'], documentCount: docs.length, errors };
await writeFile(backupDir + '/fozan-migration-report.json', JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify(report, null, 2));
if (errors.length) throw new Error('Validation errors found. No Firestore writes were attempted.');
if (EXPORT_ONLY) { console.log('Export-only complete; no Firestore writes.'); process.exit(0); }
if (!APPLY) { console.log('DRY RUN ONLY: no Firestore writes. Review the local report before rerunning with --apply.'); process.exit(0); }

const accessToken = execFileSync('gcloud', ['auth','print-access-token'], { encoding: 'utf8' }).trim();
if (!accessToken) throw new Error('Could not obtain Google Cloud access token.');
const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
async function getExisting(collection, id) {
  const response = await fetch(`${base}/${collection}/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Firestore preflight failed for ${collection}/${id}: ${response.status} ${(await response.text()).slice(0,300)}`);
  return response.json();
}
const pending = [];
let alreadyMigrated = 0;
for (const doc of docs) {
  const existing = await getExisting(doc.collection, doc.id);
  if (!existing) { pending.push(doc); continue; }
  const meta = existing.fields?._migration?.mapValue?.fields || {};
  const sameSource = meta.source_project?.stringValue === SOURCE_PROJECT &&
    meta.source_table?.stringValue && meta.source_id?.stringValue === doc.id;
  if (sameSource) {
    const stable = value => JSON.stringify(value, (key, child) => child && typeof child === 'object' && !Array.isArray(child) ? Object.fromEntries(Object.keys(child).sort().map(k => [k, child[k]])) : child);
    if (stable(existing.fields || {}) !== stable(doc.fields)) throw new Error(`CONFLICT: ${doc.collection}/${doc.id} has a matching migration marker but different field values. No overwrite performed.`);
    alreadyMigrated++; continue;
  }
  throw new Error(`CONFLICT: ${doc.collection}/${doc.id} already exists and is not marked as this source record. No overwrite performed.`);
}
console.log(`Preflight: ${pending.length} new documents; ${alreadyMigrated} already migrated; no existing records will be overwritten.`);
for (let offset = 0; offset < pending.length; offset += CHUNK_SIZE) {
  const batch = pending.slice(offset, offset + CHUNK_SIZE);
  const writes = batch.map(doc => ({
    update: { name: `projects/${PROJECT}/databases/(default)/documents/${doc.collection}/${doc.id}`, fields: doc.fields },
    currentDocument: { exists: false },
  }));
  const response = await fetch(`${base}:commit`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes }),
  });
  if (!response.ok) throw new Error(`Firestore batch ${Math.floor(offset/CHUNK_SIZE)+1} failed (${response.status}): ${(await response.text()).slice(0,1000)}. Previous successful batches remain; rerun safely to resume.`);
  console.log(`Committed ${Math.min(offset + batch.length, pending.length)} / ${pending.length}`);
}
console.log('Migration writes completed. Keep Supabase untouched and verify every collection and branch before any app cutover.');
