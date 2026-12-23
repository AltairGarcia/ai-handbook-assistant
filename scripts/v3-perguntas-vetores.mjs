// Vetores (bge-m3, Workers AI pela sonda local) das perguntas de gente comum por trecho: data/v3-perguntas.json -> data/v3-perguntas-vetores.json.
// Retoma de onde parou. int8 por vetor (escala própria), em base64: 1.120 vetores cabem em ~1,5 MB.
//   node scripts/v3-perguntas-vetores.mjs
import fs from 'node:fs';
import { adaptadorWorkersAI } from '../busca-v2.js';
import { aiPorHttp } from './v2-sonda-workers-ai/cliente.js';
const ad = adaptadorWorkersAI(aiPorHttp()), P = JSON.parse(fs.readFileSync('data/v3-perguntas.json', 'utf8')).trechos, F = 'data/v3-perguntas-vetores.json';
const out = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, 'utf8')) : { provedor: 'workers-ai', modelo: '@cf/baai/bge-m3', dim: 1024, formato: 'int8 por vetor, base64; o valor é proporcional (só o cosseno importa)', vetores: {} };
const int8 = (v) => { const m = Math.max(...v.map(Math.abs)); return Buffer.from(Int8Array.from(v, (x) => Math.round(127 * x / m)).buffer).toString('base64'); };
const fila = Object.entries(P).flatMap(([id, qs]) => qs.map((q, i) => ({ id, i, q }))).filter(({ id, i }) => !out.vetores[id]?.[i]);
const fim = Date.now() + 80_000; let n = 0;
await Promise.all(Array.from({ length: 10 }, async () => { for (let x; Date.now() < fim && (x = fila.shift());) { (out.vetores[x.id] ??= [])[x.i] = int8((await ad.detalhe(x.q)).vetor); n++; } }));
fs.writeFileSync(F, JSON.stringify(out) + '\n');
console.log(`gerados agora ${n}, faltam ${fila.length}`);
