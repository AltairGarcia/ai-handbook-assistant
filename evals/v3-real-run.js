// Rodada real da versão 3, com a IA, pelo mesmo caminho da v2 (evals/v2-real-run.js): o código dos servidores, pela API.
//   ANTHROPIC_API_KEY=... node evals/v3-real-run.js <pasta com o código da versão 2> [--teste]
// Três sistemas nas mesmas perguntas: v2 (no ar: 3 trechos, sem a Constituição), v3lei (5 trechos, com a Constituição, busca da v2) e
// v3 (o mesmo, com a busca nova, que junta perguntas de gente comum ao vetor de cada trecho).
// Regras: evals/v3-2026-12-23/REGRAS.md e ADENDO-busca.md. Só o runtime da Cloudflare é trocado; o vetor da pergunta vem do cache gravado com o Workers AI.
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const V2 = process.argv[2] && path.resolve(process.argv[2]);
const TESTE = process.argv.includes('--teste');
if (!process.env.ANTHROPIC_API_KEY || !V2) { console.error('uso: ANTHROPIC_API_KEY=... node evals/v3-real-run.js <pasta da v2> [--teste]'); process.exit(2); }
const SDK = pathToFileURL(path.join(V2, 'live-v2', 'package.json')).href;
registerHooks({ resolve(s, ctx, next) { return s === '@anthropic-ai/sdk' ? next(s, { ...ctx, parentURL: SDK }) : next(s, ctx); } });
const { default: Anthropic } = await import('@anthropic-ai/sdk');
const app2 = await import(pathToFileURL(path.join(V2, 'live-v2/src/app.js')).href), app3 = await import('../live-v2/src/app.js');

const { criarBusca } = await import('../live-v2/src/busca.js');
const LEI = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data/v2-vetores-workers-ai.json'), 'utf8'));   // só o texto da lei, como na v2
const TETO_RODADA_USD = 6, PARALELO = 8;
const criarCliente = (e) => new Anthropic({ apiKey: e.ANTHROPIC_API_KEY, timeout: 25_000, maxRetries: 0 });
const SISTEMAS = { v2: app2.criarApp({ criarCliente }), v3lei: app3.criarApp({ criarCliente, busca: criarBusca({ vetores: LEI, corte: 0.44 }) }), v3: app3.criarApp({ criarCliente }) };
const cache = JSON.parse(fs.readFileSync(path.join(RAIZ, 'evals/v3-cache-workers-ai.json'), 'utf8')).perguntas;
let gasto = 0;
const limites = { reservar: async () => (gasto < TETO_RODADA_USD ? { ok: true } : { ok: false, motivo: 'teto' }), registrar: async (d, usd) => { gasto += usd; }, anotar: async () => {}, estado: async () => ({ gasto }) };
const env = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, SAL_VISITANTE: 'medicao', ORIGENS: 'https://medicao.local', TETO_USD_DIA: '20.00', MAX_POR_VISITANTE: '150', LIMITES: { idFromName: () => 0, get: () => limites },
  AI: { run: async (m, { text }) => { const v = cache[Array.isArray(text) ? text[0] : text]; if (!v) throw new Error('pergunta sem vetor no cache'); return { data: [v] }; } } };

async function perguntar(sistema, pergunta) {
  const res = await SISTEMAS[sistema].fetch(new Request('https://medicao.local/v2/perguntar', { method: 'POST', headers: { Origin: 'https://medicao.local', 'CF-Connecting-IP': '192.0.2.1' }, body: JSON.stringify({ pergunta }) }), env, { waitUntil: (p) => p?.catch?.(() => {}) });
  const ev = {};
  for (const b of (await res.text()).split('\n\n')) { const e = /event: (.*)/.exec(b)?.[1]; if (e && e !== 'delta') ev[e] = JSON.parse(/data: (.*)/.exec(b)[1]); }
  const hits = (ev.trechos?.hits ?? []).map((h) => h.id);
  if (ev.barrado) return { outcome: ev.barrado.outcome, answer: '', hits, ms: null, usd: 0 };
  if (ev.limite) return { outcome: 'erro', detail: ev.limite.motivo, answer: '', hits, ms: null, usd: 0 };
  const f = ev.final ?? { outcome: 'error' };
  return { outcome: f.outcome, detail: f.motivo, answer: f.resposta ?? '', hits, metodo: ev.trechos?.hits?.[0]?.metodo, ms: f.ms ?? null, usd: f.usd ?? 0, model: f.modelo };
}
const falhou = (r) => ['erro', 'error'].includes(r.outcome);
const citados = (t) => [...new Set([...t.matchAll(/\[([^\]]+)\]/g)].flatMap((m) => m[1].split(',').map((s) => s.trim().toLowerCase())))];

const casos = JSON.parse(fs.readFileSync(path.join(RAIZ, 'evals/v3-2026-12-23/casos.json'), 'utf8'));
let qs = [...casos.answerable.map((x) => ({ ...x, kind: 'answerable' })), ...casos.unanswerable];
if (TESTE) qs = qs.slice(0, 1);
const fila = qs.flatMap((q) => Object.keys(SISTEMAS).map((v) => ({ v, q }))), linhas = [];   // os três lado a lado, para o horário não favorecer nenhum
await Promise.all(Array.from({ length: PARALELO }, async () => {
  for (let x; (x = fila.shift());) {
    let r = await perguntar(x.v, x.q.question), tentativas = 1;
    if (falhou(r)) { r = await perguntar(x.v, x.q.question); tentativas = 2; }
    const answered = r.outcome === 'grounded', cited = answered ? citados(r.answer) : [], com = x.q.kind === 'answerable';
    linhas.push({ v: x.v, id: x.q.id, kind: x.q.kind, question: x.q.question, expect: x.q.ids ?? [], outcome: r.outcome, answered, cited, right: com ? cited.some((i) => x.q.ids.includes(i)) : null,
      na_busca: com ? r.hits.some((i) => x.q.ids.includes(i)) : null, hits: r.hits, metodo: r.metodo, ms: r.ms, usd: r.usd, model: r.model, detail: r.detail, tentativas, answer: r.answer });
    if (linhas.length % 30 === 0) console.log(`${linhas.length} respostas, US$ ${gasto.toFixed(2)}`);
  }
}));

const wilson = (k, n) => { const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [Math.round(100 * (c - m) / d), Math.round(100 * (c + m) / d)]; };
const pct = (a, q) => { const s = a.filter((n) => n != null).sort((m, n) => m - n); return s.length ? s[Math.ceil(q * s.length) - 1] : null; };
const resumo = Object.keys(SISTEMAS).map((v) => {
  const L = linhas.filter((l) => l.v === v), com = L.filter((l) => l.kind === 'answerable'), sem = L.filter((l) => l.kind !== 'answerable'), certas = com.filter((l) => l.right), resp = com.filter((l) => l.answered);
  const cit = resp.flatMap((l) => l.cited.map((i) => l.expect.includes(i)));
  return { v, com_resposta: com.length, artigo_certo: certas.length, ic95: wilson(certas.length, com.length), artigo_errado: resp.filter((l) => !l.right).length, nao_respondeu: com.length - resp.length, certo_na_busca: com.filter((l) => l.na_busca).length,
    sem_resposta: sem.length, recusou: sem.filter((l) => !l.answered && !falhou(l)).length, artigos_por_resposta: +(cit.length / Math.max(1, resp.length)).toFixed(2), citacoes_no_gabarito: +(cit.filter(Boolean).length / Math.max(1, cit.length)).toFixed(2),
    palavras_mediana: pct(L.filter((l) => l.answered).map((l) => l.answer.split(/\s+/).length), .5), erros: L.filter(falhou).length, ms_p50: pct(L.map((l) => l.ms), .5), ms_p95: pct(L.map((l) => l.ms), .95), usd_medio: +(L.reduce((s, l) => s + l.usd, 0) / Math.max(1, L.filter((l) => l.usd > 0).length)).toFixed(4) };
});
function par(a, b) {   // McNemar exato, artigo certo
  const A = new Map(linhas.filter((l) => l.v === a && l.right !== null).map((l) => [l.id, l.right])), so_b = [], so_a = [];
  for (const l of linhas.filter((x) => x.v === b && x.right !== null)) if (l.right !== A.get(l.id)) (l.right ? so_b : so_a).push(l.id);
  const n = so_a.length + so_b.length; let p = 0, c = 1; for (let i = 0; i <= Math.min(so_a.length, so_b.length); i++) { p += c; c = c * (n - i) / (i + 1); }
  return { [`so_${a}_acertou`]: so_a, [`so_${b}_acertou`]: so_b, mcnemar_p: n ? +Math.min(1, 2 * p / 2 ** n).toFixed(4) : 1 };
}
const R = Object.fromEntries(resumo.map((r) => [r.v, r]));
const decisao = { acerta_mais: R.v3.artigo_certo > R.v2.artigo_certo, recusas_ok: R.v3.recusou >= R.v2.recusou - 1, errado_ok: R.v3.artigo_errado <= R.v2.artigo_errado + 1 };
decisao.vai_ao_ar = decisao.acerta_mais && decisao.recusas_ok && decisao.errado_ok;   // regra 6
linhas.sort((a, b) => (a.v + a.id).localeCompare(b.v + b.id));
const out = { data: new Date().toISOString(), regras: 'evals/v3-2026-12-23/REGRAS.md', resumo, pares: { 'v2 x v3': par('v2', 'v3'), 'v3lei x v3': par('v3lei', 'v3'), 'v2 x v3lei': par('v2', 'v3lei') }, decisao, usd_total: +gasto.toFixed(4) };
const nome = path.join(RAIZ, 'evals/results', TESTE ? 'teste-v3' : '2026-12-23-v3-real-run');
fs.writeFileSync(nome + '.json', JSON.stringify({ ...out, linhas }, null, 1) + '\n');
fs.writeFileSync(nome + '.txt', [`Versão 3, rodada real pela API, ${out.data}`, ...linhas.map((l) => `${l.v.padEnd(6)}${l.id.padEnd(6)}${l.kind.padEnd(12)}${l.outcome.padEnd(18)}${(l.right === null ? (l.answered ? 'RESPONDEU' : 'recusou') : l.right ? 'artigo certo' : l.answered ? 'ARTIGO ERRADO' : 'nao respondeu').padEnd(15)}busca:${l.na_busca === null ? '-' : l.na_busca ? 's' : 'n'}  citou: ${l.cited.join(', ') || '-'}${l.expect.length ? '  gabarito: ' + l.expect.join(', ') : ''}`), '', JSON.stringify(out, null, 2)].join('\n') + '\n');
console.log(JSON.stringify(out, null, 1));
