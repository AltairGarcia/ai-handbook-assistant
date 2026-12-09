// Precompute embeddings for the Portuguese corpus (138 sections) and the 40 eval questions with a local Ollama.
// Needs Ollama running (default http://localhost:11434) with mxbai-embed-large. Run once, commit data/br-embeddings.json.
// Everything else (measurement, tests, CI) reads the saved file and needs no network.
//   node scripts/br-embed.js
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CORPUS_BR } from '../br.js';
import { QUERY_PREFIX, EMBED_FILE } from '../br-hybrid.js';

const URL_EMBED = (process.env.OLLAMA_URL || 'http://localhost:11434') + '/api/embed';
const MODEL = 'mxbai-embed-large';
const r5 = (v) => v.map((x) => +x.toFixed(5));
async function embed(texts) {
  const out = [];
  for (let i = 0; i < texts.length; i += 16) {
    const res = await fetch(URL_EMBED, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: MODEL, input: texts.slice(i, i + 16) }) });
    if (!res.ok) throw new Error(`ollama ${res.status}: ${await res.text()}`);
    out.push(...(await res.json()).embeddings);
  }
  return out;
}

const cases = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./../evals/br-cases.json', import.meta.url)), 'utf8'));
const questions = [...cases.answerable, ...cases.unanswerable].map((c) => c.question);

// Same text BM25 indexes: heading + section text. (Window of the model is 512 tokens: the longest sections are truncated by Ollama.)
const secVecs = await embed(CORPUS_BR.chunks.map((c) => `${c.heading} ${c.text}`));
const plain = await embed(questions);
const prefixed = await embed(questions.map((q) => QUERY_PREFIX + q));

const data = {
  model: MODEL, dim: secVecs[0].length, rounding: '5 decimals', query_prefix: QUERY_PREFIX,
  corpus_version: CORPUS_BR.version,
  sections: Object.fromEntries(CORPUS_BR.chunks.map((c, i) => [c.id, r5(secVecs[i])])),
  queries: Object.fromEntries(questions.map((q, i) => [q, { plain: r5(plain[i]), prefixed: r5(prefixed[i]) }])),
};
fs.writeFileSync(fileURLToPath(new URL(`./../${EMBED_FILE}`, import.meta.url)), JSON.stringify(data) + '\n');
console.log(`wrote ${EMBED_FILE}: ${secVecs.length} sections + ${questions.length} questions x 2 (plain, prefixed), dim ${data.dim}, corpus ${data.corpus_version}`);
