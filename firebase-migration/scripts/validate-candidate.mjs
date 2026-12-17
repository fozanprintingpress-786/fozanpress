#!/usr/bin/env node
import { readFile } from 'node:fs/promises';

const [candidatePath, expectedPath] = process.argv.slice(2);
if (!candidatePath || !expectedPath) {
  console.error('Usage: node validate-candidate.mjs <candidate.json> <expected-counts.json>');
  process.exit(2);
}
const candidate = JSON.parse(await readFile(candidatePath, 'utf8'));
const expected = JSON.parse(await readFile(expectedPath, 'utf8'));
const errors = [];
const expectedExcludedIds = new Set(['mw2d43hdrho5rf', 'mwi162n0gprjr4']);
if (candidate.mode !== 'offline-candidate-only') errors.push('candidate mode is not offline-only');
if (candidate.targetProject !== 'fozan-printing-press') errors.push('unexpected target project');
if (candidate.summary?.errorCount !== 0) errors.push('transform report contains errors');
const ids = new Set();
const counts = {};
for (const doc of candidate.documents ?? []) {
  if (!['sales', 'expenses', 'staff', 'items', 'shared_records'].includes(doc.collection)) errors.push(`out-of-scope collection: ${doc.collection}`);
  const key = `${doc.collection}/${doc.id}`;
  if (ids.has(key)) errors.push(`duplicate target: ${key}`);
  ids.add(key);
  counts[doc.collection] = (counts[doc.collection] ?? 0) + 1;
  const fields = doc.fields ?? {};
  if (doc.collection === 'staff') {
    for (const forbidden of ['monthly_salary','leave_by_month','paid_by_month','advance_by_month','custom_fields']) {
      if (forbidden in fields) errors.push(`${key}: payroll/out-of-scope field ${forbidden} must not be migrated`);
    }
  }
  const read = field => fields[field]?.stringValue ?? fields[field]?.integerValue ?? null;
  if (['sales', 'expenses', 'staff', 'shared_records'].includes(doc.collection) && !['1', '2'].includes(String(read('branch_id')))) errors.push(`${key}: branch_id must be "1" or "2"`);
  const marker = ['record_type', 'module', 'kind', 'category'].map(read).filter(Boolean).join(' ').toLowerCase();
  if (/salary[\s_-]*(payments?|advances?)/.test(marker)) errors.push(`${key}: excluded salary module data detected`);
}
const actualExcluded = new Set((candidate.summary?.excludedRecords ?? []).filter(item => item.table === 'fozan_expenses').map(item => item.id));
if (actualExcluded.size !== expectedExcludedIds.size || [...expectedExcludedIds].some(id => !actualExcluded.has(id))) errors.push('Salary Advance exclusion IDs do not match the audited baseline.');
if ((candidate.summary?.excludedRecords ?? []).length !== 2) errors.push('Expected exactly two Salary Advance exclusions.');
for (const [collection, count] of Object.entries(expected.counts ?? {})) {
  if ((counts[collection] ?? 0) !== count) errors.push(`${collection}: expected ${count}, got ${counts[collection] ?? 0}`);
}
for (const collection of Object.keys(counts)) {
  if (!(collection in (expected.counts ?? {}))) errors.push(`${collection}: missing expected count`);
}
console.log(JSON.stringify({pass: errors.length === 0, documentCount: candidate.documents?.length ?? 0, counts, errors}, null, 2));
if (errors.length) process.exitCode = 1;
