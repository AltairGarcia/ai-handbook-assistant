// v2 da IA ao vivo do "Pergunte à lei" (contrato: 05-Evidence/portfolio-publico/v2/CONTRATO-v2.md no Career Vault).
// Mesmo fluxo e mesmas proteções da v1: porteiro em código → busca top 3 → modelo só com esses trechos → a resposta só pode citar o que a busca trouxe.
// O que muda: a resposta sai aos poucos (SSE) e o modelo devolve saída estruturada {sem_resposta, resposta, citacoes}.
// Este arquivo não importa o SDK nem o runtime da Cloudflare: o cliente do modelo entra por criarCliente, para testar com um SDK falso.
import { guardBr, askPromptBr, retrieveBr, MIN_SCORE_BR, NOT_IN_BR, OUT_OF_SCOPE_BR, BLOCKED_BR } from './br.js';
import { BUSCA, textoDoTrecho } from './busca.js';
import { SCHEMA, SYSTEM_V2, respostaVisivel, lerSaidaFinal, conferirV2 } from './saida.js';

// Corte de "fora do assunto": SEMPRE pelo BM25 (limiar 2,0 da v1, na escala do BM25), separado dos trechos mostrados.
// Assim a busca escolhida pode ser outra (no método significado, `pontos` é cosseno, máx. ~0,75) sem mexer no corte.
export const foraDoAssunto = (pergunta) => {
  const topo = retrieveBr(pergunta, 1)[0];
  return !topo || topo.score < MIN_SCORE_BR;
};

export const VERSAO = 'v2';
export const MODEL = 'claude-opus-5-5';
const PRECO = { in: 4 / 1e6, out: 20 / 1e6 };   // US$ por token, tabela de 09/12/2026 (Claude Opus 5.5: $4 / $20 por milhão)
export const MAX_TOKENS = 4000;
const MAX_PERGUNTA = 200;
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

const dia = () => new Date().toISOString().slice(0, 10);

function cors(req, env) {
  const origem = req.headers.get('Origin') || '';
  const permitidas = String(env.ORIGENS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = permitidas.includes(origem);
  return {
    ok,
    headers: {
      'Access-Control-Allow-Origin': ok ? origem : permitidas[0] || 'null',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  };
}
const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

// HMAC com segredo próprio (SAL_VISITANTE): sem o segredo, o código guardado não volta ao IP nem por força bruta.
async function hashVisitante(ip, d, sal) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(sal), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${d}|${ip}`));
  return [...new Uint8Array(mac)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Eventos, nesta ordem: trechos → barrado | limite | (delta… → final). barrado e limite encerram.
// Pedido barrado pelo porteiro: só `barrado` (não há busca, então não há trechos).
async function responder({ pergunta, req, env, limites, teto, maxVis, enviar, criarCliente, busca, fora, agora }) {
  if (guardBr(pergunta)) return enviar('barrado', { outcome: 'blocked', texto: BLOCKED_BR });

  // trechos = os da busca escolhida, com os campos do contrato (pontos e metodo como ela devolveu)
  const hits = (await busca.buscar(pergunta, 3, env)).map(({ id, nome, pontos, metodo }) => ({ id, nome, pontos, metodo }));
  await enviar('trechos', { hits, porteiro: 'ok' });
  if (!hits.length || fora(pergunta)) return enviar('barrado', { outcome: 'out_of_scope', texto: OUT_OF_SCOPE_BR });

  // limites antes de gastar: sem chave ou sem sal não há como cobrar nem contar o visitante
  if (!env.ANTHROPIC_API_KEY || !env.SAL_VISITANTE) return enviar('limite', { motivo: 'sem_chave' });
  const d = dia();
  const ip = req.headers.get('CF-Connecting-IP') || 'desconhecido';
  const prompt = askPromptBr(pergunta, hits.map((h) => ({ id: h.id, text: textoDoTrecho(h.id) })));
  const reservaUsd = reservaPara(prompt);
  const reserva = await limites.reservar(d, await hashVisitante(ip, d, env.SAL_VISITANTE), teto, maxVis, reservaUsd);
  if (!reserva.ok) return enviar('limite', { motivo: reserva.motivo });

  // sem nova tentativa automática: uma pergunta = no máximo uma cobrança
  const t0 = agora();
  let usd = reservaUsd;   // se algo falhar no meio, conta o pior caso (a cobrança pode ter acontecido)
  let fim = { outcome: 'error', resposta: '', citacoes: [], conferido: false, modelo: MODEL };
  try {
    const stream = criarCliente(env).beta.messages.stream(pedidoAoModelo(prompt));
    let texto = '';          // o JSON da resposta, somando os blocos de texto (os de pensamento ficam de fora)
    const marcas = [];       // onde houve troca para o modelo de reserva no meio da saída
    let enviado = '';
    for await (const ev of stream) {
      if (ev.type === 'content_block_start' && ev.content_block?.type === 'fallback') { marcas.push(texto.length); continue; }
      if (ev.type !== 'content_block_delta' || ev.delta?.type !== 'text_delta') continue;
      texto += ev.delta.text;
      const visivel = respostaVisivel(texto);
      if (visivel.length > enviado.length && visivel.startsWith(enviado)) {
        const novo = visivel.slice(enviado.length);
        enviado = visivel;
        if (!(await enviar('delta', { texto: novo }))) {   // o visitante saiu: para de gerar (e de cobrar)
          stream.abort();
          throw new Error('conexão com a página fechada');
        }
      }
    }
    // Sempre esperar a mensagem final: um erro do stream pode encerrar o laço sem exceção, e ele aparece aqui.
    const msg = await stream.finalMessage();
    usd = custoUsd(msg);
    fim.modelo = msg.model || MODEL;
    if (msg.stop_reason === 'refusal') {
      fim = { ...fim, outcome: 'not_in_documents', resposta: NOT_IN_BR };   // como na v1: recusa do modelo = não está nos documentos
    } else {
      const saida = lerSaidaFinal(texto, marcas);   // JSON cortado (max_tokens) ou fora do formato → fica error
      if (saida) {
        const v = conferirV2(saida, hits.map((h) => h.id));
        fim = { ...fim, outcome: v.outcome, resposta: v.resposta, citacoes: v.citacoes, conferido: v.conferido, motivo: v.motivo };
      }
    }
  } catch {
    usd = reservaUsd;
    fim = { ...fim, outcome: 'error', resposta: '', citacoes: [], conferido: false };
  } finally {
    await limites.registrar(d, usd, reservaUsd);
  }
  // `motivo` só em citation_failed (adendo do contrato): fora_da_busca | sem_citacao | longa_demais
  await enviar('final', { outcome: fim.outcome, resposta: fim.resposta, citacoes: fim.citacoes, conferido: fim.conferido, ms: agora() - t0, usd: +usd.toFixed(4), modelo: fim.modelo, versao: VERSAO,
    ...(fim.outcome === 'citation_failed' ? { motivo: fim.motivo } : {}) });
}

// busca: o objeto de busca.js ({metodo, provedor, buscar}); trocar a busca é trocar esse objeto, nada aqui muda.
export function criarApp({ criarCliente, busca = BUSCA, fora = foraDoAssunto, agora = Date.now }) {
  return {
    async fetch(req, env, ctx) {
      const url = new URL(req.url);
      const c = cors(req, env);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: c.headers });

      const limites = env.LIMITES.get(env.LIMITES.idFromName('global'));
      const teto = Number(env.TETO_USD_DIA || 1);
      const maxVis = Number(env.MAX_POR_VISITANTE || 20);

      if (url.pathname === '/v2/saude' && req.method === 'GET') {
        const { gasto } = await limites.estado(dia());
        return json({ ok: true, versao: VERSAO, modelo: MODEL, chave: Boolean(env.ANTHROPIC_API_KEY), sal: Boolean(env.SAL_VISITANTE), teto_usd_dia: teto, disponivel_hoje: gasto + 0.12 <= teto, busca: { metodo: busca.metodo, provedor: busca.provedor } }, 200, c.headers);
      }
      if (url.pathname !== '/v2/perguntar' || req.method !== 'POST') return json({ erro: 'não encontrado' }, 404, c.headers);
      if (!c.ok) return json({ erro: 'origem não permitida' }, 403, c.headers);

      let pergunta = '';
      try { pergunta = String((await req.json()).pergunta || '').trim(); } catch { /* corpo inválido */ }
      if (!pergunta || pergunta.length > MAX_PERGUNTA) return json({ erro: `pergunta vazia ou com mais de ${MAX_PERGUNTA} caracteres` }, 400, c.headers);

      // Daqui em diante tudo sai como SSE. O trabalho continua depois do return (ctx.waitUntil) e a reserva é acertada em qualquer caminho.
      const { readable, writable } = new TransformStream();
      const escritor = writable.getWriter();
      const enc = new TextEncoder();
      let aberta = true;
      let encerrou = false;   // já saiu barrado, limite ou final
      const enviar = async (evento, dados) => {
        if (['barrado', 'limite', 'final'].includes(evento)) encerrou = true;
        if (!aberta) return false;
        try {
          await escritor.write(enc.encode(`event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`));
          return true;
        } catch {
          aberta = false;
          return false;
        }
      };
      const trabalho = responder({ pergunta, req, env, limites, teto, maxVis, enviar, criarCliente, busca, fora, agora })
        // falha fora do modelo (busca, contadores): a página ainda recebe um final. A reserva, quando existe, é acertada no finally do modelo.
        .catch(() => { if (!encerrou) return enviar('final', { outcome: 'error', resposta: '', citacoes: [], conferido: false, ms: 0, usd: 0, modelo: MODEL, versao: VERSAO }); })
        .finally(() => escritor.close().catch(() => {}));
      ctx?.waitUntil?.(trabalho);
      return new Response(readable, {
        status: 200,
        headers: { ...c.headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    },
  };
}
