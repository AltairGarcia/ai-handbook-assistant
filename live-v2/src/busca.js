// A busca da v2 em UM ponto de troca: o objeto BUSCA = { metodo, provedor, buscar(pergunta, k, env) }.
// buscar devolve [{id, nome, pontos, metodo}] (contrato da v2); `pontos` e `metodo` vão como vieram para o evento `trechos`.
//
// Busca da versão 3: por sentido (bge-m3 do Workers AI), como na v2, mas o vetor de cada trecho junta o texto da lei com 8 perguntas
// de gente comum sobre ele ("botina" chega em "equipamento de proteção"). As perguntas entram só no vetor: a IA que responde lê só a lei.
// Escolhida nas 90 perguntas antigas: 68 de 69 no top 5 e MRR 0,865, contra 66 e 0,784 (evals/v3-busca-eval.js).
// O vetor da pergunta vem de env.AI na hora; os do corpus vêm de vetores.js, conferidos contra corpus.js (versão e ids, abaixo).
// Se o Workers AI falhar (ou o binding faltar), buscarV2 cai para o BM25 e os trechos saem com metodo 'palavra'.
//
// O corte de "fora do assunto" mora em app.js (semTrechoUtil): pela semelhança desta busca ou, na queda para o BM25, pelo limiar 2,0 da v1.
import { SECS, VERSAO_CORPUS } from './corpus.js';
import { VETORES } from './vetores.js';
import { buscarV2 as buscarNoCorpus, adaptadorWorkersAI, conferirVetores } from './busca-v2.js';

// Vetores e texto do MESMO corpus: mesma versão (hash dos .md, carimbado pelos dois geradores), cada id do corpus com vetor
// da dimensão certa, e nenhum vetor de id que não está no corpus. Falha aqui = o Worker nem sobe.
conferirVetores(VETORES);
const SOBRANDO = Object.keys(VETORES.trechos).filter((id) => !SECS.some((s) => s.id === id));
if (SOBRANDO.length) throw new Error(`vetores de trechos fora do corpus ${VERSAO_CORPUS}: ${SOBRANDO.join(', ')}`);

// Prazo do Workers AI: se o vetor da pergunta não chega em 5 s, a busca desiste e cai para o BM25 (metodo 'palavra'),
// para a pergunta não ficar parada atrás dele (o env.AI.run não tem como ser cancelado: a chamada fica sem ninguém esperando).
export const PRAZO_AI_MS = 5000;
const comPrazo = (vetorDaPergunta, ms) => Object.assign(async (texto) => {
  let relogio;
  try {
    return await Promise.race([vetorDaPergunta(texto), new Promise((_, falhar) => { relogio = setTimeout(() => falhar(new Error(`Workers AI sem resposta em ${ms} ms`)), ms); })]);
  } finally {
    clearTimeout(relogio);
  }
}, { provedor: vetorDaPergunta.provedor, modelo: vetorDaPergunta.modelo });

// Corte de "fora do assunto": semelhança do 1º trecho abaixo disto não chama a IA. Vale só para ESTES vetores: trocou o vetor, refaça a conta.
// 0,575 = meio do caminho, nas 90 perguntas antigas, entre a fora do assunto mais parecida (0,533) e a com resposta menos parecida (0,616).
export const CORTE_SIGNIFICADO = 0.575;

export function criarBusca({ prazoAiMs = PRAZO_AI_MS, vetores = VETORES, corte = CORTE_SIGNIFICADO } = {}) {
  return {
    metodo: 'significado',
    provedor: 'workers-ai',
    corte,
    buscar: async (pergunta, k = 3, env) => buscarNoCorpus(pergunta, k, { metodo: 'significado', vetorDaPergunta: comPrazo(adaptadorWorkersAI(env?.AI), prazoAiMs), vetores }),
  };
}
export const BUSCA = criarBusca();

// Nome do contrato, com a busca em uso.
export const buscarV2 = (pergunta, k = 3, env) => BUSCA.buscar(pergunta, k, env);

// O texto que vai ao modelo, lido pelo id, do MESMO corpus dos vetores (conferido acima).
const TEXTO = new Map(SECS.map((s) => [s.id, s.t]));
export const textoDoTrecho = (id) => TEXTO.get(id) ?? '';
