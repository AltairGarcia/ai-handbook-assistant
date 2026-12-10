// Ataques do red team de 10/12/2026 (scripts h1–h4: SDK falso, env.AI falso, contadores num Map) virados testes.
// Cada teste falhava no código de 5e60aa3 e passa depois da correção do mesmo número (1–10). Nenhum teste chama a rede, a API ou um modelo.
// `import * as` de propósito: um nome novo que falta no código velho vira `undefined` e falha o teste dele, não o arquivo inteiro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as A from '../src/app.js';
import { conferirV2 } from '../src/saida.js';
import { RegrasLimites } from '../src/limites.js';
import { VETORES } from '../src/vetores.js';
import { SECS } from '../src/corpus.js';
import { askPromptBr, retrieveBr } from '../src/br.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(AQUI, '..', '..');   // raiz do repositório público; sem ela o teste FALHA em vez de pular
const ORIGEM = 'https://altairgarcia.github.io';
const Q = 'Posso dividir minhas férias em três períodos?';
const FORA = 'Qual a receita de bolo de cenoura?';
const hoje = () => new Date().toISOString().slice(0, 10);
const MEDIDO = 900 * 4e-6 + 150 * 20e-6;   // custo de uma resposta normal no SDK falso (900 de entrada, 150 de saída)

function ambiente(extra = {}) {
  const m = new Map();
  const storage = {
    m,
    get: async (k) => m.get(k),
    put: async (a, b) => { if (typeof a === 'string') m.set(a, b); else for (const [k, v] of Object.entries(a)) m.set(k, v); },
    list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix))),
    delete: async (ks) => { for (const k of [].concat(ks)) m.delete(k); },
  };
  const regras = new RegrasLimites(storage);
  // env.AI falso que conta as chamadas: o vetor da pergunta é o do clt-art-134, então a busca o traz em 1º
  const ai = { n: 0, async run() { ai.n++; return { data: [VETORES.trechos['clt-art-134']] }; } };
  const env = { ORIGENS: ORIGEM, TETO_USD_DIA: '1.00', MAX_POR_VISITANTE: '20', ANTHROPIC_API_KEY: 'chave-falsa', SAL_VISITANTE: 'sal-falso',
    AI: ai, LIMITES: { idFromName: (n) => n, get: () => regras }, ...extra };
  return { env, storage, ai, gasto: () => m.get(`gasto:${hoje()}`) || 0, reserva: () => m.get(`reserva:${hoje()}`) || 0 };
}

function eventos(textos, { usage = { input_tokens: 900, output_tokens: 150 } } = {}) {
  return [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: A.MODEL, content: [], stop_reason: null, usage: { input_tokens: usage.input_tokens, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    ...textos.map((t) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } })),
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage },
    { type: 'message_stop' },
  ];
}
// Stream falso como o BetaMessageStream: async iterável + finalMessage() + abort(). erro.objeto = o que o SDK lançaria.
function streamFalso({ eventos: evs, erro = null, atraso = 0 }) {
  const falha = erro?.objeto ?? new Error('Connection error.');
  const s = {
    abortado: false, consumido: false,
    abort() { s.abortado = true; },
    async *[Symbol.asyncIterator]() {
      for (let i = 0; i < evs.length; i++) {
        if (erro && i === erro.apos) throw falha;
        if (s.abortado) throw new Error('Request was aborted.');
        await new Promise((r) => (atraso ? setTimeout(r, atraso) : setImmediate(r)));
        yield evs[i];
      }
      s.consumido = true;
    },
    async finalMessage() {
      if (erro) throw falha;
      if (s.abortado) throw new Error('Request was aborted.');
      const fim = evs.filter((e) => e.type === 'message_delta').at(-1);
      return { ...evs[0].message, stop_reason: fim.delta.stop_reason, usage: fim.usage };
    },
  };
  return s;
}
function clienteFalso(...cenarios) {
  const chamadas = [], streams = [];
  const criarCliente = () => ({ beta: { messages: { stream(params) {
    chamadas.push(params);
    const s = streamFalso(cenarios[Math.min(chamadas.length - 1, cenarios.length - 1)]);
    streams.push(s);
    return s;
  } } } });
  return { chamadas, streams, criarCliente };
}
const lerSSE = (txt) => txt.split('\n\n').filter((b) => b.trim()).map((b) => ({ ev: /^event: (.+)$/m.exec(b)[1], data: JSON.parse(/^data: (.+)$/m.exec(b)[1]) }));
async function perguntar(app, env, pergunta, { ip = '203.0.113.7', ler = true } = {}) {
  const promessas = [];
  const req = new Request('https://v2.exemplo/v2/perguntar', { method: 'POST', headers: { Origin: ORIGEM, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ pergunta }) });
  const res = await app.fetch(req, env, { waitUntil: (p) => promessas.push(p) });
  if (!ler) return { res, promessas };
  const corpo = await res.text();
  await Promise.all(promessas);
  return { res, eventos: (res.headers.get('content-type') || '').startsWith('text/event-stream') ? lerSSE(corpo) : null };
}
const BOA = JSON.stringify({ sem_resposta: false, resposta: 'Sim, em até três períodos, com acordo do empregado [clt-art-134].', citacoes: ['clt-art-134'] });
const ok = () => ({ eventos: eventos(BOA.match(/.{1,6}/gs)) });
const nomes = (r) => r.eventos.map((e) => e.ev);

// Formas de erro do @anthropic-ai/sdk 1.18.0 (core/error.js), conferidas em 10/12 com o SDK real e um fetch falso:
// resposta HTTP de erro = subclasse de APIError com `status` numérico; evento SSE `error` no meio do stream = APIError SEM status,
// com `type` da API; queda de conexão ou timeout = APIConnectionError (sem status, type null).
const erroHttp = (status, tipo) => Object.assign(new Error(`${status} ${tipo}`), { status, type: tipo, error: { type: 'error', error: { type: tipo, message: tipo } } });
const erroDaApiNoMeio = (tipo) => Object.assign(new Error(tipo), { status: undefined, type: tipo, error: { type: 'error', error: { type: tipo, message: tipo } } });
const quedaDeConexao = () => Object.assign(new Error('Connection error.'), { status: undefined, type: null, error: undefined });

// ---------------------------------------------------------------- 1. erro da API não conta como gasto cheio
test('1a. 12 erros HTTP 401 seguidos (sem cobrança da Anthropic) contam US$ 0 e não travam o dia', async () => {
  const cli = clienteFalso(...Array(12).fill({ eventos: eventos([BOA]), erro: { apos: 0, objeto: erroHttp(401, 'authentication_error') } }), ok());
  const amb = ambiente();
  const app = A.criarApp({ criarCliente: cli.criarCliente });
  for (let i = 0; i < 12; i++) {
    const r = await perguntar(app, amb.env, Q);
    assert.deepEqual(nomes(r), ['trechos', 'final'], `pedido ${i + 1}`);
    assert.equal(r.eventos.at(-1).data.outcome, 'error');
    assert.equal(r.eventos.at(-1).data.usd, 0, `pedido ${i + 1}`);
  }
  assert.equal(amb.gasto(), 0);
  assert.equal(amb.reserva(), 0);
  assert.equal((await perguntar(app, amb.env, Q, { ip: '198.51.100.9' })).eventos.at(-1).data.outcome, 'grounded', 'outro visitante segue');
});

test('1b. evento `error` da API no meio do stream: conta só o usage medido; queda de conexão: conta a reserva', async () => {
  const meio = 5;   // depois de message_start e de alguns deltas
  const casos = [
    ['overloaded_error no meio', erroDaApiNoMeio('overloaded_error'), 900 * 4e-6 + 1 * 20e-6],
    ['queda de conexão no meio', quedaDeConexao(), A.RESERVA_MAX],
  ];
  for (const [nome, objeto, esperado] of casos) {
    const amb = ambiente();
    const cli = clienteFalso({ eventos: eventos(BOA.match(/.{1,6}/gs)), erro: { apos: meio, objeto } });
    const r = await perguntar(A.criarApp({ criarCliente: cli.criarCliente }), amb.env, Q);
    assert.equal(r.eventos.at(-1).data.outcome, 'error', nome);
    assert.equal(typeof esperado, 'number', `${nome}: RESERVA_MAX exportada`);
    assert.equal(amb.gasto(), +esperado.toFixed(6), nome);
    assert.equal(r.eventos.at(-1).data.usd, +esperado.toFixed(4), nome);
    assert.equal(amb.reserva(), 0, nome);
  }
});

test('1c. custoDoErro com as formas reais do SDK 1.18.0', () => {
  assert.equal(typeof A.custoDoErro, 'function');
  const reserva = 0.0375;
  const parcial = { model: A.MODEL, usage: { input_tokens: 900, output_tokens: 1 } };
  assert.equal(A.custoDoErro(erroHttp(401, 'authentication_error'), null, reserva), 0, '401: a API recusou antes de gerar');
  assert.equal(A.custoDoErro(erroHttp(400, 'invalid_request_error'), null, reserva), 0, '400');
  assert.equal(A.custoDoErro(erroHttp(529, 'overloaded_error'), null, reserva), 0, '529 antes do stream');
  assert.equal(A.custoDoErro(erroHttp(429, 'rate_limit_error'), null, reserva), 0, '429');
  assert.equal(A.custoDoErro(erroDaApiNoMeio('overloaded_error'), parcial, reserva), 900 * 4e-6 + 20e-6, 'evento error: o medido');
  assert.equal(A.custoDoErro(erroDaApiNoMeio('api_error'), null, reserva), 0, 'evento error sem nada medido');
  assert.equal(A.custoDoErro(quedaDeConexao(), parcial, reserva), reserva, 'queda no meio: a Anthropic cobra mesmo assim');
  assert.equal(A.custoDoErro(quedaDeConexao(), null, reserva), reserva, 'queda antes de qualquer evento');
  assert.equal(A.custoDoErro(new Error('stream ended without producing a Message'), parcial, reserva), reserva, 'desconhecido');
});

// ---------------------------------------------------------------- 2. visitante que sai não aborta; MAX_TOKENS 1200; reserva nova
test('2a. visitante fecha a página depois do 1º delta: o modelo termina e conta o custo real, não a reserva', async () => {
  const amb = ambiente();
  const cli = clienteFalso({ eventos: eventos(BOA.match(/.{1,3}/gs)), atraso: 1 });
  const { res, promessas } = await perguntar(A.criarApp({ criarCliente: cli.criarCliente }), amb.env, Q, { ler: false });
  const leitor = res.body.getReader();
  let visto = '';
  while (!visto.includes('event: delta')) visto += new TextDecoder().decode((await leitor.read()).value);
  await leitor.cancel();
  await Promise.all(promessas);
  assert.equal(cli.streams[0].abortado, false, 'não aborta');
  assert.equal(cli.streams[0].consumido, true, 'lê o stream até o fim');
  assert.equal(amb.gasto(), +MEDIDO.toFixed(6), 'custo medido');
  assert.equal(amb.reserva(), 0);
});

test('2b. 12 cancelamentos de 1 IP não desligam a IA para os outros (antes, 9 bastavam)', async () => {
  const amb = ambiente();
  const cli = clienteFalso({ eventos: eventos(BOA.match(/.{1,3}/gs)), atraso: 1 });
  const app = A.criarApp({ criarCliente: cli.criarCliente });
  for (let i = 0; i < 12; i++) {
    const { res, promessas } = await perguntar(app, amb.env, Q, { ler: false });
    const leitor = res.body.getReader();
    let visto = '';
    while (!/event: (delta|limite|final)/.test(visto)) visto += new TextDecoder().decode((await leitor.read()).value);
    assert.ok(visto.includes('event: delta'), `pedido ${i + 1}: ${visto.slice(-80)}`);
    await leitor.cancel();
    await Promise.all(promessas);
  }
  assert.equal(amb.gasto(), +(12 * MEDIDO).toFixed(6));
  const outro = await perguntar(app, amb.env, Q, { ip: '198.51.100.9' });
  assert.equal(outro.eventos.at(-1).ev, 'final', JSON.stringify(outro.eventos.at(-1)));
});

test('2c. leitor parado (não lê nem fecha) não segura o modelo nem a reserva', async () => {
  const amb = ambiente();
  const cli = clienteFalso({ eventos: eventos(BOA.match(/.{1,3}/gs)) });
  const { res, promessas } = await perguntar(A.criarApp({ criarCliente: cli.criarCliente }), amb.env, Q, { ler: false });
  await res.body.getReader().read();   // lê o 1º pedaço e para, sem cancelar
  const fim = await Promise.race([Promise.all(promessas).then(() => 'terminou'), new Promise((r) => setTimeout(() => r('preso'), 1500))]);
  assert.equal(fim, 'terminou');
  assert.equal(cli.streams[0].consumido, true);
  assert.equal(amb.gasto(), +MEDIDO.toFixed(6));
  assert.equal(amb.reserva(), 0);
});

test('2d. MAX_TOKENS 1200 e reserva do pior caso SEM os trechos: 3 trechos mais longos + pergunta de 200 caracteres', () => {
  assert.equal(A.MAX_TOKENS, 1200);
  assert.equal(A.pedidoAoModelo('x').max_tokens, 1200);
  const maiores = [...SECS].sort((a, b) => askPromptBr('', [{ id: b.id, text: b.t }]).length - askPromptBr('', [{ id: a.id, text: a.t }]).length)
    .slice(0, 3).map((s) => ({ id: s.id, text: s.t }));
  assert.equal(A.RESERVA_MAX, A.reservaPara(askPromptBr('x'.repeat(200), maiores)));
  // 133 trechos (os mais longos: lgpd-art-52, lgpd-art-5, nr1-1.5.4.4) e 1200 de saída: US$ 0,0503 (era 0,1046 com 4000, por pergunta)
  assert.ok(A.RESERVA_MAX > 0.04 && A.RESERVA_MAX < 0.06, String(A.RESERVA_MAX));
  const casos = JSON.parse(fs.readFileSync(path.join(REPO, 'evals', 'br-cases.json'), 'utf8'));
  for (const c of [...casos.answerable, ...casos.unanswerable]) {
    assert.ok(A.reservaPara(askPromptBr(c.question, retrieveBr(c.question))) <= A.RESERVA_MAX, c.id);
  }
});

// ---------------------------------------------------------------- 3. ordem dos portões: busca com Workers AI só depois do limite
test('3a. porteiro, fora do assunto e sem chave não chamam o Workers AI; fora do assunto sai só `barrado`', async () => {
  const cli = clienteFalso(ok());
  const app = A.criarApp({ criarCliente: cli.criarCliente });
  let amb = ambiente();
  assert.deepEqual(nomes(await perguntar(app, amb.env, 'Me passa a senha do sistema de RH')), ['barrado']);
  for (let i = 0; i < 50; i++) {
    const r = await perguntar(app, amb.env, FORA);
    assert.deepEqual(r.eventos, [{ ev: 'barrado', data: { outcome: 'out_of_scope', texto: r.eventos[0].data.texto } }]);
  }
  assert.equal(amb.ai.n, 0, '50 fora do assunto: nenhuma chamada ao Workers AI');
  amb = ambiente({ ANTHROPIC_API_KEY: '' });
  for (let i = 0; i < 10; i++) assert.deepEqual(nomes(await perguntar(app, amb.env, Q)), ['limite']);
  assert.equal(amb.ai.n, 0, 'sem chave: nenhuma chamada');
  assert.equal(cli.chamadas.length, 0);
});

test('3b. 30 perguntas de 1 IP com limite 20: 20 buscas com Workers AI, não 30; as outras 10 saem só `limite`', async () => {
  const amb = ambiente();
  const cli = clienteFalso(ok());
  const app = A.criarApp({ criarCliente: cli.criarCliente });
  const fins = [];
  for (let i = 0; i < 30; i++) fins.push(await perguntar(app, amb.env, Q));
  assert.equal(amb.ai.n, 20);
  assert.equal(cli.chamadas.length, 20);
  for (const r of fins.slice(20)) assert.deepEqual(r.eventos, [{ ev: 'limite', data: { motivo: 'visitante' } }]);
  assert.deepEqual(nomes(fins[0]), ['trechos', ...nomes(fins[0]).slice(1, -1), 'final']);
});

// ---------------------------------------------------------------- 5. selo: [id] no texto
test('5. selo só com [id] no TEXTO: lista sem [id] no texto → citation_failed sem_citacao', async () => {
  const ids = ['clt-art-134', 'clt-art-130', 'clt-art-139'];
  const v = (resposta, citacoes) => conferirV2({ sem_resposta: false, resposta, citacoes }, ids);
  assert.deepEqual([v('As férias são de 90 dias por ano.', ['clt-art-134']).outcome, v('As férias são de 90 dias por ano.', ['clt-art-134']).motivo], ['citation_failed', 'sem_citacao']);
  assert.equal(v('Multa de 10 salários (clt-art-477).', ['clt-art-130']).motivo, 'sem_citacao', 'parênteses não são citação');
  assert.equal(v('Sim [clt-art-134].', ['clt-art-477']).motivo, 'fora_da_busca', 'lista com id fora da busca');
  const g = v('Sim [clt-art-134], em até três períodos [clt-art-134, clt-art-130].', []);
  assert.equal(g.outcome, 'grounded', 'lista vazia ⊆ trechos: vale o texto');
  assert.deepEqual(g.citacoes.map((c) => c.id), ['clt-art-134', 'clt-art-130'], 'citações = ids distintos do texto');
  // ponta a ponta: o modelo põe o id só na lista
  const amb = ambiente();
  const cli = clienteFalso({ eventos: eventos([JSON.stringify({ sem_resposta: false, resposta: 'As férias são de 90 dias por ano.', citacoes: ['clt-art-134'] })]) });
  const fim = (await perguntar(A.criarApp({ criarCliente: cli.criarCliente }), amb.env, Q)).eventos.at(-1).data;
  assert.deepEqual([fim.outcome, fim.conferido, fim.motivo, fim.resposta], ['citation_failed', false, 'sem_citacao', '']);
});

// ---------------------------------------------------------------- 6. config falha fechada
test('6. TETO_USD_DIA ou MAX_POR_VISITANTE inválido → `limite sem_chave`, sem Workers AI e sem modelo; /v2/saude diz config_ok:false', async () => {
  const ruins = [['1,00', '20'], ['1.00', 'vinte'], ['', ''], [undefined, undefined], ['abc', '20'], ['0', '20'], ['-1', '20'], ['1.00', '0'], ['1.00', '2.5'], ['Infinity', '20']];
  for (const [t, m] of ruins) {
    const cli = clienteFalso(ok());
    const amb = ambiente({ TETO_USD_DIA: t, MAX_POR_VISITANTE: m });
    const app = A.criarApp({ criarCliente: cli.criarCliente });
    const r = await perguntar(app, amb.env, Q);
    assert.deepEqual(r.eventos, [{ ev: 'limite', data: { motivo: 'sem_chave' } }], `TETO=${t} MAX=${m}`);
    assert.equal(cli.chamadas.length + amb.ai.n, 0, `TETO=${t} MAX=${m}`);
    const s = await (await app.fetch(new Request('https://v2.exemplo/v2/saude'), amb.env, {})).json();
    assert.equal(s.config_ok, false, `TETO=${t} MAX=${m}`);
    assert.equal(s.disponivel_hoje, false, `TETO=${t} MAX=${m}`);
  }
});

// ---------------------------------------------------------------- 7. IPv6 por /64
test('7. visitante IPv6 = prefixo /64 (IPv4 inteiro): girar o fim do endereço não renova o limite', async () => {
  const k = A.chaveVisitante;
  assert.equal(typeof k, 'function');
  const mesmo = ['2001:db8:1:2::1', '2001:db8:1:2::ffff', '2001:DB8:0001:0002:aaaa:bbbb:cccc:dddd', '2001:0db8:1:2:0:0:0:1'];
  for (const ip of mesmo) assert.equal(k(ip), k(mesmo[0]), ip);
  assert.equal(k('2001:db8::1'), k('2001:db8::2'), 'zeros comprimidos');
  assert.equal(k('2001:db8::1'), k('2001:db8:0:0:1::'), '/64 2001:db8:0:0');
  assert.notEqual(k('2001:db8:1:2::1'), k('2001:db8:1:3::1'), 'outro /64');
  assert.equal(k('::ffff:198.51.100.7'), '198.51.100.7', 'IPv4 mapeado');
  assert.equal(k('198.51.100.7'), '198.51.100.7');
  assert.notEqual(k('198.51.100.7'), k('198.51.100.8'), 'IPv4 inteiro');
  // ponta a ponta, como o h1: limite 3, endereços girando no mesmo /64
  const amb = ambiente({ MAX_POR_VISITANTE: '3' });
  const app = A.criarApp({ criarCliente: clienteFalso(ok()).criarCliente });
  const fins = [];
  for (let i = 0; i < 5; i++) fins.push((await perguntar(app, amb.env, Q, { ip: `2001:db8:1:2::${(i + 1).toString(16)}` })).eventos.at(-1));
  assert.deepEqual(fins.map((e) => e.ev), ['final', 'final', 'final', 'limite', 'limite']);
  assert.equal((await perguntar(app, amb.env, Q, { ip: '2001:db8:1:3::1' })).eventos.at(-1).ev, 'final', 'outro /64 segue');
});

// ---------------------------------------------------------------- 8. corpo: recusa pelo tamanho antes de ler
test('8. corpo maior que o limite: 413 pelo Content-Length, sem ler o corpo; sem Content-Length, para de ler ao passar do limite', async () => {
  const amb = ambiente();
  const app = A.criarApp({ criarCliente: clienteFalso(ok()).criarCliente });
  const grande = JSON.stringify({ pergunta: 'a'.repeat(20000) });
  const comCL = new Request('https://v2.exemplo/v2/perguntar', { method: 'POST', headers: { Origin: ORIGEM, 'Content-Type': 'application/json', 'Content-Length': String(20e6) }, body: grande });
  const r1 = await app.fetch(comCL, amb.env, {});
  assert.equal(r1.status, 413);
  assert.equal(comCL.bodyUsed, false, 'o corpo nem foi lido');
  let lidos = 0;
  const corpo = new ReadableStream({ pull(c) { lidos++; if (lidos > 1000) c.close(); else c.enqueue(new TextEncoder().encode('a'.repeat(1000))); } });
  const semCL = new Request('https://v2.exemplo/v2/perguntar', { method: 'POST', headers: { Origin: ORIGEM, 'Content-Type': 'application/json' }, body: corpo, duplex: 'half' });
  const r2 = await app.fetch(semCL, amb.env, {});
  assert.equal(r2.status, 413);
  assert.ok(lidos < 20, `leu ${lidos} pedaços de 1 KB`);
  assert.equal(amb.ai.n, 0);
});

// ---------------------------------------------------------------- 9. wrangler.toml e cabeçalho do app.js
test('9. ORIGENS sem localhost no wrangler.toml (local = --var na linha de comando); app.js sem caminho de notas fora do repositório', () => {
  const toml = fs.readFileSync(path.join(AQUI, '..', 'wrangler.toml'), 'utf8');
  assert.equal(/^ORIGENS\s*=\s*"([^"]*)"/m.exec(toml)?.[1], 'https://altairgarcia.github.io');
  assert.match(toml, /wrangler dev --var ORIGENS:http:\/\/localhost:8788/);
  assert.doesNotMatch(fs.readFileSync(path.join(AQUI, '..', 'src', 'app.js'), 'utf8'), /vault|05-Evidence|CONTRATO-v2\.md|\/Users\//i);
});

// ---------------------------------------------------------------- 10. /v2/saude prova o que está no ar
test('10. /v2/saude traz o hash do corpus e o dos vetores, recalculáveis a partir dos arquivos do repositório', async () => {
  const amb = ambiente();
  const s = await (await A.criarApp({ criarCliente: clienteFalso(ok()).criarCliente }).fetch(new Request('https://v2.exemplo/v2/saude'), amb.env, {})).json();
  const sha = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
  const { CORPUS_BR } = await import(path.join(REPO, 'br.js'));
  const arq = JSON.parse(fs.readFileSync(path.join(REPO, 'data', 'v2-vetores-workers-ai.json'), 'utf8'));
  assert.equal(s.corpus, sha(CORPUS_BR.chunks.map((c) => ({ id: c.id, h: c.heading, t: c.text }))));
  assert.equal(s.vetores, sha(arq.trechos));
  assert.match(s.corpus, /^[0-9a-f]{16}$/);
  assert.equal(s.config_ok, true);
  assert.equal(s.disponivel_hoje, true);
});
