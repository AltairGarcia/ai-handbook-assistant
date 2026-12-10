// A busca da v2 em UM ponto de troca: o objeto BUSCA = { metodo, provedor, buscar(pergunta, k, env) }.
// buscar devolve [{id, nome, pontos, metodo}] (contrato da v2); `pontos` e `metodo` vão como vieram para o evento `trechos`.
//
// Busca escolhida (adendo do contrato, 10/12; medição nas 40 perguntas antigas: 29/30 no top 3): método significado,
// bge-m3 do Workers AI (binding [ai] do wrangler.toml). O vetor da pergunta vem de env.AI na hora; os do corpus vêm de
// vetores.js, gerados pelo MESMO provedor e modelo, e conferidos contra o corpus de corpus.js (versão e ids, abaixo).
// Se o Workers AI falhar (ou o binding faltar), buscarV2 cai para o BM25 e os trechos saem com metodo 'palavra'.
//
// O corte de "fora do assunto" NÃO mora aqui: ele segue no BM25 (foraDoAssunto, em app.js), sobre o MESMO corpus, porque no
// método significado `pontos` é cosseno (máx. ~0,75) e o limiar 2,0 da v1 recusaria tudo.
import { SECS, VERSAO_CORPUS } from './corpus.js';
import { VETORES } from './vetores.js';
import { buscarV2 as buscarNoCorpus, adaptadorWorkersAI, conferirVetores } from './busca-v2.js';

// Vetores e texto do MESMO corpus: mesma versão (hash dos .md, carimbado pelos dois geradores), cada id do corpus com vetor
// da dimensão certa, e nenhum vetor de id que não está no corpus. Falha aqui = o Worker nem sobe.
conferirVetores(VETORES);
const SOBRANDO = Object.keys(VETORES.trechos).filter((id) => !SECS.some((s) => s.id === id));
if (SOBRANDO.length) throw new Error(`vetores de trechos fora do corpus ${VERSAO_CORPUS}: ${SOBRANDO.join(', ')}`);

export const BUSCA = {
  metodo: 'significado',
  provedor: 'workers-ai',
  buscar: async (pergunta, k = 3, env) => buscarNoCorpus(pergunta, k, { metodo: 'significado', vetorDaPergunta: adaptadorWorkersAI(env?.AI), vetores: VETORES }),
};

// Nome do contrato, com a busca em uso.
export const buscarV2 = (pergunta, k = 3, env) => BUSCA.buscar(pergunta, k, env);

// O texto que vai ao modelo, lido pelo id, do MESMO corpus dos vetores (conferido acima).
const TEXTO = new Map(SECS.map((s) => [s.id, s.t]));
export const textoDoTrecho = (id) => TEXTO.get(id) ?? '';
