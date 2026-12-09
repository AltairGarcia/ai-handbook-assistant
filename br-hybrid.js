// Hybrid retrieval for the Portuguese corpus: BM25 (retrieveBr, unchanged) + cosine over saved embeddings,
// fused by Reciprocal Rank Fusion. Embeddings are computed offline by scripts/br-embed.js (Ollama, mxbai-embed-large)
// and read from data/br-embeddings.json, so measurement, tests and CI need no network and no extra packages.
// A question that is not in the file has no vector: hybrid then falls back to BM25 only (live embedding of new questions is not wired).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CORPUS_BR, retrieveBr } from './br.js';

export const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';
// EMBED_FILE env selects another embeddings file (e.g. data/br-embeddings-bge-m3.json); default stays the committed mxbai file.
export const EMBED_FILE = process.env.EMBED_FILE || 'data/br-embeddings.json';
export const RRF_K = 60;

export function loadEmbeddings(file = fileURLToPath(new URL(`./${EMBED_FILE}`, import.meta.url))) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
export function cosine(a, b) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return d / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
const toHit = (c) => ({ id: c.id, ids: c.ids, heading: c.heading, text: c.text });

// Semantic only: every section ranked by cosine to the question vector (ties by corpus order).
export function retrieveSemanticBr(qvec, k = 3, idx = CORPUS_BR, emb = loadEmbeddings()) {
  return idx.chunks.map((c, i) => ({ c, i, cos: cosine(qvec, emb.sections[c.id]) }))
    .sort((a, b) => b.cos - a.cos || a.i - b.i).slice(0, k)
    .map(({ c, cos }) => ({ ...toHit(c), score: +cos.toFixed(4), cosine: +cos.toFixed(4) }));
}

// Reciprocal Rank Fusion of two ranked id lists: score = sum_w w / (k + rank), rank starting at 1.
// Pure function of the ranks, so it is deterministic and easy to test. Ties break by the order of the first list, then the second.
export function rrf(lists, { k = RRF_K, weights = lists.map(() => 1) } = {}) {
  const score = new Map(), first = new Map();
  lists.forEach((ids, li) => ids.forEach((id, r) => {
    score.set(id, (score.get(id) || 0) + weights[li] / (k + r + 1));
    if (!first.has(id)) first.set(id, li * 1e6 + r);
  }));
  return [...score].sort((a, b) => b[1] - a[1] || first.get(a[0]) - first.get(b[0])).map(([id, s]) => ({ id, score: s }));
}

// Same interface as retrieveBr: top-k hits with id, ids, heading, text, score (here the RRF score).
// opts: { emb, prefixed (default true: mxbai query prefix), k (RRF), wBm25, wSem }.
// BM25 and semantic both rank the whole corpus (not only the top k) before fusing.
export function retrieveHybridBr(question, k = 3, idx = CORPUS_BR, opts = {}) {
  const { emb = loadEmbeddings(), prefixed = true, k: rrfK = RRF_K, wBm25 = 1, wSem = 1 } = opts;
  const q = emb.queries[question];
  const qvec = q ? (prefixed ? q.prefixed : q.plain) : null;
  const bm = retrieveBr(question, idx.chunks.length, idx);
  if (!qvec) return bm.slice(0, k);
  const sem = retrieveSemanticBr(qvec, idx.chunks.length, idx, emb);
  const byId = new Map(idx.chunks.map((c) => [c.id, c]));
  const bmRank = new Map(bm.map((h, i) => [h.id, i + 1])), semRank = new Map(sem.map((h, i) => [h.id, i + 1]));
  return rrf([bm.map((h) => h.id), sem.map((h) => h.id)], { k: rrfK, weights: [wBm25, wSem] }).slice(0, k)
    .map(({ id, score }) => ({ ...toHit(byId.get(id)), score: +score.toFixed(5), bm25_rank: bmRank.get(id) ?? null, semantic_rank: semRank.get(id) }));
}
