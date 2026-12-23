// v2 da IA ao vivo do "Pergunte à lei" (o contrato servidor ↔ página da v2 é mantido fora deste repositório).
// Mesmas proteções da v1, nesta ordem: porteiro em código → limite por visitante e reserva do
// pior caso → SÓ ENTÃO a busca escolhida (Workers AI) → corte de fora do assunto → modelo só com esses trechos → a resposta só pode citar o que a busca trouxe.
// O que muda: a resposta sai aos poucos (SSE) e o modelo devolve saída estruturada {sem_resposta, resposta, citacoes}.
// Este arquivo não importa o SDK nem o runtime da Cloudflare: o cliente do modelo entra por criarCliente, para testar com um SDK falso.
import { guardBr, askPromptBr, retrieveBr, MIN_SCORE_BR, NOT_IN_BR, OUT_OF_SCOPE_BR, BLOCKED_BR } from './br.js';
import { BUSCA, textoDoTrecho } from './busca.js';
import { SECS, SHA_CORPUS } from './corpus.js';
import { SHA_VETORES } from './vetores.js';
import { conferirV2 } from './saida.js';
import { MODELO, MODEL, MAX_TOKENS, reservaPara, custoUsd, custoDoErro, pedidoAoModelo } from './modelo.js';

export { MODEL, MAX_TOKENS, reservaPara, custoUsd, custoDoErro, pedidoAoModelo };   // moram em modelo.js; quem importava daqui segue igual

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

export const VERSAO = 'v3';
// Prazos do modelo. Depois que o visitante sai, o Worker só vive mais 30 s (ctx.waitUntil, doc da Cloudflare): o modelo tem 22 s
// a partir da saída e então é abortado, para o `registrar` da reserva SEMPRE rodar. Com a página aberta, o stream inteiro tem
// 25 s (o timeout do SDK só cobre a espera pelos cabeçalhos). Abortado no meio = a API cobra mesmo assim → conta a reserva.
export const PRAZO_APOS_SAIDA_MS = 22_000;
export const PRAZO_MODELO_MS = 25_000;
export const MAX_PERGUNTA = 200;
// Corpo do POST em bytes: {"pergunta": até 200 caracteres}, mesmo com cada um escapado como \uXXXX (6 bytes), cabe com folga.
export const MAX_CORPO = 4096;
// A reserva sai ANTES da busca (que gasta Workers AI), então não conhece os trechos: vale o pior caso de qualquer pergunta,
// o prompt com os 3 trechos que mais o alongam e uma pergunta de 200 caracteres. O prompt soma um bloco por trecho, então
// ordenar pelo bloco de cada trecho sozinho dá o máximo. No corpus de 133 trechos (lgpd-art-52, lgpd-art-5, nr1-1.5.4.4) e com
// 1200 tokens de saída: US$ 0,0503 por pergunta (com 4000 e os trechos da pergunta, eram ~US$ 0,10).
// Quantos trechos a IA recebe. Eram 3 até a versão 2 (herdados da v1, nunca medidos); a versão 3 mede 5 em perguntas novas: evals/v3-2026-12-23.
export const TRECHOS = 5;
const MAIORES = [...SECS].map((s) => ({ id: s.id, text: s.t }))
  .sort((a, b) => askPromptBr('', [b]).length - askPromptBr('', [a]).length);
const piorPrompt = (k) => askPromptBr('x'.repeat(MAX_PERGUNTA), MAIORES.slice(0, k));
export const RESERVA_MAX = MODELO.reserva(piorPrompt(TRECHOS));

// Config falha FECHADA: sem número válido não há teto nem limite, e a IA não é chamada (a pergunta sai `limite sem_chave`,
// como sem chave: a página já mostra "A IA ao vivo não está ligada agora" e os trechos locais; /v2/saude diz config_ok:false).
// TETO_USD_DIA: decimal com ponto, > 0 ("1.00"). MAX_POR_VISITANTE: inteiro > 0 ("15"). Ausente, vazio, "1,00" ou "vinte" = inválido.
// E (MAX_POR_VISITANTE + 1) × RESERVA_MAX ≤ TETO_USD_DIA: um visitante sozinho, com todas as perguntas do dia abertas ao mesmo
// tempo, não enche o teto, e sobra lugar para mais uma reserva. Com 1.00 e US$ 0,0503: no máximo 18 (o que o wrangler.toml usa).
export function lerConfig(env, reservaMax = RESERVA_MAX) {
  const t = String(env?.TETO_USD_DIA ?? '').trim();
  const m = String(env?.MAX_POR_VISITANTE ?? '').trim();
  const teto = /^\d+(\.\d+)?$/.test(t) && Number(t) > 0 ? Number(t) : null;
  const maxVis = /^\d+$/.test(m) && Number.isSafeInteger(Number(m)) && Number(m) > 0 ? Number(m) : null;
  const cabe = teto !== null && maxVis !== null && (maxVis + 1) * reservaMax <= teto;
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
async function perguntarAoModelo({ prompt, ids, env, modelo, criarCliente, enviar, reservaUsd, saida, prazoModeloMs }) {
  const semResposta = { outcome: 'error', resposta: '', citacoes: [], conferido: false, modelo: modelo.nome };
  if (saida.saiu()) return { usd: 0, fim: semResposta };   // a página já fechou antes da chamada: nada a pedir nem a cobrar
  let conversa = null;
  let relogio = null;
  const cortar = () => conversa.cortar();
  try {
    conversa = modelo.abrir(criarCliente(env), prompt);
    relogio = setTimeout(cortar, prazoModeloMs);
    saida.prazo.addEventListener('abort', cortar, { once: true });
    const r = await conversa.ler((texto) => enviar('delta', { texto }));   // página fechada: o envio falha calado e a leitura segue
    const fim = { ...semResposta, modelo: r.modelo };
    if (r.recusou) return { usd: r.usd, fim: { ...fim, outcome: 'not_in_documents', resposta: NOT_IN_BR } };   // como na v1
    if (!r.saida) return { usd: r.usd, fim };   // resposta cortada ou fora do formato → fica error
    const v = conferirV2(r.saida, ids);
    return { usd: r.usd, fim: { ...fim, outcome: v.outcome, resposta: v.resposta, citacoes: v.citacoes, conferido: v.conferido, motivo: v.motivo } };
  } catch (erro) {
    return { usd: conversa ? conversa.custoDaFalha(erro, reservaUsd) : reservaUsd, fim: semResposta };   // abortado no prazo: sem status → a reserva
  } finally {
    clearTimeout(relogio);
    saida.prazo.removeEventListener('abort', cortar);
  }
}

// Acompanhamento (23/12/2026): por dia, só somas. O que cada pergunta deixa é uma nota sem texto, sem IP e sem código de visitante:
// { desfecho, ms, quedaBusca }. As somas moram em limites.js; GET /v2/numeros mostra. Contar nunca atrapalha a resposta nem a reserva.
const DESFECHO = { grounded: 'respondida', not_in_documents: 'sem_resposta', citation_failed: 'retirada', error: 'erro' };
export const CONTA_DESDE = '2026-12-23';
const anotar = async (limites, d, desfecho) => { try { await limites.anotar(d, { desfecho }); } catch { /* contar é opcional */ } };
// A busca escolhida caiu? Os trechos dizem o método que rodou; lista vazia só sai da reserva por palavra (a busca por sentido sempre devolve trechos).
const caiuPara = (busca, hits) => (hits.length ? hits.some((h) => h.metodo !== busca.metodo) : busca.metodo !== 'palavra');

// Eventos: barrado | limite | (trechos → delta… → final). barrado, limite e final encerram.
// Barrado (porteiro ou fora do assunto) e limite saem SOZINHOS: nenhum deles roda a busca escolhida, então não há trechos.
async function responder({ pergunta, req, env, limites, cfg, enviar, modelo, reservaMax, criarCliente, busca, trechos, fora, agora, saida, prazos }) {
  // 1. porteiro em código, sem Workers AI, sem modelo e sem contar o visitante
  const d = dia();
  if (guardBr(pergunta)) { enviar('barrado', { outcome: 'blocked', texto: BLOCKED_BR }); return anotar(limites, d, 'barrada'); }

  // 2. limites antes de gastar: sem chave, sem sal ou com config inválida não há como cobrar nem contar o visitante
  if (!cfg.ok || !env[modelo.chave] || !env.SAL_VISITANTE) { enviar('limite', { motivo: 'sem_chave' }); return anotar(limites, d, 'desligada'); }
  const visitante = await hashVisitante(chaveVisitante(req.headers.get('CF-Connecting-IP')), d, env.SAL_VISITANTE);
  const reservaUsd = reservaMax;
  const reserva = await limites.reservar(d, visitante, cfg.teto, cfg.maxVis, reservaUsd);
  if (!reserva.ok) { enviar('limite', { motivo: reserva.motivo }); return anotar(limites, d, 'limite'); }

  // Daqui em diante a reserva existe: todo caminho passa pelo finally, que a troca pelo gasto (0 se o modelo não rodou).
  const t0 = agora();
  let usd = 0;
  const nota = { desfecho: 'erro' };   // o que falhar fora do modelo (busca, contadores) fica como erro
  try {
    // 3. a busca escolhida (Workers AI), só agora; trechos com os campos do contrato (pontos e metodo como ela devolveu)
    const hits = (await busca.buscar(pergunta, trechos, env)).map(({ id, nome, pontos, metodo }) => ({ id, nome, pontos, metodo }));
    nota.quedaBusca = caiuPara(busca, hits);
    // 4. fora do assunto: não chama o modelo, e a reserva volta inteira
    if (semTrechoUtil(pergunta, hits, fora)) { nota.desfecho = 'fora_do_assunto'; return enviar('barrado', { outcome: 'out_of_scope', texto: OUT_OF_SCOPE_BR }); }
    enviar('trechos', { hits, porteiro: 'ok' });

    // 5. o modelo, sem nova tentativa automática: uma pergunta = no máximo uma cobrança
    const prompt = askPromptBr(pergunta, hits.map((h) => ({ id: h.id, text: textoDoTrecho(h.id) })));
    const r = await perguntarAoModelo({ prompt, ids: hits.map((h) => h.id), env, modelo, criarCliente, enviar, reservaUsd, saida, prazoModeloMs: prazos.modeloMs });
    usd = r.usd;
    const ms = agora() - t0;   // da reserva ao fim da resposta: inclui a busca
    // Sem resposta porque a pessoa fechou a página: conta à parte, sem tempo. Se ela saiu e a resposta terminou mesmo assim, vale o desfecho da resposta.
    if (r.fim.outcome === 'error' && saida.saiu()) nota.desfecho = 'saiu';
    else Object.assign(nota, { desfecho: DESFECHO[r.fim.outcome], ms });
    // `motivo` só em citation_failed (adendo do contrato): fora_da_busca | sem_citacao | longa_demais
    return enviar('final', { outcome: r.fim.outcome, resposta: r.fim.resposta, citacoes: r.fim.citacoes, conferido: r.fim.conferido, ms, usd: +usd.toFixed(4), modelo: r.fim.modelo, versao: VERSAO,
      ...(r.fim.outcome === 'citation_failed' ? { motivo: r.fim.motivo } : {}) });
  } finally {
    await limites.registrar(d, usd, reservaUsd, nota);
  }
}

// busca: o objeto de busca.js ({metodo, provedor, buscar}); modelo: o de modelo.js ({nome, chave, reserva, abrir}). Trocar um deles não muda nada aqui.
// prazos: {aposSaidaMs, modeloMs}, para os testes encurtarem; no Worker valem PRAZO_APOS_SAIDA_MS e PRAZO_MODELO_MS.
export function criarApp({ criarCliente, modelo = MODELO, busca = BUSCA, trechos = TRECHOS, fora = foraDoAssunto, agora = Date.now, prazos: prazosDados = {} }) {
  const prazos = { aposSaidaMs: PRAZO_APOS_SAIDA_MS, modeloMs: PRAZO_MODELO_MS, ...prazosDados };
  const reservaMax = modelo.reserva(piorPrompt(trechos));
  return {
    async fetch(req, env, ctx) {
      const url = new URL(req.url);
      const c = cors(req, env);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: c.headers });

      const limites = env.LIMITES.get(env.LIMITES.idFromName('global'));
      const cfg = lerConfig(env, reservaMax);

      if (url.pathname === '/v2/saude' && req.method === 'GET') {
        const { gasto } = await limites.estado(dia());
        // corpus e vetores: hashes carimbados pelos geradores (nada de SHA-256 de ~1 MB por pedido: o plano Free dá 10 ms de CPU)
        return json({ ok: true, versao: VERSAO, modelo: modelo.nome, chave: Boolean(env[modelo.chave]), sal: Boolean(env.SAL_VISITANTE),
          config_ok: cfg.ok, teto_usd_dia: cfg.teto, disponivel_hoje: cfg.ok && gasto + reservaMax <= cfg.teto,
          busca: { metodo: busca.metodo, provedor: busca.provedor }, corpus: SHA_CORPUS, vetores: SHA_VETORES }, 200, c.headers);
      }
      // As somas do acompanhamento, para a página contar o que aconteceu. Público: não há nada por visitante aqui.
      if (url.pathname === '/v2/numeros' && req.method === 'GET') {
        return json({ desde: CONTA_DESDE, ...(await limites.numeros()) }, 200, { ...c.headers, 'Cache-Control': 'public, max-age=60' });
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
      const trabalho = responder({ pergunta, req, env, limites, cfg, enviar, modelo, reservaMax, criarCliente, busca, trechos, fora, agora, saida, prazos })
        // falha fora do modelo (busca, contadores): a página ainda recebe um final. A reserva, quando existe, é acertada no finally.
        .catch(() => { if (!encerrou) enviar('final', { outcome: 'error', resposta: '', citacoes: [], conferido: false, ms: 0, usd: 0, modelo: modelo.nome, versao: VERSAO }); })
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
