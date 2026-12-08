// Usage: node evals/run.js [--real]
// mock (default): tests the guardrails and the flow, NOT the model.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { analyzeRequest, answerQuestion } from '../server.js';

const real = process.argv.includes('--real');
const cases = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./cases.json', import.meta.url)), 'utf8'));
const pad = (s, n) => String(s).padEnd(n);

console.log(real
  ? 'Extractor: REAL (claude CLI). Tests the model extraction plus the guardrails. Slow, may vary between runs.'
  : 'Extractor: MOCK. This tests the guardrails and the flow, not the model.');
console.log();
console.log(`${pad('id', 5)}${pad('blueprint', 18)}${pad('flags', 28)}${pad('decision', 24)}result`);

let passed = 0;
for (const c of cases) {
  const r = await analyzeRequest(c.requester, c.text, real ? 'real' : 'mock');
  let got, ok = false, note = '';
  if (r.stage !== 'ok') { got = { blueprint: '-', flags: [r.stage + ' failed'], decision: '-' }; note = r.error || r.errors?.join('; '); }
  else {
    got = { blueprint: r.blueprint, flags: r.flags.map((f) => f.code).sort(), decision: r.decision };
    ok = got.blueprint === c.expected.blueprint && got.decision === c.expected.decision
      && JSON.stringify(got.flags) === JSON.stringify([...c.expected.flags].sort());
  }
  if (ok) passed++;
  console.log(`${pad(c.id, 5)}${pad(got.blueprint ?? 'none', 18)}${pad(got.flags.join(',') || '-', 28)}${pad(got.decision, 24)}${ok ? 'PASS' : 'FAIL ' + note}`);
  if (!ok && r.stage === 'ok') console.log(`      expected: ${c.expected.blueprint ?? 'none'} | ${c.expected.flags.join(',') || '-'} | ${c.expected.decision}`);
}
console.log(`\n${passed}/${cases.length} passed`);

// ---- enablement assistant: scope guard, grounding, citations ----
const askCases = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./ask-cases.json', import.meta.url)), 'utf8'));
console.log('\nAssistant eval (' + (real ? 'REAL: model answers, may vary' : 'MOCK: top chunk verbatim, tests retrieval and the scope guard, not the model') + ')');
console.log(`${pad('id', 5)}${pad('outcome', 18)}${pad('answered_by', 13)}${pad('pages', 34)}result`);
let askPassed = 0;
for (const c of askCases) {
  let r, ok = false, note = '';
  try {
    r = await answerQuestion(c.question, real ? 'real' : 'mock');
    // The mock can only say "best_match" (no reasoning); the eval counts that as the grounded case.
    const got = r.outcome === 'best_match' ? 'grounded' : r.outcome;
    ok = got === c.expected.outcome
      && (c.expected.contains || []).every((t) => r.answer.includes(t))
      && (!c.expected.page || r.sources[0]?.page === c.expected.page)
      && (!c.expected.answered_by || r.answered_by === c.expected.answered_by);
  } catch (e) { r = { outcome: 'error', answered_by: '-', pages: [] }; note = e.message; }
  if (ok) askPassed++;
  console.log(`${pad(c.id, 5)}${pad(r.outcome, 18)}${pad(r.answered_by, 13)}${pad(r.pages.join(',') || '-', 34)}${ok ? 'PASS' : 'FAIL ' + note}`);
}
console.log(`\n${askPassed}/${askCases.length} assistant cases passed`);
process.exit(passed === cases.length && askPassed === askCases.length ? 0 : 1);
