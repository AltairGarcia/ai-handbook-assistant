// Rodada real, com o modelo, das DUAS versões pelo MESMO caminho: o código dos servidores (live/src = v1, live-v2/src = v2), pela API.
//   ANTHROPIC_API_KEY=... node evals/v2-real-run.js <saida> <sistema>:<casos.json> [...]
// sistema: v1 | v2 | v2#2 (repetição, para medir constância) | v2@<modelo> (mesmo servidor, outro modelo, sem o modelo reserva)
// Só o runtime da Cloudflare é trocado: contadores em memória e o vetor da pergunta lido do cache gravado com o Workers AI.
// Regra única de pontuação, igual nas duas versões: artigos citados = ids distintos dos [id] no texto da resposta.
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const SDK = pathToFileURL(path.join(RAIZ, 'live-v2', 'package.json')).href;
registerHooks({ resolve(s, ctx, next) {
  if (s === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject{constructor(c,e){this.ctx=c;this.env=e}}', shortCircuit: true };
  if (s === '@anthropic-ai/sdk') return next(s, { ...ctx, parentURL: SDK });
  return next(s, ctx);
} });

const TETO_RODADA_USD = 4;
const PARALELO = 6;
const [saida, ...tarefas] = process.argv.slice(2);
if (!process.env.ANTHROPIC_API_KEY || !saida || !tarefas.length) { console.error('uso: ANTHROPIC_API_KEY=... node evals/v2-real-run.js <saida> <v1|v2>:<casos.json> ...'); process.exit(2); }

const cache = {};
for (const f of ['v2-busca-cache-workers-ai.json', 'v2-heldout-cache-workers-ai.json']) {
  const p = path.join(RAIZ, 'evals', f);
  if (fs.existsSync(p)) Object.assign(cache, JSON.parse(fs.readFileSync(p, 'utf8')).perguntas);
}
let gasto = 0;
const limites = { reservar: async () => (gasto < TETO_RODADA_USD ? { ok: true, restantes: 99 } : { ok: false, motivo: 'teto' }), registrar: async (d, usd) => { gasto += usd; }, estado: async () => ({ gasto }) };
const env = {
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, SAL_VISITANTE: 'medicao', ORIGENS: 'https://medicao.local', ORIGEM: 'https://medicao.local', TETO_USD_DIA: '10.00', MAX_POR_VISITANTE: '150',
  LIMITES: { idFromName: () => 0, get: () => limites },
  AI: { run: async (modelo, { text }) => { const v = cache[Array.isArray(text) ? text[0] : text]; if (!v) throw new Error('pergunta sem vetor no cache'); return { data: [v] }; } },
};
const app = { v1: (await import('../live/src/index.js')).default, v2: (await import('../live-v2/src/index.js')).default };
const req = (rota, pergunta) => new Request('https://medicao.local' + rota, { method: 'POST', headers: { Origin: 'https://medicao.local', 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1' }, body: JSON.stringify({ pergunta }) });
const ctx = { waitUntil: (p) => { p?.catch?.(() => {}); } };

// Outro modelo: o mesmo app.js, trocando só o campo model do pedido. Os tokens ficam na linha, porque o preço do app.js é o do modelo do ar.
const { criarApp } = await import('../live-v2/src/app.js');
const { default: Anthropic } = await import('@anthropic-ai/sdk');
function appComModelo(modelo, uso) {
  return criarApp({ criarCliente: (e) => {
    const c = new Anthropic({ apiKey: e.ANTHROPIC_API_KEY, timeout: 25_000, maxRetries: 0 });
    return { beta: { messages: { stream: ({ fallbacks, betas, ...pedido }) => {
      const st = c.beta.messages.stream({ ...pedido, model: modelo });
      const fim = st.finalMessage.bind(st);
      st.finalMessage = async () => { const m = await fim(); Object.assign(uso, { in: m.usage?.input_tokens, out: m.usage?.output_tokens }); return m; };
      return st;
    } } } };
  } });
}

async function perguntar(sistema, pergunta) {
  const [v, modelo] = sistema.replace(/#\d+$/, '').split('@');
  const uso = {};
  const t0 = performance.now();
  if (v === 'v1') {
    const j = await (await app.v1.fetch(req('/perguntar', pergunta), env, ctx)).json();
    return { outcome: j.outcome, answer: j.answer ?? '', detail: j.detail ?? j.motivo, hits: (j.hits ?? []).map((h) => h.id), ms: j.ms ?? null, usd: j.usd ?? 0, model: j.model };
  }
  const res = await (modelo ? appComModelo(modelo, uso) : app.v2).fetch(req('/v2/perguntar', pergunta), env, ctx);
  const dec = new TextDecoder(); let buf = '', primeira = null; const ev = {};
  for await (const c of res.body) {
    buf += dec.decode(c, { stream: true });
    for (let i; (i = buf.indexOf('\n\n')) >= 0;) {
      const b = buf.slice(0, i); buf = buf.slice(i + 2);
      const e = /event: (.*)/.exec(b)?.[1];
      if (e === 'delta') primeira ??= performance.now() - t0; else if (e) ev[e] = JSON.parse(/data: (.*)/.exec(b)[1]);
    }
  }
  if (ev.barrado) return { outcome: ev.barrado.outcome, answer: ev.barrado.texto, hits: [], ms: null, usd: 0 };
  if (ev.limite) return { outcome: 'erro', answer: '', detail: ev.limite.motivo, hits: [], ms: null, usd: 0 };
  const f = ev.final ?? { outcome: 'error' };
  return { outcome: f.outcome, answer: f.resposta ?? '', detail: f.motivo, hits: (ev.trechos?.hits ?? []).map((h) => h.id), metodo: ev.trechos?.hits?.[0]?.metodo, ms: f.ms ?? null, primeira_ms: primeira === null ? null : Math.round(primeira), usd: f.usd ?? 0, model: f.modelo, ...(modelo ? { tokens: uso, usd_nota: 'usd calculado com o preço do modelo do ar; use tokens' } : {}) };
}
const falhou = (r) => ['erro', 'error', 'limite', 'indisponivel'].includes(r.outcome);
const citados = (t) => [...new Set([...t.matchAll(/\[([^\]]+)\]/g)].flatMap((m) => m[1].split(',').map((s) => s.trim().toLowerCase())))];

const fila = [], linhas = [];
for (const t of tarefas) {
  const [v, arq] = t.split(':');
  const c = JSON.parse(fs.readFileSync(path.resolve(arq), 'utf8'));
  for (const q of [...c.answerable.map((x) => ({ ...x, kind: 'answerable' })), ...c.unanswerable]) fila.push({ v, set: path.basename(arq, '.json'), q });
}
let feitas = 0;
await Promise.all(Array.from({ length: PARALELO }, async () => {
  for (let x; (x = fila.shift());) {
    let r = await perguntar(x.v, x.q.question), tentativas = 1;
    if (falhou(r)) { r = await perguntar(x.v, x.q.question); tentativas = 2; }   // regra: 1 nova tentativa por erro de transporte
    const cited = r.outcome === 'grounded' ? citados(r.answer) : [];
    const answered = r.outcome === 'grounded';
    const right = x.q.kind === 'answerable' ? answered && cited.some((id) => x.q.ids.includes(id)) : null;
    linhas.push({ v: x.v, set: x.set, id: x.q.id, kind: x.q.kind, question: x.q.question, expect: x.q.ids ?? [], outcome: r.outcome, answered, cited, right, hit3: x.q.kind === 'answerable' ? r.hits.some((id) => x.q.ids.includes(id)) : null, hits: r.hits, metodo: r.metodo, ms: r.ms, primeira_ms: r.primeira_ms, usd: r.usd, model: r.model, tokens: r.tokens, detail: r.detail, tentativas, answer: r.answer });
    if (++feitas % 20 === 0) console.log(`${feitas} perguntas, US$ ${gasto.toFixed(2)}`);
  }
}));

const pct = (a, q) => { const s = a.filter((n) => n != null).sort((m, n) => m - n); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : null; };
const wilson = (k, n) => { const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [Math.round(100 * (c - m) / d), Math.round(100 * (c + m) / d)]; };
const resumo = [];
for (const v of [...new Set(linhas.map((l) => l.v))].sort()) for (const set of [...new Set(linhas.map((l) => l.set))]) {
  const L = linhas.filter((l) => l.v === v && l.set === set); if (!L.length) continue;
  const com = L.filter((l) => l.kind === 'answerable'), sem = L.filter((l) => l.kind !== 'answerable'), certas = com.filter((l) => l.right).length;
  resumo.push({ v, set, com_resposta: com.length, artigo_certo: certas, ic95: wilson(certas, com.length), respondeu_com_artigo_errado: com.filter((l) => l.answered && !l.right).length, nao_respondeu: com.filter((l) => !l.answered).length, certo_no_top3: com.filter((l) => l.hit3).length,
    sem_resposta: sem.length, recusou: sem.filter((l) => !l.answered && !falhou(l)).length, erros: L.filter(falhou).length, ms_p50: pct(L.map((l) => l.ms), .5), ms_p95: pct(L.map((l) => l.ms), .95), primeira_ms_p50: pct(L.map((l) => l.primeira_ms), .5),
    usd_medio: +(L.reduce((s, l) => s + l.usd, 0) / Math.max(1, L.filter((l) => l.usd > 0).length)).toFixed(4), usd_max: Math.max(...L.map((l) => l.usd)) });
}
// McNemar exato pareado, artigo certo, v1 × v2 no mesmo conjunto
const pares = [];
for (const set of [...new Set(linhas.map((l) => l.set))]) {
  const a = new Map(linhas.filter((l) => l.v === 'v1' && l.set === set && l.right !== null).map((l) => [l.id, l.right])), b = linhas.filter((l) => l.v === 'v2' && l.set === set && l.right !== null);
  if (!a.size || !b.length) continue;
  const so2 = b.filter((l) => l.right && !a.get(l.id)).map((l) => l.id), so1 = b.filter((l) => !l.right && a.get(l.id)).map((l) => l.id), n = so1.length + so2.length;
  let p = 0, comb = 1; for (let i = 0; i <= Math.min(so1.length, so2.length); i++) { p += comb; comb = comb * (n - i) / (i + 1); }
  pares.push({ set, so_v2_acertou: so2, so_v1_acertou: so1, mcnemar_p: n ? +Math.min(1, 2 * p / 2 ** n).toFixed(4) : 1 });
}
const ordem = (l) => l.set + l.v + l.id;
linhas.sort((x, y) => ordem(x).localeCompare(ordem(y)));
const out = { data: new Date().toISOString(), caminho: 'código dos servidores (live/src e live-v2/src) pela API', resumo, pares, usd_total: +gasto.toFixed(4), linhas };
fs.writeFileSync(path.join(RAIZ, 'evals/results', saida + '.json'), JSON.stringify(out, null, 1) + '\n');
const txt = [`Rodada real das duas versões pela API, ${out.data}`, ...linhas.map((l) => `${l.set.padEnd(18)}${l.v.padEnd(l.v.length > 4 ? 24 : 5)}${l.id.padEnd(5)}${l.kind.padEnd(12)}${l.outcome.padEnd(18)}${(l.right === null ? (l.answered ? 'RESPONDEU' : 'recusou') : l.right ? 'artigo certo' : l.answered ? 'ARTIGO ERRADO' : 'nao respondeu').padEnd(15)}top3:${l.hit3 === null ? '-' : l.hit3 ? 's' : 'n'}  citou: ${l.cited.join(', ') || '-'}${l.expect.length ? '  gabarito: ' + l.expect.join(', ') : ''}`), '', JSON.stringify({ resumo, pares, usd_total: out.usd_total }, null, 2)].join('\n');
fs.writeFileSync(path.join(RAIZ, 'evals/results', saida + '.txt'), txt + '\n');
console.log(JSON.stringify({ resumo, pares, usd_total: out.usd_total }, null, 1));
