// O modelo da v2 em UM ponto de troca, como a busca em busca.js: o objeto MODELO tem nome, preço, pedido e leitura da resposta.
// Trocar de modelo, ou de fornecedor, é trocar este objeto e a linha que cria o cliente em index.js. app.js não conhece nenhum campo da API.
//   nome                      vai para a página (`modelo` do final) e para /v2/saude
//   chave                     o nome do segredo do Worker com a chave deste fornecedor
//   reserva(prompt)           o pior custo de uma pergunta, em US$, reservado antes de chamar
//   abrir(cliente, prompt)    faz o pedido e devolve { ler(aoEscrever), cortar(), custoDaFalha(erro, reservaUsd) }
//   ler                       chama aoEscrever(pedaço) enquanto o texto chega e resolve { saida, recusou, usd, modelo };
//                             saida = { sem_resposta, resposta, citacoes } ou null, se veio cortada ou fora do formato
// O que é igual para qualquer modelo fica fora daqui: as regras do prompt, o formato e a conferência (saida.js), os prazos e os limites (app.js).
// O pedido ao modelo do ar é conferido contra o gravado antes desta separação: test/modelo.test.js.
import { SCHEMA, SYSTEM_V2, respostaVisivel, lerSaidaFinal } from './saida.js';

export const MODEL = 'claude-opus-5-5';
const PRECO = { in: 4 / 1e6, out: 20 / 1e6 };   // US$ por token (Claude Opus 5.5: $4 / $20 por milhão; tabela oficial reaberta em 23/12/2026)
// Provisório (10/12): a v1 teve mediana de 255 e máximo de 1501 tokens de saída pelo CLI em 08/12; afinar na 1ª chamada real.
export const MAX_TOKENS = 1200;
const FATOR_FALLBACK = 1.25;                        // se a resposta veio do modelo de reserva (ex.: Opus 4.8, US$ 5/25), o preço sobe ~25%
// Reserva antes de chamar = pior caso, como na v1: entrada estimada (≈ 3 caracteres por token, por cima; agora com o schema,
// que a API transforma em instrução extra) + todos os tokens de saída permitidos.
const TAM_SCHEMA = JSON.stringify(SCHEMA).length;
export const reservaPara = (prompt) => +((Math.ceil((SYSTEM_V2.length + TAM_SCHEMA + prompt.length) / 3) * PRECO.in + MAX_TOKENS * PRECO.out) * FATOR_FALLBACK).toFixed(4);

// Custo medido, mesma conta da v1: usage do topo × fator quando o modelo de reserva rodou.
export function custoUsd(msg) {
  const reservaRodou = msg.model !== MODEL || (msg.usage?.iterations ?? []).some((e) => e.type === 'fallback_message');
  return ((msg.usage?.input_tokens || 0) * PRECO.in + (msg.usage?.output_tokens || 0) * PRECO.out) * (reservaRodou ? FATOR_FALLBACK : 1);
}

// Quanto contar quando a chamada ao modelo falha. Formas do @anthropic-ai/sdk 1.18.0 (core/error.js, conferidas com fetch falso):
//  - resposta HTTP de erro (400, 401, 429, 529…): subclasse de APIError com `status` numérico, antes de qualquer evento.
//    Doc da Anthropic (support.claude.com/en/articles/8977456, 10/12): "Failed requests aren't charged." → conta o medido (0 sem usage).
//  - evento `error` no meio do stream (ex.: overloaded_error depois do 200): APIError SEM `status`, com `type` e corpo da API.
//    É pedido que falhou para a própria API → conta só o usage já medido (message_start/message_delta), por cima do "não cobrado".
//  - queda de conexão, timeout, stream que acaba sem message_stop, erro desconhecido: APIConnectionError ou outro, sem `status`.
//    Mesma doc: "If your client disconnects or times out in the middle of a request that was on track to succeed, that request
//    is still charged." → a reserva do pior caso (não dá para medir o que a API cobrou).
export function custoDoErro(erro, parcial, reservaUsd) {
  const medido = parcial?.usage ? custoUsd(parcial) : 0;
  if (typeof erro?.status === 'number') return medido;
  if (typeof erro?.type === 'string' && typeof erro?.error?.error?.type === 'string') return medido;
  return reservaUsd;
}

// O pedido ao modelo: saída estruturada + streaming + o mesmo fallback da v1 (padrão do servidor, por categoria de recusa).
// O schema vai cru (sem o helper do SDK): assim o SDK não tenta ler o JSON sozinho e uma saída cortada não vira exceção.
export const pedidoAoModelo = (prompt) => ({
  model: MODEL,
  max_tokens: MAX_TOKENS,
  system: SYSTEM_V2,
  messages: [{ role: 'user', content: prompt }],
  output_config: { format: { type: 'json_schema', schema: SCHEMA } },
  betas: ['server-side-fallback-2026-07-01'],
  fallbacks: 'default',
});

function abrir(cliente, prompt) {
  const stream = cliente.beta.messages.stream(pedidoAoModelo(prompt));
  let parcial = null;   // usage medido até aqui (message_start, message_delta), para quando o stream falhar no meio
  return {
    cortar: () => stream.abort(),
    custoDaFalha: (erro, reservaUsd) => custoDoErro(erro, parcial, reservaUsd),
    async ler(aoEscrever) {
      let texto = '';          // o JSON da resposta, somando os blocos de texto (os de pensamento ficam de fora)
      const marcas = [];       // onde houve troca para o modelo de reserva no meio da saída
      let enviado = '';
      for await (const ev of stream) {
        if (ev.type === 'message_start' && ev.message?.usage) parcial = { model: ev.message.model, usage: { ...ev.message.usage } };
        if (ev.type === 'message_delta' && ev.usage) parcial = { model: parcial?.model ?? MODEL, usage: { ...parcial?.usage, ...ev.usage } };
        if (ev.type === 'content_block_start' && ev.content_block?.type === 'fallback') { marcas.push(texto.length); continue; }
        if (ev.type !== 'content_block_delta' || ev.delta?.type !== 'text_delta') continue;
        texto += ev.delta.text;
        const visivel = respostaVisivel(texto);
        if (visivel.length > enviado.length && visivel.startsWith(enviado)) {
          aoEscrever(visivel.slice(enviado.length));
          enviado = visivel;
        }
      }
      // Sempre esperar a mensagem final: um erro do stream pode encerrar o laço sem exceção, e ele aparece aqui.
      const msg = await stream.finalMessage();
      const recusou = msg.stop_reason === 'refusal';
      return { saida: recusou ? null : lerSaidaFinal(texto, marcas), recusou, usd: custoUsd(msg), modelo: msg.model || MODEL };
    },
  };
}

export const MODELO = { nome: MODEL, chave: 'ANTHROPIC_API_KEY', reserva: reservaPara, abrir };
