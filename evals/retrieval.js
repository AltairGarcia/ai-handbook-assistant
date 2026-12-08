// Retrieval quality: recall@k and MRR by page, for BM25 and for a naive baseline (page title + headings overlap).
// A case is a hit when any of its expected pages is among the pages of the top-k results.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { retrieve, tokenize, loadHandbook } from '../server.js';

export const RETRIEVAL = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./retrieval-cases.json', import.meta.url)), 'utf8'));

const uniq = (xs) => [...new Set(xs)];

export function bm25Pages(question, k) {
  return uniq(retrieve(question, 50).map((c) => c.page)).slice(0, k);
}

// Baseline: rank pages by how many question terms appear in the page title and section headings. Ties keep page order.
export function baselinePages(question, k, hb = loadHandbook()) {
  const q = new Set(tokenize(question));
  const byPage = new Map();
  for (const c of hb.chunks) {
    const s = byPage.get(c.page) || new Set(tokenize(c.title));
    for (const t of tokenize(c.heading)) s.add(t);
    byPage.set(c.page, s);
  }
  return [...byPage.entries()]
    .map(([page, terms]) => ({ page, score: [...q].filter((t) => terms.has(t)).length }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((p) => p.page)
    .slice(0, k);
}

export function score(rank, cases = RETRIEVAL.cases, k = RETRIEVAL.k) {
  let hits = 0, rr = 0;
  const rows = cases.map((c) => {
    const ranked = rank(c.question, 10);
    const pos = ranked.findIndex((p) => c.pages.includes(p));
    const hit = pos >= 0 && pos < k;
    if (hit) hits++;
    if (pos >= 0) rr += 1 / (pos + 1);
    return { id: c.id, hit, pos: pos >= 0 ? pos + 1 : null, top: ranked.slice(0, k), paraphrase: !!c.paraphrase };
  });
  const top1 = rows.filter((r) => r.pos === 1).length;
  return { recall: hits / cases.length, mrr: rr / cases.length, hit1: top1 / cases.length, hits, top1, n: cases.length, rows };
}

// Expected recall@k if pages were picked at random (no search at all): the floor any method must beat.
export function randomRecall(cases = RETRIEVAL.cases, k = RETRIEVAL.k, nPages = loadHandbook().pages.length) {
  const C = (n, r) => (r < 0 || r > n ? 0 : [...Array(r)].reduce((a, _, i) => (a * (n - i)) / (i + 1), 1));
  return cases.reduce((s, c) => s + 1 - C(nPages - c.pages.length, k) / C(nPages, k), 0) / cases.length;
}

// Gate: measured on 2026-12-08 (first run). Do not get worse.
export const THRESHOLD = { recall: 1.0, mrr: 0.95 };
