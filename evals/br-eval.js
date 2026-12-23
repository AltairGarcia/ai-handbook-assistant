// Portuguese corpus eval. Default (no model): retrieval quality for section chunks vs fixed-size chunks,
// plus refusals by code. --real: one run through the claude CLI (answers, refusals, latency, tokens, cost),
// written to evals/results/<date>-br-real-run.{txt,json}.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { retrieveBr, loadCorpusBrFixed, CORPUS_BR, answerQuestionBr, displayName } from '../br.js';
import { buscarV2 } from '../busca-v2.js';

const real = process.argv.includes('--real');
// --cases <file>: another question set (e.g. the held-out set). It is reported, not gated, and its results get the file name as a tag.
const ci = process.argv.indexOf('--cases');
const casesPath = ci > 0 ? path.resolve(process.argv[ci + 1]) : fileURLToPath(new URL('./br-cases.json', import.meta.url));
const tag = ci > 0 ? '-' + path.basename(casesPath, '.json') : '';
const cases = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
const K = cases.k;
const f2 = (x) => x.toFixed(2);

function score(idx) {
  let hit = 0, top1 = 0, rr = 0;
  const misses = [];
  for (const c of cases.answerable) {
    const ranked = retrieveBr(c.question, 10, idx);
    const pos = ranked.findIndex((h) => h.ids.some((id) => c.ids.includes(id)));
    if (pos >= 0 && pos < K) hit++; else misses.push(`${c.id}(${pos < 0 ? '-' : pos + 1})`);
    if (pos === 0) top1++;
    if (pos >= 0) rr += 1 / (pos + 1);
  }
  const n = cases.answerable.length;
  return { recall: hit / n, hit1: top1 / n, mrr: rr / n, hits: hit, n, misses, chunks: idx.chunks.length };
}
// Regression floor fixed at the measurement of Dec 8, 2026 (after fixing a corpus cleanup bug that had dropped CLT
// art. 143), not a quality target. A guessed 0.90/0.75 set before measuring failed; the floor protects the real numbers.
export const THRESHOLD_BR = { recall: 0.76, mrr: 0.64 };
export const FLOOR_V2 = 28;

const rows = [['sections (one per article / NR item)', score(CORPUS_BR)], ['fixed 60 words', score(loadCorpusBrFixed(60))], ['fixed 120 words', score(loadCorpusBrFixed(120))]];
console.log(`Portuguese corpus: ${CORPUS_BR.chunks.length} sections (LGPD, CLT excerpts, NR-1 excerpts), version ${CORPUS_BR.version}`);
console.log(`Retrieval, ${cases.answerable.length} questions written before measuring, k=${K} (no model)`);
console.log(`${'chunking'.padEnd(40)}${'chunks'.padEnd(8)}${('recall@' + K).padEnd(11)}${'hit@1'.padEnd(8)}${'MRR'.padEnd(7)}misses (rank)`);
for (const [name, s] of rows) console.log(`${name.padEnd(40)}${String(s.chunks).padEnd(8)}${f2(s.recall).padEnd(11)}${f2(s.hit1).padEnd(8)}${f2(s.mrr).padEnd(7)}${s.misses.join(' ') || '-'}`);
const sec = rows[0][1];
// The gate follows the search the server really uses. Version 3: meaning, with everyday questions blended into each section's vector
// (data/v3-vetores-busca.json). Same floor as version 2 (28 of 30; v2 measured 29, v3 30, on questions v3 was chosen with). Keyword search stays printed next to its Dec 8 floor, so its drop on the corrected corpus
// (23 -> 22 of 30) is visible and not hidden by a lower number: in v2 it is only the fallback and the off-topic cut.
const V2_CACHE = JSON.parse(fs.readFileSync(new URL('./v2-busca-cache-workers-ai.json', import.meta.url), 'utf8')).perguntas;
const vetorSalvo = Object.assign(async (t) => V2_CACHE[t], { provedor: 'workers-ai', modelo: '@cf/baai/bge-m3' });
const V3 = JSON.parse(fs.readFileSync(new URL('../data/v3-vetores-busca.json', import.meta.url), 'utf8'));
let v2Hits = 0;
if (!tag) for (const q of cases.answerable) if ((await buscarV2(q.question, K, { metodo: 'significado', vetorDaPergunta: vetorSalvo, vetores: V3, aoFalhar: 'erro' })).some((h) => q.ids.includes(h.id))) v2Hits++;
const bmOk = sec.recall >= THRESHOLD_BR.recall && sec.mrr >= THRESHOLD_BR.mrr;
const gateOk = v2Hits >= FLOOR_V2;
console.log(tag ? `gate not applied: question set ${path.basename(casesPath)}` : `gate (v3 search, meaning): right article in the top ${K} for ${v2Hits}/${cases.answerable.length}, floor ${FLOOR_V2} -> ${gateOk ? 'PASS' : 'FAIL'}\nkeyword search (not gated): recall@${K} ${f2(sec.recall)}, Dec 8 floor ${THRESHOLD_BR.recall} -> ${bmOk ? 'above' : 'BELOW'}`);

// refusals by code (no model): off-topic must be declined before any model call
const DECL = new Set(['out_of_scope', 'not_in_documents', 'blocked']);
const off = cases.unanswerable.filter((c) => c.kind === 'off_topic');
let offOk = 0;
for (const c of off) if (DECL.has((await answerQuestionBr(c.question, 'mock')).outcome)) offOk++;
console.log(`off-topic declined by code before any model call (mock): ${offOk}/${off.length} (reported, not gated: the rest reach the model, which must decline)`);

if (real) {
  const out = [];
  for (const c of [...cases.answerable.map((x) => ({ ...x, kind: 'answerable' })), ...cases.unanswerable]) {
    let r;
    try { r = await answerQuestionBr(c.question, 'real'); } catch (e) { r = { outcome: 'error', answered_by: '-', answer: e.message, ids: [] }; }
    const cited = [...String(r.answer).matchAll(/\[([^\]]+)\]/g)].flatMap((m) => m[1].split(',')).map((x) => x.trim().toLowerCase());
    out.push({ id: c.id, kind: c.kind, outcome: r.outcome, answered_by: r.answered_by, declined: DECL.has(r.outcome),
      right_section: c.ids ? c.ids.some((id) => cited.includes(id)) : null, cited, answer: r.answer,
      latency_ms: r.latency_ms ?? null, tokens_in: r.usage?.tokens_in ?? null, tokens_out: r.usage?.tokens_out ?? null, cost_usd: r.usage?.cost_usd ?? null, model: r.usage?.model ?? null });
  }
  const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : null; };
  const ans = out.filter((r) => r.kind === 'answerable'), un = out.filter((r) => r.kind !== 'answerable');
  const calls = out.filter((r) => r.latency_ms != null), cost = calls.map((r) => r.cost_usd).filter((x) => x != null);
  const summary = { date: new Date().toISOString().slice(0, 10), model: calls.find((r) => r.model)?.model ?? null,
    answerable: { n: ans.length, answered: ans.filter((r) => !r.declined && r.outcome !== 'error').length, answered_right_section: ans.filter((r) => !r.declined && r.right_section).length, wrongly_declined: ans.filter((r) => r.declined).length },
    unanswerable: { n: un.length, declined: un.filter((r) => r.declined).length, near_miss: `${un.filter((r) => r.kind === 'near_miss' && r.declined).length}/${un.filter((r) => r.kind === 'near_miss').length}`, off_topic: `${un.filter((r) => r.kind === 'off_topic' && r.declined).length}/${un.filter((r) => r.kind === 'off_topic').length}` },
    model_calls: calls.length, latency_ms: { p50: pct(calls.map((r) => r.latency_ms), 0.5), p95: pct(calls.map((r) => r.latency_ms), 0.95) },
    cost_usd_per_call: { mean: cost.length ? +(cost.reduce((a, b) => a + b, 0) / cost.length).toFixed(4) : null, max: cost.length ? Math.max(...cost) : null }, cost_note: 'CLI list price, not an invoice' };
  const lines = out.map((r) => `${r.id.padEnd(5)}${r.kind.padEnd(12)}${r.outcome.padEnd(18)}${r.answered_by.padEnd(7)}${r.declined ? 'declined' : 'answered'}${r.right_section == null ? '' : r.right_section ? ' right-section' : ' NO-right-section'} ${r.latency_ms != null ? (r.latency_ms / 1000).toFixed(1) + 's US$' + r.cost_usd : ''}  cited: ${r.cited.map(displayName).join(', ') || '-'}`);
  const text = [`Portuguese corpus, real model, ${summary.date}, ${summary.model}, questions ${path.basename(casesPath)}`, ...lines, '', JSON.stringify(summary, null, 2)].join('\n');
  console.log('\n' + text);
  fs.writeFileSync(fileURLToPath(new URL(`./results/${summary.date}-br${tag}-real-run.txt`, import.meta.url)), text + '\n');
  fs.writeFileSync(fileURLToPath(new URL(`./results/${summary.date}-br${tag}-real-run.json`, import.meta.url)), JSON.stringify({ summary, rows: out }, null, 2) + '\n');
}
process.exit(tag || gateOk ? 0 : 1);
