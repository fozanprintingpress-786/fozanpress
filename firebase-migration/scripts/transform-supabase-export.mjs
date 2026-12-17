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
const normalize = value => String(value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
const isExcludedModule = value => /^salary_?(payments?|advances?)$/.test(normalize(value));
const exclusionReason = (table, row) => {
  if ([row.record_type, row.module, row.kind, row.category].some(isExcludedModule)) return 'salary-module-marker';
  if (table === 'fozan_expenses' && /salary/i.test(String(row.description ?? ''))) return 'salary-advance-description';
  const staffMarker = String(row.taken_by ?? '').toLowerCase();
  if (table === 'fozan_expenses' && staffMarker.includes('[[fozan_staff:') && staffMarker.includes(':advance]]')) return 'staff-salary-advance-reference';
  return null;
};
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
const excludedRecords = [];
const expectedExcludedExpenseIds = new Set(['mw2d43hdrho5rf', 'mwi162n0gprjr4']);
for (const [table, spec] of Object.entries(mapping)) {
  const rows = source[table];
  if (!Array.isArray(rows)) { errors.push(`${table}: missing or not an array`); continue; }
  counts[spec.collection] = 0;
  excluded[table] = 0;
  for (const row of rows) {
    const reason = exclusionReason(table, row);
    if (reason) { excluded[table]++; excludedRecords.push({ table, id: String(row.id ?? ''), reason }); continue; }
    if (row.id === undefined || row.id === null) { errors.push(`${table}: row missing id`); continue; }
    const id = String(row.id);
    if (!validDocId(id)) { errors.push(`${table}/${id}: invalid Firestore document ID`); continue; }
    const key = `${spec.collection}/${id}`;
    if (seen.has(key)) { errors.push(`${key}: duplicate source ID`); continue; }
    seen.add(key);
    const data = table === 'fozan_staff'
      ? { id: row.id, branch_id: row.branch_id, name: row.name, designation: row.designation, created_at: row.created_at }
      : structuredClone(row);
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
const actualExcludedIds = new Set(excludedRecords.filter(item => item.table === 'fozan_expenses').map(item => item.id));
if (actualExcludedIds.size !== expectedExcludedExpenseIds.size || [...expectedExcludedExpenseIds].some(id => !actualExcludedIds.has(id))) {
  errors.push('Salary Advance exclusion IDs do not match the audited two-record baseline.');
}
if (excludedRecords.length !== 2) errors.push('Exactly two audited Salary Advance rows must be excluded.');
const expectedCounts = { sales: 1351, expenses: 239, staff: 4, items: 89, shared_records: 240 };
for (const [collection, expected] of Object.entries(expectedCounts)) {
  if (counts[collection] !== expected) errors.push(`${collection}: expected ${expected}, found ${counts[collection] ?? 0}`);
}
const report = {
  mode: 'offline-candidate-only',
  sourceProject: 'ervxidorfqwocxotlpgq',
  targetProject: 'fozan-printing-press',
  documents,
  summary: { counts, excluded, excludedRecords, excludedStaffFields: ['monthly_salary','leave_by_month','paid_by_month','advance_by_month','custom_fields'], documentCount: documents.length, errorCount: errors.length, errors },
};
await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify(report.summary, null, 2));
if (errors.length) process.exitCode = 1;
