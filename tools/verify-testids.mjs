#!/usr/bin/env node
// Checks that the test ids in the plan really reach the DOM.
//
//   node tools/verify-testids.mjs [--plan <plan.json>]
//
// Reads the page snapshots that FailureHooks wrote during the last test run (run the tests with
// -Dheal.snapshot=always so passing scenarios are captured too) and compares them with the plan.
// An id that is in the React source but in no snapshot usually means a component does not forward
// the prop to the DOM, or no scenario ever made that element appear.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { flowDir, healDir, journal, parseArgs, recordObstacle, startRun } from './lib.mjs';

startRun('verify');

const { options } = parseArgs();
const planFile = path.resolve(options.plan ?? path.join(flowDir, 'testid-plan.json'));
const plan = JSON.parse(readFileSync(planFile, 'utf8'));

const snapshotDir = path.join(healDir, 'snapshots');
const snapshotFiles = [
  ...(existsSync(snapshotDir) ? readdirSync(snapshotDir).map(name => path.join(snapshotDir, name)) : []),
  path.join(healDir, 'failed-candidates.json')
].filter(file => file.endsWith('.json') && existsSync(file));

if (snapshotFiles.length === 0) {
  recordObstacle({ step: 4, kind: 'dokum-yok', command: 'verify-testids', detail: 'No page snapshot found under target/heal. Was the suite run with -Dheal.snapshot=always, and is FailureHooks on the glue path?' });
  process.exit(1);
}

const inDom = new Set();
for (const file of snapshotFiles) {
  for (const candidate of JSON.parse(readFileSync(file, 'utf8')).candidates) {
    inDom.add(candidate.testId);
  }
}

const expected = plan.items
  .filter(item => !item.proposedExpr && (item.applied || item.status === 'ok' || item.status === 'nonconforming'))
  .map(item => ({ id: item.existing ?? item.proposed, item }));
const missing = expected.filter(({ id }) => !inDom.has(id));

journal({ tool: 'verify', page: plan.page, expected: expected.length, found: expected.length - missing.length, missing: missing.map(({ id }) => id).slice(0, 6) });
console.log(`Sayfa: ${plan.page} | döküm: ${snapshotFiles.length} | beklenen id: ${expected.length} | DOM'da bulunan: ${expected.length - missing.length}`);
if (missing.length === 0) {
  console.log('Tüm test-id\'ler DOM\'da görüldü.');
  process.exit(0);
}

console.log('\nKodda var, hiçbir dökümde yok:');
for (const { id, item } of missing) {
  const reason = item.status === 'component'
    ? 'bileşen prop\'u DOM\'a aktarmıyor olabilir'
    : 'hiçbir senaryo bu elemanı görünür yapmamış olabilir';
  console.log(`- \`${id}\` (${item.file}:${item.line}, <${item.tag}>): ${reason}`);
}
process.exit(1);
