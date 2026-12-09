// Precompute embeddings for the Portuguese corpus (138 sections) and the 40 eval questions with a local Ollama.
// Needs Ollama running (default http://localhost:11434) with mxbai-embed-large. Run once, commit data/br-embeddings.json.
// Everything else (measurement, tests, CI) reads the saved file and needs no network.
//   node scripts/br-embed.js
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CORPUS_BR } from '../br.js';
import { QUERY_PREFIX, EMBED_FILE } from '../br-hybrid.js';

const URL_EMBED = (process.env.OLLAMA_URL || 'http://localhost:11434') + '/api/embed';
// EMBED_MODEL picks the model (default mxbai-embed-large, as before). Each model is used as its model card recommends:
//   mxbai-embed-large: query prefix QUERY_PREFIX, context 512 tokens (ollama truncates silently).
//   bge-m3: NO query prefix, context up to 8192 tokens. ollama's modelfile has no num_ctx for it, so num_ctx is set to 8192
//           explicitly and truncate=false, so a section that does not fit raises an error instead of being cut silently.
// Usage: EMBED_MODEL=bge-m3 EMBED_FILE=data/br-embeddings-bge-m3.json node scripts/br-embed.js
const MODEL = process.env.EMBED_MODEL || 'mxbai-embed-large';
const IS_BGE = MODEL.startsWith('bge-m3');
const PREFIX = IS_BGE ? '' : QUERY_PREFIX;
const EXTRA = IS_BGE ? { options: { num_ctx: 8192 }, truncate: false } : {};
let maxTokens = 0;
const r5 = (v) => v.map((x) => +x.toFixed(5));
// One text per request so prompt_eval_count is the token count of that text (reported as max, to show nothing was cut).
async function embed(texts) {
  const out = [];
  for (const t of texts) {
    const res = await fetch(URL_EMBED, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: MODEL, input: [t], ...EXTRA }) });
    if (!res.ok) throw new Error(`ollama ${res.status}: ${await res.text()}`);
    const j = await res.json();
    maxTokens = Math.max(maxTokens, j.prompt_eval_count || 0);
    out.push(j.embeddings[0]);
  }
  return out;
}

const cases = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./../evals/br-cases.json', import.meta.url)), 'utf8'));
const questions = [...cases.answerable, ...cases.unanswerable].map((c) => c.question);

// Same text BM25 indexes: heading + section text. (mxbai window is 512 tokens: longer sections are truncated by Ollama; bge-m3 runs with num_ctx 8192 and truncate=false.)
const secVecs = await embed(CORPUS_BR.chunks.map((c) => `${c.heading} ${c.text}`));
const secMaxTokens = maxTokens;
const plain = await embed(questions);
const prefixed = PREFIX ? await embed(questions.map((q) => PREFIX + q)) : plain; // bge-m3: no prefix, so 'prefixed' is the same vector as 'plain'

const data = {
  model: MODEL, dim: secVecs[0].length, rounding: '5 decimals', query_prefix: PREFIX, max_section_tokens: secMaxTokens, num_ctx: IS_BGE ? 8192 : 'model default',
  corpus_version: CORPUS_BR.version,
  sections: Object.fromEntries(CORPUS_BR.chunks.map((c, i) => [c.id, r5(secVecs[i])])),
  queries: Object.fromEntries(questions.map((q, i) => [q, { plain: r5(plain[i]), prefixed: r5(prefixed[i]) }])),
};
fs.writeFileSync(fileURLToPath(new URL(`./../${EMBED_FILE}`, import.meta.url)), JSON.stringify(data) + '\n');
console.log(`wrote ${EMBED_FILE}: ${secVecs.length} sections + ${questions.length} questions x 2 (plain, prefixed), dim ${data.dim}, corpus ${data.corpus_version}, model ${MODEL}, longest section ${secMaxTokens} tokens`);
