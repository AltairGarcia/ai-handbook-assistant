// buscarV2 sem rede: adaptadores falsos (vetor da pergunta, reordenador, env.AI e fetch do Ollama).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CORPUS_BR, retrieveBr, displayName } from '../br.js';
import { buscarV2, rrf, cosseno, conferirVetores, carregarVetores, textoDoTrecho, adaptadorOllama, adaptadorWorkersAI, reordenadorWorkersAI, METODOS } from '../busca-v2.js';

// Vetores falsos: um eixo por trecho (dim = 133). A pergunta "aponta" para o trecho que o teste quiser.
const IDS = CORPUS_BR.chunks.map((c) => c.id);
const DIM = IDS.length;
const eixo = (id, peso = 1) => { const v = new Array(DIM).fill(0); v[IDS.indexOf(id)] = peso; return v; };
const VETORES = { provedor: 'falso', modelo: 'falso-1', dim: DIM, corpus_version: CORPUS_BR.version, trechos: Object.fromEntries(IDS.map((id) => [id, eixo(id)])) };
// Pergunta que mistura eixos: o maior peso vence no cosseno.
const apontaPara = (pesos) => Object.assign(async () => { const v = new Array(DIM).fill(0); for (const [id, p] of Object.entries(pesos)) v[IDS.indexOf(id)] = p; return v; }, { provedor: 'falso', modelo: 'falso-1' });
const Q = 'Quanto tempo de descanso precisa haver entre duas jornadas?'; // BM25 põe clt-art-66 em 1º

test('palavra: o BM25 atual no formato do contrato {id, nome, pontos, metodo}', async () => {
  const hits = await buscarV2(Q);
  assert.deepEqual(hits.map((h) => h.id), retrieveBr(Q).map((h) => h.id));
  for (const h of hits) {
    assert.deepEqual(Object.keys(h), ['id', 'nome', 'pontos', 'metodo']);
    assert.equal(h.nome, displayName(h.id));
    assert.equal(h.metodo, 'palavra');
    assert.equal(typeof h.pontos, 'number');
  }
  assert.equal(hits[0].id, 'clt-art-66');
});

test('significado: ordena pelo cosseno com o vetor da pergunta, k respeitado', async () => {
  const hits = await buscarV2(Q, 3, { metodo: 'significado', vetores: VETORES, vetorDaPergunta: apontaPara({ 'lgpd-art-48': 0.9, 'nr1-1.4.3': 0.5, 'clt-art-58': 0.1 }) });
  assert.deepEqual(hits.map((h) => h.id), ['lgpd-art-48', 'nr1-1.4.3', 'clt-art-58']);
  assert.ok(hits.every((h) => h.metodo === 'significado'));
  assert.ok(hits[0].pontos > hits[1].pontos && hits[1].pontos > hits[2].pontos);
  assert.equal((await buscarV2(Q, 5, { metodo: 'significado', vetores: VETORES, vetorDaPergunta: apontaPara({ 'lgpd-art-48': 1 }) })).length, 5);
});

test('rrf: soma de peso / (60 + posição); pesos mudam a ordem; empate pela 1ª lista', () => {
  const r = rrf([['a', 'b'], ['b', 'c']]);
  assert.deepEqual(r.map((x) => x.id), ['b', 'a', 'c']);
  assert.ok(Math.abs(r[0].nota - (1 / 62 + 1 / 61)) < 1e-12);
  assert.deepEqual(rrf([['a', 'b'], ['b', 'a']]).map((x) => x.id), ['a', 'b']);
  assert.deepEqual(rrf([['a', 'b'], ['b', 'a']], { pesos: [1, 2] }).map((x) => x.id), ['b', 'a']);
});

test('hibrido: junta BM25 e significado; o peso do significado pode virar a ordem', async () => {
  // BM25 põe clt-art-66 em 1º e X em 3º; o significado põe X em 1º e clt-art-66 em 2º.
  const bm = retrieveBr(Q, DIM).map((h) => h.id);
  const X = bm[2];
  const vet = apontaPara({ [X]: 0.9, 'clt-art-66': 0.8 });
  // significado: X, clt-art-66, depois os demais (cosseno 0) na ordem do corpus
  const sem = [X, 'clt-art-66', ...IDS.filter((id) => id !== X && id !== 'clt-art-66')];
  assert.equal(cosseno(eixo('clt-art-66'), eixo(X)), 0);
  for (const pesos of [[1, 1], [1, 2]]) {
    const hits = await buscarV2(Q, 3, { metodo: 'hibrido', pesos, vetores: VETORES, vetorDaPergunta: vet });
    const esperado = rrf([bm, sem], { pesos }).slice(0, 3);
    assert.deepEqual(hits.map((h) => h.id), esperado.map((x) => x.id), `pesos ${pesos}`);
    assert.deepEqual(hits.map((h) => h.pontos), esperado.map((x) => +x.nota.toFixed(5)));
    assert.ok(hits.every((h) => h.metodo === 'hibrido'));
  }
  // 1:1: 1/61 + 1/62 (clt-art-66) > 1/63 + 1/61 (X). 1:2: 1/61 + 2/62 < 1/63 + 2/61, e X passa à frente.
  assert.equal((await buscarV2(Q, 1, { metodo: 'hibrido', vetores: VETORES, vetorDaPergunta: vet }))[0].id, 'clt-art-66');
  assert.equal((await buscarV2(Q, 1, { metodo: 'hibrido', pesos: [1, 2], vetores: VETORES, vetorDaPergunta: vet }))[0].id, X);
});

test('rerank: reordena só os 10 primeiros do híbrido, com o texto do trecho; o resto fica rotulado hibrido', async () => {
  const vet = apontaPara({ 'clt-art-66': 1 });
  const hib = await buscarV2(Q, 12, { metodo: 'hibrido', vetores: VETORES, vetorDaPergunta: vet });
  let recebido;
  const reordenar = async (pergunta, trechos) => { recebido = { pergunta, trechos }; return trechos.map((_, i) => (i === 2 ? 9 : 1 - i / 100)); };
  const hits = await buscarV2(Q, 12, { metodo: 'rerank', vetores: VETORES, vetorDaPergunta: vet, reordenar });
  assert.equal(recebido.pergunta, Q);
  assert.equal(recebido.trechos.length, 10);
  assert.deepEqual(recebido.trechos.map((t) => t.id), hib.slice(0, 10).map((h) => h.id));
  const porId = new Map(CORPUS_BR.chunks.map((c) => [c.id, c]));
  assert.equal(recebido.trechos[0].texto, textoDoTrecho(porId.get(recebido.trechos[0].id)));
  assert.equal(hits[0].id, hib[2].id); // o 3º do híbrido ganhou a maior nota
  assert.deepEqual(hits.slice(0, 10).map((h) => h.metodo), new Array(10).fill('rerank'));
  assert.deepEqual(hits.slice(10).map((h) => [h.id, h.metodo]), hib.slice(10).map((h) => [h.id, 'hibrido']));
  assert.equal((await buscarV2(Q, 3, { metodo: 'rerank', vetores: VETORES, vetorDaPergunta: vet, reordenar })).length, 3);
});

test('provedor fora do ar: cai um degrau e o rótulo diz o que rodou; aoFalhar "erro" propaga', async () => {
  const quebrado = Object.assign(async () => { throw new Error('rede caiu'); }, { provedor: 'falso' });
  const palavra = await buscarV2(Q);
  const caiu = await buscarV2(Q, 3, { metodo: 'significado', vetores: VETORES, vetorDaPergunta: quebrado });
  assert.deepEqual(caiu, palavra);
  assert.ok(caiu.every((h) => h.metodo === 'palavra'));
  await assert.rejects(buscarV2(Q, 3, { metodo: 'hibrido', vetores: VETORES, vetorDaPergunta: quebrado, aoFalhar: 'erro' }), /rede caiu/);
  // reordenador quebrado ou com notas de menos: fica o híbrido
  const vet = apontaPara({ 'clt-art-66': 1 });
  const hib = await buscarV2(Q, 3, { metodo: 'hibrido', vetores: VETORES, vetorDaPergunta: vet });
  for (const reordenar of [async () => { throw new Error('reranker caiu'); }, async () => [1, 2]]) {
    assert.deepEqual(await buscarV2(Q, 3, { metodo: 'rerank', vetores: VETORES, vetorDaPergunta: vet, reordenar }), hib);
  }
  await assert.rejects(buscarV2(Q, 3, { metodo: 'rerank', vetores: VETORES, vetorDaPergunta: vet, reordenar: async () => [1], aoFalhar: 'erro' }), /notas/);
});

test('recusa vetores de outro corpus, trecho faltando, dimensão trocada e provedor ou modelo diferente', async () => {
  const vet = apontaPara({ 'clt-art-66': 1 });
  assert.throws(() => conferirVetores({ ...VETORES, corpus_version: '4e60542ca352' }), /corpus/);
  const { [IDS[0]]: _fora, ...semUm } = VETORES.trechos;
  assert.throws(() => conferirVetores({ ...VETORES, trechos: semUm }), new RegExp(`sem o trecho ${IDS[0]}`));
  assert.throws(() => conferirVetores({ ...VETORES, dim: DIM + 1 }), /dimensão/);
  const curto = Object.assign(async () => [1, 0, 0], { provedor: 'falso' });
  await assert.rejects(buscarV2(Q, 3, { metodo: 'significado', vetores: VETORES, vetorDaPergunta: curto, aoFalhar: 'erro' }), /dimensão/);
  await assert.rejects(buscarV2(Q, 3, { metodo: 'significado', vetores: { ...VETORES, provedor: 'ollama' }, vetorDaPergunta: vet }), /mesmo/);
  await assert.rejects(buscarV2(Q, 3, { metodo: 'significado', vetores: { ...VETORES, modelo: 'outro' }, vetorDaPergunta: vet }), /modelo/);
});

test('método desconhecido ou sem adaptador: erro claro', async () => {
  assert.deepEqual(METODOS, ['palavra', 'significado', 'hibrido', 'rerank']);
  await assert.rejects(buscarV2(Q, 3, { metodo: 'semantico' }), /desconhecido/);
  await assert.rejects(buscarV2(Q, 3, { metodo: 'significado', vetores: VETORES }), /vetorDaPergunta/);
  await assert.rejects(buscarV2(Q, 3, { metodo: 'rerank', vetores: VETORES, vetorDaPergunta: apontaPara({}) }), /reordenar/);
  await assert.rejects(buscarV2(Q, 3, { metodo: 'significado', vetorDaPergunta: async () => [] }), /opts.vetores/);
});

test('os arquivos de vetores do repositório são do corpus atual (corpus mudou -> gerar de novo)', () => {
  for (const p of ['workers-ai']) {   // os do Ollama serviram à medição da v2 e ficaram no ramo v2
    const v = carregarVetores(p);
    assert.equal(v.provedor, p);
    assert.equal(v.dim, 1024);
    assert.equal(Object.keys(v.trechos).length, CORPUS_BR.chunks.length);
    assert.equal(v.tokens_max, Math.max(...Object.values(v.tokens)));
  }
});

test('adaptador Workers AI: vetor e tokens do env.AI; reordenador devolve as notas na ordem dos trechos', async () => {
  const chamadas = [];
  const ai = { async run(modelo, entrada) {
    chamadas.push([modelo, entrada]);
    if (modelo === '@cf/baai/bge-m3') return { data: [[0.1, 0.2]], shape: [1, 2], meta: { cost_metric_value_1: 7 } };
    return { response: [{ id: 1, score: 0.9 }, { id: 0, score: 0.2 }] }; // o Workers AI devolve por nota, com o índice de entrada
  } };
  const a = adaptadorWorkersAI(ai);
  assert.equal(a.provedor, 'workers-ai');
  assert.deepEqual(await a('pergunta'), [0.1, 0.2]);
  assert.deepEqual(await a.detalhe('pergunta'), { vetor: [0.1, 0.2], tokens: 7 });
  assert.deepEqual(chamadas[0], ['@cf/baai/bge-m3', { text: ['pergunta'] }]);
  const r = reordenadorWorkersAI(ai);
  assert.deepEqual(await r('q', [{ id: 'x', texto: 'tx' }, { id: 'y', texto: 'ty' }]), [0.2, 0.9]);
  assert.deepEqual(chamadas.at(-1), ['@cf/baai/bge-reranker-base', { query: 'q', contexts: [{ text: 'tx' }, { text: 'ty' }] }]);
});

test('adaptador Ollama: bge-m3 com num_ctx 8192 e truncate=false (texto longo dá erro, não é cortado)', async (t) => {
  let corpo;
  t.mock.method(globalThis, 'fetch', async (url, init) => { corpo = { url, ...JSON.parse(init.body) }; return new Response(JSON.stringify({ embeddings: [[0.3, 0.4]], prompt_eval_count: 11 })); });
  const a = adaptadorOllama();
  assert.equal(a.provedor, 'ollama');
  assert.deepEqual(await a.detalhe('texto'), { vetor: [0.3, 0.4], tokens: 11 });
  assert.equal(corpo.url, 'http://localhost:11434/api/embed');
  assert.deepEqual([corpo.model, corpo.input, corpo.options.num_ctx, corpo.truncate], ['bge-m3', ['texto'], 8192, false]);
});
