// Cópia da busca-v2.js da raiz para o Worker (como br.js é cópia do br.js da raiz), com as mesmas contas e os mesmos rótulos:
//   palavra      BM25 de br.js (retrieveBr), sem provedor
//   significado  cosseno entre o vetor da pergunta e o de cada trecho
//   hibrido      RRF (k=60) das duas listas inteiras, pesos [palavra, significado]
//   rerank       top N do híbrido -> reordenador -> top k (da posição N+1 em diante fica a ordem do híbrido, rotulada 'hibrido')
// O que muda em relação à raiz: o Worker não tem disco. O corpus é o de corpus.js (SECS + VERSAO_CORPUS, gerados por
// scripts/corpus-br/gen-live-corpus.mjs) e os vetores entram por opts.vetores (vetores.js, de scripts/corpus-br/gen-live-vetores.mjs).
// Sem o adaptador do Ollama (só serve à medição local). A paridade com a raiz é conferida em test/busca-v2.test.js.
import { SECS, VERSAO_CORPUS } from './corpus.js';
import { retrieveBr, displayName } from './br.js';

export const METODOS = ['palavra', 'significado', 'hibrido', 'rerank'];
export const RRF_K = 60;
export const CANDIDATOS_RERANK = 10;
// O corpus no formato da raiz ({chunks:[{id, heading, text}], version}): o MESMO de onde sai o texto que vai ao modelo.
export const CORPUS = { chunks: SECS.map((s) => ({ id: s.id, heading: s.h, text: s.t })), version: VERSAO_CORPUS };
// O mesmo texto que o BM25 indexa e que gerou os vetores: título da seção + texto (textoDoTrecho na raiz).
export const textoParaVetor = (c) => `${c.heading} ${c.text}`;

// Recusa vetores de outro corpus, com trecho faltando ou com dimensão trocada: vetor velho não pode ranquear corpus novo.
export function conferirVetores(v, corpus = CORPUS) {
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
const listaPalavra = (pergunta) => retrieveBr(pergunta, CORPUS.chunks.length).map((h) => ({ id: h.id, nota: h.score }));
function listaSignificado(qvec, vetores) {
  if (!Array.isArray(qvec) || qvec.length !== vetores.dim) throw new Error(`vetor da pergunta com dimensão ${qvec?.length}, vetores do corpus com ${vetores.dim}`);
  return CORPUS.chunks.map((c, i) => ({ id: c.id, i, nota: cosseno(qvec, vetores.trechos[c.id]) }))
    .sort((a, b) => b.nota - a.nota || a.i - b.i).map(({ id, nota }) => ({ id, nota }));
}
const hit = (metodo, casas) => ({ id, nota }) => ({ id, nome: displayName(id), pontos: +nota.toFixed(casas), metodo });

// buscarV2(pergunta, k = 3, opts): as mesmas opções da raiz, menos corpus (é sempre CORPUS). Aqui opts.vetores é obrigatório
// fora do método palavra. aoFalhar: 'palavra' (padrão: se o provedor falhar, cai para o BM25 e o rótulo `metodo` diz qual rodou) | 'erro'.
export async function buscarV2(pergunta, k = 3, opts = {}) {
  const { metodo = 'palavra', vetorDaPergunta, reordenar, vetores, pesos = [1, 1], rrfK = RRF_K,
    candidatos = CANDIDATOS_RERANK, aoFalhar = 'palavra' } = opts;
  if (!METODOS.includes(metodo)) throw new Error(`metodo desconhecido: ${metodo} (use ${METODOS.join('|')})`);
  const palavra = () => listaPalavra(pergunta).slice(0, k).map(hit('palavra', 3));
  if (metodo === 'palavra') return palavra();

  if (typeof vetorDaPergunta !== 'function') throw new Error(`metodo ${metodo} precisa do adaptador vetorDaPergunta`);
  if (metodo === 'rerank' && typeof reordenar !== 'function') throw new Error('metodo rerank precisa do adaptador reordenar');
  if (!vetores) throw new Error('sem vetores do corpus: passe opts.vetores (no Worker não há disco)');
  conferirVetores(vetores);
  // Vetor da pergunta e vetores do corpus têm de vir do mesmo provedor e modelo (contrato). Adaptador sem rótulo não é conferido.
  if (vetorDaPergunta.provedor && vetores.provedor && vetorDaPergunta.provedor !== vetores.provedor) throw new Error(`pergunta por ${vetorDaPergunta.provedor}, corpus por ${vetores.provedor}: o provedor tem de ser o mesmo`);
  if (vetorDaPergunta.modelo && vetores.modelo && vetorDaPergunta.modelo !== vetores.modelo) throw new Error(`pergunta pelo modelo ${vetorDaPergunta.modelo}, corpus pelo ${vetores.modelo}`);

  let qvec;
  try { qvec = await vetorDaPergunta(pergunta); } catch (e) { if (aoFalhar === 'erro') throw e; return palavra(); }
  const sem = listaSignificado(qvec, vetores);
  if (metodo === 'significado') return sem.slice(0, k).map(hit('significado', 4));

  const hib = rrf([listaPalavra(pergunta).map((h) => h.id), sem.map((h) => h.id)], { k: rrfK, pesos });
  if (metodo === 'hibrido') return hib.slice(0, k).map(hit('hibrido', 5));

  const topo = hib.slice(0, candidatos), resto = hib.slice(candidatos);
  const porId = new Map(CORPUS.chunks.map((c) => [c.id, c]));
  let notas;
  try {
    notas = await reordenar(pergunta, topo.map(({ id }) => ({ id, texto: textoParaVetor(porId.get(id)) })));
    if (!Array.isArray(notas) || notas.length !== topo.length || notas.some((n) => typeof n !== 'number')) throw new Error(`reordenador devolveu ${notas?.length} notas para ${topo.length} trechos`);
  } catch (e) { if (aoFalhar === 'erro') throw e; return hib.slice(0, k).map(hit('hibrido', 5)); }
  const reord = topo.map((h, i) => ({ id: h.id, i, nota: notas[i] })).sort((a, b) => b.nota - a.nota || a.i - b.i);
  return [...reord.map(hit('rerank', 4)), ...resto.map(hit('hibrido', 5))].slice(0, k);
}

// ---- adaptadores do Workers AI (iguais aos da raiz) ----
// `ai` é o binding env.AI do Worker (ou qualquer objeto com run(modelo, entrada)).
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
