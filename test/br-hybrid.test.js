import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CORPUS_BR, retrieveBr } from '../br.js';
import { rrf, cosine, loadEmbeddings, retrieveSemanticBr, retrieveHybridBr, QUERY_PREFIX } from '../br-hybrid.js';
import { measure, ROWS } from '../evals/br-hybrid-eval.js';

const cases = JSON.parse(fs.readFileSync(new URL('../evals/br-cases.json', import.meta.url), 'utf8'));
const emb = loadEmbeddings();
const all = [...cases.answerable, ...cases.unanswerable].map((c) => c.question);

test('rrf: sum of 1/(k+rank), deterministic, ties by first list order', () => {
  const r = rrf([['a', 'b', 'c'], ['c', 'b', 'd']], { k: 60 });
  assert.deepEqual(r.map((x) => x.id), ['c', 'b', 'a', 'd']);
  assert.ok(Math.abs(r[0].score - (1 / 63 + 1 / 61)) < 1e-12); // c: rank 3 and rank 1 (just above b: 1/62 + 1/62)
  assert.ok(Math.abs(r[1].score - (1 / 62 + 1 / 62)) < 1e-12); // b: rank 2 in both lists
  assert.deepEqual(rrf([['x', 'y'], ['y', 'x']]).map((x) => x.id), ['x', 'y']); // exact tie -> first list wins
  assert.deepEqual(rrf([['a', 'b'], ['b', 'a']], { weights: [1, 3] }).map((x) => x.id), ['b', 'a']);
  assert.deepEqual(rrf([]), []);
});

test('cosine basics', () => {
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.ok(Math.abs(cosine([1, 2], [2, 4]) - 1) < 1e-12);
});

test('saved embeddings match the corpus and the eval questions (rerun scripts/br-embed.js if this fails)', () => {
  assert.equal(emb.corpus_version, CORPUS_BR.version);
  assert.equal(emb.query_prefix, QUERY_PREFIX);
  assert.equal(Object.keys(emb.sections).length, CORPUS_BR.chunks.length);
  for (const c of CORPUS_BR.chunks) assert.equal(emb.sections[c.id].length, emb.dim, c.id);
  for (const q of all) { assert.equal(emb.queries[q].plain.length, emb.dim); assert.equal(emb.queries[q].prefixed.length, emb.dim); }
});

test('hybrid has the retrieveBr interface and stays deterministic', () => {
  const q = cases.answerable[0].question;
  const a = retrieveHybridBr(q, 3), b = retrieveHybridBr(q, 3);
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  for (const h of a) assert.ok(h.id && Array.isArray(h.ids) && h.text && typeof h.score === 'number');
  assert.ok(a[0].score >= a[1].score && a[1].score >= a[2].score);
  assert.equal(a[0].id, 'clt-art-58'); // B01
});

test('hybrid with semantic weight 0 is exactly the BM25 order; a question without a saved vector falls back to BM25', () => {
  for (const c of cases.answerable.slice(0, 10)) {
    const ids = retrieveBr(c.question, 10).map((h) => h.id);
    assert.deepEqual(retrieveHybridBr(c.question, 10, CORPUS_BR, { wSem: 0 }).map((h) => h.id).slice(0, ids.length), ids, c.id);
  }
  const unseen = 'Pergunta que não está no arquivo de embeddings sobre jornada de trabalho';
  assert.deepEqual(retrieveHybridBr(unseen, 3), retrieveBr(unseen, 3));
});

test('semantic retrieval ranks every section; the BM25 path is untouched', () => {
  const s = retrieveSemanticBr(emb.queries[all[0]].prefixed, 200);
  assert.equal(s.length, CORPUS_BR.chunks.length);
  assert.ok(s[0].cosine >= s[1].cosine);
  assert.equal(retrieveBr(cases.answerable[1].question, 1)[0].id, 'clt-art-59'); // B02
});

test('measured numbers from the saved embeddings, pinned (characterisation of Dec 9, 2026, not a quality target)', () => {
  const m = Object.fromEntries(ROWS.map(([name, rank]) => [name, measure(rank)]));
  const bm = m['BM25 only (current)'], sem = m['semantic only, with prefix'], hy = m['HYBRID RRF k=60 1:1, with prefix (PRIMARY)'];
  assert.deepEqual([bm.hits, bm.top1], [23, 16]);
  assert.deepEqual([sem.hits, sem.top1], [18, 13]);
  assert.deepEqual([hy.hits, hy.top1], [21, 14]);
  assert.equal(hy.ranks.B19, 29); // the "vazamento" x "incidente" case is NOT fixed by the hybrid
  assert.equal(hy.ranks.B16, 14);
});
