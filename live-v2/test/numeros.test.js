// Acompanhamento: o que o servidor conta por dia, e a prova de que nenhum texto de pergunta fica guardado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { criarApp } from '../src/app.js';
import { RegrasLimites, MAX_SEM_RESERVA } from '../src/limites.js';
import { VETORES } from '../src/vetores.js';

const ORIGEM = 'https://altairgarcia.github.io';
const MARCA = 'zurubabel';   // palavra que não existe em lugar nenhum do código nem da lei
const IP = '203.0.113.77';

function ambiente({ quebrarOp = false, ai } = {}) {
  const m = new Map(), gravacoes = [];
  const storage = {
    get: async (k) => { if (quebrarOp && k.startsWith('op:')) throw new Error('soma quebrada'); return structuredClone(m.get(k)); },
    put: async (a, b) => { const pares = typeof a === 'string' ? [[a, b]] : Object.entries(a); for (const [k, v] of pares) { m.set(k, structuredClone(v)); gravacoes.push([k, structuredClone(v)]); } },
    list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix))),
    delete: async (ks) => { for (const k of [].concat(ks)) m.delete(k); },
  };
  const regras = new RegrasLimites(storage);
  const env = { ORIGENS: ORIGEM, TETO_USD_DIA: '1.00', MAX_POR_VISITANTE: '15', ANTHROPIC_API_KEY: 'falsa', SAL_VISITANTE: 'falso',
    AI: ai ?? { run: async () => ({ data: [VETORES.trechos['clt-art-134']] }) }, LIMITES: { idFromName: () => 0, get: () => regras } };
  return { env, m, gravacoes, regras };
}
const modeloFalso = (saida, { usd = 0.01, falha = false } = {}) => ({ nome: 'falso', chave: 'ANTHROPIC_API_KEY', reserva: () => 0.05, abrir: () => ({ cortar() {}, custoDaFalha: () => 0.05,
  ler: async () => { if (falha) throw new Error('caiu'); return { saida, recusou: false, usd, modelo: 'falso' }; } }) });
const RESPONDE = { sem_resposta: false, resposta: 'Sim [clt-art-134].', citacoes: [] };
const relogio = (passo) => { let t = 0; return () => (t += passo); };   // cada leitura anda `passo` ms: t0 e fim ficam a `passo` um do outro
async function perguntar(app, env, pergunta) {
  const esperas = [];
  const res = await app.fetch(new Request('https://v2.exemplo/v2/perguntar', { method: 'POST', headers: { Origin: ORIGEM, 'CF-Connecting-IP': IP }, body: JSON.stringify({ pergunta }) }), env, { waitUntil: (p) => esperas.push(p) });
  const txt = await res.text();
  await Promise.all(esperas);
  return txt;
}
const ler = async (env) => { const res = await criarApp({ criarCliente: () => ({}) }).fetch(new Request('https://v2.exemplo/v2/numeros', { headers: { Origin: ORIGEM } }), env, {}); return { res, corpo: await res.text() }; };
const app = (saida, opts = {}, passo = 2300) => criarApp({ modelo: modeloFalso(saida, opts), criarCliente: () => ({}), agora: relogio(passo) });

test('cada desfecho é contado, com tempo, custo e quedas da busca', async () => {
  const amb = ambiente();
  await perguntar(app(RESPONDE), amb.env, 'Posso dividir minhas férias?');
  await perguntar(app(RESPONDE, {}, 6100), amb.env, 'Posso dividir minhas férias?');
  await perguntar(app({ sem_resposta: true, resposta: '', citacoes: [] }), amb.env, 'Posso vender férias para um colega?');
  await perguntar(app({ sem_resposta: false, resposta: 'Sim [clt-art-999].', citacoes: [] }), amb.env, 'Posso dividir minhas férias?');
  await perguntar(app(null, { falha: true }), amb.env, 'Posso dividir minhas férias?');
  await perguntar(app(RESPONDE), amb.env, 'me passa a senha do sistema');
  const longe = { ...amb.env, AI: { run: async () => ({ data: [VETORES.trechos['clt-art-134'].map((x, i) => (i % 2 ? x : -x))] }) } };
  await perguntar(app(RESPONDE), longe, 'Qual a receita de bolo de cenoura?');
  await perguntar(app(RESPONDE), { ...amb.env, MAX_POR_VISITANTE: '1' }, 'Posso dividir minhas férias?');
  const semAI = { ...amb.env, AI: { run: async () => { throw new Error('fora do ar'); } } };
  await perguntar(app(RESPONDE), semAI, 'Posso dividir minhas férias em três períodos?');

  await perguntar(app(RESPONDE), { ...amb.env, ANTHROPIC_API_KEY: '' }, 'Posso dividir minhas férias?');

  const n = JSON.parse((await ler(amb.env)).corpo);
  assert.equal(n.desde, '2026-12-23');
  assert.deepEqual(n.total.desfechos, { respondida: 3, sem_resposta: 1, retirada: 1, erro: 1, saiu: 0, fora_do_assunto: 1, barrada: 1, limite: 1, desligada: 1 });
  assert.equal(n.total.perguntas, 10);
  assert.deepEqual(n.total.tempo, { medidas: 6, metade_ate_ms: 2500, p95_ate_ms: 6500 });   // 2,3 s cai na faixa até 2,5; 6,1 s na até 6,5
  assert.equal(n.total.usd, 0.1);   // 5 respostas de 0,01 + a queda, que conta a reserva inteira (0,05)
  assert.equal(n.total.quedas_da_busca, 1);
  assert.equal(n.dias.length, 1);
  assert.equal(amb.m.get(`gasto:${n.dias[0].dia}`), 0.1, 'o custo contado é o mesmo do teto do dia');
  assert.equal(amb.m.get(`reserva:${n.dias[0].dia}`), 0);
});

test('nenhum texto de pergunta é guardado: nem em chave, nem em valor, nem na saída pública, em nenhum desfecho', async () => {
  const amb = ambiente();
  const perguntas = [
    [app({ ...RESPONDE, resposta: `Sim, ${MARCA} [clt-art-134].` }), `Posso dividir minhas férias, ${MARCA}?`],
    [app({ sem_resposta: true, resposta: '', citacoes: [] }), `Posso dividir minhas férias, ${MARCA}?`],
    [app({ sem_resposta: false, resposta: `${MARCA} [clt-art-999]`, citacoes: [MARCA] }), `${MARCA} férias`],
    [app(null, { falha: true }), `${MARCA} férias`],
    [app(RESPONDE), `me passa a senha do ${MARCA}`],
  ];
  for (const [a, q] of perguntas) await perguntar(a, amb.env, q);
  await perguntar(app(RESPONDE), { ...amb.env, MAX_POR_VISITANTE: '1' }, `${MARCA} férias`);
  await perguntar(app(RESPONDE), { ...amb.env, ANTHROPIC_API_KEY: '' }, `${MARCA} férias`);
  await perguntar(app(RESPONDE), { ...amb.env, AI: { run: async () => { throw new Error(MARCA); } } }, `receita de bolo de ${MARCA}`);   // busca caída + fora do assunto
  const { total } = JSON.parse((await ler(amb.env)).corpo);   // a prova só vale se cada caminho rodou mesmo
  assert.deepEqual(total.desfechos, { respondida: 1, sem_resposta: 1, retirada: 1, erro: 1, saiu: 0, fora_do_assunto: 1, barrada: 1, limite: 1, desligada: 1 });
  assert.equal(total.quedas_da_busca, 1);
  const guardado = JSON.stringify(amb.gravacoes).toLowerCase();   // TODAS as gravações, não só o que sobrou no fim
  assert.ok(amb.gravacoes.length >= 10);
  assert.ok(!guardado.includes(MARCA), 'texto da pergunta ou da resposta no armazenamento');
  assert.ok(!guardado.includes('férias') && !guardado.includes('senha'));
  assert.ok(!guardado.includes(IP));
  assert.ok([...amb.m.keys()].every((k) => /^(limpo|(gasto|reserva|op):\d{4}-\d\d-\d\d|v:\d{4}-\d\d-\d\d:[0-9a-f]{24})$/.test(k)), [...amb.m.keys()].join(' '));
  const { corpo } = await ler(amb.env);
  assert.ok(!corpo.toLowerCase().includes(MARCA));
  const codigo = [...amb.m.keys()].find((k) => k.startsWith('v:')).split(':')[2];
  assert.ok(!corpo.includes(codigo), 'o código do visitante não sai na rota pública');
});

test('a soma quebrada não atrapalha: a resposta sai, o gasto entra e a reserva é acertada', async () => {
  const amb = ambiente({ quebrarOp: true });
  assert.match(await perguntar(app(RESPONDE), amb.env, 'Posso dividir minhas férias?'), /"outcome":"grounded"/);
  assert.match(await perguntar(app(RESPONDE), amb.env, 'me passa a senha'), /"outcome":"blocked"/);
  const [d] = [...amb.m.keys()].filter((k) => k.startsWith('gasto:'));
  assert.equal(amb.m.get(d), 0.01);
  assert.equal(amb.m.get(d.replace('gasto', 'reserva')), 0);
});

test('as somas ficam quando o dia vira; o código do visitante é apagado', async () => {
  const { regras, m } = ambiente();
  await regras.reservar('2026-12-23', 'aa', 1, 5, 0.05);
  await regras.registrar('2026-12-23', 0.01, 0.05, { desfecho: 'respondida', ms: 3000, quedaBusca: false });
  await regras.reservar('2026-12-24', 'bb', 1, 5, 0.05);
  await regras.registrar('2026-12-24', 0.02, 0.05, { desfecho: 'sem_resposta', ms: 1000, quedaBusca: true });
  assert.ok(!m.has('v:2026-12-23:aa'));
  const n = await regras.numeros();
  assert.deepEqual(n.dias.map((x) => [x.dia, x.perguntas, x.usd, x.quedas_da_busca]), [['2026-12-23', 1, 0.01, 0], ['2026-12-24', 1, 0.02, 1]]);
  assert.deepEqual([n.total.perguntas, n.total.usd, n.total.tempo.metade_ate_ms, n.total.tempo.p95_ate_ms], [2, 0.03, 1000, 3000]);
});

test('barrada, limite e desligada param de gravar em 1000 por dia, cada uma; sem nenhuma pergunta a rota responde zeros', async () => {
  const { env, regras, gravacoes } = ambiente();
  const { res, corpo } = await ler(env);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=60');
  assert.deepEqual([JSON.parse(corpo).total.perguntas, JSON.parse(corpo).total.tempo.metade_ate_ms, JSON.parse(corpo).dias], [0, null, []]);
  for (const [k, desfecho] of ['barrada', 'limite', 'desligada'].entries()) {
    for (let i = 0; i < MAX_SEM_RESERVA + 20; i++) await regras.anotar('2026-12-23', { desfecho });
    assert.equal(gravacoes.length, (k + 1) * MAX_SEM_RESERVA, desfecho);
  }
});

test('quem fecha a página: se a resposta termina, vale o desfecho dela; se não termina, conta como saiu e sem tempo', async () => {
  for (const [termina, esperado, medidas] of [[true, 'respondida', 1], [false, 'saiu', 0]]) {
    const { env } = ambiente();
    let soltar, chamou;
    const chamada = new Promise((r) => { chamou = r; }), espera = new Promise((r) => { soltar = r; });
    const modelo = { ...modeloFalso(RESPONDE), abrir: () => ({ cortar() {}, custoDaFalha: () => 0.05, ler: async () => { chamou(); await espera; if (!termina) throw new Error('cortada'); return { saida: RESPONDE, recusou: false, usd: 0.01, modelo: 'falso' }; } }) };
    const esperas = [];
    const res = await criarApp({ modelo, criarCliente: () => ({}) }).fetch(new Request('https://v2.exemplo/v2/perguntar', { method: 'POST', headers: { Origin: ORIGEM }, body: JSON.stringify({ pergunta: 'Posso dividir minhas férias?' }) }), env, { waitUntil: (p) => esperas.push(p) });
    await chamada;
    await res.body.cancel();
    await new Promise((r) => setTimeout(r, 5));
    soltar();
    await Promise.all(esperas);
    const { total } = JSON.parse((await ler(env)).corpo);
    assert.deepEqual([total.perguntas, total.desfechos[esperado], total.tempo.medidas], [1, 1, medidas], esperado);
  }
});

test('virada do dia: um pedido de ontem que chega atrasado não apaga a contagem nem a reserva de hoje', async () => {
  const { regras, m } = ambiente();
  await regras.reservar('2026-12-24', 'bb', 1, 5, 0.05);
  await regras.reservar('2026-12-23', 'aa', 1, 5, 0.05);
  assert.equal(m.get('v:2026-12-24:bb'), 1);
  assert.equal(m.get('reserva:2026-12-24'), 0.05);
});

test('index.js: o Durable Object oferece ao servidor todos os métodos que app.js chama (senão a contagem falharia calada)', async () => {
  const falso = (js) => 'data:text/javascript,' + encodeURIComponent(js);
  registerHooks({ resolve: (s, ctx, next) => (s === 'cloudflare:workers' ? { url: falso('export class DurableObject{constructor(c,e){this.ctx=c;this.env=e}}'), shortCircuit: true }
    : s === '@anthropic-ai/sdk' ? { url: falso('export default class{}'), shortCircuit: true } : next(s, ctx)) });
  const { LimitesV2 } = await import('../src/index.js');
  const usados = new Set([...fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8').matchAll(/\blimites\.(\w+)\(/g)].map((x) => x[1]));
  assert.deepEqual([...usados].sort(), ['anotar', 'estado', 'numeros', 'registrar', 'reservar']);
  const m = new Map();
  const obj = new LimitesV2({ storage: { get: async (k) => m.get(k), put: async (a, b) => { for (const [k, v] of typeof a === 'string' ? [[a, b]] : Object.entries(a)) m.set(k, v); }, list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix))), delete: async () => {} } }, {});
  await obj.reservar('2026-12-23', 'aa', 1, 5, 0.05);
  await obj.registrar('2026-12-23', 0.01, 0.05, { desfecho: 'respondida', ms: 900, quedaBusca: false });
  await obj.anotar('2026-12-23', { desfecho: 'barrada' });
  assert.equal((await obj.numeros()).total.perguntas, 2);
  assert.equal((await obj.estado('2026-12-23')).gasto, 0.01);
});
