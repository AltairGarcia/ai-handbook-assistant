// Word overlap between each question and its right article(s), with the repository's own Portuguese tokenizer:
// share of the question's distinct tokens that also appear in the right article. High overlap = easy for keyword search.
import fs from 'node:fs';
import { CORPUS_BR, tokenizePt } from '../br.js';
const text = new Map(CORPUS_BR.chunks.map((c) => [c.id, `${c.heading} ${c.text}`]));
const share = (q, ids) => { const qt = [...new Set(tokenizePt(q))]; const at = new Set(ids.flatMap((i) => tokenizePt(text.get(i) || ''))); return qt.length ? qt.filter((w) => at.has(w)).length / qt.length : 0; };
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
for (const f of ['br-cases.json', 'br-heldout-cases.json']) {
  const c = JSON.parse(fs.readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'));
  const v = c.answerable.map((x) => share(x.question, x.ids));
  console.log(`${f.padEnd(24)} n=${v.length}  median ${med(v).toFixed(2)}  mean ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)}`);
}
