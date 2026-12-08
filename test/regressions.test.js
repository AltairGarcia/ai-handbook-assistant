import test from 'node:test';
import assert from 'node:assert/strict';
import { runRegressions, REGRESSIONS } from '../evals/regressions.js';

test('regressions: every real build bug stays fixed', async () => {
  const rows = await runRegressions();
  assert.equal(rows.length, REGRESSIONS.length);
  for (const r of rows) assert.ok(r.ok, `${r.id} ${r.what} ${r.note}`);
});
