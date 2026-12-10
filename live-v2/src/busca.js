// A busca da v2 em UM ponto de troca: o objeto BUSCA = { metodo, provedor, buscar(pergunta, k, env) }.
// buscar devolve [{id, nome, pontos, metodo}] (contrato da v2); `pontos` e `metodo` vão como vieram para o evento `trechos`.
//
// Hoje é um STUB: o BM25 do corpus que já está em live/src (o mesmo da v1, mesmos pontos), metodo 'palavra'.
// Para ligar a busca nova (ramo v2-busca: busca-v2.js, buscarV2(pergunta, k, {metodo, vetorDaPergunta, vetores})), troca-se só
// a função buscar e os dois rótulos ao lado, e entra o binding [ai] no wrangler.toml. Por exemplo:
//   buscar: (pergunta, k, env) => buscarV2(pergunta, k, { metodo: 'significado', vetorDaPergunta: adaptadorWorkersAI(env.AI), vetores: VETORES })
// (no Worker não há disco: os vetores do corpus entram por import, gerados pelo MESMO provedor).
//
// O corte de "fora do assunto" NÃO mora aqui: ele segue no BM25 (foraDoAssunto, em app.js), porque no método significado
// `pontos` é cosseno (máx. ~0,75) e o limiar 2,0 da v1 recusaria tudo.
import { retrieveBr, displayName } from './br.js';
import { SECS } from './corpus.js';

export const BUSCA = {
  metodo: 'palavra',
  provedor: 'nenhum',
  // async desde já: a busca nova chama um provedor de vetores. env chega para o binding (env.AI).
  buscar: async (pergunta, k = 3, env) => retrieveBr(pergunta, k).map((h) => ({ id: h.id, nome: displayName(h.id), pontos: h.score, metodo: 'palavra' })),
};

// Nome do contrato, com a busca em uso.
export const buscarV2 = (pergunta, k = 3, env) => BUSCA.buscar(pergunta, k, env);

// O texto que vai ao modelo, lido pelo id. Precisa ser o MESMO corpus da busca: se a busca nova trouxer o corpus corrigido,
// corpus.js é regerado junto.
const TEXTO = new Map(SECS.map((s) => [s.id, s.t]));
export const textoDoTrecho = (id) => TEXTO.get(id) ?? '';
