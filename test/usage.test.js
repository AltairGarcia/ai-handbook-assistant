import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp, readUsage } from '../server.js';

process.env.AUDIT_FILE = path.join(os.tmpdir(), `eeops-usage-default-${process.pid}.jsonl`);

test('readUsage: tokens include cache reads and writes; cost and model come from the CLI envelope', () => {
  const u = readUsage({ usage: { input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 42 }, total_cost_usd: 0.0123456789, modelUsage: { 'model-x': {} } });
  assert.deepEqual(u, { tokens_in: 1110, tokens_out: 42, cost_usd: 0.012346, model: 'model-x' });
  assert.deepEqual(readUsage({ result: 'ok' }), { tokens_in: null, tokens_out: null, cost_usd: null, model: null });
});

test('a live answer returns tokens and cost, and the audit row stores the numbers, never the question text', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eeops-usage-'));
  const env = { type: 'result', is_error: false, result: 'A workspace expires on its expires_on date. [lifecycle]', total_cost_usd: 0.0042, usage: { input_tokens: 5, cache_read_input_tokens: 900, output_tokens: 30 }, modelUsage: { 'model-x': {} } };
  fs.writeFileSync(path.join(dir, 'out.json'), JSON.stringify(env));
  fs.writeFileSync(path.join(dir, 'claude'), `#!/bin/sh\ncat '${dir}/out.json'\n`, { mode: 0o755 });
  const saved = process.env.PATH;
  process.env.PATH = `${dir}:${saved}`;
  const auditFile = path.join(dir, 'audit.jsonl');
  const app = createApp({ auditFile, mode: 'real' });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  try {
    const question = 'What happens when my prototype expires?';
    const res = await fetch(`http://localhost:${app.server.address().port}/api/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question }) });
    const a = await res.json();
    assert.equal(a.answered_by, 'model');
    assert.deepEqual(a.usage, { tokens_in: 905, tokens_out: 30, cost_usd: 0.0042, model: 'model-x' });
    const row = fs.readFileSync(auditFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((r) => r.action === 'question_asked');
    assert.equal(row.tokens_in, 905);
    assert.equal(row.tokens_out, 30);
    assert.equal(row.cost_usd, 0.0042);
    assert.ok(Number.isInteger(row.latency_ms));
    assert.ok(!JSON.stringify(row).includes('prototype expires'), 'question text must not be in the audit log');
  } finally { process.env.PATH = saved; app.server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
