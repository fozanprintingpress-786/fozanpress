#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  console.error('Usage: node transform-supabase-export.mjs <supabase-export.json> <firestore-candidate.json>');
  process.exit(2);
}

const mapping = {
  fozan_sales: { collection: 'sales', branchScoped: true },
  fozan_expenses: { collection: 'expenses', branchScoped: true },
  fozan_staff: { collection: 'staff', branchScoped: true },
  fozan_items: { collection: 'items', branchScoped: false },
  fozan_shared_records: { collection: 'shared_records', branchScoped: true },
};
const excludedModule = new Set([
  'salary_payment', 'salary_payments', 'salary_advance', 'salary_advances',
  'salary payments', 'salary advance',
]);
const normalize = value => String(value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
const validDocId = id => id && id !== '.' && id !== '..' && !id.includes('/') && !/^__.*__$/.test(id);

function encode(value, path) {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path}: non-finite number`);
    return Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map((item, i) => encode(item, `${path}[${i}]`)) } };
  if (typeof value === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item, `${path}.${key}`)])) } };
  throw new Error(`${path}: unsupported value type ${typeof value}`);
}

const source = JSON.parse(await readFile(inputPath, 'utf8'));
const documents = [];
const counts = {};
const excluded = {};
const seen = new Set();
const errors = [];
for (const [table, spec] of Object.entries(mapping)) {
  const rows = source[table];
  if (!Array.isArray(rows)) { errors.push(`${table}: missing or not an array`); continue; }
  counts[spec.collection] = 0;
  excluded[table] = 0;
  for (const row of rows) {
    const type = normalize(row.record_type ?? row.module ?? row.kind ?? row.category);
    if (excludedModule.has(type)) { excluded[table]++; continue; }
    if (row.id === undefined || row.id === null) { errors.push(`${table}: row missing id`); continue; }
    const id = String(row.id);
    if (!validDocId(id)) { errors.push(`${table}/${id}: invalid Firestore document ID`); continue; }
    const key = `${spec.collection}/${id}`;
    if (seen.has(key)) { errors.push(`${key}: duplicate source ID`); continue; }
    seen.add(key);
    const data = structuredClone(row);
    if (data.branch_id !== undefined && data.branch_id !== null) data.branch_id = String(data.branch_id);
    if (spec.branchScoped && !['1', '2'].includes(String(data.branch_id ?? ''))) {
      errors.push(`${key}: missing or invalid branch_id (expected "1" or "2")`);
      continue;
    }
    data._migration = { source_table: table, source_id: id, source_project: 'ervxidorfqwocxotlpgq' };
    try {
      const fields = Object.fromEntries(Object.entries(data).map(([field, value]) => [field, encode(value, `${key}.${field}`)]));
      const bytes = Buffer.byteLength(JSON.stringify(fields), 'utf8');
      if (bytes > 1_000_000) throw new Error(`${key}: encoded document exceeds 1 MB`);
      documents.push({ collection: spec.collection, id, fields });
      counts[spec.collection]++;
    } catch (error) { errors.push(error.message); }
  }
}
const report = {
  mode: 'offline-candidate-only',
  sourceProject: 'ervxidorfqwocxotlpgq',
  targetProject: 'fozan-printing-press',
  documents,
  summary: { counts, excluded, documentCount: documents.length, errorCount: errors.length, errors },
};
await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify(report.summary, null, 2));
if (errors.length) process.exitCode = 1;
