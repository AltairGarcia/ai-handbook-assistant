import test from 'node:test';
import assert from 'node:assert/strict';
import { score, bm25Pages, baselinePages, randomRecall, THRESHOLD, RETRIEVAL } from '../evals/retrieval.js';

test('retrieval: BM25 meets the gate and beats the baseline and random pages', () => {
  const b = score(bm25Pages), z = score(baselinePages);
  assert.ok(b.recall >= THRESHOLD.recall, `recall@3 ${b.recall}`);
  assert.ok(b.mrr >= THRESHOLD.mrr, `MRR ${b.mrr}`);
  assert.ok(b.recall > z.recall && b.mrr > z.mrr, 'BM25 must beat the title-overlap baseline');
  assert.ok(b.recall > randomRecall(), 'BM25 must beat random pages');
});

test('retrieval: the gate fails for a broken ranker (the metric can go red)', () => {
  const broken = (q, k) => bm25Pages(q, 10).reverse().slice(0, k); // worst pages first
  const r = score(broken);
  assert.ok(r.recall < THRESHOLD.recall || r.mrr < THRESHOLD.mrr);
});

test('retrieval: every case names a real handbook page and none is duplicated', () => {
  const pages = new Set(['access-and-roles', 'blueprints', 'data-classes', 'faq', 'how-to-request', 'lifecycle', 'measuring-value']);
  const ids = RETRIEVAL.cases.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of RETRIEVAL.cases) for (const p of c.pages) assert.ok(pages.has(p), `${c.id}: ${p}`);
});
