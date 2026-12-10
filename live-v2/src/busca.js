// Busca da v2 atrás de uma função só: buscarV2(pergunta, k) → [{id, nome, pontos, metodo}] (contrato da v2).
// Hoje é um STUB: o BM25 do corpus que já está em live/src (o mesmo da v1, mesmos pontos).
// A busca nova (palavra, significado, híbrida ou rerank, com o provedor de vetores atrás de vetorDaPergunta) entra aqui depois,
// trocando só este arquivo: o servidor lê o texto do trecho pelo id e não depende de como a busca foi feita.
import { retrieveBr, displayName, MIN_SCORE_BR } from './br.js';
import { SECS } from './corpus.js';

// O que o /v2/saude mostra sobre a busca em uso.
export const BUSCA = { metodo: 'palavra', provedor: 'nenhum' };

const TEXTO = new Map(SECS.map((s) => [s.id, s.t]));
export const textoDoTrecho = (id) => TEXTO.get(id) ?? '';

// async desde já: a busca nova vai chamar um provedor de vetores.
export async function buscarV2(pergunta, k = 3) {
  return retrieveBr(pergunta, k).map((h) => ({ id: h.id, nome: displayName(h.id), pontos: h.score, metodo: BUSCA.metodo }));
}

// Sem trecho parecido o bastante, recusa sem chamar o modelo. O limiar é o da v1 e está na escala do BM25:
// a busca nova precisa trazer o seu junto (os pontos de outra escala não se comparam com 2,0).
export const foraDoEscopo = (hits) => !hits.length || hits[0].pontos < MIN_SCORE_BR;
