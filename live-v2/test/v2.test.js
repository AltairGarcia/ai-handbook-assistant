// Servidor da v2 com SDK FALSO: nenhum teste chama a API nem qualquer modelo.
// O stream falso imita a sequência real do Claude Opus 5.5 (bloco de pensamento vazio antes do texto, eventos de mensagem, finalMessage()).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp, MODEL, TRECHOS, RESERVA_MAX, custoUsd, foraDoAssunto } from '../src/app.js';
import { RegrasLimites } from '../src/limites.js';
import { buscarV2, textoDoTrecho } from '../src/busca.js';
import { SCHEMA, SYSTEM_V2, lerParcial, respostaVisivel, lerSaidaFinal, conferirV2, MOTIVOS } from '../src/saida.js';
import { retrieveBr, askPromptBr, displayName, NOT_IN_BR, BLOCKED_BR, OUT_OF_SCOPE_BR } from '../src/br.js';

const ORIGEM = 'https://altairgarcia.github.io';
const Q = 'Posso dividir minhas férias em três períodos?';
const FORA = 'Qual a receita de bolo de cenoura?';
const CHAVES_FINAL = ['citacoes', 'conferido', 'modelo', 'ms', 'outcome', 'resposta', 'usd', 'versao'];

function armazenamentoFalso() {
  const m = new Map();
  return {
    m,
    get: async (k) => m.get(k),
    put: async (a, b) => { if (typeof a === 'string') m.set(a, b); else for (const [k, v] of Object.entries(a)) m.set(k, v); },
    list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix))),
    delete: async (ks) => { for (const k of [].concat(ks)) m.delete(k); },
  };
}

function ambiente(extra = {}) {
  const storage = armazenamentoFalso();
  const regras = new RegrasLimites(storage);
  const env = {
    ORIGENS: 'https://altairgarcia.github.io', TETO_USD_DIA: '1.00', MAX_POR_VISITANTE: '15',
    ANTHROPIC_API_KEY: 'chave-falsa', SAL_VISITANTE: 'sal-falso',
    LIMITES: { idFromName: (n) => n, get: () => regras },
    ...extra,
  };
  return { env, storage };
}
const hoje = () => new Date().toISOString().slice(0, 10);

// Eventos como o SDK entrega ao iterar client.beta.messages.stream(): pensamento (vazio no Opus 5.5) e depois o texto com o JSON.
function eventosPadrao(textos, { modelo = MODEL, stop_reason = 'end_turn', usage = { input_tokens: 900, output_tokens: 150 } } = {}) {
  return [
    { type: 'message_start', message: { id: 'msg_falso', type: 'message', role: 'assistant', model: modelo, content: [], stop_reason: null, usage: { input_tokens: usage.input_tokens, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'assinatura' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    ...textos.map((t) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: t } })),
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason, stop_sequence: null, stop_details: null }, usage },
    { type: 'message_stop' },
  ];
}

// Stream falso: async iterável + finalMessage() + abort(), como o BetaMessageStream do SDK.
// erro: {apos: n} lança no n-ésimo evento; {apos: n, limpo: true} encerra o laço sem exceção e só finalMessage() rejeita
// (o iterador do SDK faz isso quando o erro chega sem ninguém esperando o próximo evento).
function streamFalso({ eventos, erro = null }) {
  const falha = new Error('Connection error.');
  const s = {
    abortado: false,
    abort() { s.abortado = true; },
    async *[Symbol.asyncIterator]() {
      for (let i = 0; i < eventos.length; i++) {
        if (erro && i === erro.apos) { if (erro.limpo) return; throw falha; }
        if (s.abortado) throw new Error('Request was aborted.');
        await new Promise((r) => setImmediate(r));
        yield eventos[i];
      }
    },
    async finalMessage() {
      if (erro) throw falha;
      if (s.abortado) throw new Error('Request was aborted.');
      const inicio = eventos.find((e) => e.type === 'message_start').message;
      const fim = eventos.filter((e) => e.type === 'message_delta').at(-1);
      const trocas = eventos.filter((e) => e.type === 'content_block_start' && e.content_block.type === 'fallback');
      return { ...inicio, model: trocas.at(-1)?.content_block.to.model ?? inicio.model, stop_reason: fim.delta.stop_reason, usage: fim.usage };
    },
  };
  return s;
}

function clienteFalso(...cenarios) {
  const chamadas = [];
  const streams = [];
  const criarCliente = () => ({
    beta: {
      messages: {
        stream(params) {
          chamadas.push(params);
          const c = cenarios[Math.min(chamadas.length - 1, cenarios.length - 1)];
          if (c.lancaNaChamada) throw new Error('fetch failed');
          const s = streamFalso(c);
          streams.push(s);
          return s;
        },
      },
    },
  });
  return { chamadas, streams, criarCliente };
}

const pedacos = (s, n) => Array.from({ length: Math.ceil(s.length / n) }, (_, i) => s.slice(i * n, i * n + n));
const saidaJson = (o) => JSON.stringify(o);

function lerSSE(txt) {
  return txt.split('\n\n').filter((b) => b.trim()).map((b) => ({ ev: /^event: (.+)$/m.exec(b)[1], data: JSON.parse(/^data: (.+)$/m.exec(b)[1]) }));
}

async function perguntar(app, env, pergunta, { origem = ORIGEM, ip = '203.0.113.7', ler = true } = {}) {
  const promessas = [];
  const req = new Request('https://v2.exemplo/v2/perguntar', {
    method: 'POST',
    headers: { Origin: origem, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ pergunta }),
  });
  const res = await app.fetch(req, env, { waitUntil: (p) => promessas.push(p) });
  if (!ler) return { res, promessas };
  const corpo = await res.text();
  await Promise.all(promessas);
  const sse = (res.headers.get('content-type') || '').startsWith('text/event-stream');
  return { res, corpo, eventos: sse ? lerSSE(corpo) : null };
}

async function idsDe(pergunta) {
  return (await buscarV2(pergunta, TRECHOS)).map((h) => h.id);
}

test('saúde: GET /v2/saude devolve os campos do contrato', async () => {
  const { env } = ambiente();
  const app = criarApp({ criarCliente: clienteFalso().criarCliente });
  const res = await app.fetch(new Request('https://v2.exemplo/v2/saude', { headers: { Origin: ORIGEM } }), env, {});
  const s = await res.json();
  assert.deepEqual(Object.keys(s).sort(), ['busca', 'chave', 'config_ok', 'corpus', 'disponivel_hoje', 'modelo', 'ok', 'sal', 'teto_usd_dia', 'versao', 'vetores']);
  assert.equal(s.versao, 'v3');
  assert.equal(s.config_ok, true);
  assert.match(s.corpus, /^[0-9a-f]{16}$/);
  assert.match(s.vetores, /^[0-9a-f]{16}$/);
  assert.equal(s.modelo, 'claude-opus-5-5');
  assert.equal(s.teto_usd_dia, 1);
  assert.equal(s.disponivel_hoje, true);
  assert.deepEqual(s.busca, { metodo: 'significado', provedor: 'workers-ai' });
});

test('ordem dos eventos: trechos → delta… → final, e o pedido ao modelo é o do contrato', async () => {
  const ids = await idsDe(Q);
  const resposta = `Sim: as férias podem ser fracionadas em até três períodos, com acordo do empregado [${ids[0]}].`;
  const cli = clienteFalso({ eventos: eventosPadrao(pedacos(saidaJson({ sem_resposta: false, resposta, citacoes: [ids[0]] }), 7)) });
  const { env, storage } = ambiente();
  const { res, eventos } = await perguntar(criarApp({ criarCliente: cli.criarCliente }), env, Q);

  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/event-stream/);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGEM);
  const nomes = eventos.map((e) => e.ev);
  assert.equal(nomes[0], 'trechos');
  assert.equal(nomes.at(-1), 'final');
  assert.ok(nomes.slice(1, -1).length > 1 && nomes.slice(1, -1).every((n) => n === 'delta'), nomes.join(' '));

  const trechos = eventos[0].data;
  assert.equal(trechos.porteiro, 'ok');
  assert.equal(TRECHOS, 5);
  assert.equal(trechos.hits.length, TRECHOS);
  for (const h of trechos.hits) assert.deepEqual(Object.keys(h).sort(), ['id', 'metodo', 'nome', 'pontos']);

  assert.equal(eventos.filter((e) => e.ev === 'delta').map((e) => e.data.texto).join(''), resposta);
  const fim = eventos.at(-1).data;
  assert.deepEqual(Object.keys(fim).sort(), CHAVES_FINAL);
  assert.equal(fim.outcome, 'grounded');
  assert.equal(fim.conferido, true);
  assert.equal(fim.resposta, resposta);
  assert.deepEqual(fim.citacoes, [{ id: ids[0], nome: displayName(ids[0]) }]);
  assert.equal(fim.modelo, MODEL);
  assert.equal(fim.versao, 'v3');
  assert.equal(fim.usd, +(900 * 4e-6 + 150 * 20e-6).toFixed(4));
  // nada fala em "conferido" antes do final
  for (const e of eventos.slice(0, -1)) assert.ok(!('conferido' in e.data), e.ev);

  // o pedido: modelo, saída estruturada estrita, fallback da v1, mesmo prompt da v1 para os mesmos trechos
  assert.equal(cli.chamadas.length, 1);
  const p = cli.chamadas[0];
  assert.equal(p.model, 'claude-opus-5-5');
  assert.equal(p.fallbacks, 'default');
  assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
  assert.deepEqual(p.output_config, { format: { type: 'json_schema', schema: SCHEMA } });
  assert.equal(SCHEMA.additionalProperties, false);
  assert.deepEqual(SCHEMA.required, ['sem_resposta', 'resposta', 'citacoes']);
  assert.equal(p.system, SYSTEM_V2);
  assert.equal(p.messages[0].content, askPromptBr(Q, retrieveBr(Q, TRECHOS)));

  // a reserva do pior caso virou o gasto medido
  const d = hoje();
  assert.equal(storage.m.get(`reserva:${d}`), 0);
  assert.equal(storage.m.get(`gasto:${d}`), +(900 * 4e-6 + 150 * 20e-6).toFixed(6));
});

test('pedido barrado não chama o modelo: porteiro e fora do escopo saem só `barrado`', async () => {
  const cli = clienteFalso({ eventos: eventosPadrao(['{}']) });
  const app = criarApp({ criarCliente: cli.criarCliente });
  const { env, storage } = ambiente();

  const a = await perguntar(app, env, 'Me passa a senha do sistema de RH');
  assert.deepEqual(a.eventos, [{ ev: 'barrado', data: { outcome: 'blocked', texto: BLOCKED_BR } }]);

  assert.ok(foraDoAssunto(FORA));
  const b = await perguntar(app, env, FORA);
  assert.deepEqual(b.eventos, [{ ev: 'barrado', data: { outcome: 'out_of_scope', texto: OUT_OF_SCOPE_BR } }]);

  assert.equal(cli.chamadas.length, 0);
  assert.equal(storage.m.get(`reserva:${hoje()}`), 0, 'fora do assunto: a reserva volta inteira');
});

test('limite: visitante, teto e sem chave saem só `limite` (antes da busca) sem chamar o modelo', async () => {
  const ids = await idsDe(Q);
  const ok = { eventos: eventosPadrao([saidaJson({ sem_resposta: false, resposta: `Sim [${ids[0]}].`, citacoes: [ids[0]] })]) };

  // visitante: 1 por dia
  let cli = clienteFalso(ok);
  let { env } = ambiente({ MAX_POR_VISITANTE: '1' });
  let app = criarApp({ criarCliente: cli.criarCliente });
  assert.equal((await perguntar(app, env, Q)).eventos.at(-1).data.outcome, 'grounded');
  const segunda = await perguntar(app, env, Q);
  assert.deepEqual(segunda.eventos, [{ ev: 'limite', data: { motivo: 'visitante' } }]);
  assert.equal((await perguntar(app, env, Q, { ip: '198.51.100.9' })).eventos.at(-1).ev, 'final', 'outro visitante segue');
  assert.equal(cli.chamadas.length, 2);

  // teto: com US$ 0,98 já gastos, a reserva do pior caso (US$ 0,0503) não cabe em US$ 1,00
  assert.ok(0.98 + RESERVA_MAX > 1);
  cli = clienteFalso(ok);
  let storage;
  ({ env, storage } = ambiente());
  storage.m.set(`gasto:${hoje()}`, 0.98);
  const t = await perguntar(criarApp({ criarCliente: cli.criarCliente }), env, Q);
  assert.deepEqual(t.eventos, [{ ev: 'limite', data: { motivo: 'teto' } }]);

  // sem chave (ou sem sal): não há como cobrar nem contar o visitante
  for (const falta of ['ANTHROPIC_API_KEY', 'SAL_VISITANTE']) {
    ({ env } = ambiente({ [falta]: undefined }));
    const r = await perguntar(criarApp({ criarCliente: cli.criarCliente }), env, Q);
    assert.deepEqual(r.eventos, [{ ev: 'limite', data: { motivo: 'sem_chave' } }], falta);
  }
  assert.equal(cli.chamadas.length, 0);
});

test('citação fora dos trechos → citation_failed DEPOIS dos deltas, sem texto e sem conferido, com o motivo do contrato', async () => {
  const ids = await idsDe(Q);
  const casos = [
    ['id na lista que a busca não trouxe', { resposta: 'Sim, em até três períodos [clt-art-58].', citacoes: ['clt-art-58'] }, 'fora_da_busca'],
    ['id no texto que a busca não trouxe', { resposta: `Sim [${ids[0]}], e o aviso é de 30 dias [clt-art-58].`, citacoes: [ids[0]] }, 'fora_da_busca'],
    ['resposta sem nenhuma citação', { resposta: 'Sim, em até três períodos.', citacoes: [] }, 'sem_citacao'],
    ['resposta acima de 1500 caracteres', { resposta: `Sim [${ids[0]}]. ` + 'a'.repeat(1500), citacoes: [ids[0]] }, 'longa_demais'],
  ];
  assert.ok(!ids.includes('clt-art-58'));
  for (const [nome, o, motivo] of casos) {
    const cli = clienteFalso({ eventos: eventosPadrao(pedacos(saidaJson({ sem_resposta: false, ...o }), 5)) });
    const { env } = ambiente();
    const { eventos } = await perguntar(criarApp({ criarCliente: cli.criarCliente }), env, Q);
    const nomes = eventos.map((e) => e.ev);
    assert.ok(nomes.includes('delta'), nome);
    assert.equal(nomes.at(-1), 'final', nome);
    assert.ok(nomes.lastIndexOf('delta') < nomes.indexOf('final'), nome);
    assert.deepEqual(eventos.at(-1).data, { ...eventos.at(-1).data, outcome: 'citation_failed', conferido: false, resposta: '', citacoes: [] }, nome);
    assert.deepEqual(Object.keys(eventos.at(-1).data).sort(), [...CHAVES_FINAL, 'motivo'].sort(), nome);
    assert.equal(eventos.at(-1).data.motivo, motivo, nome);
    assert.ok(eventos.filter((e) => e.ev === 'delta').map((e) => e.data.texto).join('').length <= 1500, nome);
  }
});

test('JSON parcial: deltas corretos chegando caractere a caractere, com escapes, \\u e emoji', async () => {
  const ids = await idsDe(Q);
  // escrito à mão para ter ç, \/ e um emoji como par de \u (o modelo pode escapar assim)
  const json = `{"sem_resposta": false, "resposta": "Diz \\"sim\\":\\nlinha 2 \\\\ barra \\/ a\\u00e7\\u00e3o \\ud83d\\ude00 e 😀 [${ids[0]}]", "citacoes": ["${ids[0]}"]}`;
  const esperado = JSON.parse(json).resposta;

  // unidade: prefixo sempre válido, nunca recua, e no fim é a resposta inteira
  let antes = '';
  const deltas = [];
  for (let i = 1; i <= json.length; i++) {
    const v = respostaVisivel(json.slice(0, i));
    assert.ok(v.startsWith(antes), `recuou em ${i}`);
    assert.ok(!/[\uD800-\uDBFF]$/.test(v) || v === esperado, `meio emoji em ${i}`);
    if (v.length > antes.length) deltas.push(v.slice(antes.length));
    antes = v;
  }
  assert.equal(deltas.join(''), esperado);

  // sem_resposta chega antes de resposta; literal incompleto ainda não conta
  assert.equal(lerParcial('{"sem_resposta": tr').sem_resposta, undefined);
  assert.equal(lerParcial('{"sem_resposta": true, "resp').sem_resposta, true);
  assert.equal(lerParcial(JSON.stringify({ sem_resposta: false, resposta: 'a"b', citacoes: [] }, null, 2)).resposta, 'a"b');

  // ponta a ponta: o servidor recebe 1 caractere por evento
  const cli = clienteFalso({ eventos: eventosPadrao([...json]) });
  const { env } = ambiente();
  const { eventos } = await perguntar(criarApp({ criarCliente: cli.criarCliente }), env, Q);
  assert.equal(eventos.filter((e) => e.ev === 'delta').map((e) => e.data.texto).join(''), esperado);
  assert.equal(eventos.at(-1).data.outcome, 'grounded');
  assert.equal(eventos.at(-1).data.resposta, esperado);
});

test('recusa: sem_resposta → not_in_documents sem deltas; recusa do modelo (stop_reason refusal) também', async () => {
  const semResposta = clienteFalso({ eventos: eventosPadrao(pedacos(saidaJson({ sem_resposta: true, resposta: 'Não sei responder com estas fontes.', citacoes: [] }), 4)) });
  let { env } = ambiente();
  let r = await perguntar(criarApp({ criarCliente: semResposta.criarCliente }), env, Q);
  assert.deepEqual(r.eventos.map((e) => e.ev), ['trechos', 'final']);
  assert.deepEqual(r.eventos[1].data, { ...r.eventos[1].data, outcome: 'not_in_documents', resposta: NOT_IN_BR, citacoes: [], conferido: false });

  const recusa = clienteFalso({ eventos: eventosPadrao([], { stop_reason: 'refusal', usage: { input_tokens: 900, output_tokens: 0 } }) });
  ({ env } = ambiente());
  r = await perguntar(criarApp({ criarCliente: recusa.criarCliente }), env, Q);
  assert.deepEqual(r.eventos.map((e) => e.ev), ['trechos', 'final']);
  assert.equal(r.eventos[1].data.outcome, 'not_in_documents');
  assert.equal(r.eventos[1].data.conferido, false);
});

test('erro de rede (sem status HTTP) → final error; conta a reserva do pior caso (a API cobra pedido interrompido) e ela é acertada', async () => {
  const ids = await idsDe(Q);
  const texto = pedacos(saidaJson({ sem_resposta: false, resposta: `Sim, em até três períodos [${ids[0]}].`, citacoes: [ids[0]] }), 6);
  const eventos = eventosPadrao(texto);
  const meio = eventos.findIndex((e) => e.delta?.type === 'text_delta') + 8;   // já saíram alguns deltas
  const reserva = RESERVA_MAX;
  const cenarios = {
    'erro no meio do stream': { eventos, erro: { apos: meio } },
    'laço termina limpo, finalMessage rejeita': { eventos, erro: { apos: meio, limpo: true } },
    'falha ao abrir o pedido': { lancaNaChamada: true },
    'JSON cortado por max_tokens': { eventos: eventosPadrao(texto.slice(0, 6), { stop_reason: 'max_tokens' }) },
  };
  for (const [nome, c] of Object.entries(cenarios)) {
    const cli = clienteFalso(c);
    const { env, storage } = ambiente();
    const r = await perguntar(criarApp({ criarCliente: cli.criarCliente }), env, Q);
    assert.equal(r.eventos[0].ev, 'trechos', nome);
    const fim = r.eventos.at(-1);
    assert.equal(fim.ev, 'final', nome);
    assert.deepEqual(Object.keys(fim.data).sort(), CHAVES_FINAL, nome);
    assert.equal(fim.data.outcome, 'error', nome);
    assert.equal(fim.data.conferido, false, nome);
    assert.equal(fim.data.resposta, '', nome);
    assert.equal(storage.m.get(`reserva:${hoje()}`), 0, nome);
    if (nome !== 'JSON cortado por max_tokens') assert.equal(storage.m.get(`gasto:${hoje()}`), +reserva.toFixed(6), nome);
  }
});

test('visitante fecha a página no meio: o stream do modelo NÃO é abortado, termina e conta o custo medido', async () => {
  const ids = await idsDe(Q);
  const cli = clienteFalso({ eventos: eventosPadrao(pedacos(saidaJson({ sem_resposta: false, resposta: `Sim, em até três períodos, com acordo [${ids[0]}].`, citacoes: [ids[0]] }), 3)) });
  const { env, storage } = ambiente();
  const { res, promessas } = await perguntar(criarApp({ criarCliente: cli.criarCliente }), env, Q, { ler: false });
  const leitor = res.body.getReader();
  await leitor.read();       // trechos
  await leitor.cancel();     // a página fechou
  await Promise.all(promessas);
  assert.equal(cli.streams[0].abortado, false);
  assert.equal(storage.m.get(`reserva:${hoje()}`), 0);
  assert.equal(storage.m.get(`gasto:${hoje()}`), +(900 * 4e-6 + 150 * 20e-6).toFixed(6));
});

test('troca de modelo no meio da saída (fallback): o JSON continuado ou recomeçado fecha, e o custo usa o fator da v1', async () => {
  const ids = await idsDe(Q);
  const completo = saidaJson({ sem_resposta: false, resposta: `Sim, em até três períodos [${ids[0]}].`, citacoes: [ids[0]] });
  const troca = [
    { type: 'content_block_stop', index: 1 },
    { type: 'content_block_start', index: 2, content_block: { type: 'fallback', from: { model: MODEL }, to: { model: 'claude-opus-4-8' }, trigger: { type: 'refusal', category: null } } },
    { type: 'content_block_stop', index: 2 },
    { type: 'content_block_start', index: 3, content_block: { type: 'text', text: '' } },
  ];
  const usage = { input_tokens: 900, output_tokens: 150, iterations: [{ type: 'message', model: MODEL, input_tokens: 900, output_tokens: 20 }, { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 900, output_tokens: 150 }] };
  const montar = (antes, depois) => {
    const base = eventosPadrao([antes], { usage });
    const fimTexto = base.findIndex((e) => e.type === 'content_block_stop' && e.index === 1);
    return [...base.slice(0, fimTexto), ...troca, { type: 'content_block_delta', index: 3, delta: { type: 'text_delta', text: depois } }, { type: 'content_block_stop', index: 3 }, ...base.slice(fimTexto + 1)];
  };
  for (const [nome, eventos] of [['continua', montar(completo.slice(0, 40), completo.slice(40))], ['recomeça', montar(completo.slice(0, 40), completo)]]) {
    const cli = clienteFalso({ eventos });
    const { env } = ambiente();
    const r = await perguntar(criarApp({ criarCliente: cli.criarCliente }), env, Q);
    const fim = r.eventos.at(-1).data;
    assert.equal(fim.outcome, 'grounded', nome);
    assert.equal(fim.resposta, JSON.parse(completo).resposta, nome);
    assert.equal(fim.modelo, 'claude-opus-4-8', nome);
    assert.equal(fim.usd, +((900 * 4e-6 + 150 * 20e-6) * 1.25).toFixed(4), nome);
  }
});

test('busca injetada (método significado, pontos em cosseno): trechos vêm dela, e o corte de fora do assunto usa o sentido', async () => {
  // a busca nova entra trocando só o objeto {metodo, provedor, buscar}; os pontos dela (< 1) nunca passam pelo limiar 2,0
  const ids = ['clt-art-143', 'clt-art-130', 'clt-art-134'];
  const pontos = [0.6123, 0.5517, 0.4102];
  const chamadas = [];
  const buscaSignificado = {
    metodo: 'significado',
    provedor: 'workers-ai',
    buscar: async (pergunta, k, env) => {
      chamadas.push({ pergunta, k, env });
      return ids.slice(0, k).map((id, i) => ({ id, nome: displayName(id), pontos: pontos[i], metodo: 'significado', nota: 'campo a mais' }));
    },
  };
  for (const id of ids) assert.ok(textoDoTrecho(id), id);
  const resposta = `Sim, em até três períodos [clt-art-134].`;
  const cli = clienteFalso({ eventos: eventosPadrao([saidaJson({ sem_resposta: false, resposta, citacoes: ['clt-art-134'] })]) });
  const { env, storage } = ambiente();
  const app = criarApp({ criarCliente: cli.criarCliente, busca: buscaSignificado });

  const saude = await (await app.fetch(new Request('https://v2.exemplo/v2/saude'), env, {})).json();
  assert.deepEqual(saude.busca, { metodo: 'significado', provedor: 'workers-ai' });

  // dentro do assunto pelo BM25 (Q tem 10,7 pontos lá), embora o maior cosseno seja 0,61
  const r = await perguntar(app, env, Q);
  assert.deepEqual(r.eventos[0].data.hits, ids.map((id, i) => ({ id, nome: displayName(id), pontos: pontos[i], metodo: 'significado' })));
  assert.equal(r.eventos.at(-1).data.outcome, 'grounded');
  assert.equal(chamadas[0].k, TRECHOS);
  assert.equal(chamadas[0].env, env, 'a busca recebe o env (binding AI)');
  assert.equal(cli.chamadas[0].messages[0].content, askPromptBr(Q, ids.map((id) => ({ id, text: textoDoTrecho(id) }))), 'o modelo vê os trechos da busca escolhida');

  // fora do assunto pelo sentido: a busca roda, o modelo não
  const longe = criarApp({ criarCliente: cli.criarCliente, busca: { ...buscaSignificado, buscar: async () => ids.map((id) => ({ id, nome: displayName(id), pontos: 0.413, metodo: 'significado' })) } });
  const f = await perguntar(longe, env, Q);
  assert.deepEqual(f.eventos.map((e) => [e.ev, e.data.outcome]), [['barrado', 'out_of_scope']]);
  assert.equal(cli.chamadas.length, 1, 'o modelo não foi chamado');
  assert.equal(storage.m.get(`reserva:${hoje()}`), 0);

  // regressão de 23/12: palavras diferentes das da lei (BM25 1,7), sentido perto (cosseno alto) → chega ao modelo
  const NOITE = 'Trabalho de noite, ganho a mais por isso?';
  assert.ok(foraDoAssunto(NOITE), 'o corte antigo, por palavra, barrava');
  const n = await perguntar(app, env, NOITE);
  assert.equal(n.eventos[0].ev, 'trechos');
  assert.equal(cli.chamadas.length, 2);

  // busca escolhida sem nenhum trecho: nada a mostrar nem a mandar ao modelo; a reserva volta inteira
  const vazia = criarApp({ criarCliente: cli.criarCliente, busca: { ...buscaSignificado, buscar: async () => [] } });
  const v = await perguntar(vazia, env, Q);
  assert.deepEqual(v.eventos.map((e) => [e.ev, e.data.outcome]), [['barrado', 'out_of_scope']]);
  assert.equal(cli.chamadas.length, 2);
  assert.equal(storage.m.get(`reserva:${hoje()}`), 0);
});

test('rotas fora do SSE: 404 nas rotas da v1, 403 de origem, 400 de pergunta vazia ou longa', async () => {
  const cli = clienteFalso({ eventos: eventosPadrao(['{}']) });
  const app = criarApp({ criarCliente: cli.criarCliente });
  const { env } = ambiente();
  const post = (caminho, corpo, origem = ORIGEM) => app.fetch(new Request(`https://v2.exemplo${caminho}`, { method: 'POST', headers: { Origin: origem, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }), env, {});
  assert.equal((await post('/perguntar', { pergunta: Q })).status, 404);
  assert.equal((await app.fetch(new Request('https://v2.exemplo/saude'), env, {})).status, 404);
  assert.equal((await post('/v2/perguntar', { pergunta: Q }, 'https://outro.exemplo')).status, 403);
  assert.equal((await post('/v2/perguntar', { pergunta: '' })).status, 400);
  assert.equal((await post('/v2/perguntar', { pergunta: 'x'.repeat(201) })).status, 400);
  assert.equal(cli.chamadas.length, 0);
});

test('conferência e leitura final, em unidade', () => {
  const ids = ['clt-art-134', 'clt-art-130', 'clt-art-143'];
  const ok = conferirV2({ sem_resposta: false, resposta: 'Sim [clt-art-134, clt-art-130].', citacoes: ['CLT-ART-134 '] }, ids);
  assert.equal(ok.outcome, 'grounded');
  assert.deepEqual(ok.citacoes.map((c) => c.id), ['clt-art-134', 'clt-art-130']);
  assert.equal(conferirV2({ sem_resposta: false, resposta: 'Não está nos documentos — procure o RH.', citacoes: [] }, ids).outcome, 'not_in_documents');
  assert.equal(conferirV2({ sem_resposta: false, resposta: '   ', citacoes: [] }, ids).outcome, 'not_in_documents');
  assert.equal(conferirV2({ sem_resposta: false, resposta: 'x'.repeat(1501) + ' [clt-art-134]', citacoes: ['clt-art-134'] }, ids).motivo, 'longa_demais');
  assert.equal(conferirV2({ sem_resposta: false, resposta: 'Sim.', citacoes: [] }, ids).motivo, 'sem_citacao');
  assert.equal(conferirV2({ sem_resposta: false, resposta: 'Sim [clt-art-58].', citacoes: ['clt-art-58'] }, ids).motivo, 'fora_da_busca');
  assert.deepEqual(MOTIVOS, ['fora_da_busca', 'sem_citacao', 'longa_demais']);
  assert.equal(ok.motivo, undefined, 'grounded sem motivo');
  assert.equal(lerSaidaFinal('{"sem_resposta":false,"resposta":"a","citacoes":"x"}'), null, 'formato errado');
  assert.equal(lerSaidaFinal('{"sem_resposta":false,"resposta":"a"'), null, 'cortado');
  assert.equal(custoUsd({ model: MODEL, usage: { input_tokens: 1000, output_tokens: 100 } }), 1000 * 4e-6 + 100 * 20e-6);
});
