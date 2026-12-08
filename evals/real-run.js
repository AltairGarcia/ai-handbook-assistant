// One run of the assistant against the REAL model (local `claude` CLI): answerable and unanswerable questions.
// Reports: answered / declined, right-page citations, latency p50/p95 and tokens/cost per model call.
// Usage: node evals/real-run.js [--mock]   Writes evals/results/<date>-real-run.{json,txt} (real mode only).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { answerQuestion } from '../server.js';

const mode = process.argv.includes('--mock') ? 'mock' : 'real';
const read = (f) => JSON.parse(fs.readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8'));
const answerable = read('./retrieval-cases.json').cases;
const refusal = read('./refusal-cases.json');
const DECLINED = new Set(refusal.declined_outcomes);
const pct = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]; };

const rows = [];
for (const c of [...answerable.map((c) => ({ ...c, kind: 'answerable' })), ...refusal.cases]) {
  let r;
  try { r = await answerQuestion(c.question, mode); }
  catch (e) { r = { outcome: 'error', answered_by: '-', pages: [], answer: e.message.slice(0, 80) }; }
  const declined = DECLINED.has(r.outcome);
  const cited = [...String(r.answer).matchAll(/\[([^\]]+)\]/g)].flatMap((m) => m[1].split(',')).map((x) => x.trim().toLowerCase());
  const rightPage = c.pages ? c.pages.some((p) => cited.includes(p)) : null;
  rows.push({ id: c.id, kind: c.kind, outcome: r.outcome, answered_by: r.answered_by, declined, right_page: rightPage,
    latency_ms: r.latency_ms ?? null, tokens_in: r.usage?.tokens_in ?? null, tokens_out: r.usage?.tokens_out ?? null, cost_usd: r.usage?.cost_usd ?? null, model: r.usage?.model ?? null });
}

const ans = rows.filter((r) => r.kind === 'answerable'), un = rows.filter((r) => r.kind !== 'answerable');
const near = un.filter((r) => r.kind === 'near_miss'), off = un.filter((r) => r.kind === 'off_topic');
const calls = rows.filter((r) => r.latency_ms != null);
const lat = calls.map((r) => r.latency_ms), cost = calls.map((r) => r.cost_usd).filter((x) => x != null), tok = calls.map((r) => (r.tokens_in ?? 0) + (r.tokens_out ?? 0));
const summary = {
  date: new Date().toISOString().slice(0, 10), mode, model: calls.find((r) => r.model)?.model ?? null,
  answerable: { n: ans.length, answered: ans.filter((r) => !r.declined && r.outcome !== 'error').length, answered_right_page: ans.filter((r) => !r.declined && r.right_page).length, wrongly_declined: ans.filter((r) => r.declined).length },
  unanswerable: { n: un.length, declined: un.filter((r) => r.declined).length, near_miss_declined: `${near.filter((r) => r.declined).length}/${near.length}`, off_topic_declined: `${off.filter((r) => r.declined).length}/${off.length}` },
  model_calls: calls.length,
  latency_ms: { p50: pct(lat, 0.5), p95: pct(lat, 0.95), max: lat.length ? Math.max(...lat) : null },
  tokens_per_call_mean: tok.length ? Math.round(tok.reduce((a, b) => a + b, 0) / tok.length) : null,
  cost_usd_per_call_mean: cost.length ? +(cost.reduce((a, b) => a + b, 0) / cost.length).toFixed(4) : null,
  cost_usd_total: cost.length ? +cost.reduce((a, b) => a + b, 0).toFixed(4) : null,
  cost_note: 'cost_usd is the list-price figure the claude CLI reports, not an invoice',
};
const lines = rows.map((r) => `${r.id.padEnd(5)}${r.kind.padEnd(12)}${r.outcome.padEnd(17)}${r.answered_by.padEnd(7)}${r.declined ? 'declined ' : 'answered '}${r.right_page == null ? '' : r.right_page ? 'right-page ' : 'no-right-page '}${r.latency_ms != null ? `${(r.latency_ms / 1000).toFixed(1)}s ${r.tokens_in}+${r.tokens_out} tok US$${r.cost_usd}` : ''}`);
const text = [`Assistant run, mode=${mode}, ${summary.date}, model=${summary.model}`, ...lines, '', JSON.stringify(summary, null, 2)].join('\n');
console.log(text);
if (mode === 'real') {
  fs.mkdirSync(fileURLToPath(new URL('./results/', import.meta.url)), { recursive: true });
  fs.writeFileSync(fileURLToPath(new URL(`./results/${summary.date}-real-run.txt`, import.meta.url)), text + '\n');
  fs.writeFileSync(fileURLToPath(new URL(`./results/${summary.date}-real-run.json`, import.meta.url)), JSON.stringify({ summary, rows }, null, 2) + '\n');
}
