// Vetores da busca da versão 3: para cada trecho, metade o texto da lei, metade a média das 8 perguntas de gente comum
// (data/v3-perguntas.json). O peso foi escolhido em evals/v3-busca-eval.js. Mesmo tamanho dos vetores da v2: nada muda no Worker.
//   node scripts/v3-vetores-busca.mjs && node scripts/corpus-br/gen-live-vetores.mjs data/v3-vetores-busca.json
import fs from 'node:fs';
const PESO = 0.5;
const lei = JSON.parse(fs.readFileSync('data/v2-vetores-workers-ai.json', 'utf8')), per = JSON.parse(fs.readFileSync('data/v3-perguntas-vetores.json', 'utf8')).vetores;
const norma = (v) => { const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)); return v.map((x) => x / n); };
const abrir = (b) => norma([...new Int8Array(new Uint8Array(Buffer.from(b, 'base64')).buffer)]);
const trechos = {};
for (const id of Object.keys(lei.trechos)) {
  const ps = per[id].map(abrir), l = norma(lei.trechos[id]), m = norma(l.map((_, k) => ps.reduce((s, v) => s + v[k], 0)));
  trechos[id] = norma(l.map((x, k) => (1 - PESO) * x + PESO * m[k])).map((x) => +x.toFixed(5));
}
const { tokens, tokens_max, nota, ...meta } = lei;
fs.writeFileSync('data/v3-vetores-busca.json', JSON.stringify({ ...meta, texto: `metade a lei (heading + text), metade a média de 8 perguntas de gente comum (peso ${PESO})`, gerado_em: '2026-12-23', trechos }) + '\n');
console.log(`data/v3-vetores-busca.json: ${Object.keys(trechos).length} trechos`);
