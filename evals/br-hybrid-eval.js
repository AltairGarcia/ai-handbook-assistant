// Retrieval measurement without a model: BM25 vs semantic only vs hybrid (RRF), same 30 questions, k=3.
// Reads the saved embeddings (data/br-embeddings.json): no network, no Ollama.
//
// Configuration chosen BEFORE looking at any result (and not changed after):
//   PRIMARY = RRF k=60, equal weights (BM25 1 : semantic 1), mxbai-embed-large with the recommended query prefix.
//   Why: k=60 is the published default and equal weights add no tuned parameter (30 questions are too few to tune on without
//   fitting the test set); the prefix is what the model card recommends for retrieval queries. The other rows are reported, not selected from.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CORPUS_BR, retrieveBr } from '../br.js';
import { loadEmbeddings, retrieveSemanticBr, retrieveHybridBr } from '../br-hybrid.js';

export const PRIMARY = { prefixed: true, k: 60, wBm25: 1, wSem: 1 };
const cases = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./br-cases.json', import.meta.url)), 'utf8'));
const emb = loadEmbeddings();
const K = cases.k, N = CORPUS_BR.chunks.length, f2 = (x) => x.toFixed(2);

export function measure(rank) {
  let hit = 0, top1 = 0, rr = 0;
  const misses = [], ranks = {};
  for (const c of cases.answerable) {
    const pos = rank(c.question).findIndex((h) => h.ids.some((id) => c.ids.includes(id)));
    ranks[c.id] = pos < 0 ? null : pos + 1;
    if (pos >= 0 && pos < K) hit++; else misses.push(`${c.id}(${pos < 0 ? '-' : pos + 1})`);
    if (pos === 0) top1++;
    if (pos >= 0 && pos < 10) rr += 1 / (pos + 1); // MRR cut at rank 10, as in evals/br-eval.js, so the BM25 row matches the gate number
  }
  const n = cases.answerable.length;
  return { recall: hit / n, hits: hit, hit1: top1 / n, top1, mrr: rr / n, n, misses, ranks };
}
const qv = (pre) => (q) => emb.queries[q][pre ? 'prefixed' : 'plain'];
const hyb = (o) => (q) => retrieveHybridBr(q, N, CORPUS_BR, { emb, ...o });
export const ROWS = [
  ['BM25 only (current)', (q) => retrieveBr(q, N, CORPUS_BR)],
  ['semantic only, with prefix', (q) => retrieveSemanticBr(qv(true)(q), N, CORPUS_BR, emb)],
  ['semantic only, no prefix', (q) => retrieveSemanticBr(qv(false)(q), N, CORPUS_BR, emb)],
  ['HYBRID RRF k=60 1:1, with prefix (PRIMARY)', hyb(PRIMARY)],
  ['hybrid RRF k=60 1:1, no prefix', hyb({ ...PRIMARY, prefixed: false })],
  ['hybrid RRF k=60 BM25 2 : sem 1, with prefix', hyb({ ...PRIMARY, wBm25: 2 })],
  ['hybrid RRF k=60 BM25 1 : sem 2, with prefix', hyb({ ...PRIMARY, wSem: 2 })],
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`Portuguese corpus, ${N} sections, embeddings ${emb.model} (corpus ${emb.corpus_version}); ${cases.answerable.length} questions, k=${K}, no model, no network`);
  console.log(`${'retrieval'.padEnd(46)}${('recall@' + K).padEnd(14)}${'hit@1'.padEnd(11)}${'MRR'.padEnd(7)}misses (rank of the right section)`);
  const res = ROWS.map(([name, rank]) => [name, measure(rank)]);
  for (const [name, s] of res) console.log(`${name.padEnd(46)}${(f2(s.recall) + ' (' + s.hits + '/' + s.n + ')').padEnd(14)}${(f2(s.hit1) + ' (' + s.top1 + ')').padEnd(11)}${f2(s.mrr).padEnd(7)}${s.misses.join(' ') || '-'}`);
  const b = res[0][1], h = res[3][1];
  console.log(`\nB16 / B19 right-section rank: BM25 ${b.ranks.B16 ?? '-'} / ${b.ranks.B19 ?? '-'}; semantic(prefix) ${res[1][1].ranks.B16 ?? '-'} / ${res[1][1].ranks.B19 ?? '-'}; hybrid(primary) ${h.ranks.B16 ?? '-'} / ${h.ranks.B19 ?? '-'}`);
  const lost = cases.answerable.filter((c) => b.ranks[c.id] != null && b.ranks[c.id] <= K && !(h.ranks[c.id] != null && h.ranks[c.id] <= K)).map((c) => c.id);
  const gained = cases.answerable.filter((c) => !(b.ranks[c.id] != null && b.ranks[c.id] <= K) && h.ranks[c.id] != null && h.ranks[c.id] <= K).map((c) => c.id);
  console.log(`hybrid(primary) vs BM25 in top ${K}: gained ${gained.join(' ') || '-'}; lost ${lost.join(' ') || '-'}`);
  const ranksTable = cases.answerable.map((c) => `${c.id}: bm25 ${b.ranks[c.id] ?? '-'} | sem ${res[1][1].ranks[c.id] ?? '-'} | hyb ${h.ranks[c.id] ?? '-'}`);
  if (process.argv.includes('--ranks')) console.log('\n' + ranksTable.join('\n'));
}
