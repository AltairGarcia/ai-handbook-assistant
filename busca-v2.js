// Busca da v2 do "Pergunte à lei": buscarV2(pergunta, k, {metodo}) -> [{id, nome, pontos, metodo}] (CONTRATO-v2, seção Busca).
//   palavra      BM25 de br.js (retrieveBr), sem provedor
//   significado  cosseno entre o vetor da pergunta e o de cada trecho
//   hibrido      RRF (k=60) das duas listas inteiras, pesos [palavra, significado]
//   rerank       top N do híbrido -> reordenador -> top k (da posição N+1 em diante fica a ordem do híbrido, rotulada 'hibrido')
// Os vetores do corpus vêm de data/v2-vetores-<provedor>.json, gerados por scripts/v2-vetores.js com o MESMO provedor que gera
// o vetor da pergunta na hora. O provedor fica atrás de adaptadores injetáveis:
//   vetorDaPergunta(texto) -> Promise<number[]>   (propriedades .provedor e .modelo: escolhem e conferem o arquivo de vetores)
//   reordenar(pergunta, [{id, texto}]) -> Promise<number[]>   (uma nota por trecho, na mesma ordem)
// Sem dependência nova: só fetch (Ollama) ou o binding env.AI do Worker (Workers AI).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CORPUS_BR, retrieveBr, displayName } from './br.js';

export const METODOS = ['palavra', 'significado', 'hibrido', 'rerank'];
export const RRF_K = 60;
export const CANDIDATOS_RERANK = 10;
// O mesmo texto que o BM25 indexa: título da seção + texto.
export const textoDoTrecho = (c) => `${c.heading} ${c.text}`;

// ---- vetores do corpus ----
export const arquivoVetores = (provedor) => fileURLToPath(new URL(`./data/v2-vetores-${provedor}.json`, import.meta.url));
const cache = new Map();
export function carregarVetores(provedor, corpus = CORPUS_BR) {
  if (!cache.has(provedor)) cache.set(provedor, conferirVetores(JSON.parse(fs.readFileSync(arquivoVetores(provedor), 'utf8')), corpus));
  return cache.get(provedor);
}
// Recusa arquivo de outro corpus, com trecho faltando ou com dimensão trocada: vetor velho não pode ranquear corpus novo.
export function conferirVetores(v, corpus = CORPUS_BR) {
  if (!v || typeof v.trechos !== 'object') throw new Error('arquivo de vetores sem "trechos"');
  if (v.corpus_version !== corpus.version) throw new Error(`vetores do corpus ${v.corpus_version}, corpus atual ${corpus.version}: gere de novo (scripts/v2-vetores.js)`);
  for (const c of corpus.chunks) {
    const x = v.trechos[c.id];
    if (!Array.isArray(x)) throw new Error(`vetores sem o trecho ${c.id}`);
    if (x.length !== v.dim) throw new Error(`trecho ${c.id} com dimensão ${x.length}, esperada ${v.dim}`);
  }
  return v;
}

export function cosseno(a, b) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return d / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

// Reciprocal Rank Fusion: nota = soma de peso / (k + posição), posição a partir de 1. Empate: ordem da 1ª lista, depois da 2ª.
export function rrf(listas, { k = RRF_K, pesos = listas.map(() => 1) } = {}) {
  const nota = new Map(), primeira = new Map();
  listas.forEach((ids, li) => ids.forEach((id, r) => {
    nota.set(id, (nota.get(id) || 0) + pesos[li] / (k + r + 1));
    if (!primeira.has(id)) primeira.set(id, li * 1e6 + r);
  }));
  return [...nota].sort((a, b) => b[1] - a[1] || primeira.get(a[0]) - primeira.get(b[0])).map(([id, n]) => ({ id, nota: n }));
}

// ---- listas inteiras por método (sem corte em k) ----
const listaPalavra = (pergunta, corpus) => retrieveBr(pergunta, corpus.chunks.length, corpus).map((h) => ({ id: h.id, nota: h.score }));
function listaSignificado(qvec, corpus, vetores) {
  if (!Array.isArray(qvec) || qvec.length !== vetores.dim) throw new Error(`vetor da pergunta com dimensão ${qvec?.length}, vetores do corpus com ${vetores.dim}`);
  return corpus.chunks.map((c, i) => ({ id: c.id, i, nota: cosseno(qvec, vetores.trechos[c.id]) }))
    .sort((a, b) => b.nota - a.nota || a.i - b.i).map(({ id, nota }) => ({ id, nota }));
}
const hit = (metodo, casas) => ({ id, nota }) => ({ id, nome: displayName(id), pontos: +nota.toFixed(casas), metodo });

// buscarV2(pergunta, k = 3, opts)
// opts: metodo ('palavra' por padrão: o stub do contrato), vetorDaPergunta, reordenar, vetores (objeto já carregado; sem ele,
//   lê data/v2-vetores-<vetorDaPergunta.provedor>.json), pesos [palavra, significado] (padrão [1, 1]), rrfK, candidatos (rerank),
//   aoFalhar: 'palavra' (padrão: se o provedor falhar, cai para o degrau abaixo e o rótulo `metodo` diz qual rodou) | 'erro'.
export async function buscarV2(pergunta, k = 3, opts = {}) {
  const { metodo = 'palavra', corpus = CORPUS_BR, vetorDaPergunta, reordenar, pesos = [1, 1], rrfK = RRF_K,
    candidatos = CANDIDATOS_RERANK, aoFalhar = 'palavra' } = opts;
  if (!METODOS.includes(metodo)) throw new Error(`metodo desconhecido: ${metodo} (use ${METODOS.join('|')})`);
  const palavra = () => listaPalavra(pergunta, corpus).slice(0, k).map(hit('palavra', 3));
  if (metodo === 'palavra') return palavra();

  if (typeof vetorDaPergunta !== 'function') throw new Error(`metodo ${metodo} precisa do adaptador vetorDaPergunta`);
  if (metodo === 'rerank' && typeof reordenar !== 'function') throw new Error('metodo rerank precisa do adaptador reordenar');
  let vetores = opts.vetores;
  if (!vetores) {
    if (!vetorDaPergunta.provedor) throw new Error('sem vetores do corpus: passe opts.vetores ou um adaptador com .provedor');
    vetores = carregarVetores(vetorDaPergunta.provedor, corpus);
  } else conferirVetores(vetores, corpus);
  // Vetor da pergunta e vetores do corpus têm de vir do mesmo provedor e modelo (contrato). Adaptador sem rótulo não é conferido.
  if (vetorDaPergunta.provedor && vetores.provedor && vetorDaPergunta.provedor !== vetores.provedor) throw new Error(`pergunta por ${vetorDaPergunta.provedor}, corpus por ${vetores.provedor}: o provedor tem de ser o mesmo`);
  if (vetorDaPergunta.modelo && vetores.modelo && vetorDaPergunta.modelo !== vetores.modelo) throw new Error(`pergunta pelo modelo ${vetorDaPergunta.modelo}, corpus pelo ${vetores.modelo}`);

  let qvec;
  try { qvec = await vetorDaPergunta(pergunta); } catch (e) { if (aoFalhar === 'erro') throw e; return palavra(); }
  const sem = listaSignificado(qvec, corpus, vetores);
  if (metodo === 'significado') return sem.slice(0, k).map(hit('significado', 4));

  const hib = rrf([listaPalavra(pergunta, corpus).map((h) => h.id), sem.map((h) => h.id)], { k: rrfK, pesos });
  if (metodo === 'hibrido') return hib.slice(0, k).map(hit('hibrido', 5));

  const topo = hib.slice(0, candidatos), resto = hib.slice(candidatos);
  const porId = new Map(corpus.chunks.map((c) => [c.id, c]));
  let notas;
  try {
    notas = await reordenar(pergunta, topo.map(({ id }) => ({ id, texto: textoDoTrecho(porId.get(id)) })));
    if (!Array.isArray(notas) || notas.length !== topo.length || notas.some((n) => typeof n !== 'number')) throw new Error(`reordenador devolveu ${notas?.length} notas para ${topo.length} trechos`);
  } catch (e) { if (aoFalhar === 'erro') throw e; return hib.slice(0, k).map(hit('hibrido', 5)); }
  const reord = topo.map((h, i) => ({ id: h.id, i, nota: notas[i] })).sort((a, b) => b.nota - a.nota || a.i - b.i);
  return [...reord.map(hit('rerank', 4)), ...resto.map(hit('hibrido', 5))].slice(0, k);
}

// ---- adaptadores de provedor ----
// Ollama local (medição e geração de vetores). bge-m3 sem prefixo; num_ctx 8192 e truncate=false: texto longo dá erro, não é cortado.
export function adaptadorOllama({ url = 'http://localhost:11434', modelo = 'bge-m3', numCtx = 8192 } = {}) {
  const detalhe = async (texto) => {
    const res = await fetch(`${url}/api/embed`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: modelo, input: [texto], options: { num_ctx: numCtx }, truncate: false }) });
    if (!res.ok) throw new Error(`ollama ${res.status}: ${await res.text()}`);
    const j = await res.json();
    return { vetor: j.embeddings[0], tokens: j.prompt_eval_count ?? null };
  };
  return Object.assign(async (texto) => (await detalhe(texto)).vetor, { provedor: 'ollama', modelo, detalhe });
}
// Workers AI: `ai` é o binding env.AI do Worker (ou qualquer objeto com run(modelo, entrada), como a sonda local de scripts/).
export function adaptadorWorkersAI(ai, { modelo = '@cf/baai/bge-m3' } = {}) {
  const detalhe = async (texto) => {
    const out = await ai.run(modelo, { text: [texto] });
    if (!out?.data?.[0]) throw new Error(`Workers AI ${modelo} sem vetor`);
    return { vetor: out.data[0], tokens: out.meta?.cost_metric_value_1 ?? null };
  };
  return Object.assign(async (texto) => (await detalhe(texto)).vetor, { provedor: 'workers-ai', modelo, detalhe });
}
export function reordenadorWorkersAI(ai, { modelo = '@cf/baai/bge-reranker-base' } = {}) {
  return Object.assign(async (pergunta, trechos) => {
    const out = await ai.run(modelo, { query: pergunta, contexts: trechos.map((t) => ({ text: t.texto })) });
    const notas = new Array(trechos.length).fill(null);
    for (const r of out?.response || []) notas[r.id] = r.score;
    return notas;
  }, { provedor: 'workers-ai', modelo });
}
