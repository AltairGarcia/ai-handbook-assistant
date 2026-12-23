// v2 da IA ao vivo do "Pergunte à lei" (o contrato servidor ↔ página da v2 é mantido fora deste repositório).
// Mesmas proteções da v1, nesta ordem: porteiro em código → limite por visitante e reserva do
// pior caso → SÓ ENTÃO a busca escolhida (Workers AI) → corte de fora do assunto → modelo só com esses trechos → a resposta só pode citar o que a busca trouxe.
// O que muda: a resposta sai aos poucos (SSE) e o modelo devolve saída estruturada {sem_resposta, resposta, citacoes}.
// Este arquivo não importa o SDK nem o runtime da Cloudflare: o cliente do modelo entra por criarCliente, para testar com um SDK falso.
import { guardBr, askPromptBr, retrieveBr, MIN_SCORE_BR, NOT_IN_BR, OUT_OF_SCOPE_BR, BLOCKED_BR } from './br.js';
import { BUSCA, textoDoTrecho } from './busca.js';
import { SECS, SHA_CORPUS } from './corpus.js';
import { SHA_VETORES } from './vetores.js';
import { SCHEMA, SYSTEM_V2, respostaVisivel, lerSaidaFinal, conferirV2 } from './saida.js';

// Corte de "fora do assunto" (23/12/2026): pela MESMA busca que escolheu os trechos.
// - método significado: o cosseno do 1º trecho abaixo de CORTE_SIGNIFICADO. O valor saiu só das 40 perguntas antigas: as de fora
//   do assunto sem trecho útil ficam até 0,413 e as com resposta começam em 0,462. Conferido depois nas 50 novas: até 0,404 × desde 0,458.
// - se o Workers AI cair, os trechos vêm do BM25 e vale o limiar 2,0 da v1.
// Antes o corte era sempre o BM25 e barrava pergunta boa com outras palavras ("Trabalho de noite, ganho a mais por isso?").
// Como precisa da busca, ele roda DEPOIS do limite por visitante e antes do modelo.
export const CORTE_SIGNIFICADO = 0.44;
export const semTrechoUtil = (pergunta, hits, fora = foraDoAssunto) =>
  !hits.length || (hits[0].metodo === 'significado' ? hits[0].pontos < CORTE_SIGNIFICADO : fora(pergunta));
export const foraDoAssunto = (pergunta) => {
  const topo = retrieveBr(pergunta, 1)[0];
  return !topo || topo.score < MIN_SCORE_BR;
};

export const VERSAO = 'v2';
export const MODEL = 'claude-opus-5-5';
const PRECO = { in: 4 / 1e6, out: 20 / 1e6 };   // US$ por token, tabela de 09/12/2026 (Claude Opus 5.5: $4 / $20 por milhão)
// Provisório (10/12): a v1 teve mediana de 255 e máximo de 1501 tokens de saída pelo CLI em 08/12; afinar na 1ª chamada real.
export const MAX_TOKENS = 1200;
// Prazos do modelo. Depois que o visitante sai, o Worker só vive mais 30 s (ctx.waitUntil, doc da Cloudflare): o modelo tem 22 s
// a partir da saída e então é abortado, para o `registrar` da reserva SEMPRE rodar. Com a página aberta, o stream inteiro tem
// 25 s (o timeout do SDK só cobre a espera pelos cabeçalhos). Abortado no meio = a API cobra mesmo assim → conta a reserva.
export const PRAZO_APOS_SAIDA_MS = 22_000;
export const PRAZO_MODELO_MS = 25_000;
export const MAX_PERGUNTA = 200;
// Corpo do POST em bytes: {"pergunta": até 200 caracteres}, mesmo com cada um escapado como \uXXXX (6 bytes), cabe com folga.
export const MAX_CORPO = 4096;
const FATOR_FALLBACK = 1.25;                        // se a resposta veio do modelo de reserva (ex.: Opus 4.8, US$ 5/25), o preço sobe ~25%
// Reserva antes de chamar = pior caso, como na v1: entrada estimada (≈ 3 caracteres por token, por cima; agora com o schema,
// que a API transforma em instrução extra) + todos os tokens de saída permitidos.
const TAM_SCHEMA = JSON.stringify(SCHEMA).length;
export const reservaPara = (prompt) => +((Math.ceil((SYSTEM_V2.length + TAM_SCHEMA + prompt.length) / 3) * PRECO.in + MAX_TOKENS * PRECO.out) * FATOR_FALLBACK).toFixed(4);
// A reserva sai ANTES da busca (que gasta Workers AI), então não conhece os trechos: vale o pior caso de qualquer pergunta,
// o prompt com os 3 trechos que mais o alongam e uma pergunta de 200 caracteres. O prompt soma um bloco por trecho, então
// ordenar pelo bloco de cada trecho sozinho dá o máximo. No corpus de 133 trechos (lgpd-art-52, lgpd-art-5, nr1-1.5.4.4) e com
// 1200 tokens de saída: US$ 0,0503 por pergunta (com 4000 e os trechos da pergunta, eram ~US$ 0,10).
const MAIORES = [...SECS].map((s) => ({ id: s.id, text: s.t }))
  .sort((a, b) => askPromptBr('', [b]).length - askPromptBr('', [a]).length).slice(0, 3);
export const RESERVA_MAX = reservaPara(askPromptBr('x'.repeat(MAX_PERGUNTA), MAIORES));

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

// Config falha FECHADA: sem número válido não há teto nem limite, e a IA não é chamada (a pergunta sai `limite sem_chave`,
// como sem chave: a página já mostra "A IA ao vivo não está ligada agora" e os trechos locais; /v2/saude diz config_ok:false).
// TETO_USD_DIA: decimal com ponto, > 0 ("1.00"). MAX_POR_VISITANTE: inteiro > 0 ("15"). Ausente, vazio, "1,00" ou "vinte" = inválido.
// E (MAX_POR_VISITANTE + 1) × RESERVA_MAX ≤ TETO_USD_DIA: um visitante sozinho, com todas as perguntas do dia abertas ao mesmo
// tempo, não enche o teto, e sobra lugar para mais uma reserva. Com 1.00 e US$ 0,0503: no máximo 18 (o que o wrangler.toml usa).
export function lerConfig(env) {
  const t = String(env?.TETO_USD_DIA ?? '').trim();
  const m = String(env?.MAX_POR_VISITANTE ?? '').trim();
  const teto = /^\d+(\.\d+)?$/.test(t) && Number(t) > 0 ? Number(t) : null;
  const maxVis = /^\d+$/.test(m) && Number.isSafeInteger(Number(m)) && Number(m) > 0 ? Number(m) : null;
  const cabe = teto !== null && maxVis !== null && (maxVis + 1) * RESERVA_MAX <= teto;
  return { ok: cabe, teto, maxVis };
}

// Quem é o visitante: IPv4 inteiro; IPv6 pelo prefixo /64 (uma casa ou linha recebe um /64 inteiro e troca o fim do endereço à vontade).
export function chaveVisitante(ip) {
  const s = String(ip || '').trim().toLowerCase().split('%')[0];
  if (!s.includes(':')) return s || 'desconhecido';
  const v4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (v4) return v4[1];
  const partes = s.split('::');
  if (partes.length > 2) return s;   // não é IPv6 válido: fica como veio
  const grupos = (txt) => (txt ? txt.split(':').flatMap((g) => (g.includes('.') ? ['0', '0'] : [g])) : []);
  const cab = grupos(partes[0]);
  const todos = partes.length === 2 ? [...cab, ...Array(Math.max(0, 8 - cab.length - grupos(partes[1]).length)).fill('0'), ...grupos(partes[1])] : cab;
  return todos.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':') + '::/64';
}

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

// Corpo com teto em bytes: recusa pelo Content-Length ANTES de ler; sem ele (ou se ele mentir), para de ler ao passar do teto.
// Devolve o texto, ou null quando passou do teto.
async function lerCorpo(req, max) {
  const cl = req.headers.get('Content-Length');
  if (cl !== null && !(/^\d+$/.test(cl.trim()) && Number(cl) <= max)) return null;
  if (!req.body) return '';
  const leitor = req.body.getReader();
  const pedacos = [];
  let n = 0;
  for (;;) {
    const { value, done } = await leitor.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { leitor.cancel().catch(() => {}); return null; }
    pedacos.push(value);
  }
  const tudo = new Uint8Array(n);
  let i = 0;
  for (const p of pedacos) { tudo.set(p, i); i += p.byteLength; }
  return new TextDecoder().decode(tudo);
}

// O modelo, do pedido ao `final`. Nunca lança: devolve {usd, fim}. O visitante que fecha a página NÃO aborta a chamada na hora:
// a API cobra a resposta inteira mesmo assim, então o laço lê até o fim (o Worker segue vivo por ctx.waitUntil) e conta o custo real.
// Só aborta no prazo: `prazo` dispara 22 s depois da saída, e o stream inteiro tem PRAZO_MODELO_MS.
async function perguntarAoModelo({ prompt, ids, env, criarCliente, enviar, reservaUsd, saida, prazoModeloMs }) {
  const semResposta = { outcome: 'error', resposta: '', citacoes: [], conferido: false, modelo: MODEL };
  if (saida.saiu()) return { usd: 0, fim: semResposta };   // a página já fechou antes da chamada: nada a pedir nem a cobrar
  let parcial = null;   // usage medido até aqui (message_start, message_delta), para quando o stream falhar no meio
  let relogio = null;
  let cortar = null;
  try {
    const stream = criarCliente(env).beta.messages.stream(pedidoAoModelo(prompt));
    cortar = () => stream.abort();
    relogio = setTimeout(cortar, prazoModeloMs);
    saida.prazo.addEventListener('abort', cortar, { once: true });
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
        enviar('delta', { texto: visivel.slice(enviado.length) });   // página fechada: o envio falha calado e o laço segue
        enviado = visivel;
      }
    }
    // Sempre esperar a mensagem final: um erro do stream pode encerrar o laço sem exceção, e ele aparece aqui.
    const msg = await stream.finalMessage();
    const fim = { outcome: 'error', resposta: '', citacoes: [], conferido: false, modelo: msg.model || MODEL };
    if (msg.stop_reason === 'refusal') return { usd: custoUsd(msg), fim: { ...fim, outcome: 'not_in_documents', resposta: NOT_IN_BR } };   // como na v1
    const estruturada = lerSaidaFinal(texto, marcas);   // JSON cortado (max_tokens) ou fora do formato → fica error
    if (!estruturada) return { usd: custoUsd(msg), fim };
    const v = conferirV2(estruturada, ids);
    return { usd: custoUsd(msg), fim: { ...fim, outcome: v.outcome, resposta: v.resposta, citacoes: v.citacoes, conferido: v.conferido, motivo: v.motivo } };
  } catch (erro) {
    return { usd: custoDoErro(erro, parcial, reservaUsd), fim: semResposta };   // abortado no prazo: sem status → a reserva
  } finally {
    clearTimeout(relogio);
    if (cortar) saida.prazo.removeEventListener('abort', cortar);
  }
}

// Eventos: barrado | limite | (trechos → delta… → final). barrado, limite e final encerram.
// Barrado (porteiro ou fora do assunto) e limite saem SOZINHOS: nenhum deles roda a busca escolhida, então não há trechos.
async function responder({ pergunta, req, env, limites, cfg, enviar, criarCliente, busca, fora, agora, saida, prazos }) {
  // 1. porteiro em código, sem Workers AI, sem modelo e sem contar o visitante
  if (guardBr(pergunta)) return enviar('barrado', { outcome: 'blocked', texto: BLOCKED_BR });

  // 2. limites antes de gastar: sem chave, sem sal ou com config inválida não há como cobrar nem contar o visitante
  if (!cfg.ok || !env.ANTHROPIC_API_KEY || !env.SAL_VISITANTE) return enviar('limite', { motivo: 'sem_chave' });
  const d = dia();
  const visitante = await hashVisitante(chaveVisitante(req.headers.get('CF-Connecting-IP')), d, env.SAL_VISITANTE);
  const reservaUsd = RESERVA_MAX;
  const reserva = await limites.reservar(d, visitante, cfg.teto, cfg.maxVis, reservaUsd);
  if (!reserva.ok) return enviar('limite', { motivo: reserva.motivo });

  // Daqui em diante a reserva existe: todo caminho passa pelo finally, que a troca pelo gasto (0 se o modelo não rodou).
  const t0 = agora();
  let usd = 0;
  try {
    // 3. a busca escolhida (Workers AI), só agora; trechos com os campos do contrato (pontos e metodo como ela devolveu)
    const hits = (await busca.buscar(pergunta, 3, env)).map(({ id, nome, pontos, metodo }) => ({ id, nome, pontos, metodo }));
    // 4. fora do assunto: não chama o modelo, e a reserva volta inteira
    if (semTrechoUtil(pergunta, hits, fora)) return enviar('barrado', { outcome: 'out_of_scope', texto: OUT_OF_SCOPE_BR });
    enviar('trechos', { hits, porteiro: 'ok' });

    // 5. o modelo, sem nova tentativa automática: uma pergunta = no máximo uma cobrança
    const prompt = askPromptBr(pergunta, hits.map((h) => ({ id: h.id, text: textoDoTrecho(h.id) })));
    const r = await perguntarAoModelo({ prompt, ids: hits.map((h) => h.id), env, criarCliente, enviar, reservaUsd, saida, prazoModeloMs: prazos.modeloMs });
    usd = r.usd;
    // `motivo` só em citation_failed (adendo do contrato): fora_da_busca | sem_citacao | longa_demais
    return enviar('final', { outcome: r.fim.outcome, resposta: r.fim.resposta, citacoes: r.fim.citacoes, conferido: r.fim.conferido, ms: agora() - t0, usd: +usd.toFixed(4), modelo: r.fim.modelo, versao: VERSAO,
      ...(r.fim.outcome === 'citation_failed' ? { motivo: r.fim.motivo } : {}) });
  } finally {
    await limites.registrar(d, usd, reservaUsd);
  }
}

// busca: o objeto de busca.js ({metodo, provedor, buscar}); trocar a busca é trocar esse objeto, nada aqui muda.
// prazos: {aposSaidaMs, modeloMs}, para os testes encurtarem; no Worker valem PRAZO_APOS_SAIDA_MS e PRAZO_MODELO_MS.
export function criarApp({ criarCliente, busca = BUSCA, fora = foraDoAssunto, agora = Date.now, prazos: prazosDados = {} }) {
  const prazos = { aposSaidaMs: PRAZO_APOS_SAIDA_MS, modeloMs: PRAZO_MODELO_MS, ...prazosDados };
  return {
    async fetch(req, env, ctx) {
      const url = new URL(req.url);
      const c = cors(req, env);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: c.headers });

      const limites = env.LIMITES.get(env.LIMITES.idFromName('global'));
      const cfg = lerConfig(env);

      if (url.pathname === '/v2/saude' && req.method === 'GET') {
        const { gasto } = await limites.estado(dia());
        // corpus e vetores: hashes carimbados pelos geradores (nada de SHA-256 de ~1 MB por pedido: o plano Free dá 10 ms de CPU)
        return json({ ok: true, versao: VERSAO, modelo: MODEL, chave: Boolean(env.ANTHROPIC_API_KEY), sal: Boolean(env.SAL_VISITANTE),
          config_ok: cfg.ok, teto_usd_dia: cfg.teto, disponivel_hoje: cfg.ok && gasto + RESERVA_MAX <= cfg.teto,
          busca: { metodo: busca.metodo, provedor: busca.provedor }, corpus: SHA_CORPUS, vetores: SHA_VETORES }, 200, c.headers);
      }
      if (url.pathname !== '/v2/perguntar' || req.method !== 'POST') return json({ erro: 'não encontrado' }, 404, c.headers);
      if (!c.ok) return json({ erro: 'origem não permitida' }, 403, c.headers);

      const corpo = await lerCorpo(req, MAX_CORPO);
      if (corpo === null) return json({ erro: `corpo com mais de ${MAX_CORPO} bytes` }, 413, c.headers);
      let pergunta = '';
      try { pergunta = String(JSON.parse(corpo).pergunta || '').trim(); } catch { /* corpo inválido */ }
      if (!pergunta || pergunta.length > MAX_PERGUNTA) return json({ erro: `pergunta vazia ou com mais de ${MAX_PERGUNTA} caracteres` }, 400, c.headers);

      // Daqui em diante tudo sai como SSE. O trabalho continua depois do return (ctx.waitUntil) e a reserva é acertada em qualquer caminho.
      const { readable, writable } = new TransformStream();
      const escritor = writable.getWriter();
      const enc = new TextEncoder();
      let aberta = true;
      let encerrou = false;   // já saiu barrado, limite ou final
      // A página fechou: marca, e dispara o prazo do modelo (aposSaidaMs) para o registrar caber nos 30 s do waitUntil.
      const prazo = new AbortController();
      let relogioSaida = null;
      let terminou = false;
      const saiu = () => {
        if (!aberta) return;
        aberta = false;
        if (!terminou) relogioSaida = setTimeout(() => prazo.abort(), prazos.aposSaidaMs);
      };
      escritor.closed.catch(saiu);
      // Não espera a página ler: um leitor parado (nem lê nem fecha) não pode segurar o modelo nem a reserva.
      // O que não foi lido fica na fila do stream (no máximo ~1500 caracteres de resposta + o final).
      const enviar = (evento, dados) => {
        if (['barrado', 'limite', 'final'].includes(evento)) encerrou = true;
        if (!aberta) return false;
        escritor.write(enc.encode(`event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`)).catch(saiu);
        return true;
      };
      const saida = { saiu: () => !aberta, prazo: prazo.signal };
      const trabalho = responder({ pergunta, req, env, limites, cfg, enviar, criarCliente, busca, fora, agora, saida, prazos })
        // falha fora do modelo (busca, contadores): a página ainda recebe um final. A reserva, quando existe, é acertada no finally.
        .catch(() => { if (!encerrou) enviar('final', { outcome: 'error', resposta: '', citacoes: [], conferido: false, ms: 0, usd: 0, modelo: MODEL, versao: VERSAO }); })
        // fechar sem esperar: com o leitor parado, o close ficaria pendente e seguraria o waitUntil à toa
        .finally(() => { terminou = true; clearTimeout(relogioSaida); escritor.close().catch(() => {}); });
      ctx?.waitUntil?.(trabalho);
      return new Response(readable, {
        status: 200,
        headers: { ...c.headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    },
  };
}
