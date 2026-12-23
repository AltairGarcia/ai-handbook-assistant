// Escolha da busca da versão 3, sem IA e sem rede, pela regra de evals/v3-2026-12-23/ADENDO-busca.md: só com as 90 perguntas já usadas.
//   node evals/v3-busca-eval.js            escolhe nas antigas
//   node evals/v3-busca-eval.js --novas    depois da escolha: mostra também a contagem nas 110 novas (não serve para escolher)
import fs from 'node:fs';
import { cosseno } from '../busca-v2.js';
const ler = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
const LEI = ler('../data/v2-vetores-workers-ai.json').trechos, Q = ler('../data/v3-perguntas-vetores.json').vetores;
const cache = Object.assign({}, ...['./v2-busca-cache-workers-ai.json', './v2-heldout-cache-workers-ai.json', './v3-cache-workers-ai.json'].map((f) => ler(f).perguntas));
const norma = (v) => { const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)); return v.map((x) => x / n); };
const abrir = (b) => norma([...new Int8Array(new Uint8Array(Buffer.from(b, 'base64')).buffer)]);
const ids = Object.keys(LEI), lei = {}, per = {}, med = {};
for (const id of ids) { lei[id] = norma(LEI[id]); per[id] = Q[id].map(abrir); med[id] = norma(per[id][0].map((_, k) => per[id].reduce((s, v) => s + v[k], 0))); }
const soma = (a, b, p) => norma(a.map((x, k) => (1 - p) * x + p * b[k]));
const pre = Object.fromEntries([0.3, 0.5, 0.7].map((p) => [p, Object.fromEntries(ids.map((id) => [id, soma(lei[id], med[id], p)]))]));
const NOTA = { lei: (q, id) => cosseno(q, lei[id]), ...Object.fromEntries([0.3, 0.5, 0.7].map((p) => [`media ${p}`, (q, id) => cosseno(q, pre[p][id])])), max: (q, id) => Math.max(cosseno(q, lei[id]), ...per[id].map((v) => cosseno(q, v))) };
const ordem = (nome, texto) => { const q = cache[texto]; if (!q) throw new Error('sem vetor: ' + texto); return ids.map((id) => [id, NOTA[nome](q, id)]).sort((a, b) => b[1] - a[1]); };
const medir = (nome, com) => { const r = com.map((c) => { const o = ordem(nome, c.question); return { id: c.id, pos: 1 + o.findIndex(([id]) => (c.ids ?? c.expect).includes(id)), topo: o[0][1] }; }); return { k: (n) => r.filter((x) => x.pos <= n).length, mrr: r.reduce((s, x) => s + 1 / x.pos, 0) / r.length, r }; };
const A = ler('./br-cases.json'), H = ler('./br-heldout-cases.json'), com = [...A.answerable, ...H.answerable], sem = [...A.unanswerable, ...H.unanswerable];
console.log(`antigas: ${com.length} com resposta, ${sem.length} sem; ${ids.length} trechos`);
const res = Object.keys(NOTA).map((nome) => ({ nome, m: medir(nome, com) }));
for (const { nome, m } of res) console.log(`${nome.padEnd(10)} top1 ${m.k(1)} · top3 ${m.k(3)} · top5 ${m.k(5)} · top8 ${m.k(8)} · MRR ${m.mrr.toFixed(3)}`);
const base = res[0]; let esc = [...res].sort((a, b) => b.m.k(5) - a.m.k(5) || +(b.m.mrr - a.m.mrr).toFixed(6) || res.indexOf(a) - res.indexOf(b))[0];
if (esc.m.k(5) < base.m.k(5) + 2) esc = base;
const foraMax = Math.max(...sem.filter((c) => c.kind === 'off_topic' && c.id !== 'N08').map((c) => ordem(esc.nome, c.question)[0][1])), comMin = Math.min(...esc.m.r.map((x) => x.topo));
const corte = foraMax < comMin ? (foraMax + comMin) / 2 : comMin - 0.005;
console.log(`escolhida: ${esc.nome} · corte ${corte.toFixed(3)} (fora do assunto até ${foraMax.toFixed(3)}, com resposta desde ${comMin.toFixed(3)})`);
if (process.argv.includes('--novas')) {
  const N = ler('./v3-2026-12-23/casos.json');
  for (const nome of ['lei', esc.nome]) { const m = medir(nome, N.answerable); console.log(`novas, ${nome.padEnd(10)} top3 ${m.k(3)} · top5 ${m.k(5)} · top8 ${m.k(8)} de ${N.answerable.length} · MRR ${m.mrr.toFixed(3)}`); if (nome === esc.nome) { console.log('  com resposta barradas pelo corte:', m.r.filter((x) => x.topo < corte).map((x) => x.id).join(' ') || 'nenhuma'); console.log('  sem resposta barradas pelo corte:', N.unanswerable.filter((c) => ordem(nome, c.question)[0][1] < corte).map((c) => c.id).join(' ') || 'nenhuma'); } }
}
