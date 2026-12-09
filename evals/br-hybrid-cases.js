// For the questions where BM25 misses the right section in the top 3: question, right section, top 3 of BM25 and of the semantic ranking.
// Reads the saved embeddings (EMBED_FILE env, default data/br-embeddings.json): no network, no Ollama.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CORPUS_BR, retrieveBr } from '../br.js';
import { loadEmbeddings, retrieveSemanticBr } from '../br-hybrid.js';

const cases = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./br-cases.json', import.meta.url)), 'utf8'));
const emb = loadEmbeddings();
const words = (c) => c.text.split(/\s+/).length;
const fmt = (hs) => hs.map((h) => `${h.id} (${words(h)}w)`).join(' | ');
console.log(`embeddings ${emb.model}; BM25 misses at k=${cases.k}`);
for (const c of cases.answerable) {
  const bm = retrieveBr(c.question, CORPUS_BR.chunks.length, CORPUS_BR), sem = retrieveSemanticBr(emb.queries[c.question].plain, CORPUS_BR.chunks.length, CORPUS_BR, emb);
  const rk = (l) => { const p = l.findIndex((h) => h.ids.some((id) => c.ids.includes(id))); return p < 0 ? '-' : p + 1; };
  if (rk(bm) !== '-' && rk(bm) <= cases.k) continue;
  const right = CORPUS_BR.chunks.find((x) => c.ids.includes(x.id));
  console.log(`\n${c.id}  ${c.question}\n  right: ${c.ids.join(',')} (${words(right)}w)  rank: BM25 ${rk(bm)} | semantic ${rk(sem)}\n  BM25 top3: ${fmt(bm.slice(0, 3))}\n  sem  top3: ${fmt(sem.slice(0, 3))}`);
}
