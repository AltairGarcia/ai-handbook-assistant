// A busca escolhida DENTRO do Worker (src/busca.js → src/busca-v2.js), sem rede e sem modelo de linguagem:
// um env.AI FALSO devolve os vetores bge-m3 das 40 perguntas salvos na medição de 10/12 (evals/v2-busca-cache-workers-ai.json),
// e os vetores do corpus vêm de src/vetores.js. Nenhum teste chama a Cloudflare nem a Anthropic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUSCA, textoDoTrecho } from '../src/busca.js';
import * as nucleo from '../src/busca-v2.js';
import { VETORES } from '../src/vetores.js';
import { SECS, VERSAO_CORPUS } from '../src/corpus.js';
import { criarApp } from '../src/app.js';
import { RegrasLimites } from '../src/limites.js';
import { retrieveBr, displayName } from '../src/br.js';

// Raiz do repositório público, duas pastas acima. Sem a raiz, o teste FALHA em vez de pular.
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ler = (...p) => JSON.parse(fs.readFileSync(path.join(REPO, ...p), 'utf8'));
const CASES = ler('evals', 'br-cases.json');
const COM = CASES.answerable, SEM = CASES.unanswerable, TODAS = [...COM, ...SEM];
const CACHE = ler('evals', 'v2-busca-cache-workers-ai.json');
const ORIGEM = 'https://altairgarcia.github.io';

// env.AI falso: só aceita o modelo e o formato do adaptador, e só conhece as 40 perguntas (texto desconhecido = erro).
function aiFalso() {
  const chamadas = [];
  return {
    chamadas,
    async run(modelo, entrada) {
      chamadas.push(entrada.text?.[0]);
      if (modelo !== '@cf/baai/bge-m3') throw new Error(`modelo inesperado: ${modelo}`);
      if (Object.keys(entrada).join() !== 'text' || entrada.text.length !== 1) throw new Error(`entrada inesperada: ${JSON.stringify(entrada).slice(0, 80)}`);
      const v = CACHE.perguntas[entrada.text[0]];
      if (!v) throw new Error(`pergunta sem vetor salvo: ${entrada.text[0]}`);
      return { shape: [1, v.length], data: [v] };
    },
  };
}
const doCache = Object.assign(async (t) => { const v = CACHE.perguntas[t]; if (!v) throw new Error(t); return v; }, { provedor: 'workers-ai', modelo: '@cf/baai/bge-m3' });

test('vetores.js = data/v2-vetores-workers-ai.json, do MESMO corpus de corpus.js (versão e ids)', async () => {
  const arq = ler('data', 'v2-vetores-workers-ai.json');
  const { CORPUS_BR } = await import(path.join(REPO, 'br.js'));
  for (const k of ['provedor', 'modelo', 'dim', 'corpus_version', 'n']) assert.equal(VETORES[k], arq[k], k);
  assert.deepEqual(VETORES.trechos, arq.trechos);
  assert.equal(VETORES.provedor, 'workers-ai');
  assert.equal(VETORES.modelo, '@cf/baai/bge-m3');
  assert.equal(VETORES.corpus_version, VERSAO_CORPUS);
  assert.equal(VERSAO_CORPUS, CORPUS_BR.version);
  assert.deepEqual(Object.keys(VETORES.trechos).sort(), SECS.map((s) => s.id).sort());
  assert.equal(CACHE.modelo, VETORES.modelo, 'perguntas e corpus pelo mesmo modelo');
});

test('paridade com busca-v2.js da raiz nas 40 perguntas, nos 4 métodos (mesmos ids e pontos)', async () => {
  const raiz = await import(path.join(REPO, 'busca-v2.js'));
  const vetoresRaiz = raiz.carregarVetores('workers-ai');
  const reordenar = async (q, trechos) => trechos.map((t) => { const n = CACHE.rerank?.notas[q]?.[t.id]; if (n == null) throw new Error(`sem nota: ${q} / ${t.id}`); return n; });
  const cfgs = [{ metodo: 'palavra' }, { metodo: 'significado' }, { metodo: 'hibrido', pesos: [1, 1] }, { metodo: 'hibrido', pesos: [1, 2] }, { metodo: 'rerank', pesos: [1, 1], reordenar }];
  for (const cfg of cfgs) {
    for (const c of TODAS) {
      const a = await nucleo.buscarV2(c.question, 3, { ...cfg, vetorDaPergunta: doCache, vetores: VETORES, aoFalhar: 'erro' });
      const b = await raiz.buscarV2(c.question, 3, { ...cfg, vetorDaPergunta: doCache, vetores: vetoresRaiz, aoFalhar: 'erro' });
      assert.deepEqual(a, b, `${cfg.metodo} ${cfg.pesos ?? ''} ${c.id}`);
    }
  }
  // a lista inteira do significado também é a mesma
  const q = COM[0].question;
  assert.deepEqual(await nucleo.buscarV2(q, SECS.length, { metodo: 'significado', vetorDaPergunta: doCache, vetores: VETORES }),
    await raiz.buscarV2(q, SECS.length, { metodo: 'significado', vetorDaPergunta: doCache, vetores: vetoresRaiz }));
});

test('BUSCA do Worker com env.AI falso reproduz a medição: 29/30 no top 3 (só B03 fora), hit@1 25, tudo rotulado significado', async () => {
  const ai = aiFalso();
  const env = { AI: ai };
  assert.deepEqual({ metodo: BUSCA.metodo, provedor: BUSCA.provedor }, { metodo: 'significado', provedor: 'workers-ai' });
  const raiz = await import(path.join(REPO, 'busca-v2.js'));
  const vetoresRaiz = raiz.carregarVetores('workers-ai');
  let top3 = 0, hit1 = 0;
  const erros = [];
  for (const c of TODAS) {
    const hits = await BUSCA.buscar(c.question, 3, env);
    assert.equal(ai.chamadas.at(-1), c.question, 'o vetor é da pergunta como veio');
    assert.equal(hits.length, 3);
    for (const h of hits) {
      assert.deepEqual(Object.keys(h), ['id', 'nome', 'pontos', 'metodo']);
      assert.equal(h.metodo, 'significado', c.id);
      assert.equal(h.nome, displayName(h.id));
      assert.ok(h.pontos > 0 && h.pontos < 1, `${c.id}: cosseno ${h.pontos}`);
      assert.ok(textoDoTrecho(h.id), `${h.id} tem texto no corpus do prompt`);
    }
    assert.deepEqual(hits, await raiz.buscarV2(c.question, 3, { metodo: 'significado', vetorDaPergunta: doCache, vetores: vetoresRaiz, aoFalhar: 'erro' }), c.id);
    if (!c.ids) continue;
    if (hits.some((h) => c.ids.includes(h.id))) top3++; else erros.push(c.id);
    if (c.ids.includes(hits[0].id)) hit1++;
  }
  assert.equal(ai.chamadas.length, 40, 'uma chamada ao Workers AI por pergunta');
  assert.equal(top3, 29);
  assert.deepEqual(erros, ['B03']);
  assert.equal(hit1, 25);
});

test('pelo servidor: sem chave, as 40 saem só `limite` sem Workers AI; com chave, N09 e N10 saem barradas pelo sentido e as outras têm os trechos da medição', async () => {
  const pedir = async (app, env, q) => {
    const promessas = [];
    const res = await app.fetch(new Request('https://v2.exemplo/v2/perguntar', { method: 'POST', headers: { Origin: ORIGEM, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' }, body: JSON.stringify({ pergunta: q }) }), env, { waitUntil: (p) => promessas.push(p) });
    const corpo = await res.text();
    await Promise.all(promessas);
    return corpo.split('\n\n').filter((b) => b.trim()).map((b) => ({ ev: /^event: (.+)$/m.exec(b)[1], data: JSON.parse(/^data: (.+)$/m.exec(b)[1]) }));
  };
  const fim = (ev) => (ev.at(-1).ev === 'limite' ? ev.at(-1).data.motivo : ev.at(-1).data.outcome);

  // sem chave: nada roda além do código (porteiro, corte BM25); nenhuma chamada ao Workers AI
  let ai = aiFalso();
  let env = { AI: ai, ORIGENS: ORIGEM, TETO_USD_DIA: '1.00', MAX_POR_VISITANTE: '15', LIMITES: { idFromName: (n) => n, get: () => ({ estado: async () => ({ gasto: 0 }) }) } };
  const semModelo = criarApp({ criarCliente: () => { throw new Error('o modelo não pode ser chamado'); } });
  const saude = await (await semModelo.fetch(new Request('https://v2.exemplo/v2/saude'), env, {})).json();
  assert.deepEqual(saude.busca, { metodo: 'significado', provedor: 'workers-ai' });
  assert.equal(saude.chave, false);
  const fins = {};
  for (const c of TODAS) {
    const ev = await pedir(semModelo, env, c.question);
    assert.equal(ev.length, 1, c.id);
    fins[c.id] = fim(ev);
  }
  assert.deepEqual(Object.entries(fins).filter(([, f]) => f !== 'sem_chave'), []);
  assert.equal(ai.chamadas.length, 0, 'sem chave: o Workers AI não é chamado');

  // com chave e limite folgado: os trechos são os da busca medida, e o Workers AI roda 1 vez por pergunta que passou do corte
  const m = new Map();
  const regras = new RegrasLimites({ get: async (k) => m.get(k), put: async (o) => { for (const [k, v] of Object.entries(o)) m.set(k, v); }, list: async () => new Map(), delete: async () => {} });
  ai = aiFalso();
  env = { ...env, AI: ai, TETO_USD_DIA: '10.00', MAX_POR_VISITANTE: '100', ANTHROPIC_API_KEY: 'chave-falsa', SAL_VISITANTE: 'sal-falso', LIMITES: { idFromName: (n) => n, get: () => regras } };
  const recusa = { type: 'message_delta', delta: { stop_reason: 'refusal' }, usage: { input_tokens: 900, output_tokens: 0 } };
  const comModelo = criarApp({ criarCliente: () => ({ beta: { messages: { stream: () => ({
    async *[Symbol.asyncIterator]() { yield { type: 'message_start', message: { model: 'claude-opus-5-5', usage: { input_tokens: 900, output_tokens: 1 } } }; yield recusa; },
    async finalMessage() { return { model: 'claude-opus-5-5', stop_reason: 'refusal', usage: recusa.usage }; },
  }) } } }) });
  for (const c of TODAS) {
    const ev = await pedir(comModelo, env, c.question);
    if (['N09', 'N10'].includes(c.id)) { assert.deepEqual(ev.map((e) => e.ev), ['barrado'], c.id); continue; }
    assert.deepEqual(ev.map((e) => e.ev), ['trechos', 'final'], c.id);
    assert.deepEqual(ev[0].data.hits, await BUSCA.buscar(c.question, 3, { AI: aiFalso() }), c.id);
  }
  assert.equal(ai.chamadas.length, 40, 'uma busca por pergunta');
});

test('Workers AI fora do ar ou binding ausente: cai para o BM25, rotulado palavra', async () => {
  const q = COM[0].question;
  const bm25 = retrieveBr(q, 3).map((h) => ({ id: h.id, nome: displayName(h.id), pontos: h.score, metodo: 'palavra' }));
  assert.deepEqual(await BUSCA.buscar(q, 3, { AI: { run: async () => { throw new Error('3040: capacidade esgotada'); } } }), bm25);
  assert.deepEqual(await BUSCA.buscar(q, 3, { AI: { run: async () => ({ data: [] }) } }), bm25, 'resposta sem vetor');
  assert.deepEqual(await BUSCA.buscar(q, 3, {}), bm25, 'sem binding');
  assert.deepEqual(await BUSCA.buscar(q, 3), bm25, 'sem env');
});

test('vetores de outro corpus, faltando trecho ou de outro modelo: buscarV2 recusa (não ranqueia com vetor velho)', async () => {
  const op = (vetores, vetorDaPergunta = doCache) => nucleo.buscarV2(COM[0].question, 3, { metodo: 'significado', vetorDaPergunta, vetores });
  await assert.rejects(op({ ...VETORES, corpus_version: '000000000000' }), /vetores do corpus 000000000000/);
  const { [SECS[0].id]: _fora, ...faltando } = VETORES.trechos;
  await assert.rejects(op({ ...VETORES, trechos: faltando }), new RegExp(`sem o trecho ${SECS[0].id}`));
  await assert.rejects(op(VETORES, Object.assign(async () => [], { provedor: 'ollama', modelo: 'bge-m3' })), /o provedor tem de ser o mesmo/);
  await assert.rejects(op(VETORES, Object.assign(async () => [], { provedor: 'workers-ai', modelo: '@cf/baai/bge-large-en-v1.5' })), /modelo/);
});

test('corte por sentido: escolhido nas 40 antigas, confere nas 50 novas (todas as com resposta passam, todas as fora do assunto não)', async () => {
  const { CORTE_SIGNIFICADO } = await import('../src/app.js');
  const { buscarV2: buscar } = await import('../src/busca-v2.js');
  const { VETORES } = await import('../src/vetores.js');
  const ler = (f) => JSON.parse(fs.readFileSync(new URL('../../evals/' + f, import.meta.url), 'utf8'));
  for (const [casos, cache] of [['br-cases.json', 'v2-busca-cache-workers-ai.json'], ['br-heldout-cases.json', 'v2-heldout-cache-workers-ai.json']]) {
    const c = ler(casos), v = ler(cache).perguntas;
    const vetor = Object.assign(async (t) => v[t], { provedor: 'workers-ai', modelo: '@cf/baai/bge-m3' });
    const topo = async (q) => (await buscar(q.question, 1, { metodo: 'significado', vetorDaPergunta: vetor, vetores: VETORES, aoFalhar: 'erro' }))[0].pontos;
    for (const q of c.answerable) assert.ok(await topo(q) >= CORTE_SIGNIFICADO, q.id);
    for (const q of c.unanswerable.filter((x) => x.kind === 'off_topic' && x.id !== 'N08')) assert.ok(await topo(q) < CORTE_SIGNIFICADO, q.id);   // N08 (refeitório) é do trabalho: vai ao modelo, que recusa
  }
});
