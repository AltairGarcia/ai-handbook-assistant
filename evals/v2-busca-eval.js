// Medição da busca da v2 nas 40 perguntas de evals/br-cases.json (30 com resposta + 10 sem). Sem modelo de linguagem.
//   node evals/v2-busca-eval.js             sem rede: vetores do corpus (data/v2-vetores-*.json) + cache das perguntas e notas
//                                           do reordenador (evals/v2-busca-cache-*.json)
//   node evals/v2-busca-eval.js --ao-vivo   chama Ollama e a sonda Workers AI (scripts/v2-sonda-workers-ai), grava os caches e
//                                           mede a latência de buscarV2; depois mede a qualidade como no modo sem rede
//   --posicoes                              imprime a posição do artigo certo em cada pergunta e configuração
// A regra de escolha foi escrita antes de rodar (evals/results/2026-12-10-v2-busca-40-antigas.txt) e está codificada em escolher().
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CORPUS_BR, answerQuestionBr } from '../br.js';
import { buscarV2, cosseno, adaptadorOllama, adaptadorWorkersAI, reordenadorWorkersAI, carregarVetores, arquivoVetores, CANDIDATOS_RERANK } from '../busca-v2.js';
import { aiPorHttp } from '../scripts/v2-sonda-workers-ai/cliente.js';

if (CORPUS_BR.version !== '21f6c9a0ae9c') { console.log('Esta medição é da versão 2 (133 trechos). Rode no ramo v2; a da versão 3 é evals/v3-busca-eval.js.'); process.exit(0); }
const AO_VIVO = process.argv.includes('--ao-vivo');
const cases = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./br-cases.json', import.meta.url)), 'utf8'));
const COM = cases.answerable, SEM = cases.unanswerable, TODAS = [...COM, ...SEM];
const N = CORPUS_BR.chunks.length, K = cases.k;
const PROVEDORES = ['workers-ai', 'ollama'].filter((p) => fs.existsSync(arquivoVetores(p)));
const arqCache = (p) => fileURLToPath(new URL(`./v2-busca-cache-${p}.json`, import.meta.url));
const r5 = (v) => v.map((x) => +x.toFixed(5));
const f2 = (x) => x.toFixed(2), f3 = (x) => x.toFixed(3);

// Candidatas, na ordem de simplicidade da regra (C1 < C2 < C3 < C4 < C5).
const CANDIDATAS = [
  { c: 'C1', nome: 'palavra (BM25)', metodo: 'palavra' },
  { c: 'C2', nome: 'significado', metodo: 'significado' },
  { c: 'C3', nome: 'hibrido RRF 1:1', metodo: 'hibrido', pesos: [1, 1] },
  { c: 'C4', nome: 'hibrido RRF 1:2', metodo: 'hibrido', pesos: [1, 2] },
  { c: 'C5', nome: 'rerank (top 10 do C3)', metodo: 'rerank', pesos: [1, 1], so: 'workers-ai' },
];

// ---- modo ao vivo: latência + gravação dos caches ----
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : null; };
const latencias = [];
if (AO_VIVO) {
  const ai = aiPorHttp();
  for (const p of PROVEDORES) {
    const real = p === 'ollama' ? adaptadorOllama() : adaptadorWorkersAI(ai);
    const reord = p === 'workers-ai' ? reordenadorWorkersAI(ai) : null;
    const cache = { provedor: p, modelo: real.modelo, perguntas: {}, rerank: reord ? { modelo: reord.modelo, candidatos: CANDIDATOS_RERANK, notas: {} } : null };
    const relogio = { ms: 0 };
    const vetor = Object.assign(async (t) => { const t0 = performance.now(); try { const v = await real(t); cache.perguntas[t] ??= r5(v); return v; } finally { relogio.ms += performance.now() - t0; } }, { provedor: real.provedor, modelo: real.modelo });
    const reordenar = reord && (async (q, trechos) => { const t0 = performance.now(); try { const n = await reord(q, trechos); cache.rerank.notas[q] ??= Object.fromEntries(trechos.map((t, i) => [t.id, n[i]])); return n; } finally { relogio.ms += performance.now() - t0; } });
    await real('aquecimento da conexão'); if (reord) await reord('aquecimento', [{ id: 'x', texto: 'aquecimento' }]); // 1ª chamada fria, descartada
    for (const cfg of CANDIDATAS) {
      if (cfg.so && cfg.so !== p) continue;
      if (cfg.metodo === 'palavra' && p !== PROVEDORES[0]) continue;
      const tot = [], rem = [];
      for (const q of TODAS) {
        relogio.ms = 0;
        const t0 = performance.now();
        const hits = await buscarV2(q.question, K, { metodo: cfg.metodo, pesos: cfg.pesos, vetorDaPergunta: vetor, reordenar, aoFalhar: 'erro' });
        tot.push(performance.now() - t0); rem.push(relogio.ms);
        if (hits.some((h) => h.metodo !== cfg.metodo)) throw new Error(`${cfg.c} ${q.id}: rótulo ${hits.map((h) => h.metodo)}`);
      }
      latencias.push({ c: cfg.c, nome: cfg.nome, provedor: cfg.metodo === 'palavra' ? '-' : p, tot, rem });
    }
    fs.writeFileSync(arqCache(p), JSON.stringify(cache) + '\n');
  }
}

// ---- qualidade (sem rede): adaptadores lidos dos caches ----
const caches = Object.fromEntries(PROVEDORES.filter((p) => fs.existsSync(arqCache(p))).map((p) => [p, JSON.parse(fs.readFileSync(arqCache(p), 'utf8'))]));
const doCache = (p, rotulado = true) => {
  const f = async (t) => { const v = caches[p].perguntas[t]; if (!v) throw new Error(`pergunta sem vetor no cache ${p}: ${t}`); return v; };
  return rotulado ? Object.assign(f, { provedor: p, modelo: caches[p].modelo }) : f;
};
const reordDoCache = (p) => async (q, trechos) => trechos.map((t) => { const n = caches[p].rerank?.notas[q]?.[t.id]; if (n == null) throw new Error(`sem nota do reordenador: ${q} / ${t.id}`); return n; });

async function medir(opts) {
  const pos = {};
  for (const c of COM) {
    const lista = await buscarV2(c.question, N, { ...opts, aoFalhar: 'erro' });
    const i = lista.findIndex((h) => c.ids.includes(h.id));
    pos[c.id] = i < 0 ? null : i + 1;
  }
  const r = Object.values(pos);
  const top1 = async (q) => (await buscarV2(q, 1, { ...opts, aoFalhar: 'erro' }))[0]?.pontos ?? null;
  return { pos, top3: r.filter((x) => x && x <= K).length, hit1: r.filter((x) => x === 1).length, mrr: r.reduce((s, x) => s + (x && x <= 10 ? 1 / x : 0), 0) / COM.length,
    erros: COM.filter((c) => !(pos[c.id] && pos[c.id] <= K)).map((c) => `${c.id}(${pos[c.id] ?? '-'})`),
    pontosCom: await Promise.all(COM.map((c) => top1(c.question))), pontosSem: await Promise.all(SEM.map((c) => top1(c.question))) };
}

const linhas = [];
linhas.push({ ...CANDIDATAS[0], provedor: '-', m: await medir({ metodo: 'palavra' }) });
for (const p of PROVEDORES) {
  if (!caches[p]) continue;
  const vetores = carregarVetores(p);
  for (const cfg of CANDIDATAS.slice(1)) {
    if (cfg.so && cfg.so !== p) continue;
    linhas.push({ ...cfg, provedor: p, m: await medir({ metodo: cfg.metodo, pesos: cfg.pesos, vetores, vetorDaPergunta: doCache(p), reordenar: cfg.metodo === 'rerank' ? reordDoCache(p) : undefined }) });
  }
}
// Mistura (não é candidata): corpus por Ollama, pergunta por Workers AI. O adaptador vai sem rótulo de provedor de propósito,
// porque buscarV2 recusa a mistura quando os rótulos diferem.
const mistura = [];
if (caches['workers-ai'] && fs.existsSync(arquivoVetores('ollama'))) {
  const vetores = carregarVetores('ollama');
  for (const cfg of CANDIDATAS.slice(1, 3)) mistura.push({ ...cfg, provedor: 'corpus ollama + pergunta workers-ai', m: await medir({ metodo: cfg.metodo, pesos: cfg.pesos, vetores, vetorDaPergunta: doCache('workers-ai', false) }) });
}

// ---- regra (escrita antes): decide a linha Workers AI; elegíveis = top 3 >= melhor - 1; ganha a mais simples ----
function escolher() {
  const decide = PROVEDORES.includes('workers-ai') && caches['workers-ai'] ? 'workers-ai' : 'ollama';
  const cands = linhas.filter((l) => l.provedor === '-' || l.provedor === decide);
  const melhor = Math.max(...cands.map((l) => l.m.top3));
  const eleg = cands.filter((l) => l.m.top3 >= melhor - 1);
  return { decide, melhor, eleg: eleg.map((l) => l.c), escolhida: eleg[0] };
}

// ---- saída ----
const out = [];
const log = (s = '') => out.push(s);
log(`Corpus ${N} trechos (versão ${CORPUS_BR.version}); ${COM.length} com resposta + ${SEM.length} sem; k=${K}; embeddings bge-m3; ${AO_VIVO ? 'AO VIVO (latência medida)' : 'sem rede (caches)'}`);
log(`${'config'.padEnd(30)}${'provedor'.padEnd(12)}${'top 3'.padEnd(9)}${'hit@1'.padEnd(7)}${'MRR'.padEnd(7)}${'B16'.padEnd(5)}${'B19'.padEnd(5)}erros (posição)`);
for (const l of [...linhas, ...mistura]) {
  const prov = l.provedor.startsWith('corpus') ? 'MISTURA' : l.provedor;
  log(`${(l.c + ' ' + l.nome).padEnd(30)}${prov.padEnd(12)}${(l.m.top3 + '/' + COM.length).padEnd(9)}${String(l.m.hit1).padEnd(7)}${f3(l.m.mrr).padEnd(7)}${String(l.m.pos.B16 ?? '-').padEnd(5)}${String(l.m.pos.B19 ?? '-').padEnd(5)}${l.m.erros.join(' ') || '-'}`);
}
if (mistura.length) log('MISTURA = corpus gerado pelo Ollama e pergunta pelo Workers AI (não é candidata; responde se dá para misturar).');
const a = linhas[0].m;
const ancora = a.top3 === 22 && a.hit1 === 15 && f3(a.mrr) === '0.641' && a.pos.B16 === 4;
log(`Âncora (C1 = 22/30, hit@1 15, MRR 0,641, B16 na 4ª): ${ancora ? 'OK' : `FALHOU (${a.top3}, ${a.hit1}, ${f3(a.mrr)}, B16 ${a.pos.B16})`}`);

if (AO_VIVO) {
  log('');
  log('Latência de buscarV2 por pergunta, 40 perguntas, ms (p50 / p95). Desta máquina; Workers AI via `wrangler dev` local (ida e volta até a Cloudflare), NÃO é o Worker em produção. 1ª chamada fria descartada.');
  log(`${'config'.padEnd(30)}${'provedor'.padEnd(12)}${'total'.padEnd(16)}${'rede (provedor)'.padEnd(18)}local`);
  for (const l of latencias) {
    const loc = l.tot.map((t, i) => t - l.rem[i]);
    const fmt = (v) => `${pct(v, 0.5).toFixed(1)} / ${pct(v, 0.95).toFixed(1)}`;
    log(`${(l.c + ' ' + l.nome).padEnd(30)}${l.provedor.padEnd(12)}${fmt(l.tot).padEnd(16)}${fmt(l.rem).padEnd(18)}${fmt(loc)}`);
  }
}

log('');
const DECL = new Set(['out_of_scope', 'not_in_documents', 'blocked']);
const recusa = async (lista) => { const r = []; for (const c of lista) r.push([c, (await answerQuestionBr(c.question, 'mock')).outcome]); return r; };
const rs = await recusa(SEM), rc = await recusa(COM);
const k = (kind) => `${rs.filter(([c, o]) => c.kind === kind && DECL.has(o)).length}/${rs.filter(([c]) => c.kind === kind).length}`;
log(`Recusa por código, regra existente (porteiro + nota BM25 do 1º < 2,0), a mesma para todos os métodos: ${rs.filter(([, o]) => DECL.has(o)).length}/${SEM.length} das sem resposta`
  + ` (near_miss ${k('near_miss')}, off_topic ${k('off_topic')}: ${rs.filter(([, o]) => DECL.has(o)).map(([c, o]) => `${c.id} ${o}`).join(', ')}); ${rc.filter(([, o]) => DECL.has(o)).length}/${COM.length} das com resposta recusadas por engano.`);
log('Pontos do 1º lugar (informativo, NÃO é limiar; um corte escolhido nestas 10 estaria ajustado ao teste):');
for (const l of linhas) {
  const mn = Math.min(...l.m.pontosCom), mx = Math.max(...l.m.pontosCom), smn = Math.min(...l.m.pontosSem), smx = Math.max(...l.m.pontosSem);
  log(`  ${(l.c + ' ' + l.nome).padEnd(28)}${l.provedor.padEnd(12)}30 com resposta ${mn}..${mx}   10 sem ${smn}..${smx}   sem resposta abaixo do menor das 30: ${l.m.pontosSem.filter((x) => x < mn).length}/10`);
}

log('');
if (fs.existsSync(arquivoVetores('ollama')) && fs.existsSync(arquivoVetores('workers-ai'))) {
  const o = carregarVetores('ollama'), w = carregarVetores('workers-ai');
  const cs = CORPUS_BR.chunks.map((c) => ({ id: c.id, cos: cosseno(o.trechos[c.id], w.trechos[c.id]), n: o.tokens[c.id] }));
  const media = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  const piores = [...cs].sort((x, y) => x.cos - y.cos).slice(0, 3).map((x) => `${x.id} ${x.cos.toFixed(5)} (${x.n} tokens)`).join(', ');
  const tokDif = CORPUS_BR.chunks.filter((c) => o.tokens[c.id] !== w.tokens[c.id]).length;
  log(`Cosseno Ollama x Workers AI, mesmo texto: 133 trechos média ${media(cs.map((x) => x.cos)).toFixed(5)}, mínimo ${Math.min(...cs.map((x) => x.cos)).toFixed(5)} (piores: ${piores}).`);
  if (caches.ollama && caches['workers-ai']) {
    const qs = TODAS.map((c) => cosseno(caches.ollama.perguntas[c.question], caches['workers-ai'].perguntas[c.question]));
    log(`  40 perguntas: média ${media(qs).toFixed(5)}, mínimo ${Math.min(...qs).toFixed(5)}.`);
  }
  log(`  Tokens por trecho: Ollama (prompt_eval_count) x Workers AI (input_tokens): ${tokDif} diferem; maior trecho ${o.tokens_max} / ${w.tokens_max} tokens (nada cortado: Ollama com num_ctx 8192 e truncate=false).`);
  const longos = CORPUS_BR.chunks.filter((c) => (w.tokens[c.id] ?? 0) > 512).length;
  log(`  Reordenador bge-reranker-base: janela de 512 tokens (model card), não conferida no Workers AI; ${longos}/133 trechos passam de 512 tokens (contagem bge-m3) e chegam cortados a ele.`);
}

log('');
const e = escolher();
log(`Regra: decide a linha ${e.decide}; melhor top 3 = ${e.melhor}/30; elegíveis (>= ${e.melhor - 1}): ${e.eleg.join(', ')}; a mais simples: ${e.escolhida.c} ${e.escolhida.nome}${ancora ? '' : ' (INVÁLIDA: âncora falhou)'}.`);

if (process.argv.includes('--posicoes')) {
  log('');
  log('Posição do artigo certo (lista inteira; - = não aparece):');
  const todas = [...linhas, ...mistura];
  log(`${'id'.padEnd(5)}${todas.map((l) => `${l.c}${l.provedor === 'workers-ai' ? 'w' : l.provedor === 'ollama' ? 'o' : l.provedor === '-' ? '' : 'mix'}`.padEnd(7)).join('')}`);
  for (const c of COM) log(`${c.id.padEnd(5)}${todas.map((l) => String(l.m.pos[c.id] ?? '-').padEnd(7)).join('')}`);
  log('(sufixo w = Workers AI, o = Ollama, mix = corpus Ollama + pergunta Workers AI)');
}
console.log(out.join('\n'));
